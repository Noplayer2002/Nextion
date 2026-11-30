#ifndef EEPROM_24C256_H
#define EEPROM_24C256_H

#include <stdint.h>
#include <stdbool.h>
#include "defrost_config.h"

// =============================================================================
// CẤU HÌNH PHẦN CỨNG EEPROM 24C256 TRÊN LPC1758 (I2C1: P0.0 SDA1, P0.1 SCL1)
// =============================================================================
#define EEPROM_24C256_SIZE_BYTES    32768U      // 256 Kbit = 32 KB (0x0000..0x7FFF)
#define EEPROM_24C256_PAGE_SIZE     64U         // Kích thước 1 trang ghi: 64 bytes
#define EEPROM_24C256_ADDR_MIN      0x50U       // Địa chỉ 7-bit nhỏ nhất (A2..A0 = 000)
#define EEPROM_24C256_ADDR_MAX      0x57U       // Địa chỉ 7-bit lớn nhất (A2..A0 = 111)
#define EEPROM_I2C_DEFAULT_HZ       25000U      // 25 kHz (an toàn cả khi dùng pull-up nội ~40kΩ)

// Khởi tạo ngoại vi I2C1 trên P0.0 (SDA1) và P0.1 (SCL1) kèm phục hồi bus nếu bị kẹt
void EEPROM_Init(uint32_t i2c_freq_hz);

// Kiểm tra mức logic nhàn rỗi của SDA (P0.0) và SCL (P0.1): cả hai phải ở mức 1 khi rảnh
void EEPROM_CheckBusIdle(bool *sda_high, bool *scl_high);

// Phục hồi bus I2C thủ công (phát tối đa 9 xung SCL nếu slave đang kéo SDA xuống thấp)
bool EEPROM_BusRecover(void);

// Kiểm tra xem có thiết bị I2C ACK tại địa chỉ 7-bit `dev_addr` hay không
bool EEPROM_Probe(uint8_t dev_addr);

// Quét dải địa chỉ I2C (start_addr..end_addr), trả về số thiết bị tìm thấy
uint8_t EEPROM_ScanBus(uint8_t start_addr, uint8_t end_addr, uint8_t *found_addrs, uint8_t max_addrs);

// Chờ 24C256 hoàn tất chu kỳ ghi nội (ACK Polling, tối đa timeout_ms)
bool EEPROM_WaitReady(uint8_t dev_addr, uint32_t timeout_ms);

// Đọc / Ghi 1 byte tại địa chỉ 16-bit (0x0000..0x7FFF)
bool EEPROM_WriteByte(uint8_t dev_addr, uint16_t mem_addr, uint8_t data);
bool EEPROM_ReadByte(uint8_t dev_addr, uint16_t mem_addr, uint8_t *data);

// Đọc / Ghi nhiều byte liên tiếp (tự động chia trang 64-byte khi ghi)
bool EEPROM_WriteBuffer(uint8_t dev_addr, uint16_t mem_addr, const uint8_t *data, uint16_t len);
bool EEPROM_ReadBuffer(uint8_t dev_addr, uint16_t mem_addr, uint8_t *data, uint16_t len);

// Trả về mã lỗi / trạng thái I2STAT gần nhất của LPC_I2C1 (0xFFFFFFFF nếu timeout)
uint32_t EEPROM_GetLastI2CStatus(void);

// Trả về chuỗi mô tả bước I2C gần nhất bị lỗi (để chẩn đoán nhanh Read vs Write vs WaitReady)
const char *EEPROM_GetLastFailStage(void);

// Trả về snapshot thanh ghi I2STAT/I2CONSET trước và sau bước START gần nhất
uint32_t EEPROM_GetLastDebugInfo(void);

#endif // EEPROM_24C256_H
