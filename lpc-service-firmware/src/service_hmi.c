#include "service_hmi.h"
#include "defrost_config.h"
#include "hw_test_suite.h"
#include "heater.h"
#include "ds18b20.h"
#include "max31865.h"
#include "eeprom_24c256.h"
#include "p130_adc_ds28.h"
#include "p25_irq.h"
#include "protocol_lpc.h"
#include "hmi_bridge.h"
#include "uart_debug.h"
#include <stdio.h>
#include <string.h>

#define SERVICE_TX_INTERVAL_MS 60U

static uint8_t  s_heater_mode = 0U; /* 0=OFF, 1=Direct PWM, 2=Dual-Stage Window */
static uint8_t  s_heater_duty = 0U;
static uint32_t s_heater_period_ms = 1000U;
static uint32_t s_heater_on_ms     = 500U;
static uint8_t  s_tx_slot     = 0U;
static uint32_t s_last_tx_ms  = 0U;
static uint32_t s_last_log_ms = 0U;
static bool     s_eep_tested  = false;

static bool parse_u32_fixed(const char *p, uint8_t n, uint32_t *out) {
    if (!p || !out || n == 0U) return false;
    uint32_t v = 0U;
    for (uint8_t i = 0U; i < n; i++) {
        if (p[i] < '0' || p[i] > '9') return false;
        v = v * 10U + (uint32_t)(p[i] - '0');
    }
    *out = v;
    return true;
}

static void fmt_fixed1(char *out, size_t sz, float v) {
    int32_t t = (int32_t)(v >= 0.0f ? (v * 10.0f + 0.5f) : (v * 10.0f - 0.5f));
    int32_t w = t / 10;
    int32_t f = t % 10;
    if (f < 0) f = -f;
    if (t < 0 && w == 0) snprintf(out, sz, "-0.%ld", (long)f);
    else snprintf(out, sz, "%ld.%ld", (long)w, (long)f);
}

static void fmt_fixed2(char *out, size_t sz, float v) {
    int32_t s = (int32_t)(v >= 0.0f ? (v * 100.0f + 0.5f) : (v * 100.0f - 0.5f));
    int32_t w = s / 100;
    int32_t f = s % 100;
    if (f < 0) f = -f;
    if (s < 0 && w == 0) snprintf(out, sz, "-0.%02ld", (long)f);
    else snprintf(out, sz, "%ld.%02ld", (long)w, (long)f);
}

static void send_u1_str(uint8_t fc, const char *text) {
    if (!text) return;
    size_t len = strlen(text);
    if (len > 30U) len = 30U;
    Protocol_SendUart1Write(fc, text, (uint8_t)len);
}

static void send_u1_temp_x10(uint8_t fc, float temp_c, bool valid) {
    char buf[16];
    int32_t t = valid ? (int32_t)(temp_c >= 0.0f ? (temp_c * 10.0f + 0.5f) : (temp_c * 10.0f - 0.5f)) : 0;
    int len = snprintf(buf, sizeof(buf), "%ld", (long)t);
    if (len > 0 && len < (int)sizeof(buf)) {
        Protocol_SendUart1Write(fc, buf, (uint8_t)len);
    }
}

static void sync_machine_from_diag(void) {
    const volatile SWD_Max31865Ch_t *ch0 = &g_swd_diag.max31865.ch[0];
    const volatile SWD_Max31865Ch_t *ch2 = &g_swd_diag.max31865.ch[2];
    const volatile SWD_Max31865Ch_t *ch3 = &g_swd_diag.max31865.ch[3];

    g_machine.pt100_ok    = (ch0->valid != 0U);
    g_machine.temp_pt100  = ch0->temp_c;
    g_machine.rtd_res_ohm = ch0->r_ohm;
    g_machine.ds18b20_ok  = (g_swd_diag.ds18b20.scratchpad_ok != 0U);
    g_machine.temp_ds18b20 = g_swd_diag.ds18b20.temp_c;
    g_machine.water_level = g_swd_diag.io.water_level;
    g_machine.water_lvl1  = (g_swd_diag.io.water_lvl1 != 0U);
    g_machine.water_lvl2  = (g_swd_diag.io.water_lvl2 != 0U);
    g_machine.water_lvl3  = (g_swd_diag.io.water_lvl3 != 0U);
    g_machine.heater_duty = Heater_GetDuty();
    g_machine.pumps_active = (g_swd_diag.io.pumps_mask != 0U);
    g_machine.fan_active  = (g_swd_diag.io.fan_on != 0U);
    g_machine.fsm_state   = STATE_STANDBY;
    g_machine.error_code  = (g_swd_diag.p25.fault_latched != 0U) ? ERR_COMM_TIMEOUT : ERR_NONE;

    for (uint8_t i = 0U; i < MAX31865_SENSOR_COUNT; i++) {
        g_machine.pt100_sensors[i].temp_c       = g_swd_diag.max31865.ch[i].temp_c;
        g_machine.pt100_sensors[i].r_ohm        = g_swd_diag.max31865.ch[i].r_ohm;
        g_machine.pt100_sensors[i].raw_adc      = g_swd_diag.max31865.ch[i].adc_15bit;
        g_machine.pt100_sensors[i].fault_status = g_swd_diag.max31865.ch[i].fault_latched;
        g_machine.pt100_sensors[i].ok           = (g_swd_diag.max31865.ch[i].valid != 0U);
    }
    (void)ch2; (void)ch3;
}

static void publish_w50_state(void) {
    SWD_Diag_RefreshIo();
    uint8_t m = g_swd_diag.io.pumps_mask;
    char pkt[16];
    snprintf(pkt, sizeof(pkt), "%c%c%c%c%c%c%c%c%c%u%03u%u%u",
             (m & (1U << 0)) ? '1' : '0',
             (m & (1U << 1)) ? '1' : '0',
             (m & (1U << 2)) ? '1' : '0',
             (m & (1U << 3)) ? '1' : '0',
             (m & (1U << 4)) ? '1' : '0',
             g_swd_diag.io.fan_on       ? '1' : '0',
             g_swd_diag.io.drain_on     ? '1' : '0',
             g_swd_diag.io.led_run_on   ? '1' : '0',
             g_swd_diag.io.led_fault_on ? '1' : '0',
             (unsigned int)(s_heater_mode % 3U),
             (unsigned int)(s_heater_duty <= 100U ? s_heater_duty : 100U),
             0U, /* P1.30 fixed to ADC0 (AD0.4) */
             g_swd_diag.p25.armed ? 1U : 0U);
    Protocol_SendUart1Write(0x50U, pkt, 15U);
}

static void publish_w5d_heater_dual(void) {
    uint32_t p = s_heater_period_ms;
    if (p < 20U) p = 20U;
    if (p > 60000U) p = 60000U;
    uint32_t on = s_heater_on_ms;
    if (on > p) on = p;
    char pkt[24];
    int len = snprintf(pkt, sizeof(pkt), "%05lu%05lu", (unsigned long)p, (unsigned long)on);
    if (len == 10) {
        Protocol_SendUart1Write(0x5DU, pkt, 10U);
    }
}

static void publish_pt_ch(uint8_t ch) {
    if (ch >= MAX31865_SENSOR_COUNT) return;
    const volatile SWD_Max31865Ch_t *c = &g_swd_diag.max31865.ch[ch];
    char t_buf[16], r_buf[16], out[48];
    fmt_fixed1(r_buf, sizeof(r_buf), c->r_ohm);
    if (c->valid) {
        fmt_fixed1(t_buf, sizeof(t_buf), c->temp_c);
        snprintf(out, sizeof(out), "%s C | %s R | OK", t_buf, r_buf);
    } else {
        snprintf(out, sizeof(out), "--.- C | %s R | F%02X", r_buf, (unsigned int)c->fault_latched);
    }
    send_u1_str((uint8_t)(0x51U + ch), out);
}

static void publish_spi(void) {
    char out[48];
    uint8_t ch = g_swd_diag.max31865.active_ch;
    if (ch >= MAX31865_SENSOR_COUNT) ch = 0U;
    snprintf(out, sizeof(out), "SPI:%s(%02X/%02X) DRDY:%s %ums",
             g_swd_diag.max31865.spi_ok ? "OK" : "ER",
             (unsigned int)g_swd_diag.max31865.spi_loopback_55,
             (unsigned int)g_swd_diag.max31865.spi_loopback_aa,
             g_swd_diag.max31865.drdy_timeout ? "TO" : "OK",
             (unsigned int)g_swd_diag.max31865.ch[ch].conv_ms);
    send_u1_str(0x55U, out);
}

static void publish_ds18(void) {
    const volatile SWD_Ds18b20Diag_t *d = &g_swd_diag.ds18b20;
    char t_buf[16], out[48];
    if (d->scratchpad_ok) {
        fmt_fixed1(t_buf, sizeof(t_buf), d->temp_c);
        snprintf(out, sizeof(out), "%s C | %ubit | CRC:OK", t_buf, (unsigned int)d->resolution_bits);
    } else if (d->presence_ok) {
        snprintf(out, sizeof(out), "Pres:1 | SP:ERR | Idle:%u", (unsigned int)d->pin_idle_level);
    } else {
        snprintf(out, sizeof(out), "No sensor (Idle:%u)", (unsigned int)d->pin_idle_level);
    }
    send_u1_str(0x56U, out);
}

static void publish_water_floats(void) {
    char out[48];
    snprintf(out, sizeof(out), "Lv %u [P2.7:%u P2.8:%u P2.9:%u]",
             (unsigned int)g_swd_diag.io.water_level,
             (unsigned int)g_swd_diag.io.water_lvl1,
             (unsigned int)g_swd_diag.io.water_lvl2,
             (unsigned int)g_swd_diag.io.water_lvl3);
    send_u1_str(0x57U, out);
}

static void publish_p130(void) {
    const volatile SWD_P130Diag_t *p = &g_swd_diag.p130;
    char out[48];
    char v_buf[16];
    fmt_fixed2(v_buf, sizeof(v_buf), p->adc_volts);
    snprintf(out, sizeof(out), "ADC:%u (%lumV / %sV)",
             (unsigned int)p->adc_raw, (unsigned long)p->adc_mv, v_buf);
    send_u1_str(0x58U, out);
}

static void publish_eeprom(void) {
    const volatile SWD_EepromDiag_t *e = &g_swd_diag.eeprom;
    char out[36];
    if (e->detected) {
        const char *rw = s_eep_tested
                             ? ((e->rw_test_ok && e->page_test_ok) ? "RW:PASS" : "RW:FAIL")
                             : "RW:WAIT";
        snprintf(out, sizeof(out), "0x%02X ACK | Bus:%u/%u | %s",
                 (unsigned int)e->dev_addr, (unsigned int)e->sda_idle,
                 (unsigned int)e->scl_idle, rw);
    } else {
        snprintf(out, sizeof(out), "NO ACK | Bus:%u/%u | St:%02lX",
                 (unsigned int)e->sda_idle, (unsigned int)e->scl_idle,
                 (unsigned long)(e->last_i2c_stat & 0xFFUL));
    }
    send_u1_str(0x59U, out);
}

static void publish_p25(void) {
    const volatile SWD_P25Diag_t *p = &g_swd_diag.p25;
    char out[36];
    const char *pull = (p->pull_mode == P25_PULL_UP) ? "Up"
                       : ((p->pull_mode == P25_PULL_DOWN) ? "Dn" : "No");
    snprintf(out, sizeof(out), "%s %s L:%u/%u IRQ:%lu %s",
             p->armed ? "ARM" : "DIS",
             pull,
             (unsigned int)p->pin_level,
             (unsigned int)p->expected_level,
             (unsigned long)p->irq_count,
             p->fault_latched ? "FLT" : "OK");
    send_u1_str(0x5AU, out);
}

static void publish_uart1(void) {
    SWD_Diag_RefreshUart();
    const Protocol_UartPortDiag_t *u1 = Protocol_GetUart1Diag();
    char b1[48];
    snprintf(b1, sizeof(b1), "TX:%lu RX:%lu ERR:%lu %s",
             (unsigned long)u1->tx_frames, (unsigned long)u1->rx_frames_ok,
             (unsigned long)u1->rx_frames_err, g_swd_diag.uart.uart1.init_ok ? "OK" : "DN");
    send_u1_str(0x5BU, b1);
}

static void publish_uart2(void) {
    SWD_Diag_RefreshUart();
    const Protocol_UartPortDiag_t *u2 = Protocol_GetUart2Diag();
    char b2[48];
    snprintf(b2, sizeof(b2), "TX:%lu RX:%lu ERR:%lu %s",
             (unsigned long)u2->tx_frames, (unsigned long)u2->rx_frames_ok,
             (unsigned long)u2->rx_frames_err, g_swd_diag.uart.uart2.init_ok ? "OK" : "DN");
    send_u1_str(0x5CU, b2);
}

static void handle_service_command(uint8_t fc, uint8_t len, const char *payload) {
    if (!payload) return;

    switch (fc) {
        case 0x60U: /* STOP ALL actuators safely */
            s_heater_mode = 0U;
            s_heater_duty = 0U;
            HWTest_StopAllActuators();
            publish_w50_state();
            s_last_tx_ms = ms_ticks;
            UART3_Printf("[SVC] STOP ALL actuators\n");
            break;

        case 0x61U: /* Digital output control: [id][0|1] */
            if (len == 2U && (payload[1] == '0' || payload[1] == '1')) {
                bool on = (payload[1] == '1');
                char id = payload[0];
                if (id >= '1' && id <= '5') {
                    uint32_t mask = (1U << g_hw_pump_pins[id - '1']);
                    if (on) LPC_GPIO2->FIOSET = mask;
                    else    LPC_GPIO2->FIOCLR = mask;
                } else if (id == '6') {
                    if (on) LPC_GPIO2->FIOSET = PUMP_PINS_MASK;
                    else    LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
                } else if (id == '7') {
                    if (on) LPC_GPIO1->FIOSET = (1U << FAN_PIN);
                    else    LPC_GPIO1->FIOCLR = (1U << FAN_PIN);
                } else if (id == '8') {
                    if (on) LPC_GPIO1->FIOSET = (1U << DRAIN_VALVE_PIN);
                    else    LPC_GPIO1->FIOCLR = (1U << DRAIN_VALVE_PIN);
                } else if (id == '9') {
                    if (on) LPC_GPIO0->FIOSET = (1U << LED_RUN_PIN);
                    else    LPC_GPIO0->FIOCLR = (1U << LED_RUN_PIN);
                } else if (id == 'A' || id == 'a') {
                    if (on) LPC_GPIO0->FIOSET = (1U << LED_FAULT_PIN);
                    else    LPC_GPIO0->FIOCLR = (1U << LED_FAULT_PIN);
                }
                publish_w50_state();
                s_last_tx_ms = ms_ticks;
            }
            break;

        case 0x62U: /* Heater PWM / Dual Window: [mode][DDD] or [mode][DDD][PPPPP][TTTTT] */
            if ((len == 4U || len == 14U) && payload[0] >= '0' && payload[0] <= '2') {
                uint32_t duty = 0U;
                if (!parse_u32_fixed(&payload[1], 3U, &duty)) break;
                uint8_t mode = (uint8_t)(payload[0] - '0');
                if (duty > 100U) duty = 100U;
                if (len == 14U) {
                    uint32_t per = 0U, ton = 0U;
                    if (!parse_u32_fixed(&payload[4], 5U, &per) ||
                        !parse_u32_fixed(&payload[9], 5U, &ton)) {
                        break;
                    }
                    if (per < 20U) per = 20U;
                    if (per > 60000U) per = 60000U;
                    if (ton > per) ton = per;
                    s_heater_period_ms = per;
                    s_heater_on_ms     = ton;
                }
                s_heater_mode = mode;
                s_heater_duty = (mode == 0U || duty == 0U) ? 0U : (uint8_t)duty;
                if (s_heater_duty == 0U) {
                    s_heater_mode = 0U;
                    HWTest_HeaterDualStop();
                } else if (mode == 1U) {
                    g_hw_test_cfg.heater_outer_enabled = false;
                    g_hw_test_cfg.heater_pwm_duty      = s_heater_duty;
                    Heater_SetDuty(s_heater_duty);
                } else {
                    HWTest_HeaterDualSet(s_heater_duty, s_heater_period_ms, s_heater_on_ms, true);
                }
                publish_w50_state();
                s_tx_slot    = 13U;
                s_last_tx_ms = ms_ticks;
                UART3_Printf("[SVC] Heater mode=%u duty=%u%% T=%lums Ton=%lums\n",
                             (unsigned int)s_heater_mode, (unsigned int)s_heater_duty,
                             (unsigned long)s_heater_period_ms, (unsigned long)s_heater_on_ms);
            }
            break;

        case 0x63U: /* P1.30 ADC0 refresh (always ADC0 AD0.4) */
            if (len == 1U) {
                g_swd_diag.p130.mode = (uint8_t)P130_MODE_ADC;
                SWD_Diag_RefreshP130(P130_MODE_ADC, false);
                publish_p130();
                s_last_tx_ms = ms_ticks;
            }
            break;

        case 0x64U: /* Run non-destructive EEPROM 24C256 self-test */
            if (len == 1U && payload[0] == '1') {
                SWD_Diag_RefreshEeprom(true);
                s_eep_tested = true;
                publish_eeprom();
                s_last_tx_ms = ms_ticks;
                UART3_Printf("[SVC] EEPROM test: det=%u rw=%u page=%u\n",
                             (unsigned int)g_swd_diag.eeprom.detected,
                             (unsigned int)g_swd_diag.eeprom.rw_test_ok,
                             (unsigned int)g_swd_diag.eeprom.page_test_ok);
            }
            break;

        case 0x65U: /* P2.5 EINT3 guard control */
            if (len == 1U) {
                if (payload[0] == '0') P25_Disarm();
                else if (payload[0] == '1') P25_Arm();
                else if (payload[0] == '2') P25_ClearFault();
                else if (payload[0] == '3') {
                    P25_IrqState_t snap;
                    P25_GetSnapshot(&snap);
                    P25_PullMode_t next = (snap.pull_mode == P25_PULL_UP) ? P25_PULL_NONE
                                          : ((snap.pull_mode == P25_PULL_NONE) ? P25_PULL_DOWN : P25_PULL_UP);
                    P25_SetPullMode(next);
                }
                SWD_Diag_RefreshP25();
                publish_p25();
                s_tx_slot    = 0U;
                s_last_tx_ms = ms_ticks;
            }
            break;

        case 0x66U: /* UART diagnostics: '1'=ping ESP32 (:R31), '0'=reset counters */
            if (len == 1U) {
                if (payload[0] == '1') {
                    Protocol_SendRead(0x31U);
                } else if (payload[0] == '0') {
                    Protocol_ResetDiag();
                }
                publish_uart2();
                s_tx_slot    = 11U;
                s_last_tx_ms = ms_ticks;
            }
            break;

        default:
            break;
    }
}

void Service_OnUartRx(uint8_t uart_port, char cmd, uint8_t fc,
                      uint8_t len, const char *payload, bool lrc_ok) {
    if (!lrc_ok) return;
    if (uart_port == 1U && cmd == 'W' && fc >= 0x60U && fc <= 0x66U) {
        handle_service_command(fc, len, payload);
    }
}

void Service_Init(void) {
    g_hw_test_cfg.hmi_bridge_enabled   = false;
    g_hw_test_cfg.esp_telem_enabled    = false;
    g_hw_test_cfg.uart_monitor_enabled = false;
    g_hw_test_cfg.heater_outer_enabled = false;

    HWTest_InitAllPeripherals();
    HWTest_StopAllActuators();

    /* Wire Service callback after HWTest_InitAllPeripherals so we own UART1 RX */
    Protocol_SetRxCallback(Service_OnUartRx);

    /* Initial sensor & bus snapshot (keep EEPROM non-destructive passive probe at boot) */
    SWD_Diag_RefreshIo();
    SWD_Diag_RefreshMax31865All(MAX31865_DRDY_TIMEOUT_MS, g_hw_test_cfg.pt_offset_ohm);
    SWD_Diag_RefreshDs18b20(true);
    SWD_Diag_RefreshEeprom(false);
    SWD_Diag_RefreshP130(P130_MODE_ADC, false);
    SWD_Diag_RefreshP25();
    SWD_Diag_RefreshUart();
    sync_machine_from_diag();
    s_last_tx_ms  = ms_ticks;
    s_last_log_ms = ms_ticks;

    UART3_Printf("\n[SERVICE MODE] Ready on UART1 (115200 8N1) for Nextion HMI.\n");
}

void Service_Process(uint32_t now_ms) {
    Protocol_ProcessRx();
    SWD_Diag_Heartbeat();
    HWTest_HeaterDualProcess(now_ms);
    (void)HWTest_PollAllPassive(now_ms, HWTEST_POLL_PASSIVE_ALL);
    Protocol_ProcessRx();
    sync_machine_from_diag();

    if ((uint32_t)(now_ms - s_last_log_ms) >= 3000U) {
        s_last_log_ms = now_ms;
        const Protocol_UartPortDiag_t *u1 = Protocol_GetUart1Diag();
        UART3_Printf("[SVC LIVE] U1(TX=%lu RX=%lu ERR=%lu) EEP(det=%u) P25(arm=%u irq=%lu) PT0ok=%u DS18ok=%u ADC=%u\n",
                     (unsigned long)u1->tx_frames, (unsigned long)u1->rx_frames_ok,
                     (unsigned long)u1->rx_frames_err,
                     (unsigned int)g_swd_diag.eeprom.detected,
                     (unsigned int)g_swd_diag.p25.armed,
                     (unsigned long)g_swd_diag.p25.irq_count,
                     (unsigned int)g_swd_diag.max31865.ch[0].valid,
                     (unsigned int)g_swd_diag.ds18b20.scratchpad_ok,
                     (unsigned int)g_swd_diag.p130.adc_raw);
    }

    if ((uint32_t)(now_ms - s_last_tx_ms) < SERVICE_TX_INTERVAL_MS) {
        return;
    }

    bool sent = true;
    switch (s_tx_slot) {
        case 0:  publish_w50_state();    break;
        case 1:  publish_pt_ch(0U);      break;
        case 2:  publish_pt_ch(1U);      break;
        case 3:  publish_pt_ch(2U);      break;
        case 4:  publish_pt_ch(3U);      break;
        case 5:  publish_spi();          break;
        case 6:  publish_ds18();         break;
        case 7:  publish_water_floats(); break;
        case 8:  publish_p130();         break;
        case 9:  publish_eeprom();       break;
        case 10: publish_p25();          break;
        case 11: publish_uart1();        break;
        case 12: publish_uart2();        break;
        case 13: publish_w5d_heater_dual(); break;
        case 14: Protocol_SendUart1Write(0x31U, "0000", 4U); break;
        case 15:
            send_u1_temp_x10(0x11U, g_machine.temp_ds18b20, g_machine.ds18b20_ok);
            break;
        case 16:
            send_u1_temp_x10(0x12U, g_machine.temp_pt100, g_machine.pt100_ok);
            break;
        case 17:
            if (g_machine.pt100_sensors[2].ok) send_u1_temp_x10(0x14U, g_machine.pt100_sensors[2].temp_c, true);
            else sent = false;
            break;
        case 18:
            if (g_machine.pt100_sensors[3].ok) send_u1_temp_x10(0x15U, g_machine.pt100_sensors[3].temp_c, true);
            else sent = false;
            break;
        case 19: {
            char lvl[3] = { '0', (char)('0' + (g_machine.water_level & 0x03U)), '\0' };
            Protocol_SendUart1Write(0x1EU, lvl, 2U);
            break;
        }
        case 20: {
            char err[5];
            snprintf(err, sizeof(err), "%04X", (unsigned int)g_machine.error_code);
            Protocol_SendUart1Write(0x32U, err, 4U);
            break;
        }
        case 21: {
            int32_t sp = (int32_t)(g_machine.sp_t_operator * 10.0f);
            if (sp < -999) sp = -999;
            if (sp > 9999) sp = 9999;
            char p4[5];
            if (sp < 0) snprintf(p4, sizeof(p4), "-%03ld", (long)(-sp));
            else        snprintf(p4, sizeof(p4), "%04ld", (long)sp);
            Protocol_SendUart1Write(0x40U, p4, 4U);
            break;
        }
        default:
            sent = false;
            break;
    }
    if (sent) {
        s_last_tx_ms = now_ms;
    }
    if (++s_tx_slot >= 22U) s_tx_slot = 0U;
}
