#include "protocol_lpc.h"
#include "protocol_frame.h"
#include "hmi_bridge.h"
#include "hmi_command.h"
#include <stdio.h>
#include <math.h>
#include <string.h>

// Bộ đệm vòng RingBuffer cho UART2 RX
#define RX_BUFFER_SIZE  256
static volatile uint8_t  s_rx_ring[RX_BUFFER_SIZE];
static volatile uint16_t s_rx_head = 0;
static volatile uint16_t s_rx_tail = 0;

// Bộ đệm tích lũy dòng bản tin
static char   s_line_buf[140];
static size_t s_line_idx = 0;
static char   s_hmi_line_buf[140];
static size_t s_hmi_line_idx = 0;
static volatile uint8_t s_hmi_ring[RX_BUFFER_SIZE];
static volatile uint16_t s_hmi_head=0, s_hmi_tail=0;
static volatile bool s_hmi_overflow=false;
static HMI_CommandRx s_hmi_rx;

static Protocol_UartPortDiag_t s_uart1_diag;
static Protocol_UartPortDiag_t s_uart2_diag;
static Protocol_RxEventCallback_t s_rx_cb = NULL;

static void copy_trimmed_frame(char *dst, size_t dst_sz, const char *src) {
    if (!dst || dst_sz == 0) return;
    if (!src) {
        dst[0] = '\0';
        return;
    }
    size_t len = 0;
    while (src[len] && src[len] != '\r' && src[len] != '\n' && len < dst_sz - 1) {
        dst[len] = src[len];
        len++;
    }
    dst[len] = '\0';
}

static void diag_record_tx(Protocol_UartPortDiag_t *diag, const char *frame_str) {
    diag->tx_frames++;
    copy_trimmed_frame(diag->last_tx_frame, sizeof(diag->last_tx_frame), frame_str);
}

static void diag_record_rx_ok(Protocol_UartPortDiag_t *diag, const ProtocolFrame *frame, const char *raw) {
    diag->rx_frames_ok++;
    diag->last_rx_ms = ms_ticks;
    diag->last_cmd   = frame->command;
    diag->last_fc    = frame->function;
    diag->last_len   = frame->length;
    size_t copy_len  = frame->length;
    if (copy_len >= sizeof(diag->last_payload)) {
        copy_len = sizeof(diag->last_payload) - 1;
    }
    if (copy_len > 0) {
        memcpy(diag->last_payload, frame->payload, copy_len);
    }
    diag->last_payload[copy_len] = '\0';
    copy_trimmed_frame(diag->last_rx_frame, sizeof(diag->last_rx_frame), raw);
}

static void ApplyOperatingValue(uint8_t fc, int32_t raw) {
    float value = raw / 10.0f;
    switch(fc) {
        case 0x40: g_machine.sp_t_operator=value; break;
        case 0x41: g_machine.sp_t_hot=value; break;
        case 0x42: g_machine.sp_fan=value; break;
        case 0x43: g_machine.t_max=value; break;
        case 0x44: g_machine.t_min=value; break;
    }
}
static bool ApplyHmiConfig(uint8_t fc, int32_t raw, const char payload[5]) {
    char echo[15];
    if(!HMI_CommandFormat(fc,payload,echo) || !HMI_BridgeCacheWrite(fc,4,payload)) return false;
    ApplyOperatingValue(fc,raw);
    UART1_SendString(echo); /* Same :W value readback, not a new ACK protocol. */
    return true;
}

// Các cờ lệnh nhận từ ESP32
volatile bool g_cmd_start_batch = false;
volatile bool g_cmd_stop_batch  = false;
volatile bool g_cmd_reset_error = false;

// =============================================================================
// 1. THUẬT TOÁN TÍNH TOÁN MODBUS LRC (CHUẨN THEO MAY_RA_DONG_VER0.3)
// =============================================================================
uint8_t Protocol_CalcLRC(const uint8_t *data, size_t length) {
    uint8_t sum = 0;
    for (size_t i = 0; i < length; i++) {
        sum += data[i];
    }
    return (uint8_t)(-((int8_t)sum));
}

// =============================================================================
// 2. KHỞI TẠO UART2 TRÊN LPC1768 (P0.10 TXD2, P0.11 RXD2 - 115200 8N1)
// =============================================================================
void Protocol_Init(uint32_t baudrate) {
    // 1. Cấp nguồn ngoại vi UART2 (Bit 24 PCUART2 trong thanh ghi PCONP)
    LPC_SC->PCONP |= (1 << 24);

    // 2. Chọn xung nhịp PCLK cho UART2: PCLK = CCLK / 4 (Bits [17:16] trong PCLKSEL1 = 00)
    LPC_SC->PCLKSEL1 &= ~(3U << 16);
    uint32_t pclk = SystemCoreClock / 4;

    // 3. Cấu hình chân P0.10 làm TXD2, P0.11 làm RXD2:
    // PINSEL0: bits [21:20] = 01 (P0.10 -> TXD2), bits [23:22] = 01 (P0.11 -> RXD2)
    LPC_PINCON->PINSEL0 &= ~( (3U << 20) | (3U << 22) );
    LPC_PINCON->PINSEL0 |=  ( (1U << 20) | (1U << 22) );

    // Tắt Open-Drain (Push-pull 3.3V)
    LPC_PINCON->PINMODE_OD0 &= ~( (1U << UART2_TX_PIN) | (1U << UART2_RX_PIN) );
    // Bật trở kéo Pull-up nội (Mode 00)
    LPC_PINCON->PINMODE0 &= ~( (3U << 20) | (3U << 22) );

    // 4. Thiết lập tốc độ Baud
    uint32_t dl = pclk / (16 * baudrate);
    LPC_UART2->LCR = (1 << 7); // Bật DLAB (Divisor Latch Access Bit)
    LPC_UART2->DLL = dl & 0xFF;
    LPC_UART2->DLM = (dl >> 8) & 0xFF;
    LPC_UART2->FDR = 0x10;      // DivAddVal = 0, MulVal = 1

    // 5. Cấu hình 8 Data bits, 1 Stop bit, No Parity (LCR = 0x03, DLAB = 0)
    LPC_UART2->LCR = 0x03;

    // 6. Bật FIFO, reset RX và TX FIFO
    LPC_UART2->FCR = 0x07;
    s_rx_head = s_rx_tail = 0;
    s_line_idx = 0;

    // 7. Bật ngắt nhận dữ liệu RBR (Receiver Buffer Register Interrupt)
    LPC_UART2->IER = (1 << 0);
    NVIC_SetPriority(UART2_IRQn, 2);
    NVIC_EnableIRQ(UART2_IRQn);
}

// Ngắt nhận UART2
void UART2_IRQHandler(void) {
    uint32_t iir = LPC_UART2->IIR;
    if ((iir & 0x0E) == 0x04 || (iir & 0x0E) == 0x0C) { // RDA hoặc CTI Timeout
        while (LPC_UART2->LSR & (1 << 0)) {
            uint8_t byte = (uint8_t)LPC_UART2->RBR;
            s_uart2_diag.rx_bytes++;
            uint16_t next_head = (s_rx_head + 1) % RX_BUFFER_SIZE;
            if (next_head != s_rx_tail) {
                s_rx_ring[s_rx_head] = byte;
                s_rx_head = next_head;
            }
        }
    }
}

// Hàm gửi ký tự và chuỗi qua UART2
static void UART2_SendChar(char c) {
    while (!(LPC_UART2->LSR & (1 << 5))); // Chờ THRE (Transmitter Holding Register Empty)
    LPC_UART2->THR = (uint8_t)c;
}

static void UART2_SendBuffer(const char *buf, size_t len) {
    for (size_t i = 0; i < len; i++) {
        UART2_SendChar(buf[i]);
    }
}

void UART2_SendString(const char *str) {
    if (!str) return;
    while (*str) {
        UART2_SendChar(*str++);
    }
}

// =============================================================================
// KHỞI TẠO UART1 TRÊN LPC1768 (P0.15 TXD1, P0.16 RXD1 - HMI)
// =============================================================================
void UART1_Init(uint32_t baudrate) {
    // 1. Cấp nguồn ngoại vi UART1 (Bit 4 PCUART1 trong thanh ghi PCONP)
    LPC_SC->PCONP |= (1 << 4);

    // 2. Chọn xung nhịp PCLK cho UART1: PCLK = CCLK / 4 (Bits [9:8] trong PCLKSEL0 = 00)
    LPC_SC->PCLKSEL0 &= ~(3U << 8);
    uint32_t pclk = SystemCoreClock / 4;

    // 3. Cấu hình chân P0.15 làm TXD1, P0.16 làm RXD1:
    // PINSEL0: bits [31:30] = 01 (P0.15 -> TXD1)
    LPC_PINCON->PINSEL0 &= ~(3U << 30);
    LPC_PINCON->PINSEL0 |=  (1U << 30);
    // PINSEL1: bits [1:0] = 01 (P0.16 -> RXD1)
    LPC_PINCON->PINSEL1 &= ~(3U << 0);
    LPC_PINCON->PINSEL1 |=  (1U << 0);

    // Tắt Open-Drain (Push-pull 3.3V)
    LPC_PINCON->PINMODE_OD0 &= ~( (1U << UART1_TX_PIN) | (1U << UART1_RX_PIN) );
    // Bật trở kéo Pull-up nội (Mode 00)
    LPC_PINCON->PINMODE0 &= ~(3U << 30);
    LPC_PINCON->PINMODE1 &= ~(3U << 0);

    // 4. Thiết lập tốc độ Baud
    uint32_t dl = pclk / (16 * baudrate);
    LPC_UART1->LCR = (1 << 7); // Bật DLAB (Divisor Latch Access Bit)
    LPC_UART1->DLL = dl & 0xFF;
    LPC_UART1->DLM = (dl >> 8) & 0xFF;
    LPC_UART1->FDR = 0x10;      // DivAddVal = 0, MulVal = 1

    // 5. Cấu hình 8 Data bits, 1 Stop bit, No Parity (LCR = 0x03, DLAB = 0)
    LPC_UART1->LCR = 0x03;

    // 6. Bật FIFO, reset RX và TX FIFO
    LPC_UART1->FCR = 0x07;
    LPC_UART1->MCR = 0U;        /* Disable modem auto-CTS/RTS flow control */
    LPC_UART1->TER = (1U << 7); /* Explicitly enable UART1 TX (TXEN=1) */
    s_hmi_head=s_hmi_tail=0; s_hmi_overflow=false;
    s_hmi_line_idx = 0;
    memset(&s_hmi_rx,0,sizeof(s_hmi_rx));
    LPC_UART1->IER = 5U; /* Receive data and receive-line-status errors. */
    NVIC_SetPriority(UART1_IRQn,2);
    NVIC_EnableIRQ(UART1_IRQn);
}

void UART1_IRQHandler(void) {
    uint32_t iir=LPC_UART1->IIR;
    if((iir&0x0EU)==0x04U || (iir&0x0EU)==0x0CU || (iir&0x0EU)==0x06U) {
        for(;;) {
            uint32_t lsr=LPC_UART1->LSR;
            if(!(lsr&1U)) break;
            uint8_t byte=(uint8_t)LPC_UART1->RBR;
            if(lsr&0x0EU) continue;
            s_uart1_diag.rx_bytes++;
            uint16_t next=(uint16_t)((s_hmi_head+1U)%RX_BUFFER_SIZE);
            if(next==s_hmi_tail) s_hmi_overflow=true;
            else {s_hmi_ring[s_hmi_head]=byte;s_hmi_head=next;}
        }
    }
}

void UART1_SendString(const char *str) {
    if (!str) return;
    if (str[0] == ':') {
        diag_record_tx(&s_uart1_diag, str);
    }
    while (*str) {
        while (!(LPC_UART1->LSR & (1 << 5))); // Chờ THRE
        LPC_UART1->THR = (uint8_t)(*str++);
    }
}

// =============================================================================
// 3. ĐÓNG GÓI VÀ TRUYỀN BẢN TIN SANG ESP32 (UART2) VÀ HMI (UART1)
// =============================================================================
static bool send_write_on_port(uint8_t uart_port, uint8_t functionCode, const char *asciiData, uint8_t dataLen) {
    if (dataLen > 128 || asciiData == NULL) return false;

    // Chuẩn bị dữ liệu tính LRC: {'W', FC, LEN, DATA...}
    uint8_t frameBytes[132];
    frameBytes[0] = 'W';
    frameBytes[1] = functionCode;
    frameBytes[2] = dataLen;
    for (int i = 0; i < dataLen; i++) {
        frameBytes[3 + i] = (uint8_t)asciiData[i];
    }

    uint8_t lrc = Protocol_CalcLRC(frameBytes, 3 + dataLen);

    char packet[256];
    int pktLen = snprintf(packet, sizeof(packet), ":W%02X%02X%.*s%02X\r\n",
                          functionCode, dataLen, (int)dataLen, asciiData, lrc);

    if (pktLen <= 0 || pktLen >= (int)sizeof(packet)) return false;

    if (uart_port == 1U) {
        UART1_SendString(packet);
        return true;
    }

    UART2_SendBuffer(packet, (size_t)pktLen); // Gửi sang ESP32 (UART2 - P0.10)
    diag_record_tx(&s_uart2_diag, packet);
    /* UART1 display snapshots are emitted only by HMI_BridgeProcess. */
    return true;
}

static bool send_read_on_port(uint8_t uart_port, uint8_t functionCode) {
    uint8_t frameBytes[2] = {'R', functionCode};
    uint8_t lrc = Protocol_CalcLRC(frameBytes, 2);

    char packet[32];
    int pktLen = snprintf(packet, sizeof(packet), ":R%02X%02X\r\n", functionCode, lrc);
    if (pktLen <= 0 || pktLen >= (int)sizeof(packet)) return false;

    if (uart_port == 1U) {
        UART1_SendString(packet);
        return true;
    }

    UART2_SendBuffer(packet, (size_t)pktLen);
    diag_record_tx(&s_uart2_diag, packet);
    return true;
}

bool Protocol_SendWrite(uint8_t functionCode, const char *asciiData, uint8_t dataLen) {
    return send_write_on_port(2U, functionCode, asciiData, dataLen);
}

bool Protocol_SendRead(uint8_t functionCode) {
    return send_read_on_port(2U, functionCode);
}

bool Protocol_SendUart1Write(uint8_t functionCode, const char *asciiData, uint8_t dataLen) {
    return send_write_on_port(1U, functionCode, asciiData, dataLen);
}

bool Protocol_SendUart1Read(uint8_t functionCode) {
    return send_read_on_port(1U, functionCode);
}

const Protocol_UartPortDiag_t *Protocol_GetUart1Diag(void) {
    return &s_uart1_diag;
}

const Protocol_UartPortDiag_t *Protocol_GetUart2Diag(void) {
    return &s_uart2_diag;
}

void Protocol_ResetDiag(void) {
    memset(&s_uart1_diag, 0, sizeof(s_uart1_diag));
    memset(&s_uart2_diag, 0, sizeof(s_uart2_diag));
}

void Protocol_SetRxCallback(Protocol_RxEventCallback_t cb) {
    s_rx_cb = cb;
}

static int scale_temp_tenths(float val) {
    return (int)(val >= 0.0f ? (val * 10.0f + 0.5f) : (val * 10.0f - 0.5f));
}

static void send_temp_fc(uint8_t fc, float val) {
    char payload[12];
    int int_t = scale_temp_tenths(val);
    int len = snprintf(payload, sizeof(payload), "%d", int_t);
    if (len > 0) {
        Protocol_SendWrite(fc, payload, (uint8_t)len);
    }
}

// Bắn nhiệt độ 5 kênh chuẩn hóa sang ESP32 (FC 0x11 đến 0x15):
// FC 0x11: Nhiệt độ bo mạch (DS18B20)
// FC 0x12: Nhiệt độ bể nước chính (PT1000 Kênh 0)
// FC 0x13: Nhiệt độ bể đối chiếu (PT1000 Kênh 1)
// FC 0x14: Nhiệt độ Zone A (PT1000 Kênh 2)
// FC 0x15: Nhiệt độ Zone B (PT1000 Kênh 3)
static void SendTemperature(uint8_t fc, float value, bool valid, bool omit_invalid) {
    valid = valid && isfinite(value) && value > -214748352.0f && value < 214748352.0f;
    if (!valid && omit_invalid) return;
    char payload[12];
    int32_t raw = valid ? (int32_t)(value * 10.0f) : 0;
    int len = snprintf(payload,sizeof(payload),"%ld",(long)raw);
    Protocol_SendWrite(fc,payload,(uint8_t)len);
}

void Protocol_SendTemps(float temp_pt100, float temp_ds18b20) {
    SendTemperature(0x11,temp_ds18b20,g_machine.ds18b20_ok,false);
    float water = g_machine.pt100_sensors[0].ok ? g_machine.pt100_sensors[0].temp_c : temp_pt100;
    SendTemperature(0x12,water,g_machine.pt100_ok,false);
    SendTemperature(0x13,g_machine.pt100_sensors[1].temp_c,g_machine.pt100_sensors[1].ok,false);
    /* Section 7: omit absent zones so ESP/HMI do not treat zero as a real probe. */
    SendTemperature(0x14,g_machine.pt100_sensors[2].temp_c,g_machine.pt100_sensors[2].ok,true);
    SendTemperature(0x15,g_machine.pt100_sensors[3].temp_c,g_machine.pt100_sensors[3].ok,true);
}

// Bắn mức nước bể rã đông (FC 0x1E: "00", "01", "02", "03")
void Protocol_SendWaterLevel(uint8_t level) {
    char payload[4];
    uint8_t lvl = level & 0x03U;
    int len = snprintf(payload, sizeof(payload), "%02u", (unsigned int)lvl);
    Protocol_SendWrite(0x1E, payload, (uint8_t)len);
}

// Bắn mặt nạ hợp lệ cảm biến (FC 0x33: Bit 0 = bo mạch, Bit 1 = bể nước)
void Protocol_SendSensorMask(bool board_ok, bool water_ok) {
    unsigned mask = (board_ok ? 1U : 0U) | (water_ok ? 2U : 0U);
    char payload[2] = {(char)('0' + mask), '\0'};
    Protocol_SendWrite(0x33U, payload, 1U);
}

// Bắn trạng thái FSM (FC 0x31)
void Protocol_SendFsmState(FSM_State_t state) {
    char payload[8];
    snprintf(payload, sizeof(payload), "%04X", (uint16_t)state);
    Protocol_SendWrite(0x31, payload, 4);
}

// Bắn mã lỗi bo mạch (FC 0x32)
void Protocol_SendErrorCode(uint16_t errorCode) {
    char payload[8];
    snprintf(payload, sizeof(payload), "%04X", errorCode);
    Protocol_SendWrite(0x32, payload, 4);
}

// Bắn mốc thời gian mẻ (FC 0x17 - 14 ký tự YYYYMMDDHHMMSS)
void Protocol_SendBatchTimestamp(const char *timestamp14) {
    if (timestamp14 && strlen(timestamp14) >= 14) {
        Protocol_SendWrite(0x17, timestamp14, 14);
    }
}

// =============================================================================
// 4. BỘ BÓC TÁCH KHUNG TRUYỀN TỪ ESP32
// =============================================================================
static void HandleWriteFromEsp(uint8_t fc, uint8_t dataLen, const char *payload, uint8_t receivedLrc) {
    // 1. Kiểm tra LRC gói :W từ ESP
    uint8_t frameBytes[140];
    frameBytes[0] = 'W';
    frameBytes[1] = fc;
    frameBytes[2] = dataLen;
    for (int i = 0; i < dataLen; i++) {
        frameBytes[3 + i] = (uint8_t)payload[i];
    }

    if (Protocol_CalcLRC(frameBytes, 3 + dataLen) != receivedLrc) {
        return; // Sai LRC -> bỏ qua
    }

    /* Cache only validated ESP data. FC45..4C remain display-only.
       Operating FC40..44 are stored; existing actuator algorithms are unchanged.
       FC20 with two status digits
       belongs to networking, never to the machine start/stop interface. */
    bool display_frame = (fc >= 0x01 && fc <= 0x10) ||
                         (fc >= 0x1A && fc <= 0x1D) || fc == 0x30 ||
                         (fc >= 0x40 && fc <= 0x4F) ||
                         (fc == 0x20 && dataLen == 2);
    if (display_frame && !HMI_BridgeCacheWrite(fc, dataLen, payload)) return;
    if (fc == 0x20) return; /* LEN=2 cached above; all other FC20 forms ignored. */

    // 2. Phân loại theo Function Code
    switch (fc) {
        // --- Cập nhật trạng thái FSM từ xa (FC 0x31) ---
        case 0x31:
        {
            unsigned int st = 0;
            if (dataLen == 4 && strspn(payload,"0123456789abcdefABCDEF") == 4 && sscanf(payload, "%4x", &st) == 1) {
                if (st == STATE_RUNNING) {
                    g_cmd_start_batch = true;
                } else if (st == STATE_STANDBY) {
                    g_cmd_stop_batch = true;
                }
            }
            break;
        }

        // --- Reset lỗi bo mạch (FC 0x32) ---
        case 0x32:
        {
            unsigned int err = 0;
            if (dataLen == 4 && strspn(payload,"0123456789abcdefABCDEF") == 4 && sscanf(payload, "%4x", &err) == 1 && err == 0) {
                g_cmd_reset_error = true;
            }
            break;
        }

        // --- Tham số nhiệt độ cài đặt rã đông (FC 0x40: sp_t_operator) ---
        case 0x40:
        case 0x41:
        case 0x42:
        case 0x43:
        case 0x44:
        {
            int val = 0;
            if (sscanf(payload, "%d", &val) == 1) {
                ApplyOperatingValue(fc,val);
            }
            break;
        }

        // --- Tham số PID (FC 0x4D, 0x4E, 0x4F) ---
        case 0x4D:
        {
            int val = 0;
            if (sscanf(payload, "%d", &val) == 1) g_machine.pid_kp = val / 10.0f;
            break;
        }
        case 0x4E:
        {
            int val = 0;
            if (sscanf(payload, "%d", &val) == 1) g_machine.pid_ti = val / 10.0f;
            break;
        }
        case 0x4F:
        {
            int val = 0;
            if (sscanf(payload, "%d", &val) == 1) g_machine.pid_td = val / 10.0f;
            break;
        }
    }
}

static void HandleReadFromEsp(uint8_t fc, uint8_t receivedLrc) {
    uint8_t checkBytes[2] = {'R', fc};
    if (Protocol_CalcLRC(checkBytes, 2) != receivedLrc) {
        return;
    }

    switch (fc) {
        case 0x11: // Đọc nhiệt độ bo mạch DS18B20
            send_temp_fc(0x11U, g_machine.ds18b20_ok ? g_machine.temp_ds18b20 : 0.0f);
            break;
        case 0x12: // Đọc nhiệt độ bể nước chính PT1000 (Kênh 0)
            send_temp_fc(0x12U, g_machine.pt100_sensors[0].ok ? g_machine.pt100_sensors[0].temp_c : g_machine.temp_pt100);
            break;
        case 0x13: // Đọc nhiệt độ bể đối chiếu PT1000 (Kênh 1)
            send_temp_fc(0x13U, g_machine.pt100_sensors[1].ok ? g_machine.pt100_sensors[1].temp_c : 0.0f);
            break;
        case 0x14: // Đọc nhiệt độ Zone A (PT1000 Kênh 2)
            if (g_machine.pt100_sensors[2].ok) {
                send_temp_fc(0x14U, g_machine.pt100_sensors[2].temp_c);
            }
            break;
        case 0x15: // Đọc nhiệt độ Zone B (PT1000 Kênh 3)
            if (g_machine.pt100_sensors[3].ok) {
                send_temp_fc(0x15U, g_machine.pt100_sensors[3].temp_c);
            }
            break;
        case 0x1E: // Đọc mức nước bể rã đông (00, 01, 02, 03)
            Protocol_SendWaterLevel(g_machine.water_level);
            break;
        case 0x31: // Đọc FSM State
            Protocol_SendFsmState(g_machine.fsm_state);
            break;
        case 0x32: // Đọc Error Code
            Protocol_SendErrorCode(g_machine.error_code);
            break;
        case 0x33: // Đọc Sensor Validity Mask
            Protocol_SendSensorMask(g_machine.ds18b20_ok, g_machine.pt100_ok);
            break;
    }
}

static void ParsePortLine(uint8_t uart_port, const char *raw) {
    if (!raw || raw[0] != ':') return;

    Protocol_UartPortDiag_t *diag = (uart_port == 1U) ? &s_uart1_diag : &s_uart2_diag;
    ProtocolFrame frame;
    ProtocolFrameResult result = Protocol_DecodeFrame(raw, &frame);
    if (result != PROTOCOL_FRAME_OK) {
        diag->rx_frames_err++;
        if (s_rx_cb) {
            s_rx_cb(uart_port, 0, 0, 0, raw, false);
        }
        return;
    }

    diag_record_rx_ok(diag, &frame, raw);
    if (s_rx_cb) {
        s_rx_cb(uart_port, frame.command, frame.function, frame.length, frame.payload, true);
    }

    if (uart_port != 2U) {
        return;
    }

    /* HMI_BridgeCacheWrite below caches validated display fields. The UART1
       bridge replays them in bounded :W frames; ESP :R requests are not HMI data. */
    if (frame.command == 'W') {
        /* Existing handler retains its own LRC guard for direct reuse. */
        uint8_t sum = (uint8_t)('W' + frame.function + frame.length);
        for (uint8_t i = 0; i < frame.length; ++i) sum = (uint8_t)(sum + (uint8_t)frame.payload[i]);
        HandleWriteFromEsp(frame.function, frame.length, frame.payload, (uint8_t)(0U - sum));
    } else {
        HandleReadFromEsp(frame.function, (uint8_t)(0U - ('R' + frame.function)));
    }
}

static void feed_diag_line(uint8_t uart_port, char c, char *buf, size_t buf_sz, size_t *idx) {
    if (c == '\n') {
        while (*idx > 0 && (buf[*idx - 1] == '\r' || buf[*idx - 1] == ' ')) {
            (*idx)--;
        }
        buf[*idx] = '\0';
        if (*idx > 0) {
            ParsePortLine(uart_port, buf);
        }
        *idx = 0;
    } else if (c != '\r') {
        if (*idx == 0 && c != ':') {
            return; // Bỏ qua byte nhiễu trước ký tự mở khung ':'
        }
        if (*idx < buf_sz - 1) {
            buf[(*idx)++] = c;
        } else {
            *idx = 0; // Chống tràn
        }
    }
}

// Xử lý các byte trong RingBuffer (được gọi liên tục trong vòng lặp chính)
void Protocol_ProcessRx(void) {
    if(s_hmi_overflow) {
        NVIC_DisableIRQ(UART1_IRQn);
        s_hmi_tail=s_hmi_head; s_hmi_overflow=false;
        s_hmi_line_idx = 0;
        memset(&s_hmi_rx,0,sizeof(s_hmi_rx));
        NVIC_EnableIRQ(UART1_IRQn);
    }
    for(unsigned count=0; count<64U && s_hmi_head!=s_hmi_tail && !s_hmi_overflow; ++count) {
        uint8_t byte=s_hmi_ring[s_hmi_tail];
        s_hmi_tail=(uint16_t)((s_hmi_tail+1U)%RX_BUFFER_SIZE);
        HMI_CommandFeed(&s_hmi_rx,byte,ApplyHmiConfig);
        feed_diag_line(1U, (char)byte, s_hmi_line_buf, sizeof(s_hmi_line_buf), &s_hmi_line_idx);
    }
    while (s_rx_head != s_rx_tail) {
        char c = (char)s_rx_ring[s_rx_tail];
        s_rx_tail = (s_rx_tail + 1) % RX_BUFFER_SIZE;
        feed_diag_line(2U, c, s_line_buf, sizeof(s_line_buf), &s_line_idx);
    }
}
