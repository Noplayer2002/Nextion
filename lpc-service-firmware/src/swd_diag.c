#include "swd_diag.h"
#include "max31865.h"
#include "ds18b20.h"
#include "eeprom_24c256.h"
#include "heater.h"
#include "protocol_lpc.h"
#include <string.h>

volatile SWD_Diag_t g_swd_diag;

static void swd_delay_ms(uint32_t ms) {
    uint32_t start = ms_ticks;
    while ((ms_ticks - start) < ms) {
        __NOP();
    }
}

static bool max31865_update_channel_from_regs(uint8_t ch, const uint8_t regs[8], float wire_offset_ohm) {
    bool changed = false;
    volatile SWD_Max31865Ch_t *c = &g_swd_diag.max31865.ch[ch];

    if (c->regs_initialized) {
        uint8_t diff = 0U;
        for (uint8_t r = 0U; r < 8U; r++) {
            if (regs[r] != c->prev_regs[r]) {
                diff |= (uint8_t)(1U << r);
            }
        }
        if (diff != 0U) {
            c->reg_diff_mask = diff;
            c->reg_change_count++;
            c->last_change_ms = ms_ticks;
            g_swd_diag.total_change_count++;
            changed = true;
        }
    }

    for (uint8_t r = 0U; r < 8U; r++) {
        c->regs[r]      = regs[r];
        c->prev_regs[r] = regs[r];
    }
    c->regs_initialized = 1U;

    uint16_t raw16 = (uint16_t)(((uint16_t)regs[1] << 8) | regs[2]);
    uint16_t adc   = (uint16_t)(raw16 >> 1);
    uint8_t  fault = regs[7];

    c->adc_15bit     = adc;
    c->fault_latched = fault;

    bool is_valid = (fault == 0U) && ((raw16 & 0x01U) == 0U) &&
                    (raw16 != 0x0000U) && (raw16 != 0xFFFFU);
    c->valid = is_valid ? 1U : 0U;

    float r_ohm = ((float)adc * MAX31865_RREF) / 32768.0f - wire_offset_ohm;
    if (r_ohm < 0.0f) r_ohm = 0.0f;
    float temp_c = (r_ohm - MAX31865_R0) / MAX31865_ALPHA + g_max31865_temp_offset_c;

    c->r_ohm   = r_ohm;
    c->temp_c  = temp_c;
    c->r_mohm  = (int32_t)(r_ohm * 1000.0f);
    c->temp_mc = (int32_t)(temp_c * 1000.0f);
    return changed;
}

static bool ds18b20_commit_sample(uint8_t pin_idle, bool rom_ok, const uint8_t rom[8],
                                  bool present, bool sp_ok, const uint8_t sp[9], float temp_c) {
    bool changed = false;
    volatile SWD_Ds18b20Diag_t *d = &g_swd_diag.ds18b20;

    if (g_swd_diag.active_mask & SWD_DIAG_MASK_DS18B20) {
        if ((d->prev_presence != (present ? 1U : 0U)) ||
            (d->prev_scratchpad_ok != (sp_ok ? 1U : 0U))) {
            d->change_count++;
            d->last_change_ms = ms_ticks;
            g_swd_diag.total_change_count++;
            changed = true;
        }
    }

    d->pin_idle_level     = pin_idle;
    d->presence_ok        = present ? 1U : 0U;
    d->rom_ok             = rom_ok ? 1U : 0U;
    d->scratchpad_ok      = sp_ok ? 1U : 0U;
    d->prev_presence      = d->presence_ok;
    d->prev_scratchpad_ok = d->scratchpad_ok;

    for (uint8_t i = 0U; i < 8U; i++) {
        d->rom[i] = rom[i];
    }
    for (uint8_t i = 0U; i < 9U; i++) {
        d->scratchpad[i] = sp[i];
    }

    if (sp_ok) {
        uint8_t res_cfg = (uint8_t)((sp[4] >> 5) & 0x03U);
        d->resolution_bits = (uint8_t)(9U + res_cfg);
        d->temp_c          = temp_c;
        d->temp_mc         = (int32_t)(temp_c * 1000.0f);
        d->ok_count++;
    } else {
        d->resolution_bits = 0U;
        d->err_count++;
    }

    g_swd_diag.active_mask |= SWD_DIAG_MASK_DS18B20;
    return changed;
}

void SWD_Diag_Init(void) {
    memset((void *)&g_swd_diag, 0, sizeof(g_swd_diag));
    g_swd_diag.magic        = SWD_DIAG_MAGIC;
    g_swd_diag.version      = SWD_DIAG_VERSION;
    g_swd_diag.heartbeat_ms = ms_ticks;
}

void SWD_Diag_Heartbeat(void) {
    g_swd_diag.heartbeat_ms = ms_ticks;
    g_swd_diag.cycle_count++;
}

void SWD_Diag_ReadMax31865Regs(uint8_t ch, uint8_t regs_out[8]) {
    if (!regs_out || ch >= MAX31865_SENSOR_COUNT) return;
    MAX31865_SelectChannel(ch);
    delay_us(50);
    for (uint8_t r = 0U; r < 8U; r++) {
        regs_out[r] = MAX31865_ReadReg(r);
    }
}

static bool max31865_spi_loopback(uint8_t *out_55, uint8_t *out_aa) {
    MAX31865_WriteReg(0x04U, 0x55U);
    delay_us(10);
    uint8_t rb55 = MAX31865_ReadReg(0x04U);

    MAX31865_WriteReg(0x04U, 0xAAU);
    delay_us(10);
    uint8_t rbaa = MAX31865_ReadReg(0x04U);

    MAX31865_WriteReg(0x04U, 0xFFU);
    if (out_55) *out_55 = rb55;
    if (out_aa) *out_aa = rbaa;
    return (rb55 == 0x55U && rbaa == 0xAAU);
}

void SWD_Diag_RefreshMax31865(uint8_t ch, bool do_1shot, uint32_t conv_wait_ms, float wire_offset_ohm) {
    if (ch >= MAX31865_SENSOR_COUNT) return;

    g_swd_diag.max31865.active_ch = ch;
    uint8_t rb55 = 0U, rbaa = 0U;
    bool spi_ok = max31865_spi_loopback(&rb55, &rbaa);
    g_swd_diag.max31865.spi_loopback_55 = rb55;
    g_swd_diag.max31865.spi_loopback_aa = rbaa;
    g_swd_diag.max31865.spi_ok          = spi_ok ? 1U : 0U;

    MAX31865_SelectChannel(ch);
    swd_delay_ms(do_1shot ? 10U : 1U);

    bool drdy_ok = true;
    uint32_t elapsed_ms = 0U;
    if (do_1shot) {
        MAX31865_WriteReg(0x00U, MAX31865_CFG_CLEAR_FAULT);
        delay_us(50);
        MAX31865_WriteReg(0x00U, MAX31865_CFG_1SHOT);
        uint32_t timeout_ms = (conv_wait_ms > 0U) ? conv_wait_ms : MAX31865_DRDY_TIMEOUT_MS;
        drdy_ok = MAX31865_WaitDataReady(timeout_ms, &elapsed_ms);
    }

    uint8_t regs[8] = {0};
    for (uint8_t r = 0U; r < 8U; r++) {
        regs[r] = MAX31865_ReadReg(r);
    }
    max31865_update_channel_from_regs(ch, regs, wire_offset_ohm);
    g_swd_diag.max31865.ch[ch].drdy_ready = drdy_ok ? 1U : 0U;
    g_swd_diag.max31865.ch[ch].conv_ms    = (elapsed_ms > 255U) ? 255U : (uint8_t)elapsed_ms;
    g_swd_diag.max31865.drdy_level        = MAX31865_IsDataReady() ? 0U : 1U;
    g_swd_diag.max31865.drdy_timeout      = drdy_ok ? 0U : 1U;

    g_swd_diag.max31865.scan_count++;
    g_swd_diag.active_mask |= SWD_DIAG_MASK_MAX31865;
    SWD_Diag_Heartbeat();
}

void SWD_Diag_RefreshMax31865All(uint32_t conv_wait_ms, float wire_offset_ohm) {
    for (uint8_t ch = 0U; ch < MAX31865_SENSOR_COUNT; ch++) {
        SWD_Diag_RefreshMax31865(ch, true, conv_wait_ms, wire_offset_ohm);
    }
}

void SWD_Diag_RefreshDs18b20(bool do_convert) {
    uint8_t pin_idle = (LPC_GPIO0->FIOPIN & (1U << DS18B20_PIN)) ? 1U : 0U;
    uint8_t rom[8] = {0};
    bool rom_ok = DS18B20_ReadROM(rom);
    bool present = DS18B20_Reset();
    bool sp_ok = false;
    uint8_t sp[9] = {0};
    float temp_c = 0.0f;

    if (present) {
        if (do_convert) {
            DS18B20_WriteByte(0xCC);
            DS18B20_WriteByte(0x44);
            swd_delay_ms(760);
        }
        sp_ok = DS18B20_ReadScratchpad(sp, &temp_c);
    }

    ds18b20_commit_sample(pin_idle, rom_ok, rom, present, sp_ok, sp, temp_c);
    SWD_Diag_Heartbeat();
}

void SWD_Diag_RefreshEeprom(bool run_rw_test) {
    bool sda = false, scl = false;
    EEPROM_CheckBusIdle(&sda, &scl);
    if (!sda || !scl) {
        EEPROM_Init(EEPROM_I2C_DEFAULT_HZ);
        EEPROM_CheckBusIdle(&sda, &scl);
    }
    uint8_t sda_u = sda ? 1U : 0U;
    uint8_t scl_u = scl ? 1U : 0U;

    uint8_t addrs[8] = {0};
    uint8_t cnt = EEPROM_ScanBus(EEPROM_24C256_ADDR_MIN, EEPROM_24C256_ADDR_MAX, addrs, 8U);
    uint8_t det_u = (cnt > 0U) ? 1U : 0U;

    if (g_swd_diag.active_mask & SWD_DIAG_MASK_EEPROM) {
        if ((g_swd_diag.eeprom.prev_detected != det_u) ||
            (g_swd_diag.eeprom.sda_idle != sda_u) ||
            (g_swd_diag.eeprom.scl_idle != scl_u)) {
            g_swd_diag.eeprom.change_count++;
            g_swd_diag.eeprom.last_change_ms = ms_ticks;
            g_swd_diag.total_change_count++;
        }
    }

    g_swd_diag.eeprom.sda_idle      = sda_u;
    g_swd_diag.eeprom.scl_idle      = scl_u;
    g_swd_diag.eeprom.found_count   = cnt;
    g_swd_diag.eeprom.detected      = det_u;
    g_swd_diag.eeprom.prev_detected = det_u;
    for (uint8_t i = 0U; i < 8U; i++) {
        g_swd_diag.eeprom.found_addrs[i] = (i < cnt) ? addrs[i] : 0U;
    }

    uint8_t target = (cnt > 0U) ? addrs[0] : EEPROM_24C256_I2C_ADDR;
    g_swd_diag.eeprom.dev_addr = target;

    if (cnt > 0U && !run_rw_test) {
        /* Probe lại đúng địa chỉ tìm thấy để last_i2c_stat phản ánh 0x18 (ACK) thay vì 0x20 của 0x57 */
        (void)EEPROM_Probe(target);
    }

    if (run_rw_test && cnt > 0U) {
        const uint16_t test_addr = 0x7FBEU;
        uint8_t backup[4]  = {0};
        const uint8_t pat[4] = {0xA5U, 0x5AU, 0x3CU, 0xC3U};
        uint8_t verify[4]  = {0};

        g_swd_diag.eeprom.test_mem_addr = test_addr;
        for (uint8_t i = 0U; i < 4U; i++) {
            g_swd_diag.eeprom.test_wrote[i] = pat[i];
            g_swd_diag.eeprom.test_read[i]  = 0U;
        }

        bool ok = EEPROM_ReadBuffer(target, test_addr, backup, 4U);
        if (ok) ok = EEPROM_WriteBuffer(target, test_addr, pat, 4U);
        if (ok) ok = EEPROM_ReadBuffer(target, test_addr, verify, 4U);

        bool match = ok;
        for (uint8_t i = 0U; i < 4U; i++) {
            g_swd_diag.eeprom.test_read[i] = verify[i];
            if (verify[i] != pat[i]) match = false;
        }

        bool restore_ok = false;
        if (ok) {
            uint8_t restored[4] = {0};
            restore_ok = EEPROM_WriteBuffer(target, test_addr, backup, 4U) &&
                         EEPROM_ReadBuffer(target, test_addr, restored, 4U);
            for (uint8_t i = 0U; i < 4U; i++) {
                if (restored[i] != backup[i]) restore_ok = false;
            }
        }

        g_swd_diag.eeprom.rw_test_ok   = (match && restore_ok) ? 1U : 0U;
        g_swd_diag.eeprom.page_test_ok = (match && restore_ok) ? 1U : 0U;
    }

    g_swd_diag.eeprom.last_i2c_stat = EEPROM_GetLastI2CStatus();
    g_swd_diag.active_mask |= SWD_DIAG_MASK_EEPROM;
    SWD_Diag_Heartbeat();
}

void SWD_Diag_RefreshIo(void) {
    uint32_t p0_out = LPC_GPIO0->FIOSET;
    uint32_t p1_out = LPC_GPIO1->FIOSET;
    uint32_t p2_in  = LPC_GPIO2->FIOPIN;
    uint32_t p2_out = LPC_GPIO2->FIOSET;

    bool r1 = (p2_in & (1U << WATER_LVL1_PIN)) != 0U;
    bool r2 = (p2_in & (1U << WATER_LVL2_PIN)) != 0U;
    bool r3 = (p2_in & (1U << WATER_LVL3_PIN)) != 0U;
#if WATER_LVL_ACTIVE_LOW
    bool w1 = !r1, w2 = !r2, w3 = !r3;
#else
    bool w1 = r1, w2 = r2, w3 = r3;
#endif
    uint8_t lvl = w3 ? 3U : (w2 ? 2U : (w1 ? 1U : 0U));
    uint8_t raw_pins = (uint8_t)(((r1 ? 1U : 0U) << 0) | ((r2 ? 1U : 0U) << 1) | ((r3 ? 1U : 0U) << 2));

    const uint8_t pump_pins[5] = {PUMP1_PIN, PUMP2_PIN, PUMP3_PIN, PUMP4_PIN, PUMP5_PIN};
    uint8_t pmask = 0U;
    for (uint8_t i = 0U; i < 5U; i++) {
        if (p2_out & (1U << pump_pins[i])) {
            pmask |= (uint8_t)(1U << i);
        }
    }

    uint8_t fan_on    = (p1_out & (1U << FAN_PIN)) ? 1U : 0U;
    uint8_t drain_on  = (p1_out & (1U << DRAIN_VALVE_PIN)) ? 1U : 0U;
    uint8_t led_run   = (p0_out & (1U << LED_RUN_PIN)) ? 1U : 0U;
    uint8_t led_fault = (p0_out & (1U << LED_FAULT_PIN)) ? 1U : 0U;
    uint8_t duty      = Heater_GetDuty();
    uint32_t mr0      = LPC_PWM1->MR0;
    uint32_t mr1      = LPC_PWM1->MR1;

    volatile SWD_IoDiag_t *io = &g_swd_diag.io;
    if (g_swd_diag.active_mask & SWD_DIAG_MASK_IO) {
        if ((io->water_raw_pins != raw_pins) || (io->heater_duty != duty) ||
            (io->pumps_mask != pmask) || (io->fan_on != fan_on) ||
            (io->drain_on != drain_on) ||
            (io->led_run_on != led_run) || (io->led_fault_on != led_fault)) {
            io->change_count++;
            io->last_change_ms = ms_ticks;
            g_swd_diag.total_change_count++;
        }
    }

    io->water_level    = lvl;
    io->water_raw_pins = raw_pins;
    io->water_lvl1     = w1 ? 1U : 0U;
    io->water_lvl2     = w2 ? 1U : 0U;
    io->water_lvl3     = w3 ? 1U : 0U;
    io->heater_duty    = duty;
    io->pumps_mask     = pmask;
    io->fan_on         = fan_on;
    io->drain_on       = drain_on;
    io->led_run_on     = led_run;
    io->led_fault_on   = led_fault;
    io->pwm_mr0        = mr0;
    io->pwm_mr1        = mr1;

    g_swd_diag.active_mask |= SWD_DIAG_MASK_IO;
}

bool SWD_Diag_PollMax31865(uint32_t now_ms, float wire_offset_ohm) {
    typedef enum {
        POLL_MAX_START = 0,
        POLL_MAX_WAIT_CONV,
        POLL_MAX_DWELL
    } PollMaxState_t;

    static PollMaxState_t s_state       = POLL_MAX_START;
    static uint8_t        s_ch          = 0U;
    static uint32_t       s_t0          = 0U;
    static uint32_t       s_last_verify = 0U;
    bool changed = false;

    g_swd_diag.max31865.active_ch  = s_ch;
    g_swd_diag.max31865.drdy_level = MAX31865_IsDataReady() ? 0U : 1U;

    switch (s_state) {
        case POLL_MAX_START:
            MAX31865_SelectChannel(s_ch);
            delay_us(500);
            MAX31865_WriteReg(0x00U, MAX31865_CFG_CLEAR_FAULT);
            delay_us(20);
            MAX31865_WriteReg(0x00U, MAX31865_CFG_1SHOT);
            delay_us(20);
            s_t0          = now_ms;
            s_last_verify = now_ms;
            s_state       = POLL_MAX_WAIT_CONV;
            break;

        case POLL_MAX_WAIT_CONV: {
            uint32_t elapsed = now_ms - s_t0;
            bool drdy_ok = false;
            bool done    = false;

            if (MAX31865_IsDataReady()) {
                if (now_ms != s_last_verify) {
                    s_last_verify = now_ms;
                    if ((MAX31865_ReadReg(0x00U) & 0x20U) == 0U) {
                        drdy_ok = true;
                        done    = true;
                    }
                }
            }
            if (!done && elapsed >= MAX31865_DRDY_TIMEOUT_MS) {
                done = true;
            }

            if (done) {
                uint8_t regs[8] = {0};
                for (uint8_t r = 0U; r < 8U; r++) {
                    regs[r] = MAX31865_ReadReg(r);
                }
                g_swd_diag.max31865.spi_ok = (regs[7] != 0xFFU && regs[3] == 0xFFU && regs[4] == 0xFFU) ? 1U : 0U;
                changed = max31865_update_channel_from_regs(s_ch, regs, wire_offset_ohm);
                g_swd_diag.max31865.ch[s_ch].drdy_ready = drdy_ok ? 1U : 0U;
                g_swd_diag.max31865.ch[s_ch].conv_ms    = (elapsed > 255U) ? 255U : (uint8_t)elapsed;
                g_swd_diag.max31865.drdy_level          = MAX31865_IsDataReady() ? 0U : 1U;
                g_swd_diag.max31865.drdy_timeout        = drdy_ok ? 0U : 1U;
                g_swd_diag.max31865.scan_count++;
                g_swd_diag.active_mask |= SWD_DIAG_MASK_MAX31865;
                s_state = POLL_MAX_DWELL;
            }
            break;
        }

        case POLL_MAX_DWELL:
            if ((now_ms - s_t0) >= 200U) {
                s_ch    = (uint8_t)((s_ch + 1U) % MAX31865_SENSOR_COUNT);
                s_state = POLL_MAX_START;
            }
            break;
    }
    return changed;
}

bool SWD_Diag_PollDs18b20(uint32_t now_ms) {
    typedef enum {
        POLL_DS_IDLE = 0,
        POLL_DS_WAIT_CONVERT
    } PollDsState_t;

    static PollDsState_t s_state = POLL_DS_IDLE;
    static uint32_t      s_t0    = 0U;
    static uint32_t      s_last  = 0U;
    static uint8_t       s_rom[8] = {0};
    static bool          s_rom_ok = false;
    bool changed = false;

    switch (s_state) {
        case POLL_DS_IDLE:
            if ((now_ms - s_last) >= 1000U) {
                uint8_t pin_idle = (LPC_GPIO0->FIOPIN & (1U << DS18B20_PIN)) ? 1U : 0U;
                s_rom_ok = DS18B20_ReadROM(s_rom);
                if (DS18B20_Reset()) {
                    DS18B20_WriteByte(0xCC);
                    DS18B20_WriteByte(0x44);
                    s_t0    = now_ms;
                    s_state = POLL_DS_WAIT_CONVERT;
                } else {
                    uint8_t empty_sp[9] = {0};
                    changed = ds18b20_commit_sample(pin_idle, s_rom_ok, s_rom, false, false, empty_sp, 0.0f);
                    s_last = now_ms;
                }
            }
            break;

        case POLL_DS_WAIT_CONVERT:
            if ((now_ms - s_t0) >= 760U) {
                uint8_t pin_idle = (LPC_GPIO0->FIOPIN & (1U << DS18B20_PIN)) ? 1U : 0U;
                uint8_t sp[9] = {0};
                float temp_c = 0.0f;
                bool sp_ok = DS18B20_ReadScratchpad(sp, &temp_c);
                changed = ds18b20_commit_sample(pin_idle, s_rom_ok, s_rom, true, sp_ok, sp, temp_c);
                s_last  = now_ms;
                s_state = POLL_DS_IDLE;
            }
            break;
    }
    return changed;
}

bool SWD_Diag_PollEeprom(uint32_t now_ms) {
    static uint32_t s_last_ms = 0U;
    if ((now_ms - s_last_ms) < 500U) {
        return false;
    }
    s_last_ms = now_ms;

    uint32_t before = g_swd_diag.eeprom.change_count;
    if ((g_swd_diag.active_mask & SWD_DIAG_MASK_EEPROM) &&
        (g_swd_diag.eeprom.detected == 1U) &&
        (g_swd_diag.eeprom.dev_addr >= EEPROM_24C256_ADDR_MIN) &&
        (g_swd_diag.eeprom.dev_addr <= EEPROM_24C256_ADDR_MAX)) {
        bool sda = false, scl = false;
        EEPROM_CheckBusIdle(&sda, &scl);
        uint8_t sda_u = sda ? 1U : 0U;
        uint8_t scl_u = scl ? 1U : 0U;
        bool ack = EEPROM_Probe(g_swd_diag.eeprom.dev_addr);
        if (ack && sda_u == 1U && scl_u == 1U) {
            g_swd_diag.eeprom.sda_idle      = sda_u;
            g_swd_diag.eeprom.scl_idle      = scl_u;
            g_swd_diag.eeprom.last_i2c_stat = EEPROM_GetLastI2CStatus();
            return false;
        }
    }
    SWD_Diag_RefreshEeprom(false);
    return (g_swd_diag.eeprom.change_count != before);
}

bool SWD_Diag_PollIo(uint32_t now_ms) {
    static uint32_t s_last_ms = 0U;
    if ((now_ms - s_last_ms) < 50U) {
        return false;
    }
    s_last_ms = now_ms;

    uint32_t before = g_swd_diag.io.change_count;
    SWD_Diag_RefreshIo();
    return (g_swd_diag.io.change_count != before);
}

static bool p130_commit_adc(bool ok, uint16_t raw, uint16_t mn, uint16_t mx, uint32_t mv, float v) {
    bool changed = false;
    volatile SWD_P130Diag_t *p = &g_swd_diag.p130;

    if (g_swd_diag.active_mask & SWD_DIAG_MASK_P130) {
        int32_t diff = (int32_t)raw - (int32_t)p->prev_adc_raw;
        if (diff < 0) diff = -diff;
        if ((p->mode != (uint8_t)P130_MODE_ADC) || (p->adc_valid != (ok ? 1U : 0U)) || (diff >= 16)) {
            p->change_count++;
            p->last_change_ms = ms_ticks;
            g_swd_diag.total_change_count++;
            changed = true;
        }
    }

    p->mode         = (uint8_t)P130_MODE_ADC;
    p->adc_valid    = ok ? 1U : 0U;
    p->adc_raw      = raw;
    p->adc_min      = mn;
    p->adc_max      = mx;
    p->adc_mv       = mv;
    p->adc_volts    = v;
    p->prev_adc_raw = raw;
    p->sample_count++;
    g_swd_diag.active_mask |= SWD_DIAG_MASK_P130;
    return changed;
}

static bool p130_commit_ds28(uint8_t pin_idle, bool rom_ok, const uint8_t rom[8],
                             bool present, bool sp_ok, const uint8_t sp[9], float temp_c) {
    bool changed = false;
    volatile SWD_P130Diag_t *p = &g_swd_diag.p130;

    if (g_swd_diag.active_mask & SWD_DIAG_MASK_P130) {
        if ((p->mode != (uint8_t)P130_MODE_DS28) ||
            (p->prev_ds_presence != (present ? 1U : 0U)) ||
            (p->prev_ds_sp_ok != (sp_ok ? 1U : 0U))) {
            p->change_count++;
            p->last_change_ms = ms_ticks;
            g_swd_diag.total_change_count++;
            changed = true;
        }
    }

    p->mode             = (uint8_t)P130_MODE_DS28;
    p->ds_pin_idle      = pin_idle;
    p->ds_presence_ok   = present ? 1U : 0U;
    p->ds_rom_ok        = rom_ok ? 1U : 0U;
    p->ds_scratchpad_ok = sp_ok ? 1U : 0U;
    p->prev_ds_presence = p->ds_presence_ok;
    p->prev_ds_sp_ok    = p->ds_scratchpad_ok;

    for (uint8_t i = 0U; i < 8U; i++) p->ds_rom[i] = rom[i];
    for (uint8_t i = 0U; i < 9U; i++) p->ds_scratchpad[i] = sp[i];

    if (sp_ok) {
        uint8_t res_cfg = (uint8_t)((sp[4] >> 5) & 0x03U);
        p->ds_res_bits = (uint8_t)(9U + res_cfg);
        p->ds_temp_c   = temp_c;
        p->ds_temp_mc  = (int32_t)(temp_c * 1000.0f);
    } else {
        p->ds_res_bits = 0U;
    }

    p->sample_count++;
    g_swd_diag.active_mask |= SWD_DIAG_MASK_P130;
    return changed;
}

void SWD_Diag_RefreshP130(P130_Mode_t mode, bool ds_do_convert) {
    P130_SetMode(mode);
    if (mode == P130_MODE_DS28) {
        uint8_t pin_idle = (LPC_GPIO1->FIOPIN & (1U << P130_TEST_PIN)) ? 1U : 0U;
        uint8_t rom[8]   = {0};
        uint8_t sp[9]    = {0};
        float temp_c     = 0.0f;

        bool rom_ok  = P130_Ds28_ReadRom(rom);
        bool present = rom_ok || P130_Ds28_Reset();
        bool sp_ok   = false;
        if (present) {
            if (ds_do_convert && P130_Ds28_StartConvert()) {
                swd_delay_ms(760U);
            }
            sp_ok = P130_Ds28_ReadScratchpad(sp, &temp_c);
        }
        (void)p130_commit_ds28(pin_idle, rom_ok, rom, present, sp_ok, sp, temp_c);
    } else {
        uint16_t avg = 0U, mn = 0U, mx = 0U;
        uint32_t mv = 0U;
        float volts = 0.0f;
        bool ok = P130_Adc_ReadAvg(16U, &avg, &mn, &mx, &mv, &volts);
        (void)p130_commit_adc(ok, avg, mn, mx, mv, volts);
    }
    SWD_Diag_Heartbeat();
}

bool SWD_Diag_PollP130(uint32_t now_ms) {
    typedef enum {
        POLL_P130_IDLE = 0,
        POLL_P130_DS_WAIT
    } poll_p130_state_t;

    static poll_p130_state_t s_state = POLL_P130_IDLE;
    static uint32_t s_last_ms        = 0U;
    static uint32_t s_t0             = 0U;
    static uint8_t  s_rom[8]         = {0};
    static bool     s_rom_ok         = false;

    /* Cho phép Live Studio đổi mode live qua SWD bằng cách ghi g_swd_diag.p130.mode (0=ADC, 1=DS28) */
    if ((g_swd_diag.active_mask & SWD_DIAG_MASK_P130) &&
        (g_swd_diag.p130.mode <= (uint8_t)P130_MODE_DS28) &&
        ((P130_Mode_t)g_swd_diag.p130.mode != P130_GetMode())) {
        P130_SetMode((P130_Mode_t)g_swd_diag.p130.mode);
        s_state = POLL_P130_IDLE;
    }

    if (P130_GetMode() == P130_MODE_ADC) {
        if ((now_ms - s_last_ms) < 200U) {
            return false;
        }
        s_last_ms = now_ms;
        uint16_t avg = 0U, mn = 0U, mx = 0U;
        uint32_t mv = 0U;
        float volts = 0.0f;
        bool ok = P130_Adc_ReadAvg(16U, &avg, &mn, &mx, &mv, &volts);
        return p130_commit_adc(ok, avg, mn, mx, mv, volts);
    }

    bool changed = false;
    switch (s_state) {
        case POLL_P130_IDLE:
            if ((now_ms - s_last_ms) >= 1000U) {
                uint8_t pin_idle = (LPC_GPIO1->FIOPIN & (1U << P130_TEST_PIN)) ? 1U : 0U;
                s_rom_ok = P130_Ds28_ReadRom(s_rom);
                if (P130_Ds28_StartConvert()) {
                    s_t0    = now_ms;
                    s_state = POLL_P130_DS_WAIT;
                } else {
                    uint8_t empty_sp[9] = {0};
                    changed   = p130_commit_ds28(pin_idle, s_rom_ok, s_rom, false, false, empty_sp, 0.0f);
                    s_last_ms = now_ms;
                }
            }
            break;

        case POLL_P130_DS_WAIT:
            if ((now_ms - s_t0) >= 760U) {
                uint8_t pin_idle = (LPC_GPIO1->FIOPIN & (1U << P130_TEST_PIN)) ? 1U : 0U;
                uint8_t sp[9] = {0};
                float temp_c = 0.0f;
                bool sp_ok = P130_Ds28_ReadScratchpad(sp, &temp_c);
                changed    = p130_commit_ds28(pin_idle, s_rom_ok, s_rom, true, sp_ok, sp, temp_c);
                s_last_ms  = now_ms;
                s_state    = POLL_P130_IDLE;
            }
            break;
    }
    return changed;
}

static bool uart_sync_port_diag(volatile SWD_UartPortDiag_t *dst, const Protocol_UartPortDiag_t *src, bool init_ok) {
    bool changed = false;
    uint8_t init_u = init_ok ? 1U : 0U;

    if ((dst->tx_frames != src->tx_frames) ||
        (dst->rx_frames_ok != src->rx_frames_ok) ||
        (dst->rx_frames_err != src->rx_frames_err) ||
        (dst->init_ok != init_u)) {
        changed = true;
    }

    dst->init_ok       = init_u;
    dst->last_cmd      = (uint8_t)src->last_cmd;
    dst->last_fc       = src->last_fc;
    dst->last_len      = src->last_len;
    dst->tx_frames     = src->tx_frames;
    dst->rx_frames_ok  = src->rx_frames_ok;
    dst->rx_frames_err = src->rx_frames_err;
    dst->rx_bytes      = src->rx_bytes;
    dst->last_rx_ms    = src->last_rx_ms;

    for (size_t i = 0U; i < sizeof(dst->last_payload); i++) {
        dst->last_payload[i] = src->last_payload[i];
        if (src->last_payload[i] == '\0') {
            break;
        }
    }
    dst->last_payload[sizeof(dst->last_payload) - 1U] = '\0';
    return changed;
}

void SWD_Diag_RefreshUart(void) {
    bool u1_ok = ((LPC_SC->PCONP & (1U << 4)) != 0U) && ((LPC_UART1->LCR & 0x03U) == 0x03U);
    bool u2_ok = ((LPC_SC->PCONP & (1U << 24)) != 0U) && ((LPC_UART2->LCR & 0x03U) == 0x03U);

    bool c1 = uart_sync_port_diag(&g_swd_diag.uart.uart1, Protocol_GetUart1Diag(), u1_ok);
    bool c2 = uart_sync_port_diag(&g_swd_diag.uart.uart2, Protocol_GetUart2Diag(), u2_ok);

    if ((g_swd_diag.active_mask & SWD_DIAG_MASK_UART) && (c1 || c2)) {
        g_swd_diag.uart.change_count++;
        g_swd_diag.uart.last_change_ms = ms_ticks;
        g_swd_diag.total_change_count++;
    }

    g_swd_diag.active_mask |= SWD_DIAG_MASK_UART;
}

bool SWD_Diag_PollUart(uint32_t now_ms) {
    static uint32_t s_last_ms = 0U;
    Protocol_ProcessRx();

    if ((now_ms - s_last_ms) < 50U) {
        return false;
    }
    s_last_ms = now_ms;

    uint32_t before = g_swd_diag.uart.change_count;
    SWD_Diag_RefreshUart();
    return (g_swd_diag.uart.change_count != before);
}

void SWD_Diag_RefreshP25(void) {
    P25_IrqState_t snap;
    P25_GetSnapshot(&snap);
    uint8_t cur_level = P25_ReadLevel();

    volatile SWD_P25Diag_t *p = &g_swd_diag.p25;
    if (g_swd_diag.active_mask & SWD_DIAG_MASK_P25) {
        if ((p->irq_count != snap.irq_count) ||
            (p->pin_level != cur_level) ||
            (p->fault_latched != snap.fault_latched) ||
            (p->armed != snap.armed)) {
            p->change_count++;
            p->last_change_ms = ms_ticks;
            g_swd_diag.total_change_count++;
        }
    }

    p->armed          = snap.armed;
    p->pull_mode      = snap.pull_mode;
    p->pin_level      = cur_level;
    p->expected_level = snap.expected_level;
    p->fault_latched  = snap.fault_latched;
    p->last_edge      = snap.last_edge;
    p->last_level     = snap.last_level;
    p->irq_count      = snap.irq_count;
    p->last_irq_ms    = snap.last_irq_ms;

    g_swd_diag.active_mask |= SWD_DIAG_MASK_P25;
}

bool SWD_Diag_PollP25(uint32_t now_ms) {
    static uint32_t s_last_ms = 0U;
    P25_IrqState_t snap;
    P25_GetSnapshot(&snap);

    bool irq_changed = ((g_swd_diag.active_mask & SWD_DIAG_MASK_P25) == 0U) ||
                       (g_swd_diag.p25.irq_count != snap.irq_count) ||
                       (g_swd_diag.p25.fault_latched != snap.fault_latched);
    if (!irq_changed && (now_ms - s_last_ms) < 50U) {
        return false;
    }
    s_last_ms = now_ms;

    uint32_t before = g_swd_diag.p25.change_count;
    SWD_Diag_RefreshP25();
    return (g_swd_diag.p25.change_count != before);
}
