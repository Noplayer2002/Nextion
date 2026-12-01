#ifndef P130_ADC_DS28_H
#define P130_ADC_DS28_H

#include <stdint.h>
#include <stdbool.h>
#include "defrost_config.h"

#define P130_TEST_PIN       30    // P1.30 (PINSEL3 bits [29:28]: 11=AD0.4; Service Mode dung ADC0)
#define P130_ADC_CHANNEL    4U    // AD0.4 (Kênh 4 của bộ ADC0 trên LPC1758)
#define P130_ADC_VREF_MV    3300U
#define P130_ADC_MAX_COUNTS 4095U

typedef enum {
    P130_MODE_ADC  = 0U, // Chế độ đo ADC thường trên P1.30 (AD0.4, 12-bit 0..4095)
    P130_MODE_DS28 = 1U  // Chế độ 1-Wire DS28 / DS18B20 trên P1.30 (GPIO Pull-up)
} P130_Mode_t;

// Khởi tạo / chuyển đổi chế độ hoạt động cho chân P1.30
void P130_Init(P130_Mode_t mode);
void P130_SetMode(P130_Mode_t mode);
P130_Mode_t P130_GetMode(void);

// Đọc ADC0 kênh AD0.4 trên P1.30 (1 mẫu hoặc trung bình nhiều mẫu)
bool P130_Adc_ReadRaw(uint16_t *raw_out);
bool P130_Adc_ReadAvg(uint8_t samples, uint16_t *raw_avg, uint16_t *raw_min,
                      uint16_t *raw_max, uint32_t *mv_out, float *volts_out);

// Giao tiếp 1-Wire DS28 / DS18B20 trên P1.30
bool P130_Ds28_Reset(void);
void P130_Ds28_WriteByte(uint8_t byte);
uint8_t P130_Ds28_ReadByte(void);
bool P130_Ds28_ReadRom(uint8_t rom[8]);
bool P130_Ds28_StartConvert(void);
bool P130_Ds28_ReadScratchpad(uint8_t scratchpad[9], float *temp_out);

#endif // P130_ADC_DS28_H
