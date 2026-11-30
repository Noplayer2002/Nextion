#ifndef UART_DEBUG_H
#define UART_DEBUG_H

#include <stdint.h>
#include <stdbool.h>

// Tốc độ Baud & chân cổng Debug UART3 (chỉ dùng cho test_interactive / Unity test)
#define UART3_DEBUG_BAUDRATE    115200U
#define UART3_TX_PIN            28  // P4.28 (TXD3)
#define UART3_RX_PIN            29  // P4.29 (RXD3)

// Khởi tạo cổng UART3 Debug / RS232 (115200 8N1 trên P4.28 TXD3, P4.29 RXD3)
void UART3_Init(uint32_t baudrate);

// Gửi 1 ký tự qua UART3
void UART3_SendChar(char c);

// Gửi chuỗi ký tự qua UART3
void UART3_SendString(const char *str);

// Hàm in định dạng printf riêng biệt cho UART3 (buffer an toàn 128 bytes)
void UART3_Printf(const char *fmt, ...);

// Kiểm tra có ký tự trong bộ đệm nhận (RX FIFO) của UART3 hay không
bool UART3_HasChar(void);

// Đọc 1 ký tự từ UART3 (non-blocking: trả về -1 nếu không có ký tự)
int  UART3_GetChar(void);

// In thông điệp giám sát toàn diện hệ thống (Nhiệt độ, Mực nước, Trạng thái FSM, Heater Duty)
void UART3_PrintSystemStatus(void);

#endif // UART_DEBUG_H
