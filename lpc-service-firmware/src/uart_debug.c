#include "uart_debug.h"
#include "defrost_config.h"
#include "heater.h"
#include <stdio.h>
#include <stdarg.h>
#include <string.h>

// =============================================================================
// 1. KHỞI TẠO NGOẠI VI UART3 (115200 8N1 TRÊN P4.28 TXD3, P4.29 RXD3)
// =============================================================================
void UART3_Init(uint32_t baudrate) {
    // 1. Cấp nguồn ngoại vi UART3 (Bit 25 PCUART3 trong thanh ghi PCONP)
    LPC_SC->PCONP |= (1U << 25);

    // 2. Chọn xung nhịp PCLK cho UART3: PCLK = CCLK / 4 = 96MHz / 4 = 24MHz
    // Bits [19:18] trong thanh ghi PCLKSEL1 = 00
    LPC_SC->PCLKSEL1 &= ~(3U << 18);

    // 3. Cấu hình chân P4.28 làm TXD3, P4.29 làm RXD3:
    // PINSEL9 quản lý P4.16..P4.31: P4.28 -> bits [25:24] = 11, P4.29 -> bits [27:26] = 11
    LPC_PINCON->PINSEL9 &= ~((3U << 24) | (3U << 26));
    LPC_PINCON->PINSEL9 |=  ((3U << 24) | (3U << 26));

    // Kéo trở Pull-up nội cho P4.28 và P4.29 (Mode 00 = Pull-up)
    LPC_PINCON->PINMODE9 &= ~((3U << 24) | (3U << 26));

    // Chế độ Push-pull tiêu chuẩn (không Open-Drain) trên Port 4
    LPC_PINCON->PINMODE_OD4 &= ~((1U << UART3_TX_PIN) | (1U << UART3_RX_PIN));

    // 4. Thiết lập tốc độ Baud: DL = PCLK / (16 * Baudrate)
    // Với PCLK = 24MHz, Baudrate = 115200 -> DL = 24000000 / (16 * 115200) = 13 (Sai số ~0.16%)
    uint32_t pclk = SystemCoreClock / 4;
    uint32_t dl   = pclk / (16U * baudrate);

    LPC_UART3->LCR = (1 << 7); // Bật DLAB (Divisor Latch Access Bit) để nạp DL
    LPC_UART3->DLL = dl & 0xFF;
    LPC_UART3->DLM = (dl >> 8) & 0xFF;
    LPC_UART3->FDR = 0x10;      // DivAddVal = 0, MulVal = 1 (Tắt bộ chia lẻ)

    // 5. Cấu hình khung truyền: 8 data bits, 1 stop bit, No parity (0x03) & Khóa DLAB (Bit 7 = 0)
    LPC_UART3->LCR = 0x03;

    // 6. Bật FIFO phần cứng, xóa bộ đệm RX/TX FIFO (FCR = 0x07)
    LPC_UART3->FCR = 0x07;
}

// =============================================================================
// 2. CÁC HÀM TRUYỀN DỮ LIỆU QUA UART3
// =============================================================================
void UART3_SendChar(char c) {
    // Tự động thêm ký tự về đầu dòng '\r' khi gặp xuống dòng '\n'
    // để hiển thị ngay ngắn trên PuTTY, TeraTerm và Serial Monitor
    if (c == '\n') {
        while (!(LPC_UART3->LSR & (1U << 5))); // Chờ THRE (Transmitter Holding Register Empty)
        LPC_UART3->THR = (uint8_t)'\r';
    }
    while (!(LPC_UART3->LSR & (1U << 5)));
    LPC_UART3->THR = (uint8_t)c;
}

void UART3_SendString(const char *str) {
    if (!str) return;
    while (*str) {
        UART3_SendChar(*str++);
    }
}

void UART3_Printf(const char *fmt, ...) {
    char buf[128];
    va_list args;
    va_start(args, fmt);
    int len = vsnprintf(buf, sizeof(buf), fmt, args);
    va_end(args);

    if (len > 0) {
        UART3_SendString(buf);
    }
}

// =============================================================================
// 3. CÁC HÀM NHẬN DỮ LIỆU QUA UART3 (NON-BLOCKING)
// =============================================================================
bool UART3_HasChar(void) {
    // Bit 0 của thanh ghi LSR: RDR (Receiver Data Ready)
    return (LPC_UART3->LSR & (1U << 0)) != 0;
}

int UART3_GetChar(void) {
    if (LPC_UART3->LSR & (1U << 0)) {
        return (int)(LPC_UART3->RBR & 0xFF);
    }
    return -1;
}

// =============================================================================
// 4. IN TRẠNG THÁI TOÀN DIỆN HỆ THỐNG
// =============================================================================
void UART3_PrintSystemStatus(void) {
    char buf[180];
    snprintf(buf, sizeof(buf),
             "[DBG] State:0x%04X | Tank:%.2fC | Board:%.2fC | Duty:%d%% | Lvl:%d | Pumps:%s | Fan:%s | Err:0x%04X\n",
             (uint16_t)g_machine.fsm_state,
             g_machine.temp_pt100,
             g_machine.temp_ds18b20,
             (int)Heater_GetDuty(),
             g_machine.water_level,
             g_machine.pumps_active ? "ON" : "OFF",
             g_machine.fan_active ? "ON" : "OFF",
             g_machine.error_code);
    UART3_SendString(buf);
}
