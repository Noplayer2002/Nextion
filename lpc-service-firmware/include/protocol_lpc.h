#ifndef PROTOCOL_LPC_H
#define PROTOCOL_LPC_H

#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>
#include "defrost_config.h"

// Khởi tạo UART1 (P0.15/P0.16) cho HMI và UART2 (P0.10/P0.11) cho ESP32
void UART1_Init(uint32_t baudrate);
void UART1_SendString(const char *str);
void UART2_SendString(const char *str);

// Khởi tạo UART2 (115200 8N1 trên P0.10/P0.11) và bộ đệm nhận RingBuffer
void Protocol_Init(uint32_t baudrate);

// Process UART1 HMI Operating writes (bounded) and UART2 ESP32 RX in main loop.
void Protocol_ProcessRx(void);

// Tính mã kiểm tra lỗi LRC (Test1 ASCII, bù 2 của tổng byte)
uint8_t Protocol_CalcLRC(const uint8_t *data, size_t length);

// Các hàm gửi dữ liệu từ LPC1768 sang ESP32 (UART2) và sang HMI (UART1)
bool Protocol_SendWrite(uint8_t functionCode, const char *asciiData, uint8_t dataLen);
bool Protocol_SendRead(uint8_t functionCode);
bool Protocol_SendUart1Write(uint8_t functionCode, const char *asciiData, uint8_t dataLen);
bool Protocol_SendUart1Read(uint8_t functionCode);

// Cấu trúc chẩn đoán & thống kê truyền nhận khung Test1 ASCII trên từng cổng UART
typedef struct {
    uint32_t tx_frames;
    uint32_t rx_frames_ok;
    uint32_t rx_frames_err;
    uint32_t rx_bytes;
    uint32_t last_rx_ms;
    char     last_cmd;          // 'W' hoặc 'R'
    uint8_t  last_fc;
    uint8_t  last_len;
    char     last_payload[36];  // Payload gần nhất (cắt tối đa 35 ký tự + '\0')
    char     last_tx_frame[48]; // Khung TX gần nhất (không gồm \r\n)
    char     last_rx_frame[48]; // Khung RX hợp lệ gần nhất (không gồm \r\n)
} Protocol_UartPortDiag_t;

typedef void (*Protocol_RxEventCallback_t)(uint8_t uart_port, char cmd, uint8_t fc,
                                           uint8_t len, const char *payload, bool lrc_ok);

const Protocol_UartPortDiag_t *Protocol_GetUart1Diag(void);
const Protocol_UartPortDiag_t *Protocol_GetUart2Diag(void);
void Protocol_ResetDiag(void);
void Protocol_SetRxCallback(Protocol_RxEventCallback_t cb);

// Các hàm đóng gói nghiệp vụ rã đông sang ESP32 (UART2)
void Protocol_SendTemps(float temp_pt100, float temp_ds18b20);
void Protocol_SendWaterLevel(uint8_t level);
void Protocol_SendSensorMask(bool board_ok, bool water_ok);
void Protocol_SendFsmState(FSM_State_t state);
void Protocol_SendErrorCode(uint16_t errorCode);
void Protocol_SendBatchTimestamp(const char *timestamp14);

// Cờ sự kiện nhận từ ESP32
extern volatile bool g_cmd_start_batch;
extern volatile bool g_cmd_stop_batch;
extern volatile bool g_cmd_reset_error;

#endif // PROTOCOL_LPC_H

