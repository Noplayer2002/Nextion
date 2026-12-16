#include "hw_test_suite.h"
#include "uart_debug.h"
#include "heater.h"
#include "ds18b20.h"
#include "max31865.h"
#include "eeprom_24c256.h"
#include "protocol_lpc.h"
#include "hmi_bridge.h"
#include <stdio.h>

HWTest_Config_t g_hw_test_cfg = {
    .led_count            = 5U,
    .led_ms               = 300U,
    .fan_ms               = 1500U,
    .drain_ms             = 8000U,
    .pump_ms                = 800U,
    .heater_ms              = 1500U,
    .heater_pwm_duty        = 50U,
    .heater_outer_period_ms = 1000U,
    .heater_outer_on_ms     = 500U,
    .heater_outer_enabled   = false,
    .pt_offset_ohm          = MAX31865_WIRE_OFFSET_OHM,
    .pt_delay_ms          = MAX31865_DRDY_TIMEOUT_MS,
    .auto_poll_enabled    = true,
    .event_print_enabled  = false,
    .hmi_bridge_enabled   = false,
    .hmi_use_hw_sensors   = false,
    .esp_telem_enabled    = false,
    .uart_monitor_enabled = true
};

const uint8_t g_hw_pump_pins[5] = {
    PUMP1_PIN, PUMP2_PIN, PUMP3_PIN, PUMP4_PIN, PUMP5_PIN
};

static uint32_t s_heater_outer_start_ms  = 0U;
static bool     s_heater_outer_window_on = false;

static void hw_delay_ms(uint32_t ms) {
    uint32_t start = ms_ticks;
    while ((ms_ticks - start) < ms) {
        __NOP();
    }
}

static bool hw_wait_ms(uint32_t ms, bool abort_on_uart) {
    uint32_t start = ms_ticks;
    while ((ms_ticks - start) < ms) {
        if (abort_on_uart && UART3_HasChar()) {
            int ch = UART3_GetChar();
            if (ch != '\n') {
                return false;
            }
        }
        __NOP();
    }
    return true;
}

static void hw_fmt_f2(char *buf, size_t sz, float val) {
    int32_t scaled = (int32_t)(val >= 0.0f ? (val * 100.0f + 0.5f) : (val * 100.0f - 0.5f));
    int32_t whole  = scaled / 100;
    int32_t frac   = scaled % 100;
    if (frac < 0) frac = -frac;
    if (scaled < 0 && whole == 0) {
        snprintf(buf, sz, "-0.%02ld", (long)frac);
    } else {
        snprintf(buf, sz, "%ld.%02ld", (long)whole, (long)frac);
    }
}

void HWTest_InitLedsAndFan(void) {
    LPC_PINCON->PINSEL1 &= ~((3U << 2) | (3U << 4));
    LPC_PINCON->PINMODE1 |= ((3U << 2) | (3U << 4));
    LPC_PINCON->PINMODE_OD0 &= ~((1U << LED_RUN_PIN) | (1U << LED_FAULT_PIN));
    LPC_GPIO0->FIOCLR = (1U << LED_RUN_PIN) | (1U << LED_FAULT_PIN);
    LPC_GPIO0->FIODIR |= (1U << LED_RUN_PIN) | (1U << LED_FAULT_PIN);
    LPC_GPIO0->FIOCLR = (1U << LED_RUN_PIN) | (1U << LED_FAULT_PIN);

    LPC_PINCON->PINSEL3 &= ~(3U << 26);
    LPC_PINCON->PINMODE3 |= (3U << 26);
    LPC_PINCON->PINMODE_OD1 &= ~(1U << FAN_PIN);
    LPC_GPIO1->FIOCLR = (1U << FAN_PIN);
    LPC_GPIO1->FIODIR |= (1U << FAN_PIN);
    LPC_GPIO1->FIOCLR = (1U << FAN_PIN);
}

void HWTest_InitDrainValve(void) {
    LPC_PINCON->PINSEL2 &= ~(3U << 20);
    LPC_PINCON->PINMODE2 |= (3U << 20);
    LPC_PINCON->PINMODE_OD1 &= ~(1U << DRAIN_VALVE_PIN);
    LPC_GPIO1->FIOCLR = (1U << DRAIN_VALVE_PIN);
    LPC_GPIO1->FIODIR |= (1U << DRAIN_VALVE_PIN);
    LPC_GPIO1->FIOCLR = (1U << DRAIN_VALVE_PIN);
}

void HWTest_InitPumps(void) {
    const uint32_t pump_pinsel_mask = (3U << 2) | (3U << 4) | (3U << 6) | (3U << 8) | (3U << 12);
    LPC_PINCON->PINSEL4 &= ~pump_pinsel_mask;
    LPC_PINCON->PINMODE4 |= pump_pinsel_mask;
    LPC_PINCON->PINMODE_OD2 &= ~PUMP_PINS_MASK;
    LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
    LPC_GPIO2->FIODIR |= PUMP_PINS_MASK;
    LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
}

void HWTest_InitWaterLevel(void) {
    LPC_PINCON->PINSEL4 &= ~((3U << 14) | (3U << 16) | (3U << 18));
#if WATER_LVL_ACTIVE_LOW
    LPC_PINCON->PINMODE4 &= ~((3U << 14) | (3U << 16) | (3U << 18));
#else
    LPC_PINCON->PINMODE4 |= ((3U << 14) | (3U << 16) | (3U << 18));
#endif
    LPC_GPIO2->FIODIR &= ~WATER_LVL_PINS_MASK;
}

void HWTest_InitP25Guard(bool arm_irq) {
    P25_Init(arm_irq);
}

void HWTest_StopAllActuators(void) {
    g_hw_test_cfg.heater_outer_enabled = false;
    s_heater_outer_window_on           = false;
    Heater_Stop();
    LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
    LPC_GPIO1->FIOCLR = (1U << FAN_PIN) | (1U << DRAIN_VALVE_PIN);
    LPC_GPIO0->FIOCLR = (1U << LED_RUN_PIN) | (1U << LED_FAULT_PIN);
    SWD_Diag_RefreshIo();
}

void HWTest_HeaterDualSet(uint8_t pwm_duty, uint32_t period_ms, uint32_t on_ms, bool enable) {
    if (pwm_duty > 100U) {
        pwm_duty = 100U;
    }
    if (period_ms < 20U) {
        period_ms = 20U;
    }
    if (on_ms > period_ms) {
        on_ms = period_ms;
    }

    g_hw_test_cfg.heater_pwm_duty        = pwm_duty;
    g_hw_test_cfg.heater_outer_period_ms = period_ms;
    g_hw_test_cfg.heater_outer_on_ms     = on_ms;
    g_hw_test_cfg.heater_outer_enabled   = enable;
    s_heater_outer_start_ms              = ms_ticks;

    if (enable) {
        s_heater_outer_window_on = false;
        HWTest_HeaterDualProcess(s_heater_outer_start_ms);
    } else {
        s_heater_outer_window_on = false;
        Heater_Stop();
        SWD_Diag_RefreshIo();
    }
}

void HWTest_HeaterDualStop(void) {
    g_hw_test_cfg.heater_outer_enabled = false;
    s_heater_outer_window_on           = false;
    Heater_Stop();
    SWD_Diag_RefreshIo();
}

bool HWTest_HeaterDualIsWindowOn(void) {
    return s_heater_outer_window_on;
}

void HWTest_HeaterDualProcess(uint32_t now_ms) {
    if (!g_hw_test_cfg.heater_outer_enabled) {
        return;
    }

    uint32_t period_ms = (g_hw_test_cfg.heater_outer_period_ms >= 20U)
                             ? g_hw_test_cfg.heater_outer_period_ms
                             : 20U;
    uint32_t on_ms = g_hw_test_cfg.heater_outer_on_ms;
    if (on_ms > period_ms) {
        on_ms = period_ms;
    }

    if ((int32_t)(now_ms - s_heater_outer_start_ms) < 0) {
        return;
    }

    uint32_t elapsed = now_ms - s_heater_outer_start_ms;
    if (elapsed >= period_ms) {
        s_heater_outer_start_ms += (elapsed / period_ms) * period_ms;
        elapsed = now_ms - s_heater_outer_start_ms;
    }

    bool want_on = (on_ms > 0U) && (g_hw_test_cfg.heater_pwm_duty > 0U) && (elapsed < on_ms);
    uint8_t target_duty = want_on ? g_hw_test_cfg.heater_pwm_duty : 0U;

    if (Heater_GetDuty() != target_duty || s_heater_outer_window_on != want_on) {
        s_heater_outer_window_on = want_on;
        Heater_SetDuty(target_duty);
        SWD_Diag_RefreshIo();
    }
}

static void hw_uart_rx_monitor_cb(uint8_t uart_port, char cmd, uint8_t fc,
                                  uint8_t len, const char *payload, bool lrc_ok) {
    if (!g_hw_test_cfg.uart_monitor_enabled || ((LPC_SC->PCONP & (1U << 25)) == 0U)) {
        return;
    }
    const char *src_name = (uart_port == 1U) ? "HMI/UART1" : "ESP32/UART2";
    if (lrc_ok) {
        UART3_Printf("\n[UART%u RX <- %s] Cmd=%c FC=0x%02X Len=%u Payload=\"",
                     (unsigned int)uart_port, src_name, cmd, (unsigned int)fc,
                     (unsigned int)len);
        UART3_SendString(payload ? payload : "");
        UART3_SendString("\"");
        if (uart_port == 1U && cmd == 'W' && fc >= 0x40U && fc <= 0x44U && len == 4U) {
            UART3_SendString(" (Auto Readback Echo)");
        }
        UART3_SendString("\n");
    } else {
        UART3_Printf("\n[UART%u RX ERR] Frame/LRC invalid: \"", (unsigned int)uart_port);
        UART3_SendString(payload ? payload : "");
        UART3_SendString("\"\n");
    }
}

void HWTest_InitUarts(uint32_t baudrate) {
    UART1_Init(baudrate);
    Protocol_Init(baudrate);
    HMI_BridgeInit(ms_ticks);
    Protocol_ResetDiag();
    Protocol_SetRxCallback(hw_uart_rx_monitor_cb);
    g_swd_diag.uart.hmi_bridge_on = g_hw_test_cfg.hmi_bridge_enabled ? 1U : 0U;
    g_swd_diag.uart.esp_telem_on  = g_hw_test_cfg.esp_telem_enabled ? 1U : 0U;
}

void HWTest_InitAllPeripherals(void) {
    HWTest_InitLedsAndFan();
    HWTest_InitDrainValve();
    HWTest_InitPumps();
    HWTest_InitWaterLevel();
    HWTest_InitP25Guard(true);
    Heater_Init();
    DS18B20_Init();
    MAX31865_Init();
    EEPROM_Init(EEPROM_I2C_DEFAULT_HZ);
    P130_Init(P130_MODE_ADC);
    SWD_Diag_Init();
    HWTest_InitUarts(115200U);
    SWD_Diag_RefreshUart();
    SWD_Diag_RefreshP25();
    HWTest_StopAllActuators();
}

uint8_t HWTest_ReadWaterLevel(bool *l1, bool *l2, bool *l3) {
    SWD_Diag_RefreshIo();
    bool w1 = (g_swd_diag.io.water_lvl1 != 0U);
    bool w2 = (g_swd_diag.io.water_lvl2 != 0U);
    bool w3 = (g_swd_diag.io.water_lvl3 != 0U);
    if (l1) *l1 = w1;
    if (l2) *l2 = w2;
    if (l3) *l3 = w3;
    return g_swd_diag.io.water_level;
}

void HWTest_ReadAndPrintPt1000Ch(uint8_t ch, uint8_t *out_fault) {
    SWD_Diag_RefreshMax31865(ch, true, g_hw_test_cfg.pt_delay_ms, g_hw_test_cfg.pt_offset_ohm);
    const volatile SWD_Max31865Ch_t *c = &g_swd_diag.max31865.ch[ch];

    char r_str[16], t_str[16];
    hw_fmt_f2(r_str, sizeof(r_str), c->r_ohm);
    hw_fmt_f2(t_str, sizeof(t_str), c->temp_c);
    UART3_Printf("  [PT1000 CH%u] ADC=0x%04X | R=%s T=%sC | DRDY=%s(%ums) | %02X %02X %02X %02X\n",
                 ch, c->adc_15bit, r_str, t_str,
                 c->drdy_ready ? "OK" : "TO", (unsigned int)c->conv_ms,
                 c->regs[0], c->regs[1], c->regs[2], c->regs[7]);
    if (out_fault) *out_fault = c->regs[7];
}

bool HWTest_RunLeds(bool abort_on_uart) {
    bool pass = true;
    UART3_Printf("[RUN leds] Nhay luan phien Xanh(P0.18)/Do(P0.17) %u lan, %u ms/pha...\n",
                 (unsigned int)g_hw_test_cfg.led_count, (unsigned int)g_hw_test_cfg.led_ms);

    for (uint32_t i = 0U; i < g_hw_test_cfg.led_count; i++) {
        LPC_GPIO0->FIOSET = (1U << LED_RUN_PIN);
        LPC_GPIO0->FIOCLR = (1U << LED_FAULT_PIN);
        hw_delay_ms(2U);
        if ((LPC_GPIO0->FIOPIN & (1U << LED_RUN_PIN)) == 0U) pass = false;
        SWD_Diag_RefreshIo();
        if (!hw_wait_ms(g_hw_test_cfg.led_ms, abort_on_uart)) break;

        LPC_GPIO0->FIOCLR = (1U << LED_RUN_PIN);
        LPC_GPIO0->FIOSET = (1U << LED_FAULT_PIN);
        hw_delay_ms(2U);
        if ((LPC_GPIO0->FIOPIN & (1U << LED_FAULT_PIN)) == 0U) pass = false;
        SWD_Diag_RefreshIo();
        if (!hw_wait_ms(g_hw_test_cfg.led_ms, abort_on_uart)) break;
    }

    LPC_GPIO0->FIOCLR = (1U << LED_RUN_PIN) | (1U << LED_FAULT_PIN);
    SWD_Diag_RefreshIo();
    UART3_Printf("[RESULT leds] %s\n", pass ? "PASS" : "FAIL");
    return pass;
}

static bool run_port1_output_test(const char *tag, const char *label, uint8_t pin,
                                  uint32_t hold_ms, bool abort_on_uart) {
    bool pass = true;
    const uint32_t pin_mask = (1U << pin);
    const uint32_t pinsel_bits = (pin < 16U)
        ? ((LPC_PINCON->PINSEL2 >> (pin * 2U)) & 0x03U)
        : ((LPC_PINCON->PINSEL3 >> ((pin - 16U) * 2U)) & 0x03U);

    UART3_Printf("[RUN %s] Bat dau test %s (hold=%u ms)...\n",
                 tag, label, (unsigned int)hold_ms);

    if (pinsel_bits != 0U || (LPC_PINCON->PINMODE_OD1 & pin_mask) != 0U ||
        (LPC_GPIO1->FIODIR & pin_mask) == 0U) {
        pass = false;
    }

    LPC_GPIO1->FIOCLR = pin_mask;
    hw_delay_ms(2U);
    if ((LPC_GPIO1->FIOPIN & pin_mask) != 0U) pass = false;

    LPC_GPIO1->FIOSET = pin_mask;
    hw_delay_ms(5U);
    if ((LPC_GPIO1->FIOPIN & pin_mask) == 0U) pass = false;
    SWD_Diag_RefreshIo();
    UART3_Printf("  -> %s: ON\n", label);

    if (!hw_wait_ms(hold_ms, abort_on_uart)) {
        LPC_GPIO1->FIOCLR = pin_mask;
        SWD_Diag_RefreshIo();
        UART3_Printf("  [ABORT] Nguoi dung ngat som.\n");
        return false;
    }

    LPC_GPIO1->FIOCLR = pin_mask;
    hw_delay_ms(5U);
    if ((LPC_GPIO1->FIOPIN & pin_mask) != 0U) pass = false;
    SWD_Diag_RefreshIo();
    UART3_Printf("  -> %s: OFF\n", label);
    UART3_Printf("[RESULT %s] %s\n", tag, pass ? "PASS" : "FAIL");
    return pass;
}

bool HWTest_RunFan(bool abort_on_uart) {
    return run_port1_output_test("fan", "Quat P1.29", FAN_PIN, g_hw_test_cfg.fan_ms, abort_on_uart);
}

bool HWTest_RunDrain(bool abort_on_uart) {
    HWTest_InitDrainValve();
    return run_port1_output_test("drain", "Van Drain P1.10", DRAIN_VALVE_PIN, g_hw_test_cfg.drain_ms, abort_on_uart);
}

bool HWTest_RunPumps(bool abort_on_uart) {
    bool pass = true;
    const uint32_t pinsel4_pump_mask = (3U << 2) | (3U << 4) | (3U << 6) | (3U << 8) | (3U << 12);
    UART3_Printf("[RUN pumps] Bat dau test 5 bom (hold=%u ms/bom)...\n",
                 (unsigned int)g_hw_test_cfg.pump_ms);

    HWTest_InitPumps();
    uint8_t wl = HWTest_ReadWaterLevel(NULL, NULL, NULL);
    if (!PUMP_WATER_OK(wl)) {
        LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
        UART3_Printf("  [ERR] water_level=%u <= 1 -> Pumps FAIL (khong bat bom khi thieu nuoc)\n",
                     (unsigned int)wl);
        UART3_Printf("[RESULT pumps] FAIL\n");
        return false;
    }
    if ((LPC_GPIO2->FIODIR & PUMP_PINS_MASK) != PUMP_PINS_MASK) {
        pass = false;
        UART3_Printf("  [ERR] FIODIR mismatch: 0x%03lX != 0x%03lX\n",
                     (unsigned long)(LPC_GPIO2->FIODIR & PUMP_PINS_MASK), (unsigned long)PUMP_PINS_MASK);
    }
    if ((LPC_PINCON->PINSEL4 & pinsel4_pump_mask) != 0U ||
        (LPC_PINCON->PINMODE_OD2 & PUMP_PINS_MASK) != 0U) {
        pass = false;
        UART3_Printf("  [ERR] PINSEL4=0x%08lX OD2=0x%03lX (chua ve GPIO Push-Pull)\n",
                     (unsigned long)LPC_PINCON->PINSEL4, (unsigned long)(LPC_PINCON->PINMODE_OD2 & PUMP_PINS_MASK));
    }
    hw_delay_ms(2U);
    uint32_t off_idle = LPC_GPIO2->FIOPIN & PUMP_PINS_MASK;
    if (off_idle != 0U) {
        pass = false;
        UART3_Printf("  [ERR] Pumps OFF nhung FIOPIN=0x%03lX != 0x000 (cham nguon?)\n",
                     (unsigned long)off_idle);
    }

    for (uint8_t i = 0U; i < 5U; i++) {
        uint32_t mask = (1U << g_hw_pump_pins[i]);
        LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
        LPC_GPIO2->FIOSET = mask;
        hw_delay_ms(5U);
        uint32_t out_latch = LPC_GPIO2->FIOSET & PUMP_PINS_MASK;
        uint32_t cross     = (LPC_GPIO2->FIOPIN & PUMP_PINS_MASK) & ~mask;
        if (out_latch != mask) {
            pass = false;
            UART3_Printf("  [ERR] Bom %u (P2.%u) FIOSET=0x%03lX != 0x%03lX\n",
                         (unsigned int)(i + 1U), (unsigned int)g_hw_pump_pins[i],
                         (unsigned long)out_latch, (unsigned long)mask);
        } else if (cross != 0U) {
            pass = false;
            UART3_Printf("  [ERR] Bom %u (P2.%u) chap sang kenh khac: FIOPIN=0x%03lX\n",
                         (unsigned int)(i + 1U), (unsigned int)g_hw_pump_pins[i],
                         (unsigned long)(LPC_GPIO2->FIOPIN & PUMP_PINS_MASK));
        }
        SWD_Diag_RefreshIo();
        UART3_Printf("  -> Bom %u (P2.%u): ON\n", (unsigned int)(i + 1U), (unsigned int)g_hw_pump_pins[i]);
        if (!hw_wait_ms(g_hw_test_cfg.pump_ms, abort_on_uart)) {
            UART3_Printf("  [ABORT] Nguoi dung ngat som.\n");
            LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
            SWD_Diag_RefreshIo();
            return false;
        }
    }

    LPC_GPIO2->FIOSET = PUMP_PINS_MASK;
    hw_delay_ms(5U);
    SWD_Diag_RefreshIo();
    UART3_Printf("  -> Tat ca 5 bom: ON\n");
    hw_wait_ms(g_hw_test_cfg.pump_ms, abort_on_uart);

    LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
    hw_delay_ms(5U);
    uint32_t actual_off = LPC_GPIO2->FIOPIN & PUMP_PINS_MASK;
    if (actual_off != 0U) {
        pass = false;
        UART3_Printf("  [ERR] All pumps OFF FIOPIN=0x%03lX (expected 0x000)\n",
                     (unsigned long)actual_off);
    }
    SWD_Diag_RefreshIo();
    UART3_Printf("[RESULT pumps] %s\n", pass ? "PASS" : "FAIL");
    return pass;
}

bool HWTest_RunHeater(bool abort_on_uart) {
    bool pass = true;
    const uint32_t duties[4] = {0U, 25U, 50U, 100U};
    UART3_Printf("[RUN heater] Bat dau test PWM1.1 P2.0 (hold=%u ms/nac)...\n",
                 (unsigned int)g_hw_test_cfg.heater_ms);

    HWTest_HeaterDualStop();
    Heater_Init();
    if (Heater_GetDuty() != 0U || LPC_PWM1->MR0 != (SystemCoreClock / HEATER_PWM_FREQ_HZ)) {
        pass = false;
    }

    for (uint8_t i = 0U; i < 4U; i++) {
        Heater_SetDuty(duties[i]);
        uint32_t expected_mr1 = (LPC_PWM1->MR0 * duties[i]) / 100U;
        SWD_Diag_RefreshIo();
        UART3_Printf("  -> Duty=%u%% | MR0=%u | MR1=%u\n",
                     (unsigned int)duties[i], (unsigned int)LPC_PWM1->MR0, (unsigned int)LPC_PWM1->MR1);
        if (Heater_GetDuty() != duties[i] || LPC_PWM1->MR1 != expected_mr1) {
            pass = false;
        }
        if (duties[i] > 0U && !hw_wait_ms(g_hw_test_cfg.heater_ms, abort_on_uart)) {
            UART3_Printf("  [ABORT] Nguoi dung ngat som.\n");
            HWTest_HeaterDualStop();
            return false;
        }
    }

    /* Bước 2: Test Duty 2 tầng (Tầng 1 PWM % + Tầng 2 chu kỳ phần mềm ngoài) trong 2 chu kỳ */
    uint8_t  pwm_duty  = g_hw_test_cfg.heater_pwm_duty;
    uint32_t period_ms = (g_hw_test_cfg.heater_outer_period_ms >= 20U)
                             ? g_hw_test_cfg.heater_outer_period_ms
                             : 1000U;
    uint32_t on_ms     = (g_hw_test_cfg.heater_outer_on_ms <= period_ms)
                             ? g_hw_test_cfg.heater_outer_on_ms
                             : period_ms;
    uint32_t total_ms  = period_ms * 2U;

    UART3_Printf("  [DUAL] Test 2 tang: PWM=%u%% | T_ngoai=%lums | ON=%lums (2 chu ky)...\n",
                 (unsigned int)pwm_duty, (unsigned long)period_ms, (unsigned long)on_ms);

    HWTest_HeaterDualSet(pwm_duty, period_ms, on_ms, true);
    bool seen_on  = false;
    bool seen_off = false;
    bool prev_win = !HWTest_HeaterDualIsWindowOn();
    uint32_t t0   = ms_ticks;

    while ((ms_ticks - t0) < total_ms) {
        if (abort_on_uart && UART3_HasChar()) {
            int ch = UART3_GetChar();
            if (ch != '\n') {
                UART3_Printf("  [ABORT] Nguoi dung ngat som.\n");
                HWTest_HeaterDualStop();
                return false;
            }
        }
        HWTest_HeaterDualProcess(ms_ticks);
        bool cur_win = HWTest_HeaterDualIsWindowOn();
        if (cur_win) {
            seen_on = true;
            if (Heater_GetDuty() != pwm_duty) pass = false;
        } else {
            seen_off = true;
            if (Heater_GetDuty() != 0U || LPC_PWM1->MR1 != 0U) pass = false;
        }
        if (cur_win != prev_win) {
            prev_win = cur_win;
            UART3_Printf("  -> Dual Window=%s | PWM_Duty=%u%% | MR1=%lu\n",
                         cur_win ? "ON" : "OFF",
                         (unsigned int)Heater_GetDuty(),
                         (unsigned long)LPC_PWM1->MR1);
        }
        __NOP();
    }

    if (on_ms > 0U && pwm_duty > 0U && !seen_on) {
        pass = false;
    }
    if (on_ms < period_ms && !seen_off) {
        pass = false;
    }

    HWTest_HeaterDualStop();
    if (Heater_GetDuty() != 0U || LPC_PWM1->MR1 != 0U) pass = false;
    UART3_Printf("[RESULT heater] %s\n", pass ? "PASS" : "FAIL");
    return pass;
}

bool HWTest_RunWater(void) {
    bool pass = ((LPC_GPIO2->FIODIR & WATER_LVL_PINS_MASK) == 0U);
    bool w1 = false, w2 = false, w3 = false;
    uint8_t lvl = HWTest_ReadWaterLevel(&w1, &w2, &w3);
    uint32_t p2 = LPC_GPIO2->FIOPIN;

    UART3_Printf("[RUN water] Raw P2.7=%d P2.8=%d P2.9=%d | CoNuoc: L1=%d L2=%d L3=%d | Muc=%u/3\n",
                 (p2 & (1U << WATER_LVL1_PIN)) ? 1 : 0,
                 (p2 & (1U << WATER_LVL2_PIN)) ? 1 : 0,
                 (p2 & (1U << WATER_LVL3_PIN)) ? 1 : 0,
                 w1 ? 1 : 0, w2 ? 1 : 0, w3 ? 1 : 0, lvl);
    if ((w3 && (!w2 || !w1)) || (w2 && !w1)) {
        UART3_Printf("  [WARN] Trang thai phao bat thuong (phao cao bao nuoc nhung phao thap can).\n");
    }
    UART3_Printf("[RESULT water] %s\n", pass ? "PASS" : "FAIL");
    return pass;
}

bool HWTest_RunDs18b20(void) {
    const uint8_t rom_vec[8] = {0x02, 0x1C, 0xB8, 0x01, 0x00, 0x00, 0x00, 0xA2};
    bool crc_vec_ok = (DS18B20_CRC8(rom_vec, 8) == 0x00U);

    SWD_Diag_RefreshDs18b20(true);
    bool present = (g_swd_diag.ds18b20.presence_ok != 0U);
    bool read_ok = (g_swd_diag.ds18b20.scratchpad_ok != 0U);
    float temp_c = g_swd_diag.ds18b20.temp_c;

    char t_str[16];
    hw_fmt_f2(t_str, sizeof(t_str), temp_c);
    UART3_Printf("[RUN ds18b20] CRC_Vec=%s | Presence=%s | ROM=%s | Read=%s | Temp=%s C\n",
                 crc_vec_ok ? "OK" : "ERR",
                 present ? "YES" : "NO",
                 g_swd_diag.ds18b20.rom_ok ? "OK" : "ERR",
                 read_ok ? "OK" : "ERR",
                 t_str);

    bool pass = crc_vec_ok && present && read_ok && (temp_c > -10.0f && temp_c < 85.0f);
    UART3_Printf("[RESULT ds18b20] %s\n", pass ? "PASS" : "FAIL");
    return pass;
}

bool HWTest_RunMax31865(void) {
    bool pass = true;
    MAX31865_Init();
    SWD_Diag_RefreshMax31865All(g_hw_test_cfg.pt_delay_ms, g_hw_test_cfg.pt_offset_ohm);

    bool drdy_gpio_ok = (((LPC_PINCON->PINSEL3 >> 4) & 0x03U) == 0U) &&
                        ((LPC_GPIO1->FIODIR & (1U << MAX_DRDY_PIN)) == 0U);
    if (!drdy_gpio_ok || g_swd_diag.max31865.spi_ok == 0U) pass = false;

    char off_str[16], toff_str[16];
    hw_fmt_f2(off_str, sizeof(off_str), g_hw_test_cfg.pt_offset_ohm);
    hw_fmt_f2(toff_str, sizeof(toff_str), g_max31865_temp_offset_c);
    UART3_Printf("[RUN max31865] SPI=%02X/%02X | DRDY=%s(%u) | Roff=%s Toff=%sC\n",
                 g_swd_diag.max31865.spi_loopback_55,
                 g_swd_diag.max31865.spi_loopback_aa,
                 drdy_gpio_ok ? "IN" : "ERR",
                 (unsigned int)g_swd_diag.max31865.drdy_level,
                 off_str, toff_str);

    for (uint8_t ch = 0U; ch < MAX31865_SENSOR_COUNT; ch++) {
        const volatile SWD_Max31865Ch_t *c = &g_swd_diag.max31865.ch[ch];
        char r_str[16], t_str[16];
        hw_fmt_f2(r_str, sizeof(r_str), c->r_ohm);
        hw_fmt_f2(t_str, sizeof(t_str), c->temp_c);
        UART3_Printf("  [PT1000 CH%u] ADC=0x%04X | R=%s T=%sC | DRDY=%s(%ums) | %02X %02X %02X %02X\n",
                     ch, c->adc_15bit, r_str, t_str,
                     c->drdy_ready ? "OK" : "TO", (unsigned int)c->conv_ms,
                     c->regs[0], c->regs[1], c->regs[2], c->regs[7]);
        if (c->regs[7] == 0xFFU || c->drdy_ready == 0U) pass = false;
    }

    UART3_Printf("[RESULT max31865] %s\n", pass ? "PASS" : "FAIL");
    return pass;
}

bool HWTest_RunEeprom(void) {
    EEPROM_Init(EEPROM_I2C_DEFAULT_HZ);
    SWD_Diag_RefreshEeprom(true);

    const volatile SWD_EepromDiag_t *e = &g_swd_diag.eeprom;
    UART3_Printf("[RUN eeprom] BusIdle SDA=%u SCL=%u | Found=%u (Addr=0x%02X) | RW=%s | Page=%s | I2STAT=0x%02lX\n",
                 e->sda_idle, e->scl_idle, e->found_count, e->dev_addr,
                 e->rw_test_ok ? "OK" : "FAIL",
                 e->page_test_ok ? "OK" : "FAIL",
                 (unsigned long)e->last_i2c_stat);
    if (e->detected && !e->rw_test_ok) {
        UART3_Printf("  [DETAIL] Stage=%s Dbg=0x%08lX | @0x%04X Wrote=%02X %02X %02X %02X | Read=%02X %02X %02X %02X\n",
                     EEPROM_GetLastFailStage(),
                     (unsigned long)EEPROM_GetLastDebugInfo(),
                     e->test_mem_addr,
                     e->test_wrote[0], e->test_wrote[1], e->test_wrote[2], e->test_wrote[3],
                     e->test_read[0], e->test_read[1], e->test_read[2], e->test_read[3]);
    }

    bool pass = (e->sda_idle == 1U) && (e->scl_idle == 1U) &&
                (e->detected == 1U) && (e->rw_test_ok == 1U) && (e->page_test_ok == 1U);
    UART3_Printf("[RESULT eeprom] %s\n", pass ? "PASS" : "FAIL");
    return pass;
}

static void hw_fmt_f3(char *buf, size_t sz, float val) {
    int32_t scaled = (int32_t)(val >= 0.0f ? (val * 1000.0f + 0.5f) : (val * 1000.0f - 0.5f));
    int32_t whole  = scaled / 1000;
    int32_t frac   = scaled % 1000;
    if (frac < 0) frac = -frac;
    snprintf(buf, sz, "%ld.%03ld", (long)whole, (long)frac);
}

bool HWTest_RunP130Adc(void) {
    SWD_Diag_RefreshP130(P130_MODE_ADC, false);
    const volatile SWD_P130Diag_t *p = &g_swd_diag.p130;

    uint32_t pinsel = (LPC_PINCON->PINSEL3 >> 28) & 0x03U;
    uint32_t pcadc  = (LPC_SC->PCONP >> 12) & 0x01U;
    char v_str[16];
    hw_fmt_f3(v_str, sizeof(v_str), p->adc_volts);

    UART3_Printf("[RUN p130 adc] P1.30(AD0.4) PINSEL3=0x%lX PCADC=%lu | Raw=%u (min=%u max=%u) | V=%lu mV (%s V)\n",
                 (unsigned long)pinsel, (unsigned long)pcadc,
                 (unsigned int)p->adc_raw, (unsigned int)p->adc_min, (unsigned int)p->adc_max,
                 (unsigned long)p->adc_mv, v_str);

    bool pass = (pinsel == 0x03U) && (pcadc == 1U) &&
                (p->adc_valid == 1U) && (p->adc_raw <= P130_ADC_MAX_COUNTS);
    UART3_Printf("[RESULT p130_adc] %s\n", pass ? "PASS" : "FAIL");
    return pass;
}

bool HWTest_RunP130Ds28(void) {
    SWD_Diag_RefreshP130(P130_MODE_DS28, true);
    const volatile SWD_P130Diag_t *p = &g_swd_diag.p130;

    char t_str[16];
    hw_fmt_f2(t_str, sizeof(t_str), p->ds_temp_c);
    UART3_Printf("[RUN p130 ds28] P1.30 Idle=%u | Presence=%u | ROM=%02X %02X %02X %02X %02X %02X %02X %02X (%s) | Temp=%s C (Res=%ubit SP_CRC=%s)\n",
                 p->ds_pin_idle, p->ds_presence_ok,
                 p->ds_rom[0], p->ds_rom[1], p->ds_rom[2], p->ds_rom[3],
                 p->ds_rom[4], p->ds_rom[5], p->ds_rom[6], p->ds_rom[7],
                 p->ds_rom_ok ? "OK" : "FAIL",
                 t_str, p->ds_res_bits, p->ds_scratchpad_ok ? "OK" : "FAIL");

    bool pass = (p->ds_pin_idle == 1U) && (p->ds_presence_ok == 1U) && (p->ds_scratchpad_ok == 1U);
    UART3_Printf("[RESULT p130_ds28] %s\n", pass ? "PASS" : "FAIL");
    return pass;
}

bool HWTest_RunP130(void) {
    if (P130_GetMode() == P130_MODE_DS28) {
        return HWTest_RunP130Ds28();
    }
    return HWTest_RunP130Adc();
}

void HWTest_PrintP25Status(void) {
    SWD_Diag_RefreshP25();
    const volatile SWD_P25Diag_t *p = &g_swd_diag.p25;
    uint32_t mask = (1U << P25_GUARD_PIN);
    uint32_t en_r = (LPC_GPIOINT->IO2IntEnR & mask) ? 1U : 0U;
    uint32_t en_f = (LPC_GPIOINT->IO2IntEnF & mask) ? 1U : 0U;
    UART3_Printf("[P2.5 IRQ] Armed=%u (EnR=%lu EnF=%lu NVIC=%u) | Pull=%s | Pin=%u Exp=%u | Fault=%s\n",
                 (unsigned int)p->armed,
                 (unsigned long)en_r,
                 (unsigned long)en_f,
                 P25_IsNvicEnabled() ? 1U : 0U,
                 P25_PullModeToStr(p->pull_mode),
                 (unsigned int)p->pin_level,
                 (unsigned int)p->expected_level,
                 p->fault_latched ? "FAULT" : "OK");
    UART3_Printf("  -> IrqCnt=%lu | LastEdge=%s | LastLvl=%u | LastMs=%lums\n",
                 (unsigned long)p->irq_count,
                 P25_EdgeToStr(p->last_edge),
                 (unsigned int)p->last_level,
                 (unsigned long)p->last_irq_ms);
}

bool HWTest_RunP25(void) {
    const uint32_t mask = (1U << P25_GUARD_PIN);
    uint32_t pinsel = (LPC_PINCON->PINSEL4 >> (P25_GUARD_PIN * 2U)) & 0x03U;
    bool gpio_ok = (pinsel == 0U) &&
                   ((LPC_PINCON->PINMODE_OD2 & mask) == 0U) &&
                   ((LPC_GPIO2->FIODIR & mask) == 0U);
    bool irq_ok  = ((LPC_GPIOINT->IO2IntEnR & mask) != 0U) &&
                   ((LPC_GPIOINT->IO2IntEnF & mask) != 0U) &&
                   P25_IsNvicEnabled();

    UART3_Printf("[RUN p25] Kiem tra GPIO Input P2.5 + Ngat ngoai EINT3...\n");
    HWTest_PrintP25Status();

    const volatile SWD_P25Diag_t *p = &g_swd_diag.p25;
    bool stable_ok = (p->fault_latched == 0U) && (p->pin_level == p->expected_level);
    bool pass = gpio_ok && irq_ok && stable_ok;

    if (!gpio_ok) {
        UART3_Printf("  [ERR] P2.5 chua ve che do GPIO Input (PINSEL4=0x%lX FIODIR=%lu)\n",
                     (unsigned long)pinsel, (unsigned long)((LPC_GPIO2->FIODIR >> P25_GUARD_PIN) & 1U));
    }
    if (!irq_ok) {
        UART3_Printf("  [ERR] Ngat P2.5/EINT3 chua duoc bat (dung lenh 'p25 arm').\n");
    }
    if (!stable_ok) {
        UART3_Printf("  [ERR] P2.5 dang chot loi doi trang thai bat ngo! (dung 'p25 clear' sau khi kiem tra)\n");
    }
    UART3_Printf("[RESULT p25] %s\n", pass ? "PASS" : "FAIL");
    return pass;
}

static bool run_uart_port_test(uint8_t port, bool check_loopback) {
    bool reg_ok = false;
    bool tx_ok  = false;
    const Protocol_UartPortDiag_t *diag = NULL;

    if (port == 1U) {
        reg_ok = ((LPC_SC->PCONP & (1U << 4)) != 0U) &&
                 (((LPC_PINCON->PINSEL0 >> 30) & 0x03U) == 0x01U) &&
                 ((LPC_PINCON->PINSEL1 & 0x03U) == 0x01U) &&
                 ((LPC_UART1->LCR & 0x03U) == 0x03U);
        diag = Protocol_GetUart1Diag();
    } else {
        reg_ok = ((LPC_SC->PCONP & (1U << 24)) != 0U) &&
                 (((LPC_PINCON->PINSEL0 >> 20) & 0x0FU) == 0x05U) &&
                 ((LPC_UART2->LCR & 0x03U) == 0x03U);
        diag = Protocol_GetUart2Diag();
    }

    uint32_t rx_before = diag->rx_frames_ok;
    UART3_Printf("[RUN uart%u] %s | Regs=%s | CheckLoopback=%s...\n",
                 (unsigned int)port,
                 (port == 1U) ? "HMI Nextion (P0.15 TXD1 / P0.16 RXD1)"
                              : "ESP32 Gateway (P0.10 TXD2 / P0.11 RXD2)",
                 reg_ok ? "OK" : "FAIL",
                 check_loopback ? "YES" : "NO");

    if (port == 1U) {
        char payload[8];
        snprintf(payload, sizeof(payload), "%04X", (uint16_t)g_machine.fsm_state);
        tx_ok = Protocol_SendUart1Write(0x31U, payload, 4U);
    } else {
        char payload[8];
        snprintf(payload, sizeof(payload), "%04X", (uint16_t)g_machine.fsm_state);
        tx_ok = Protocol_SendWrite(0x31U, payload, 4U);
    }

    uint32_t t0 = ms_ticks;
    while ((ms_ticks - t0) < 20U) {
        Protocol_ProcessRx();
        __NOP();
    }
    SWD_Diag_RefreshUart();

    uint32_t rx_delta = diag->rx_frames_ok - rx_before;
    UART3_Printf("  -> TX=%s (%s) | RX_Delta=%lu (TotalOK=%lu, Err=%lu)\n",
                 tx_ok ? "OK" : "FAIL",
                 diag->last_tx_frame,
                 (unsigned long)rx_delta,
                 (unsigned long)diag->rx_frames_ok,
                 (unsigned long)diag->rx_frames_err);

    bool pass = reg_ok && tx_ok && (!check_loopback || (rx_delta > 0U));
    UART3_Printf("[RESULT uart%u] %s\n", (unsigned int)port, pass ? "PASS" : "FAIL");
    return pass;
}

bool HWTest_RunUart1(bool check_loopback) {
    return run_uart_port_test(1U, check_loopback);
}

bool HWTest_RunUart2(bool check_loopback) {
    return run_uart_port_test(2U, check_loopback);
}

bool HWTest_RunUarts(void) {
    bool ok1 = HWTest_RunUart1(false);
    bool ok2 = HWTest_RunUart2(false);
    return ok1 && ok2;
}

/* ========================================================================== */
/* CÁC HÀM POLL() NON-BLOCKING DÙNG CHUNG CHO MODULES VÀ INTEGRATED            */
/* ========================================================================== */
void HWTest_PollLedsAndFan(uint32_t now_ms, bool drive_outputs) {
    static uint32_t s_last_toggle = 0U;
    static uint8_t  s_phase       = 0U;

    if (drive_outputs && (now_ms - s_last_toggle) >= 500U) {
        s_last_toggle = now_ms;
        s_phase = (uint8_t)((s_phase + 1U) & 0x03U);
        if (s_phase & 0x01U) {
            LPC_GPIO0->FIOSET = (1U << LED_RUN_PIN);
            LPC_GPIO0->FIOCLR = (1U << LED_FAULT_PIN);
        } else {
            LPC_GPIO0->FIOCLR = (1U << LED_RUN_PIN);
            LPC_GPIO0->FIOSET = (1U << LED_FAULT_PIN);
        }
        if (s_phase & 0x02U) {
            LPC_GPIO1->FIOSET = (1U << FAN_PIN);
        } else {
            LPC_GPIO1->FIOCLR = (1U << FAN_PIN);
        }
    }

    SWD_Diag_PollIo(now_ms);
    SWD_Diag_Heartbeat();
}

void HWTest_PollDrain(uint32_t now_ms, bool drive_outputs) {
    static uint32_t s_last_toggle = 0U;
    static bool     s_on          = false;

    if (drive_outputs && (now_ms - s_last_toggle) >= g_hw_test_cfg.drain_ms) {
        s_last_toggle = now_ms;
        s_on = !s_on;
        if (s_on) {
            LPC_GPIO1->FIOSET = (1U << DRAIN_VALVE_PIN);
        } else {
            LPC_GPIO1->FIOCLR = (1U << DRAIN_VALVE_PIN);
        }
    }

    SWD_Diag_PollIo(now_ms);
    SWD_Diag_Heartbeat();
}

void HWTest_PollHeater(uint32_t now_ms, bool drive_outputs) {
    static const uint8_t s_duties[4] = {0U, 25U, 50U, 100U};
    static uint32_t s_last_step = 0U;
    static uint8_t  s_idx       = 0U;

    if (drive_outputs) {
        if (g_hw_test_cfg.heater_outer_enabled) {
            HWTest_HeaterDualProcess(now_ms);
        } else if ((now_ms - s_last_step) >= g_hw_test_cfg.heater_ms) {
            s_last_step = now_ms;
            Heater_SetDuty(s_duties[s_idx]);
            s_idx = (uint8_t)((s_idx + 1U) & 0x03U);
        }
    }

    SWD_Diag_PollIo(now_ms);
    SWD_Diag_Heartbeat();
}

void HWTest_PollPumps(uint32_t now_ms, bool drive_outputs) {
    static uint32_t s_last_step = 0U;
    static uint8_t  s_step      = 0U; /* 0..4: tung bom, 5: tat ca, 6: tat het */

    if (drive_outputs && (now_ms - s_last_step) >= g_hw_test_cfg.pump_ms) {
        s_last_step = now_ms;
        LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
        if (PUMP_WATER_OK(HWTest_ReadWaterLevel(NULL, NULL, NULL))) {
            if (s_step < 5U) {
                LPC_GPIO2->FIOSET = (1U << g_hw_pump_pins[s_step]);
            } else if (s_step == 5U) {
                LPC_GPIO2->FIOSET = PUMP_PINS_MASK;
            }
        }
        s_step = (uint8_t)((s_step + 1U) % 7U);
    }

    SWD_Diag_PollIo(now_ms);
    SWD_Diag_Heartbeat();
}

bool HWTest_PollWater(uint32_t now_ms) {
    bool chg = SWD_Diag_PollIo(now_ms);
    SWD_Diag_Heartbeat();
    return chg;
}

bool HWTest_PollDs18b20(uint32_t now_ms) {
    bool chg = SWD_Diag_PollDs18b20(now_ms);
    SWD_Diag_Heartbeat();
    return chg;
}

bool HWTest_PollMax31865(uint32_t now_ms) {
    bool chg = SWD_Diag_PollMax31865(now_ms, g_hw_test_cfg.pt_offset_ohm);
    SWD_Diag_Heartbeat();
    return chg;
}

bool HWTest_PollEeprom(uint32_t now_ms) {
    bool chg = SWD_Diag_PollEeprom(now_ms);
    SWD_Diag_Heartbeat();
    return chg;
}

bool HWTest_PollP130(uint32_t now_ms) {
    bool chg = SWD_Diag_PollP130(now_ms);
    SWD_Diag_Heartbeat();
    return chg;
}

bool HWTest_PollP25(uint32_t now_ms) {
    P25_IrqState_t ev;
    if (P25_ConsumePendingReport(&ev)) {
        SWD_Diag_RefreshP25();
        if ((LPC_SC->PCONP & (1U << 25)) != 0U) {
            UART3_Printf("\n[ERR][P2.5 IRQ] Doi trang thai bat ngo! Edge=%s Exp=%u->%u Cnt=%lu @%lums LED_FAULT=ON\n",
                         P25_EdgeToStr(ev.last_edge),
                         (unsigned int)ev.expected_level,
                         (unsigned int)ev.last_level,
                         (unsigned long)ev.irq_count,
                         (unsigned long)ev.last_irq_ms);
        }
        SWD_Diag_Heartbeat();
        return true;
    }

    bool chg = SWD_Diag_PollP25(now_ms);
    SWD_Diag_Heartbeat();
    return chg;
}

bool HWTest_PollUarts(uint32_t now_ms) {
    static uint32_t s_last_esp_telem_ms = 0U;

    g_swd_diag.uart.hmi_bridge_on = g_hw_test_cfg.hmi_bridge_enabled ? 1U : 0U;
    g_swd_diag.uart.esp_telem_on  = g_hw_test_cfg.esp_telem_enabled ? 1U : 0U;

    Protocol_ProcessRx();

    if (g_hw_test_cfg.hmi_bridge_enabled) {
        HMI_LiveData live = {0};
        live.device_state = (uint16_t)g_machine.fsm_state;
        live.error_code   = g_machine.error_code;
        if (g_hw_test_cfg.hmi_use_hw_sensors) {
            live.water_temperature = g_swd_diag.max31865.ch[0].temp_c;
            live.water_valid       = (g_swd_diag.max31865.ch[0].valid != 0U);
            live.board_temperature = g_swd_diag.ds18b20.temp_c;
            live.board_valid       = (g_swd_diag.ds18b20.scratchpad_ok != 0U);
            live.water_level       = g_swd_diag.io.water_level;
            live.zone_a_temperature = g_swd_diag.max31865.ch[2].temp_c;
            live.zone_b_temperature = g_swd_diag.max31865.ch[3].temp_c;
            live.zone_a_valid = g_swd_diag.max31865.ch[2].valid != 0U;
            live.zone_b_valid = g_swd_diag.max31865.ch[3].valid != 0U;
        } else {
            live.water_temperature = g_machine.temp_pt100;
            live.water_valid       = g_machine.pt100_ok;
            live.board_temperature = g_machine.temp_ds18b20;
            live.board_valid       = g_machine.ds18b20_ok;
            live.water_level       = g_machine.water_level;
            live.zone_a_temperature = g_machine.pt100_sensors[2].temp_c;
            live.zone_b_temperature = g_machine.pt100_sensors[3].temp_c;
            live.zone_a_valid = g_machine.pt100_sensors[2].ok;
            live.zone_b_valid = g_machine.pt100_sensors[3].ok;
        }
        HMI_BridgeProcess(now_ms, &live);
    }

    if (g_hw_test_cfg.esp_telem_enabled && (now_ms - s_last_esp_telem_ms) >= 1000U) {
        s_last_esp_telem_ms = now_ms;
        Protocol_SendTemps(g_machine.temp_pt100, g_machine.temp_ds18b20);
        Protocol_SendWaterLevel(g_machine.water_level);
        Protocol_SendSensorMask(g_machine.ds18b20_ok, g_machine.pt100_ok);
        Protocol_SendFsmState(g_machine.fsm_state);
        Protocol_SendErrorCode(g_machine.error_code);
    }

    bool chg = SWD_Diag_PollUart(now_ms);
    SWD_Diag_Heartbeat();
    return chg;
}

uint32_t HWTest_PollAllPassive(uint32_t now_ms, uint32_t mask) {
    uint32_t changed_mask = 0U;

    if (mask & SWD_DIAG_MASK_MAX31865) {
        if (SWD_Diag_PollMax31865(now_ms, g_hw_test_cfg.pt_offset_ohm)) {
            changed_mask |= SWD_DIAG_MASK_MAX31865;
        }
    }
    if (mask & SWD_DIAG_MASK_DS18B20) {
        if (SWD_Diag_PollDs18b20(now_ms)) {
            changed_mask |= SWD_DIAG_MASK_DS18B20;
        }
    }
    if (mask & SWD_DIAG_MASK_EEPROM) {
        if (SWD_Diag_PollEeprom(now_ms)) {
            changed_mask |= SWD_DIAG_MASK_EEPROM;
        }
    }
    if (mask & SWD_DIAG_MASK_IO) {
        if (SWD_Diag_PollIo(now_ms)) {
            changed_mask |= SWD_DIAG_MASK_IO;
        }
    }
    if (mask & SWD_DIAG_MASK_P130) {
        if (SWD_Diag_PollP130(now_ms)) {
            changed_mask |= SWD_DIAG_MASK_P130;
        }
    }
    if (mask & SWD_DIAG_MASK_UART) {
        if (HWTest_PollUarts(now_ms)) {
            changed_mask |= SWD_DIAG_MASK_UART;
        }
    }
    if (mask & SWD_DIAG_MASK_P25) {
        if (HWTest_PollP25(now_ms)) {
            changed_mask |= SWD_DIAG_MASK_P25;
        }
    }

    SWD_Diag_Heartbeat();
    return changed_mask;
}

static void print_uart_port_line(uint8_t port, const char *role, const Protocol_UartPortDiag_t *d, uint8_t init_ok) {
    UART3_Printf("  [UART%u %s] Init=%u TX=%lu RX_OK=%lu RX_Err=%lu Bytes=%lu Last=(%c FC=0x%02X)\n",
                 (unsigned int)port, role, (unsigned int)init_ok,
                 (unsigned long)d->tx_frames, (unsigned long)d->rx_frames_ok,
                 (unsigned long)d->rx_frames_err, (unsigned long)d->rx_bytes,
                 d->last_cmd ? d->last_cmd : '-', (unsigned int)d->last_fc);
    if (d->last_payload[0] || d->last_tx_frame[0] || d->last_rx_frame[0]) {
        UART3_SendString("    LastPayload=\"");
        UART3_SendString(d->last_payload[0] ? d->last_payload : "-");
        UART3_SendString("\" | TX=\"");
        UART3_SendString(d->last_tx_frame[0] ? d->last_tx_frame : "-");
        UART3_SendString("\" | RX=\"");
        UART3_SendString(d->last_rx_frame[0] ? d->last_rx_frame : "-");
        UART3_SendString("\"\n");
    }
}

void HWTest_PrintUartStatus(void) {
    SWD_Diag_RefreshUart();
    const Protocol_UartPortDiag_t *u1 = Protocol_GetUart1Diag();
    const Protocol_UartPortDiag_t *u2 = Protocol_GetUart2Diag();

    UART3_Printf("[UART BRIDGE] HmiBridge=%s(%s) | EspTelem=%s | Monitor=%s | Cmd(Start=%u Stop=%u RstErr=%u)\n",
                 g_hw_test_cfg.hmi_bridge_enabled ? "ON" : "OFF",
                 g_hw_test_cfg.hmi_use_hw_sensors ? "HW" : "SIM",
                 g_hw_test_cfg.esp_telem_enabled ? "ON" : "OFF",
                 g_hw_test_cfg.uart_monitor_enabled ? "ON" : "OFF",
                 g_cmd_start_batch ? 1U : 0U,
                 g_cmd_stop_batch ? 1U : 0U,
                 g_cmd_reset_error ? 1U : 0U);
    print_uart_port_line(1U, "HMI", u1, g_swd_diag.uart.uart1.init_ok);
    print_uart_port_line(2U, "ESP", u2, g_swd_diag.uart.uart2.init_ok);

    char s_op[16], s_hot[16], s_fan[16], s_tmax[16], s_tmin[16], s_kp[16], s_ti[16], s_td[16];
    hw_fmt_f2(s_op, sizeof(s_op), g_machine.sp_t_operator);
    hw_fmt_f2(s_hot, sizeof(s_hot), g_machine.sp_t_hot);
    hw_fmt_f2(s_fan, sizeof(s_fan), g_machine.sp_fan);
    hw_fmt_f2(s_tmax, sizeof(s_tmax), g_machine.t_max);
    hw_fmt_f2(s_tmin, sizeof(s_tmin), g_machine.t_min);
    hw_fmt_f2(s_kp, sizeof(s_kp), g_machine.pid_kp);
    hw_fmt_f2(s_ti, sizeof(s_ti), g_machine.pid_ti);
    hw_fmt_f2(s_td, sizeof(s_td), g_machine.pid_td);
    UART3_Printf("  [CFG RAM] State=0x%04X Err=0x%04X Lvl=%u/3 | Op=%s Hot=%s Fan=%s Max=%s Min=%s | PID(%s,%s,%s)\n",
                 (unsigned int)g_machine.fsm_state, (unsigned int)g_machine.error_code,
                 (unsigned int)g_machine.water_level,
                 s_op, s_hot, s_fan, s_tmax, s_tmin, s_kp, s_ti, s_td);
}

void HWTest_PrintSwdDiagDump(void) {
    UART3_Printf("[SWD DIAG] g_swd_diag @ 0x%08lX | HB=%lums | Cycles=%lu | TotalChanges=%lu\n",
                 (unsigned long)(uintptr_t)&g_swd_diag,
                 (unsigned long)g_swd_diag.heartbeat_ms,
                 (unsigned long)g_swd_diag.cycle_count,
                 (unsigned long)g_swd_diag.total_change_count);
    UART3_Printf("  [MAX31865] SPI=%s (0x%02X/0x%02X) DRDY_P1.18=%u(TO=%u) Scans=%lu\n",
                 g_swd_diag.max31865.spi_ok ? "OK" : "FAIL",
                 g_swd_diag.max31865.spi_loopback_55,
                 g_swd_diag.max31865.spi_loopback_aa,
                 (unsigned int)g_swd_diag.max31865.drdy_level,
                 (unsigned int)g_swd_diag.max31865.drdy_timeout,
                 (unsigned long)g_swd_diag.max31865.scan_count);
    for (uint8_t ch = 0U; ch < MAX31865_SENSOR_COUNT; ch++) {
        const volatile SWD_Max31865Ch_t *c = &g_swd_diag.max31865.ch[ch];
        char r_str[16], t_str[16];
        hw_fmt_f2(r_str, sizeof(r_str), c->r_ohm);
        hw_fmt_f2(t_str, sizeof(t_str), c->temp_c);
        UART3_Printf("    CH%u Regs[00..07]: %02X %02X %02X %02X %02X %02X %02X %02X | R=%s T=%sC %s (Chg=%lu Diff=0x%02X)\n",
                     ch,
                     c->regs[0], c->regs[1], c->regs[2], c->regs[3],
                     c->regs[4], c->regs[5], c->regs[6], c->regs[7],
                     r_str, t_str, c->valid ? "OK" : "FAULT",
                     (unsigned long)c->reg_change_count, (unsigned int)c->reg_diff_mask);
    }

    const volatile SWD_Ds18b20Diag_t *d = &g_swd_diag.ds18b20;
    char ds_t[16];
    hw_fmt_f2(ds_t, sizeof(ds_t), d->temp_c);
    UART3_Printf("  [DS18B20] Idle=%u Pres=%u ROM_OK=%u SP_OK=%u Res=%ubit T=%sC (OK=%lu Err=%lu Chg=%lu)\n",
                 d->pin_idle_level, d->presence_ok, d->rom_ok, d->scratchpad_ok,
                 d->resolution_bits, ds_t, (unsigned long)d->ok_count,
                 (unsigned long)d->err_count, (unsigned long)d->change_count);
    UART3_Printf("    ROM[0..7]: %02X %02X %02X %02X %02X %02X %02X %02X\n",
                 d->rom[0], d->rom[1], d->rom[2], d->rom[3],
                 d->rom[4], d->rom[5], d->rom[6], d->rom[7]);
    UART3_Printf("    SP [0..8]: %02X %02X %02X %02X %02X %02X %02X %02X %02X\n",
                 d->scratchpad[0], d->scratchpad[1], d->scratchpad[2],
                 d->scratchpad[3], d->scratchpad[4], d->scratchpad[5],
                 d->scratchpad[6], d->scratchpad[7], d->scratchpad[8]);

    const volatile SWD_EepromDiag_t *e = &g_swd_diag.eeprom;
    UART3_Printf("  [EEPROM] SDA=%u SCL=%u Det=%u Addr=0x%02X RW=%u Page=%u I2STAT=0x%02lX (Chg=%lu)\n",
                 e->sda_idle, e->scl_idle, e->detected, e->dev_addr,
                 e->rw_test_ok, e->page_test_ok, (unsigned long)e->last_i2c_stat,
                 (unsigned long)e->change_count);

    const volatile SWD_IoDiag_t *io = &g_swd_diag.io;
    UART3_Printf("  [IO] Heater=%u%% Pumps=0x%02X Fan=%u Drain=%u LED(G/R)=%u/%u Water=%u/3 (Chg=%lu)\n",
                 io->heater_duty, io->pumps_mask, io->fan_on, io->drain_on,
                 io->led_run_on, io->led_fault_on, io->water_level,
                 (unsigned long)io->change_count);

    const volatile SWD_P130Diag_t *p130 = &g_swd_diag.p130;
    char p130_v[16], p130_t[16];
    hw_fmt_f3(p130_v, sizeof(p130_v), p130->adc_volts);
    hw_fmt_f2(p130_t, sizeof(p130_t), p130->ds_temp_c);
    UART3_Printf("  [P1.30] Mode=%s | ADC Raw=%u (%lu mV / %s V) | DS28 Pres=%u T=%sC (Chg=%lu)\n",
                 (p130->mode == (uint8_t)P130_MODE_DS28) ? "DS28" : "ADC",
                 (unsigned int)p130->adc_raw, (unsigned long)p130->adc_mv, p130_v,
                 p130->ds_presence_ok, p130_t, (unsigned long)p130->change_count);

    const volatile SWD_P25Diag_t *p25 = &g_swd_diag.p25;
    UART3_Printf("  [P2.5] Armed=%u Pull=%s Pin=%u Exp=%u Fault=%u Edge=%s IrqCnt=%lu (Chg=%lu)\n",
                 (unsigned int)p25->armed,
                 P25_PullModeToStr(p25->pull_mode),
                 (unsigned int)p25->pin_level,
                 (unsigned int)p25->expected_level,
                 (unsigned int)p25->fault_latched,
                 P25_EdgeToStr(p25->last_edge),
                 (unsigned long)p25->irq_count,
                 (unsigned long)p25->change_count);

    HWTest_PrintUartStatus();
}
