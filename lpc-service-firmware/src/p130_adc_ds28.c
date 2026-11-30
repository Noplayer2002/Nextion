#include "p130_adc_ds28.h"
#include "ds18b20.h"

#define P130_PIN_MASK           (1U << P130_TEST_PIN)
#define P130_PINSEL3_SHIFT      ((P130_TEST_PIN - 16U) * 2U) /* Bits [29:28] */
#define P130_PINSEL3_MASK       (3U << P130_PINSEL3_SHIFT)

#define ADC_CR_CLKDIV_SHIFT     8U
#define ADC_CR_PDN              (1U << 21)
#define ADC_CR_START_MASK       (7U << 24)
#define ADC_CR_START_NOW        (1U << 24)
#define ADC_DR_DONE             (1U << 31)

static P130_Mode_t s_p130_mode = P130_MODE_ADC;

static inline void p130_ow_low(void) {
    LPC_GPIO1->FIODIR |= P130_PIN_MASK;
    LPC_GPIO1->FIOCLR  = P130_PIN_MASK;
}

static inline void p130_ow_release(void) {
    LPC_GPIO1->FIODIR &= ~P130_PIN_MASK;
}

static inline uint8_t p130_ow_read(void) {
    return (LPC_GPIO1->FIOPIN & P130_PIN_MASK) ? 1U : 0U;
}

static void p130_config_adc(void) {
    // 1. Cấp nguồn khối ADC0 (Bit 12 PCADC trong PCONP)
    LPC_SC->PCONP |= (1U << 12);

    // 2. Chọn PCLK_ADC = CCLK / 4 = 24MHz (PCLKSEL0 bits [25:24] = 00)
    LPC_SC->PCLKSEL0 &= ~(3U << 24);

    // 3. Chuyển P1.30 sang chức năng 11 = AD0.4 (PINSEL3 bits [29:28])
    LPC_PINCON->PINSEL3 &= ~P130_PINSEL3_MASK;
    LPC_PINCON->PINSEL3 |=  (3U << P130_PINSEL3_SHIFT);

    // 4. Tắt điện trở pull-up/pull-down nội (PINMODE3 = 10: Neither pull-up nor pull-down)
    // để điện trở nội ~40k không làm lệch điện áp analog khi đo ADC
    LPC_PINCON->PINMODE3 &= ~P130_PINSEL3_MASK;
    LPC_PINCON->PINMODE3 |=  (2U << P130_PINSEL3_SHIFT);
    LPC_PINCON->PINMODE_OD1 &= ~P130_PIN_MASK;
    LPC_GPIO1->FIODIR &= ~P130_PIN_MASK;

    // 5. Cấu hình ADC0 kênh 4 (AD0.4): CLKDIV = 3 -> 24MHz / 4 = 6MHz (<= 13MHz), bật PDN=1
    LPC_ADC->ADINTEN = 0U;
    LPC_ADC->ADCR = (1U << P130_ADC_CHANNEL) |
                    (3U << ADC_CR_CLKDIV_SHIFT) |
                    ADC_CR_PDN;
    delay_us(20);
}

static void p130_config_ds28(void) {
    // Tắt bộ chuyển đổi ADC (xóa START và PDN để tiết kiệm điện / trả chân sạch)
    LPC_ADC->ADCR &= ~(ADC_CR_START_MASK | ADC_CR_PDN);

    // Chuyển P1.30 sang GPIO (00), bật Pull-up nội (PINMODE3 = 00) cho bus 1-Wire
    LPC_PINCON->PINSEL3    &= ~P130_PINSEL3_MASK;
    LPC_PINCON->PINMODE3   &= ~P130_PINSEL3_MASK;
    LPC_PINCON->PINMODE_OD1 &= ~P130_PIN_MASK;
    LPC_GPIO1->FIODIR      &= ~P130_PIN_MASK;
}

void P130_Init(P130_Mode_t mode) {
    P130_SetMode(mode);
}

void P130_SetMode(P130_Mode_t mode) {
    if (mode == P130_MODE_DS28) {
        s_p130_mode = P130_MODE_DS28;
        p130_config_ds28();
    } else {
        s_p130_mode = P130_MODE_ADC;
        p130_config_adc();
    }
}

P130_Mode_t P130_GetMode(void) {
    return s_p130_mode;
}

bool P130_Adc_ReadRaw(uint16_t *raw_out) {
    if (!raw_out) {
        return false;
    }
    if (s_p130_mode != P130_MODE_ADC) {
        P130_SetMode(P130_MODE_ADC);
    }

    // Xóa kết quả cũ nếu còn và kích hoạt chuyển đổi đơn kênh AD0.4
    LPC_ADC->ADCR = (1U << P130_ADC_CHANNEL) |
                    (3U << ADC_CR_CLKDIV_SHIFT) |
                    ADC_CR_PDN;
    (void)LPC_ADC->ADDR4;
    LPC_ADC->ADCR |= ADC_CR_START_NOW;

    uint32_t start = DWT->CYCCNT;
    uint32_t timeout_ticks = 5000U * (SystemCoreClock / 1000000U);
    bool use_dwt = (DWT->CTRL & DWT_CTRL_CYCCNTENA_Msk) != 0U;
    uint32_t fallback = 50000U;
    uint32_t dr = 0U;

    while (1) {
        dr = LPC_ADC->ADDR4;
        if (dr & ADC_DR_DONE) {
            break;
        }
        if (use_dwt) {
            if ((DWT->CYCCNT - start) >= timeout_ticks) {
                LPC_ADC->ADCR &= ~ADC_CR_START_MASK;
                return false;
            }
        } else {
            if (fallback-- == 0U) {
                LPC_ADC->ADCR &= ~ADC_CR_START_MASK;
                return false;
            }
        }
    }

    LPC_ADC->ADCR &= ~ADC_CR_START_MASK;
    *raw_out = (uint16_t)((dr >> 4) & 0x0FFFU);
    return true;
}

bool P130_Adc_ReadAvg(uint8_t samples, uint16_t *raw_avg, uint16_t *raw_min,
                      uint16_t *raw_max, uint32_t *mv_out, float *volts_out) {
    if (samples == 0U) samples = 1U;
    if (samples > 64U) samples = 64U;

    if (s_p130_mode != P130_MODE_ADC) {
        P130_SetMode(P130_MODE_ADC);
    }

    // Bỏ 1 mẫu đầu để tụ lấy mẫu S&H nạp ổn định
    uint16_t dummy = 0U;
    if (!P130_Adc_ReadRaw(&dummy)) {
        return false;
    }

    uint32_t sum = 0U;
    uint16_t mn  = P130_ADC_MAX_COUNTS;
    uint16_t mx  = 0U;

    for (uint8_t i = 0U; i < samples; i++) {
        uint16_t val = 0U;
        if (!P130_Adc_ReadRaw(&val)) {
            return false;
        }
        sum += val;
        if (val < mn) mn = val;
        if (val > mx) mx = val;
        delay_us(5);
    }

    uint16_t avg = (uint16_t)((sum + (samples / 2U)) / samples);
    uint32_t mv  = ((uint32_t)avg * P130_ADC_VREF_MV + (P130_ADC_MAX_COUNTS / 2U)) / P130_ADC_MAX_COUNTS;
    float    v   = ((float)avg * ((float)P130_ADC_VREF_MV / 1000.0f)) / (float)P130_ADC_MAX_COUNTS;

    if (raw_avg)   *raw_avg   = avg;
    if (raw_min)   *raw_min   = mn;
    if (raw_max)   *raw_max   = mx;
    if (mv_out)    *mv_out    = mv;
    if (volts_out) *volts_out = v;
    return true;
}

bool P130_Ds28_Reset(void) {
    if (s_p130_mode != P130_MODE_DS28) {
        P130_SetMode(P130_MODE_DS28);
    }

    p130_ow_release();
    delay_us(10);
    if (p130_ow_read() == 0U) {
        return false;
    }

    __disable_irq();
    p130_ow_low();
    delay_us(480);
    p130_ow_release();
    delay_us(70);
    bool presence = (p130_ow_read() == 0U);
    __enable_irq();

    delay_us(410);
    return presence;
}

void P130_Ds28_WriteByte(uint8_t byte) {
    for (uint8_t i = 0U; i < 8U; i++) {
        __disable_irq();
        if (byte & (uint8_t)(1U << i)) {
            p130_ow_low();
            delay_us(3);
            p130_ow_release();
            delay_us(60);
        } else {
            p130_ow_low();
            delay_us(60);
            p130_ow_release();
            delay_us(5);
        }
        __enable_irq();
        delay_us(2);
    }
}

uint8_t P130_Ds28_ReadByte(void) {
    uint8_t byte = 0U;
    for (uint8_t i = 0U; i < 8U; i++) {
        __disable_irq();
        p130_ow_low();
        delay_us(3);
        p130_ow_release();
        delay_us(10);
        if (p130_ow_read()) {
            byte |= (uint8_t)(1U << i);
        }
        __enable_irq();
        delay_us(50);
    }
    return byte;
}

bool P130_Ds28_ReadRom(uint8_t rom[8]) {
    if (!rom || !P130_Ds28_Reset()) {
        return false;
    }

    P130_Ds28_WriteByte(0x33U); // READ ROM
    for (uint8_t i = 0U; i < 8U; i++) {
        rom[i] = P130_Ds28_ReadByte();
    }

    if (DS18B20_CRC8(rom, 8U) != 0U) {
        return false;
    }
    return !(rom[0] == 0xFFU && rom[7] == 0xFFU) && !(rom[0] == 0x00U && rom[7] == 0x00U);
}

bool P130_Ds28_StartConvert(void) {
    if (!P130_Ds28_Reset()) {
        return false;
    }
    P130_Ds28_WriteByte(0xCCU); // SKIP ROM
    P130_Ds28_WriteByte(0x44U); // CONVERT T
    return true;
}

bool P130_Ds28_ReadScratchpad(uint8_t scratchpad[9], float *temp_out) {
    if (!scratchpad || !P130_Ds28_Reset()) {
        return false;
    }

    P130_Ds28_WriteByte(0xCCU); // SKIP ROM
    P130_Ds28_WriteByte(0xBEU); // READ SCRATCHPAD
    for (uint8_t i = 0U; i < 9U; i++) {
        scratchpad[i] = P130_Ds28_ReadByte();
    }

    if (DS18B20_CRC8(scratchpad, 9U) != 0U) {
        return false;
    }

    int16_t raw = (int16_t)(((uint16_t)scratchpad[1] << 8) | scratchpad[0]);
    if (temp_out) {
        *temp_out = (float)raw * 0.0625f;
    }
    return true;
}
