#include "ds18b20.h"
#include "defrost_config.h"

static inline void OneWire_Low(void) {
    LPC_GPIO0->FIODIR |= (1U << DS18B20_PIN);
    LPC_GPIO0->FIOCLR  = (1U << DS18B20_PIN);
}

static inline void OneWire_Release(void) {
    LPC_GPIO0->FIODIR &= ~(1U << DS18B20_PIN);
}

static inline uint8_t OneWire_Read(void) {
    return (LPC_GPIO0->FIOPIN & (1U << DS18B20_PIN)) ? 1 : 0;
}

void DS18B20_Init(void) {
    // P0.22 làm GPIO, Pull-up nội
    LPC_PINCON->PINSEL1 &= ~(3U << 12);
    LPC_PINCON->PINMODE1 &= ~(3U << 12);
    LPC_PINCON->PINMODE_OD0 &= ~(1U << DS18B20_PIN);
    LPC_GPIO0->FIODIR &= ~(1U << DS18B20_PIN); // Input
}

bool DS18B20_Reset(void) {
    OneWire_Release();
    delay_us(10);
    if (OneWire_Read() == 0) return false;

    OneWire_Low();
    delay_us(480);
    __disable_irq();
    OneWire_Release();
    delay_us(70);
    bool presence = (OneWire_Read() == 0);
    __enable_irq();

    delay_us(410);
    return presence;
}

void DS18B20_WriteByte(uint8_t byte) {
    for (uint8_t i = 0; i < 8; i++) {
        __disable_irq();
        if (byte & (1 << i)) {
            OneWire_Low();
            delay_us(3);
            OneWire_Release();
            delay_us(60);
        } else {
            OneWire_Low();
            delay_us(60);
            OneWire_Release();
            delay_us(5);
        }
        __enable_irq();
        delay_us(2);
    }
}

uint8_t DS18B20_ReadByte(void) {
    uint8_t byte = 0;
    for (uint8_t i = 0; i < 8; i++) {
        __disable_irq();
        OneWire_Low();
        delay_us(3);
        OneWire_Release();
        delay_us(10);
        if (OneWire_Read()) byte |= (1 << i);
        __enable_irq();
        delay_us(50);
    }
    return byte;
}

uint8_t DS18B20_CRC8(const uint8_t *data, uint8_t len) {
    uint8_t crc = 0;
    while (len--) {
        uint8_t inbyte = *data++;
        for (uint8_t i = 8; i; i--) {
            uint8_t mix = (crc ^ inbyte) & 0x01;
            crc >>= 1;
            if (mix) crc ^= 0x8C;
            inbyte >>= 1;
        }
    }
    return crc;
}

bool DS18B20_ReadROM(uint8_t rom[8]) {
    if (!rom || !DS18B20_Reset()) {
        return false;
    }

    DS18B20_WriteByte(0x33); // READ ROM
    for (uint8_t i = 0; i < 8; i++) {
        rom[i] = DS18B20_ReadByte();
    }

    if (DS18B20_CRC8(rom, 8) != 0) {
        return false;
    }

    // Kiểm tra ROM không phải toàn 0x00 hoặc toàn 0xFF
    bool all_zero = true;
    bool all_ff   = true;
    for (uint8_t i = 0; i < 8; i++) {
        if (rom[i] != 0x00U) all_zero = false;
        if (rom[i] != 0xFFU) all_ff = false;
    }
    return (!all_zero && !all_ff);
}

bool DS18B20_ReadScratchpad(uint8_t scratchpad[9], float *temp_out) {
    if (!DS18B20_Reset()) {
        return false;
    }

    DS18B20_WriteByte(0xCC); // SKIP ROM
    DS18B20_WriteByte(0xBE); // READ SCRATCHPAD

    for (uint8_t i = 0; i < 9; i++) {
        scratchpad[i] = DS18B20_ReadByte();
    }

    if (DS18B20_CRC8(scratchpad, 9) != 0) {
        return false;
    }

    if (temp_out) {
        int16_t raw = (int16_t)((scratchpad[1] << 8) | scratchpad[0]);
        *temp_out = (float)raw * 0.0625f;
    }
    return true;
}

void DS18B20_Process(uint32_t current_time) {
    static enum { DS_IDLE_START, DS_WAIT_CONVERT } s_ds_state = DS_IDLE_START;
    static uint32_t s_convert_start = 0;
    static uint32_t s_last_poll = 0;

    switch (s_ds_state) {
        case DS_IDLE_START:
            if ((current_time - s_last_poll) >= 200) {
                if (DS18B20_Reset()) {
                    DS18B20_WriteByte(0xCC); // SKIP ROM
                    DS18B20_WriteByte(0x44); // CONVERT T
                    s_convert_start = current_time;
                    s_ds_state = DS_WAIT_CONVERT;
                } else {
                    g_machine.ds18b20_ok = false;
                    s_last_poll = current_time;
                }
            }
            break;

        case DS_WAIT_CONVERT:
            if ((current_time - s_convert_start) >= 750) {
                uint8_t scratchpad[9];
                float temp = 0.0f;
                if (DS18B20_ReadScratchpad(scratchpad, &temp)) {
                    g_machine.temp_ds18b20 = temp;
                    g_machine.ds18b20_ok = true;
                } else {
                    g_machine.ds18b20_ok = false;
                }
                s_last_poll = current_time;
                s_ds_state = DS_IDLE_START;
            }
            break;
    }
}

