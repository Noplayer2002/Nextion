#ifndef DS18B20_H
#define DS18B20_H

#include <stdint.h>
#include <stdbool.h>

// Khởi tạo chân 1-Wire DS18B20 (P0.22 làm GPIO Input Pull-up)
void DS18B20_Init(void);

// Phát xung Reset và kiểm tra xung Presence từ DS18B20
bool DS18B20_Reset(void);

// Ghi 1 byte ra bus 1-Wire
void DS18B20_WriteByte(uint8_t byte);

// Đọc 1 byte từ bus 1-Wire
uint8_t DS18B20_ReadByte(void);

// Tính kiểm tra mã CRC-8 Dallas/Maxim
uint8_t DS18B20_CRC8(const uint8_t *data, uint8_t len);

// Đọc trực tiếp 64-bit ROM (Command 0x33, chỉ dùng khi có 1 cảm biến trên bus)
bool DS18B20_ReadROM(uint8_t rom[8]);

// Đọc trực tiếp 9 byte scratchpad để chẩn đoán & đo nhiệt độ tức thời
bool DS18B20_ReadScratchpad(uint8_t scratchpad[9], float *temp_out);

// Máy trạng thái Non-blocking đọc nhiệt độ định kỳ (không block CPU)
void DS18B20_Process(uint32_t current_time);

#endif // DS18B20_H

