#include "max31865.h"
#include <stddef.h>
#include <math.h>

// Biến bù trừ offset nhiệt độ trực tiếp (°C): T_final = T_raw + g_max31865_temp_offset_c
volatile float g_max31865_temp_offset_c = MAX31865_TEMP_OFFSET_C;

void MAX31865_SetTempOffset(float offset_c) {
    g_max31865_temp_offset_c = offset_c;
}

float MAX31865_GetTempOffset(void) {
    return g_max31865_temp_offset_c;
}

// =============================================================================
// 1. HÀM TRỄ VI-GIÂY NỘI BỘ DỰA TRÊN BỘ ĐẾM CHU KỲ DWT
// =============================================================================
static inline void max_delay_us(uint32_t us) {
    if (DWT->CTRL & DWT_CTRL_CYCCNTENA_Msk) {
        uint32_t start = DWT->CYCCNT;
        uint32_t ticks = us * (SystemCoreClock / 1000000U);
        while ((DWT->CYCCNT - start) < ticks);
    } else {
        volatile uint32_t count = us * 33U;
        while (count--) {
            __NOP();
        }
    }
}

// =============================================================================
// 2. CHỌN KÊNH TRÊN 2 CON TMUX1108PWR BẰNG 3 CHÂN A (P1.25), B (P1.26), C (P1.28)
// =============================================================================
// Bảng chân lý chọn cảm biến:
// - Kênh 0: C=0, B=0, A=0 -> Đóng S1 sang D trên cả 2 con TMUX
// - Kênh 1: C=0, B=0, A=1 -> Đóng S2 sang D trên cả 2 con TMUX
// - Kênh 2: C=0, B=1, A=0 -> Đóng S3 sang D trên cả 2 con TMUX
// - Kênh 3: C=0, B=1, A=1 -> Đóng S4 sang D trên cả 2 con TMUX
void MAX31865_SelectChannel(uint8_t channel) {
    // 1. Xóa cả 3 chân A (P1.25), B (P1.26), C (P1.28) về 0
    LPC_GPIO1->FIOCLR = MAX_ADDR_PINS_MASK;

    // 2. Xuất mã nhị phân 3-bit của kênh cần chọn lên các chân A, B, C
    uint32_t set_mask = 0;
    if (channel & 0x01U) set_mask |= (1U << MAX_ADDR_A_PIN); // Bit 0 -> Chân A (P1.25)
    if (channel & 0x02U) set_mask |= (1U << MAX_ADDR_B_PIN); // Bit 1 -> Chân B (P1.26)
    if (channel & 0x04U) set_mask |= (1U << MAX_ADDR_C_PIN); // Bit 2 -> Chân C (P1.28)

    if (set_mask != 0) {
        LPC_GPIO1->FIOSET = set_mask;
    }

    // 3. Trễ 5 us để công tắc analog TMUX1108 và đường tín hiệu RTD ổn định
    max_delay_us(5);
}

// =============================================================================
// 3. TRUYỀN NHẬN 1 BYTE SPI PHẦN CỨNG (SSP0) VỚI IC MAX31865
// =============================================================================
static uint8_t MAX31865_TransferByte(uint8_t data_out) {
    // 1. Chờ cho đến khi Transmit FIFO còn chỗ trống (TNF = bit 1 của SR)
    while (!(LPC_SSP0->SR & (1U << 1)));
    LPC_SSP0->DR = data_out;

    // 2. Chờ cho đến khi Receive FIFO nhận đủ 8-bit từ MISO (RNE = bit 2 của SR)
    while (!(LPC_SSP0->SR & (1U << 2)));
    return (uint8_t)(LPC_SSP0->DR & 0xFFU);
}

// =============================================================================
// 4. ĐỌC / GHI THANH GHI CỦA IC MAX31865 DUY NHẤT
// =============================================================================
uint8_t MAX31865_ReadReg(uint8_t reg) {
    // 1. Kéo CS (P1.19) xuống thấp (0) để bắt đầu phiên giao tiếp SPI
    LPC_GPIO1->FIOCLR = (1U << MAX_CS_PIN);
    max_delay_us(1);

    // 2. Gửi địa chỉ thanh ghi cần đọc (Bit 7 = 0) và nhận về 1 byte dữ liệu
    MAX31865_TransferByte(reg & 0x7FU);
    uint8_t val = MAX31865_TransferByte(0xFFU);

    // 3. Đảm bảo phần cứng SSP0 phát xong bit cuối cùng trước khi nhả CS
    while (LPC_SSP0->SR & (1U << 4)); // Chờ BSY = 0 (Bus Not Busy)
    max_delay_us(1);
    LPC_GPIO1->FIOSET = (1U << MAX_CS_PIN);
    max_delay_us(1);

    return val;
}

void MAX31865_WriteReg(uint8_t reg, uint8_t val) {
    // 1. Kéo CS (P1.19) xuống thấp (0) để bắt đầu phiên ghi
    LPC_GPIO1->FIOCLR = (1U << MAX_CS_PIN);
    max_delay_us(1);

    // 2. Gửi địa chỉ thanh ghi cần ghi (Bit 7 = 1 -> OR với 0x80) kèm giá trị
    MAX31865_TransferByte(reg | 0x80U);
    MAX31865_TransferByte(val);

    // 3. Đảm bảo phần cứng SSP0 phát xong bit cuối cùng trước khi nhả CS
    while (LPC_SSP0->SR & (1U << 4)); // Chờ BSY = 0 (Bus Not Busy)
    max_delay_us(1);
    LPC_GPIO1->FIOSET = (1U << MAX_CS_PIN);
    max_delay_us(1);
}

// =============================================================================
// 5. KHỞI TẠO NGOẠI VI (PHẦN CỨNG SSP0 CHO MAX31865 + ABC CHO TMUX1108)
// =============================================================================
void MAX31865_Init(void) {
    // -------------------------------------------------------------------------
    // CẤU HÌNH NGOẠI VI PHẦN CỨNG SSP0 CHO MAX31865 (P1.20 SCK, P1.23 MISO, P1.24 MOSI)
    // -------------------------------------------------------------------------
    // 1. Bật nguồn khối ngoại vi PCSSP0 (Bit 21 của PCONP)
    LPC_SC->PCONP |= (1U << 21);

    // 2. Thiết lập xung PCLK cho SSP0: PCLK = CCLK / 4 = 96MHz / 4 = 24MHz (Mặc định)
    LPC_SC->PCLKSEL1 &= ~(3U << 10);

    // 3. Cấu hình chân trong PINSEL3:
    // P1.18 (DRDY): Function 00 (GPIO Input, Pull-Up nội, Active-LOW)
    // P1.19 (CS): Function 00 (GPIO)
    // P1.20 (SCK0): Function 11 (SCK0 phần cứng)
    // P1.23 (MISO0): Function 11 (MISO0 phần cứng)
    // P1.24 (MOSI0): Function 11 (MOSI0 phần cứng)
    // P1.25, P1.26, P1.28 (A, B, C): Function 00 (GPIO)
    LPC_PINCON->PINSEL3 &= ~((3U << 4)  | (3U << 6)  | (3U << 8)  | (3U << 14) |
                             (3U << 16) | (3U << 18) | (3U << 20) | (3U << 24));
    LPC_PINCON->PINSEL3 |=  ((3U << 8)  | (3U << 14) | (3U << 16));

    // Cấu hình trở kéo cho DRDY (P1.18): Pull-Up nội (Mode 00) để nếu hở dây không báo sẵn sàng giả
    LPC_PINCON->PINMODE3 &= ~(3U << 4);
    // Cấu hình trở kéo cho MISO (P1.23) và 3 chân địa chỉ TMUX1108 (P1.25, P1.26, P1.28): Pull-Down (0V)
    LPC_PINCON->PINMODE3 |= (3U << 14) | (3U << 18) | (3U << 20) | (3U << 24);

    // Push-pull 3.3V cho các chân Output & Input chuẩn cho DRDY
    LPC_PINCON->PINMODE_OD1 &= ~((1U << MAX_DRDY_PIN) | (1U << MAX_CS_PIN) |
                                 (1U << MAX_CLK_PIN) | (1U << MAX_DI_PIN) | MAX_ADDR_PINS_MASK);

    // Chốt trạng thái ban đầu trước khi bật Output: CS = 1 (Active-LOW nghỉ), ABC = 0 (0V)
    LPC_GPIO1->FIOCLR = MAX_ADDR_PINS_MASK;
    LPC_GPIO1->FIOSET = (1U << MAX_CS_PIN);
    // Cấu hình hướng GPIO: DRDY (P1.18) là Input; CS và các chân địa chỉ TMUX1108 là Output
    LPC_GPIO1->FIODIR &= ~(1U << MAX_DRDY_PIN);
    LPC_GPIO1->FIODIR |= (1U << MAX_CS_PIN) | MAX_ADDR_PINS_MASK;
    LPC_GPIO1->FIOSET = (1U << MAX_CS_PIN);             // CS = 1 (Nghỉ)
#if (MAX31865_ACTIVE_CHANNELS == 1)
    MAX31865_SelectChannel(MAX31865_SINGLE_CH_INDEX);   // Khóa cứng vào kênh đo đơn định nghĩa trong max31865.h
#else
    LPC_GPIO1->FIOCLR = MAX_ADDR_PINS_MASK;             // Kênh 0 ban đầu
#endif

    // 4. Cấu hình thanh ghi điều khiển SSP0:
    LPC_SSP0->CR1  = 0x00U;                             // Tạm tắt SSP0 để nạp thông số
    LPC_SSP0->IMSC = 0x00U;                             // Vô hiệu hóa ngắt SSP0 (Dùng Polling cờ SR)
    LPC_SSP0->CPSR = MAX31865_HW_SPI_CPSR;              // Tốc độ: PCLK (24MHz) / CPSR = 1.0 MHz
    // CR0: DSS = 8-bit (0x7), FRF = Motorola SPI (0x0), CPOL = 1 (Bit 6), CPHA = 1 (Bit 7) -> SPI Mode 3
    LPC_SSP0->CR0  = (1U << 7) | (1U << 6) | 0x07U;

    // 5. Kích hoạt ngoại vi SSP0 ở chế độ Master
    LPC_SSP0->CR1  = (1U << 1);                         // SSE = 1 (Enable), MS = 0 (Master)

    // Xóa sạch Receive FIFO tồn dư nếu có
    while (LPC_SSP0->SR & (1U << 2)) {
        volatile uint32_t dummy = LPC_SSP0->DR;
        (void)dummy;
    }
    max_delay_us(50);

    // 6. Cấu hình ban đầu cho MAX31865: Bật VBIAS, lọc nhiễu 50Hz, xóa cờ Fault
    MAX31865_WriteReg(0x00, MAX31865_CFG_IDLE | 0x02U);
    max_delay_us(100);

    // Đặt thanh ghi ngưỡng High/Low Fault Threshold về mặc định (0xFFFF / 0x0000)
    MAX31865_WriteReg(0x03, 0xFFU);
    MAX31865_WriteReg(0x04, 0xFFU);
    MAX31865_WriteReg(0x05, 0x00U);
    MAX31865_WriteReg(0x06, 0x00U);
}

bool MAX31865_IsDataReady(void) {
    // Chân DRDY (P1.18) tích cực mức THẤP (Active-LOW): 0 = ADC chuyển đổi xong
    return (LPC_GPIO1->FIOPIN & (1U << MAX_DRDY_PIN)) == 0U;
}

bool MAX31865_WaitDataReady(uint32_t timeout_ms, uint32_t *elapsed_ms_out) {
    uint32_t limit_ms = (timeout_ms > 0U) ? timeout_ms : MAX31865_DRDY_TIMEOUT_MS;
    // Chờ ngắn để đảm bảo MAX31865 đã nhả DRDY lên HIGH sau lệnh 1-Shot
    max_delay_us(20);

    uint32_t start_ms = ms_ticks;
    uint32_t last_verify_ms = start_ms;

    while ((ms_ticks - start_ms) < limit_ms) {
        if (MAX31865_IsDataReady()) {
            uint32_t now_ms = ms_ticks;
            if (now_ms != last_verify_ms) {
                last_verify_ms = now_ms;
                // Xác nhận Bit 5 (1-Shot) thực sự đã tự xóa về 0 (chống báo giả nếu P1.18 chập GND)
                if ((MAX31865_ReadReg(0x00U) & 0x20U) == 0U) {
                    if (elapsed_ms_out) {
                        *elapsed_ms_out = now_ms - start_ms;
                    }
                    return true;
                }
            }
        }
        __NOP();
    }

    if (elapsed_ms_out) {
        *elapsed_ms_out = ms_ticks - start_ms;
    }
    return false;
}

// =============================================================================
// 6. TÍNH TOÁN NHIỆT ĐỘ PT1000 THEO CHUẨN IEC 60751 (CALLENDAR-VAN DUSEN)
// =============================================================================
// R(T) = R0 * (1 + A*T + B*T^2) với T >= 0°C
// A = 3.9083e-3, B = -5.775e-7, R0 = 1000.0 Ohm
// Giải nghiệm phương trình bậc 2 để tìm T:
// T = (-A + sqrt(A^2 - 4*B*(1 - R_net/R0))) / (2*B)
static inline float MAX31865_CalcTemperature(float r_rtd) {
    float r_net = r_rtd - MAX31865_WIRE_OFFSET_OHM;
    if (r_net < 100.0f) {
        r_net = 100.0f;
    }
    const float A = 3.9083e-3f;
    const float B = -5.775e-7f;
    float temp_c = 0.0f;

    if (r_net >= MAX31865_R0) {
        float delta = (A * A) - 4.0f * B * (1.0f - (r_net / MAX31865_R0));
        if (delta >= 0.0f) {
            temp_c = (-A + sqrtf(delta)) / (2.0f * B);
        } else {
            temp_c = (r_net - MAX31865_R0) / MAX31865_ALPHA;
        }
    } else {
        // Dải < 0°C dùng công thức xấp xỉ tuyến tính chuẩn
        temp_c = (r_net - MAX31865_R0) / MAX31865_ALPHA;
    }

    // Cộng trực tiếp offset nhiệt độ (°C)
    return temp_c + g_max31865_temp_offset_c;
}

// =============================================================================
// 7. MÁY TRẠNG THÁI NON-BLOCKING: MỖI KÊNH GIỮ ĐO ĐÚNG 250MS (CHU KỲ 4 KÊNH = 1.0S)
// =============================================================================
// Mỗi kênh: Chọn kênh TMUX -> Kích hoạt 1-Shot -> Chờ chân DRDY (P1.18) xuống LOW
// (timeout dự phòng 85ms) -> Đọc kết quả -> Giữ kênh cho đủ 250ms -> Chuyển kênh tiếp!
// 4 kênh x 250ms = 1000ms (1.0 giây). Quá trình hoàn toàn non-blocking, không chiếm CPU!
void MAX31865_Process(uint32_t current_time) {
    typedef enum {
        MUX_STATE_SELECT_AND_START, // Bước 1: Chọn kênh TMUX1108, xóa Fault và kích hoạt 1-Shot
        MUX_STATE_WAIT_CONVERSION,   // Bước 2: Chờ chân DRDY (P1.18 = LOW) báo ADC xong (timeout 85ms)
        MUX_STATE_HOLD_DWELL        // Bước 3: Giữ kênh cho đủ 250ms trước khi chuyển sang kênh mới
    } MuxState_t;

    static MuxState_t s_state         = MUX_STATE_SELECT_AND_START;
#if (MAX31865_ACTIVE_CHANNELS == 1)
    static uint8_t    s_current_ch    = MAX31865_SINGLE_CH_INDEX;
#else
    static uint8_t    s_current_ch    = 0;
#endif
    static uint32_t   s_ch_start_time = 0;
    static uint32_t   s_last_verify   = 0;

    switch (s_state) {
        // ---------------------------------------------------------------------
        // BƯỚC 1: CHỌN KÊNH TRÊN TMUX1108 & BẬT ĐO 1-SHOT CHO PT1000
        // ---------------------------------------------------------------------
        case MUX_STATE_SELECT_AND_START:
            // 1. Chuyển mạch analog sang kênh cần đo (s_current_ch = 0..3)
            MAX31865_SelectChannel(s_current_ch);
            max_delay_us(1000); // 1ms trễ cho công tắc TMUX1108 và tụ lọc nạp xả ổn định

            // 2. Xóa sạch cờ Fault tồn dư của kênh trước đó trước khi bắt đầu chuyển đổi
            MAX31865_WriteReg(0x00, MAX31865_CFG_IDLE | 0x02U);
            max_delay_us(10);

            // 3. Phát lệnh 1-Shot đo lọc 50Hz cho MAX31865 (Bit 5 = 1)
            MAX31865_WriteReg(0x00, MAX31865_CFG_1SHOT);
            max_delay_us(20); // Chờ DRDY (P1.18) nhả lên HIGH ổn định trước khi theo dõi

            s_ch_start_time = current_time;
            s_last_verify   = current_time;
            s_state         = MUX_STATE_WAIT_CONVERSION;
            break;

        // ---------------------------------------------------------------------
        // BƯỚC 2: CHỜ CHÂN DRDY (P1.18) XUỐNG LOW (HOẶC TIMEOUT DỰ PHÒNG 85MS)
        // ---------------------------------------------------------------------
        case MUX_STATE_WAIT_CONVERSION: {
            uint32_t elapsed = current_time - s_ch_start_time;
            bool conv_done = false;

            if (MAX31865_IsDataReady()) {
                // DRDY (P1.18) đã kéo LOW: xác nhận Bit 5 (1-Shot) về 0 (tối đa 1 lần/ms chống chập GND)
                if (current_time != s_last_verify) {
                    s_last_verify = current_time;
                    if ((MAX31865_ReadReg(0x00) & 0x20U) == 0U) {
                        conv_done = true;
                    }
                }
            }
            if (!conv_done && elapsed >= MAX31865_DRDY_TIMEOUT_MS) {
                // Timeout dự phòng nếu chân DRDY hở mạch hoặc MAX31865 mất phản hồi
                conv_done = true;
            }

            if (conv_done) {
                // 1. Đọc thanh ghi Fault (Reg 0x07)
                    uint8_t fault = MAX31865_ReadReg(0x07);
                    g_machine.pt100_sensors[s_current_ch].fault_status = fault;

                    // 2. Đọc thanh ghi RTD MSB (0x01) và LSB (0x02)
                    uint8_t msb = MAX31865_ReadReg(0x01);
                    uint8_t lsb = MAX31865_ReadReg(0x02);
                    uint16_t raw16 = (uint16_t)(((uint16_t)msb << 8) | lsb);
                    uint16_t adc_code = raw16 >> 1;

                    // Bộ đếm lỗi chống nhấp nháy màn hình (Debounce 2 chu kỳ)
                    static uint8_t s_fail_cnt[MAX31865_SENSOR_COUNT] = {0, 0, 0, 0};

                    // 3. Kiểm tra lỗi phần cứng (Bit D0 LSB hoặc thanh ghi Fault khác 0)
                    if ((raw16 & 0x01U) || (fault != 0U) || (raw16 == 0xFFFFU) || (raw16 == 0x0000U)) {
                        MAX31865_WriteReg(0x00, MAX31865_CFG_CLEAR_FAULT);
                        if (++s_fail_cnt[s_current_ch] >= 2) {
                            g_machine.pt100_sensors[s_current_ch].ok     = false;
                            g_machine.pt100_sensors[s_current_ch].r_ohm  = 0.0f;
                        }
                    } else {
                        s_fail_cnt[s_current_ch] = 0;
                        g_machine.pt100_sensors[s_current_ch].raw_adc = adc_code;

                        // 4. Tính điện trở PT1000: R_rtd = (ADC_Code * R_ref) / 32768
                        float r_rtd = ((float)adc_code * MAX31865_RREF) / 32768.0f;
                        g_machine.pt100_sensors[s_current_ch].r_ohm = r_rtd;

                        // 5. Tính nhiệt độ PT1000 chuẩn IEC 60751 (Callendar-Van Dusen)
                        float temp = MAX31865_CalcTemperature(r_rtd);

                        // 6. Kiểm tra dải nhiệt độ hợp lý (-40°C đến +150°C)
                        if (temp > -40.0f && temp < 150.0f) {
                            g_machine.pt100_sensors[s_current_ch].temp_c = temp;
                            g_machine.pt100_sensors[s_current_ch].ok     = true;
                        } else {
                            if (++s_fail_cnt[s_current_ch] >= 2) {
                                g_machine.pt100_sensors[s_current_ch].ok     = false;
                                g_machine.pt100_sensors[s_current_ch].r_ohm  = 0.0f;
                            }
                        }
                    }

                    // 7. Cập nhật biến nhiệt độ & điện trở tổng thể g_machine cho PID, Telemetry và HMI:
#if (MAX31865_ACTIVE_CHANNELS == 1)
                    if (g_machine.pt100_sensors[MAX31865_SINGLE_CH_INDEX].ok) {
                        g_machine.temp_pt100   = g_machine.pt100_sensors[MAX31865_SINGLE_CH_INDEX].temp_c;
                        g_machine.rtd_res_ohm  = g_machine.pt100_sensors[MAX31865_SINGLE_CH_INDEX].r_ohm;
                        g_machine.pt100_raw    = g_machine.pt100_sensors[MAX31865_SINGLE_CH_INDEX].raw_adc;
                        g_machine.pt100_fault  = g_machine.pt100_sensors[MAX31865_SINGLE_CH_INDEX].fault_status;
                        g_machine.pt100_ok     = true;
                    } else {
                        g_machine.temp_pt100   = 0.0f;
                        g_machine.rtd_res_ohm  = 0.0f;
                        g_machine.pt100_raw    = adc_code;
                        g_machine.pt100_fault  = fault;
                        g_machine.pt100_ok     = false;
                    }
#else
                    int8_t chosen = -1;
                    if (g_machine.pt100_sensors[0].ok) {
                        chosen = 0;
                    } else if (g_machine.pt100_sensors[s_current_ch].ok) {
                        chosen = (int8_t)s_current_ch;
                    } else {
                        for (uint8_t k = 0; k < MAX31865_ACTIVE_CHANNELS; k++) {
                            if (g_machine.pt100_sensors[k].ok) {
                                chosen = (int8_t)k;
                                break;
                            }
                        }
                    }

                    if (chosen >= 0) {
                        g_machine.temp_pt100   = g_machine.pt100_sensors[chosen].temp_c;
                        g_machine.rtd_res_ohm  = g_machine.pt100_sensors[chosen].r_ohm;
                        g_machine.pt100_raw    = g_machine.pt100_sensors[chosen].raw_adc;
                        g_machine.pt100_fault  = g_machine.pt100_sensors[chosen].fault_status;
                        g_machine.pt100_ok     = true;
                    } else {
                        g_machine.temp_pt100   = 0.0f;
                        g_machine.rtd_res_ohm  = 0.0f;
                        g_machine.pt100_raw    = adc_code;
                        g_machine.pt100_fault  = fault;
                        g_machine.pt100_ok     = false;
                    }
#endif

                // Chuyển sang Bước 3: Giữ kênh cho đủ 250ms
                s_state = MUX_STATE_HOLD_DWELL;
            }
            break;
        }

        // ---------------------------------------------------------------------
        // BƯỚC 3: GIỮ KÊNH HIỆN TẠI ĐỦ 250MS RỒI MỚI CHUYỂN SANG KÊNH TIẾP THEO
        // ---------------------------------------------------------------------
        case MUX_STATE_HOLD_DWELL:
            if ((current_time - s_ch_start_time) >= MAX31865_CHANNEL_DWELL_MS) {
                // Đủ 250ms: Chuyển sang kênh kế tiếp (chỉ quét các kênh đang active)
#if (MAX31865_ACTIVE_CHANNELS == 1)
                s_current_ch = MAX31865_SINGLE_CH_INDEX;
#else
                s_current_ch = (s_current_ch + 1) % MAX31865_ACTIVE_CHANNELS;
#endif
                s_state      = MUX_STATE_SELECT_AND_START;
            }
            break;
    }
}
