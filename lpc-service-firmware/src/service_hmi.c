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
#include "pid_controller.h"
#include "uart_debug.h"
#include <stdio.h>
#include <string.h>

#define SERVICE_TX_INTERVAL_MS  50U

#define POST_TOTAL_STEPS        14U
#define POST_FAN_ADC_DELTA_RAW  12U
#define POST_FAN_ADC_DELTA_MV   10U
#define POST_FAN_ADC_SPREAD_RAW 16U
#define POST_PUMP_ADC_THRESH_MV 340U

/* Flat volatile telemetry globals for SWD Live Watch (Embedded Live Studio v2.0.0).
 * Naming follows SymbolResolver.InferType(): names with "temp"/"volt" auto-decode as float. */
__attribute__((used)) volatile float    g_temp_pt0         = 0.0f;
__attribute__((used)) volatile float    g_temp_pt1         = 0.0f;
__attribute__((used)) volatile float    g_temp_pt2         = 0.0f;
__attribute__((used)) volatile float    g_temp_pt3         = 0.0f;
__attribute__((used)) volatile float    g_temp_ds18        = 0.0f;
__attribute__((used)) volatile float    g_p130_volt        = 0.0f;

__attribute__((used)) volatile uint32_t g_heater_mode      = 0U;
__attribute__((used)) volatile uint32_t g_heater_duty_cmd  = 0U;
__attribute__((used)) volatile uint32_t g_heater_duty_out  = 0U;
__attribute__((used)) volatile uint32_t g_heater_period_ms = 1000U;
__attribute__((used)) volatile uint32_t g_heater_on_ms     = 500U;
__attribute__((used)) volatile uint32_t g_pumps_mask       = 0U;
__attribute__((used)) volatile uint32_t g_fan_on           = 0U;
__attribute__((used)) volatile uint32_t g_water_level      = 0U;
__attribute__((used)) volatile uint32_t g_pt_valid_mask    = 0U;
__attribute__((used)) volatile uint32_t g_uptime_ms        = 0U;
__attribute__((used)) volatile float    g_temp_setpoint    = WARMING_DEFAULT_SP_C;
__attribute__((used)) volatile float    g_pid_out_float    = 0.0f;
__attribute__((used)) volatile float    g_pid_ui_float     = 0.0f;
__attribute__((used)) volatile float    g_pid_err_float    = 0.0f;
__attribute__((used)) volatile uint32_t g_fsm_state        = (uint32_t)STATE_INIT;
__attribute__((used)) volatile float    g_pid_up_float     = 0.0f;
__attribute__((used)) volatile uint32_t g_ssr_tick         = 0U;
__attribute__((used)) volatile uint32_t g_error_code       = 0U;
__attribute__((used)) volatile uint32_t g_post_fan_base_mv  = 0U;
__attribute__((used)) volatile uint32_t g_post_fan_delta_mv = 0U;
__attribute__((used)) volatile uint32_t g_post_pump_mv[5]   = {0U, 0U, 0U, 0U, 0U};
__attribute__((used)) volatile uint32_t g_post_pass_mask    = 0U;
__attribute__((used)) volatile uint32_t g_post_fail_mask    = 0U;
__attribute__((used)) volatile uint32_t g_zone_a_active     = 0U;
__attribute__((used)) volatile uint32_t g_zone_b_active     = 0U;

static PID_Controller_t s_warm_pid;
static SSR_PwmGen_t     s_warm_pwm;
static bool             s_heater_manual_override   = false;
static bool             s_boot_post_fan_ok         = false;
static uint8_t          s_boot_post_pump_pass_mask = 0U;
static uint8_t          s_boot_post_pump_fail_mask = 0U;
static bool             s_boot_post_heater_ok      = false;
static bool             s_zone_a_active            = false;
static bool             s_zone_b_active            = false;
static uint32_t         s_pid_last_ms              = 0U;
static uint32_t         s_pwm_last_ms              = 0U;
static uint8_t          s_pid_duty_pct             = 0U;

static uint8_t  s_heater_mode = 0U; /* 0=OFF, 1=Direct PWM, 2=Dual-Stage Window */
static uint8_t  s_heater_duty = 0U;
static uint32_t s_heater_period_ms = 1000U;
static uint32_t s_heater_on_ms     = 500U;
static uint8_t  s_tx_slot     = 0U;
static uint32_t s_last_tx_ms  = 0U;
static uint32_t s_last_log_ms = 0U;
static bool     s_eep_tested  = false;
static bool     s_w5d_ack_pending = false;
static uint32_t s_w5d_last_cmd_ms = 0U;
static uint16_t s_boot_pass_mask  = 0U;
static uint16_t s_boot_fail_mask  = 0U;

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

static int32_t scale_x10(float v) {
    return (int32_t)(v >= 0.0f ? (v * 10.0f + 0.5f) : (v * 10.0f - 0.5f));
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
    if (s_heater_manual_override) {
        g_machine.fsm_state  = STATE_STANDBY;
        g_machine.error_code = (g_swd_diag.p25.fault_latched != 0U) ? ERR_COMM_TIMEOUT : ERR_NONE;
    }

    uint32_t valid_mask = 0U;
    for (uint8_t i = 0U; i < MAX31865_SENSOR_COUNT; i++) {
        g_machine.pt100_sensors[i].temp_c       = g_swd_diag.max31865.ch[i].temp_c;
        g_machine.pt100_sensors[i].r_ohm        = g_swd_diag.max31865.ch[i].r_ohm;
        g_machine.pt100_sensors[i].raw_adc      = g_swd_diag.max31865.ch[i].adc_15bit;
        g_machine.pt100_sensors[i].fault_status = g_swd_diag.max31865.ch[i].fault_latched;
        g_machine.pt100_sensors[i].ok           = (g_swd_diag.max31865.ch[i].valid != 0U);
        if (g_swd_diag.max31865.ch[i].valid != 0U) {
            valid_mask |= (1UL << i);
        }
    }
    if (g_swd_diag.ds18b20.scratchpad_ok != 0U) {
        valid_mask |= (1UL << 4);
    }

    g_temp_pt0         = (g_swd_diag.max31865.ch[0].valid != 0U) ? g_swd_diag.max31865.ch[0].temp_c : 0.0f;
    g_temp_pt1         = (g_swd_diag.max31865.ch[1].valid != 0U) ? g_swd_diag.max31865.ch[1].temp_c : 0.0f;
    g_temp_pt2         = (g_swd_diag.max31865.ch[2].valid != 0U) ? g_swd_diag.max31865.ch[2].temp_c : 0.0f;
    g_temp_pt3         = (g_swd_diag.max31865.ch[3].valid != 0U) ? g_swd_diag.max31865.ch[3].temp_c : 0.0f;
    g_temp_ds18        = (g_swd_diag.ds18b20.scratchpad_ok != 0U) ? g_swd_diag.ds18b20.temp_c : 0.0f;
    g_p130_volt        = g_swd_diag.p130.adc_volts;

    g_heater_mode      = (uint32_t)s_heater_mode;
    g_heater_duty_cmd  = (uint32_t)s_heater_duty;
    g_heater_duty_out  = (uint32_t)g_machine.heater_duty;
    g_heater_period_ms = s_heater_period_ms;
    g_heater_on_ms     = s_heater_on_ms;
    g_pumps_mask       = (uint32_t)g_swd_diag.io.pumps_mask;
    g_fan_on           = (uint32_t)g_swd_diag.io.fan_on;
    g_water_level      = (uint32_t)g_swd_diag.io.water_level;
    g_pt_valid_mask    = valid_mask;
    g_uptime_ms        = ms_ticks;
    g_temp_setpoint    = g_machine.sp_t_operator;
    g_pid_out_float    = s_warm_pid.last_out_pct;
    g_pid_ui_float     = s_warm_pid.last_ui;
    g_pid_err_float    = s_warm_pid.last_err;
    g_fsm_state        = (uint32_t)g_machine.fsm_state;
    g_pid_up_float     = s_warm_pid.last_up;
    g_ssr_tick         = (uint32_t)s_warm_pwm.tick_cnt;
    g_error_code       = (uint32_t)g_machine.error_code;
    g_zone_a_active    = s_zone_a_active ? 1U : 0U;
    g_zone_b_active    = s_zone_b_active ? 1U : 0U;
    (void)ch2; (void)ch3;
}

static void warming_step_outputs(uint32_t now_ms, bool run_pid, bool run_pwm) {
    if (run_pid) {
        float out_pct = PID_Compute(&s_warm_pid,
                                    g_machine.sp_t_operator,
                                    g_machine.temp_pt100,
                                    (float)WARMING_PID_PERIOD_MS / 1000.0f,
                                    g_machine.pid_kp,
                                    g_machine.pid_ti,
                                    g_machine.pid_td);
        s_pid_duty_pct = (uint8_t)(out_pct + 0.5f);
        if (s_pid_duty_pct > 100U) {
            s_pid_duty_pct = 100U;
        }
        s_heater_mode = (s_pid_duty_pct > 0U) ? 1U : 0U;
        s_heater_duty = s_pid_duty_pct;
        s_pid_last_ms = now_ms;
    }
    if (run_pwm) {
        bool heat_on = SSR_PwmTick(&s_warm_pwm, s_pid_duty_pct);
        Heater_SetDuty(heat_on ? 100U : 0U);
        SWD_Diag_RefreshIo();
        s_pwm_last_ms = now_ms;
    }
}

static void publish_w50_state(void);

static void publish_w31_state(void) {
    char st[5];
    snprintf(st, sizeof(st), "%04X", (unsigned int)g_machine.fsm_state);
    Protocol_SendUart1Write(0x31U, st, 4U);
}

static void exit_running_if_both_idle(void) {
    if (!s_zone_a_active && !s_zone_b_active && g_machine.fsm_state == STATE_RUNNING) {
        if (g_machine.pt100_ok && g_machine.temp_pt100 > READY_TEMP_MIN_C) {
            g_machine.fsm_state = STATE_STANDBY;
        } else if (g_machine.pt100_ok) {
            g_machine.fsm_state = STATE_WARMING;
        }
    }
}

static bool pump_water_ok(void) {
    SWD_Diag_RefreshIo();
    g_machine.water_level = g_swd_diag.io.water_level;
    return PUMP_WATER_OK(g_swd_diag.io.water_level);
}

static void warming_stop_to_safe(FSM_State_t next_state, uint16_t err_code) {
    s_zone_a_active = false;
    s_zone_b_active = false;
    Heater_Stop();
    LPC_GPIO2->FIOCLR = PUMP_ZONE_A_MASK | PUMP_ZONE_B_MASK;
    if (pump_water_ok()) {
        LPC_GPIO2->FIOSET = PUMP5_CIRC_MASK;
    } else {
        LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
    }
    LPC_GPIO0->FIOCLR = (1U << LED_RUN_PIN);
    if (err_code != ERR_NONE) {
        LPC_GPIO0->FIOSET = (1U << LED_FAULT_PIN);
    } else {
        LPC_GPIO0->FIOCLR = (1U << LED_FAULT_PIN);
    }
    PID_Reset(&s_warm_pid);
    SSR_PwmReset(&s_warm_pwm);
    s_pid_duty_pct = 0U;
    s_heater_mode  = 0U;
    s_heater_duty  = 0U;
    g_machine.fsm_state  = next_state;
    g_machine.error_code = err_code;
    SWD_Diag_RefreshIo();
}

static void warming_enter(uint32_t now_ms) {
    s_zone_a_active                     = false;
    s_zone_b_active                     = false;
    s_heater_manual_override            = false;
    g_hw_test_cfg.heater_outer_enabled  = false;
    PID_Reset(&s_warm_pid);
    SSR_PwmReset(&s_warm_pwm);
    g_machine.fsm_state  = STATE_WARMING;
    g_machine.error_code = ERR_NONE;

    bool water_ok = pump_water_ok();
    LPC_GPIO2->FIOCLR = PUMP_ZONE_A_MASK | PUMP_ZONE_B_MASK;
    if (water_ok) {
        LPC_GPIO2->FIOSET = PUMP5_CIRC_MASK;
    } else {
        LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
    }
    LPC_GPIO0->FIOSET = (1U << LED_RUN_PIN);
    LPC_GPIO0->FIOCLR = (1U << LED_FAULT_PIN);

    warming_step_outputs(now_ms, true, true);
    UART3_Printf("[WARMING] Enter WARMING (Pump5=%s wl=%u, Zone A/B OFF): T=%ld.%ldC | SP=%ld.%ldC | PID duty=%u%%\n",
                 water_ok ? "ON" : "OFF", (unsigned int)g_machine.water_level,
                 (long)(scale_x10(g_machine.temp_pt100) / 10),
                 (long)((scale_x10(g_machine.temp_pt100) < 0 ? -scale_x10(g_machine.temp_pt100) : scale_x10(g_machine.temp_pt100)) % 10),
                 (long)(scale_x10(g_machine.sp_t_operator) / 10),
                 (long)((scale_x10(g_machine.sp_t_operator) < 0 ? -scale_x10(g_machine.sp_t_operator) : scale_x10(g_machine.sp_t_operator)) % 10),
                 (unsigned int)s_pid_duty_pct);
}

static void warming_process(uint32_t now_ms) {
    /* Dry-run interlock: never run any pump when water_level <= 1 */
    if (!PUMP_WATER_OK(g_machine.water_level)) {
        if ((g_swd_diag.io.pumps_mask != 0U) || s_zone_a_active || s_zone_b_active) {
            LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
            s_zone_a_active   = false;
            s_zone_b_active   = false;
            exit_running_if_both_idle();
            SWD_Diag_RefreshIo();
            g_machine.pumps_active = false;
            publish_w31_state();
            publish_w50_state();
            UART3_Printf("[SAFE] water_level=%u <= 1 -> ALL pumps OFF\n",
                         (unsigned int)g_machine.water_level);
        }
    }

    if (s_heater_manual_override) {
        /* Keep PID telemetry live during Service Heater manual override without driving P2.0 */
        if (g_machine.pt100_ok && (uint32_t)(now_ms - s_pid_last_ms) >= WARMING_PID_PERIOD_MS) {
            (void)PID_Compute(&s_warm_pid,
                              g_machine.sp_t_operator,
                              g_machine.temp_pt100,
                              (float)WARMING_PID_PERIOD_MS / 1000.0f,
                              g_machine.pid_kp,
                              g_machine.pid_ti,
                              g_machine.pid_td);
            s_pid_last_ms = now_ms;
        }
        return;
    }

    if (!g_machine.pt100_ok) {
        if (g_machine.fsm_state != STATE_ERROR || g_machine.error_code != ERR_PT100_FAULT) {
            UART3_Printf("[WARMING] ERR_PT100_FAULT -> safe stop\n");
        }
        warming_stop_to_safe(STATE_ERROR, ERR_PT100_FAULT);
        return;
    }
    if (g_machine.temp_pt100 >= g_machine.t_max) {
        if (g_machine.fsm_state != STATE_ERROR || g_machine.error_code != ERR_OVERTEMP) {
            UART3_Printf("[WARMING] ERR_OVERTEMP -> safe stop\n");
        }
        warming_stop_to_safe(STATE_ERROR, ERR_OVERTEMP);
        return;
    }
    if (g_swd_diag.p25.fault_latched != 0U) {
        if (g_machine.fsm_state != STATE_ERROR || g_machine.error_code != ERR_COMM_TIMEOUT) {
            UART3_Printf("[WARMING] P2.5 safety fault -> safe stop\n");
        }
        warming_stop_to_safe(STATE_ERROR, ERR_COMM_TIMEOUT);
        return;
    }
#if WARMING_REQUIRE_WATER
    if (g_machine.water_level == 0U) {
        if (g_machine.fsm_state != STATE_ERROR || g_machine.error_code != ERR_DRY_BOIL) {
            UART3_Printf("[WARMING] ERR_DRY_BOIL -> safe stop\n");
        }
        warming_stop_to_safe(STATE_ERROR, ERR_DRY_BOIL);
        return;
    }
#endif

    if (g_machine.fsm_state == STATE_ERROR) {
        s_zone_a_active = false;
        s_zone_b_active = false;
        if (g_machine.temp_pt100 <= READY_TEMP_MIN_C) {
            warming_enter(now_ms);
        } else {
            g_machine.fsm_state  = STATE_STANDBY;
            g_machine.error_code = ERR_NONE;
            LPC_GPIO0->FIOCLR    = (1U << LED_FAULT_PIN);
            LPC_GPIO0->FIOSET    = (1U << LED_RUN_PIN);
            LPC_GPIO2->FIOCLR    = PUMP_ZONE_A_MASK | PUMP_ZONE_B_MASK;
            if (pump_water_ok()) {
                LPC_GPIO2->FIOSET = PUMP5_CIRC_MASK;
            } else {
                LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
            }
            PID_Reset(&s_warm_pid);
            SSR_PwmReset(&s_warm_pwm);
            warming_step_outputs(now_ms, true, true);
        }
        return;
    }

    if (g_machine.fsm_state == STATE_STANDBY || g_machine.fsm_state == STATE_END) {
        if (!s_zone_a_active && !s_zone_b_active &&
            g_machine.temp_pt100 <= (READY_TEMP_MIN_C - READY_REENTER_HYST_C)) {
            warming_enter(now_ms);
            return;
        }
    } else if (g_machine.fsm_state == STATE_WARMING) {
        if (g_machine.temp_pt100 > READY_TEMP_MIN_C) {
            g_machine.fsm_state = STATE_STANDBY;
            publish_w31_state();
            UART3_Printf("[WARMING] Bath > 35.0C -> STATE_STANDBY (Ready)\n");
        }
    } else if (g_machine.fsm_state == STATE_RUNNING) {
        if (!s_zone_a_active && !s_zone_b_active) {
            exit_running_if_both_idle();
        }
    }

    /* Keep Pump 5 running automatically whenever water_level > 1 */
    if (PUMP_WATER_OK(g_machine.water_level) && (g_swd_diag.io.pumps_mask & (1U << 4)) == 0U) {
        LPC_GPIO2->FIOSET = PUMP5_CIRC_MASK;
        SWD_Diag_RefreshIo();
    }

    /* Run Tustin PI + 100ms SSR PWM across ALL active states (WARMING, STANDBY, RUNNING, END) */
    bool run_pid = ((uint32_t)(now_ms - s_pid_last_ms) >= WARMING_PID_PERIOD_MS);
    bool run_pwm = ((uint32_t)(now_ms - s_pwm_last_ms) >= WARMING_PWM_TICK_MS);
    warming_step_outputs(now_ms, run_pid, run_pwm);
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
    char out[48];
    int32_t t10 = c->valid ? scale_x10(c->temp_c) : 0;
    int32_t r10 = scale_x10(c->r_ohm);
    if (r10 < 0) r10 = 0;
    snprintf(out, sizeof(out), "%u,%ld,%ld,%u",
             c->valid ? 1U : 0U, (long)t10, (long)r10, (unsigned int)c->fault_latched);
    send_u1_str((uint8_t)(0x51U + ch), out);
}

static void publish_spi(void) {
    char out[48];
    uint8_t ch = g_swd_diag.max31865.active_ch;
    if (ch >= MAX31865_SENSOR_COUNT) ch = 0U;
    snprintf(out, sizeof(out), "%u,%u,%u,%u,%u",
             g_swd_diag.max31865.spi_ok ? 1U : 0U,
             (unsigned int)g_swd_diag.max31865.spi_loopback_55,
             (unsigned int)g_swd_diag.max31865.spi_loopback_aa,
             g_swd_diag.max31865.drdy_timeout ? 1U : 0U,
             (unsigned int)g_swd_diag.max31865.ch[ch].conv_ms);
    send_u1_str(0x55U, out);
}

static void publish_ds18(void) {
    const volatile SWD_Ds18b20Diag_t *d = &g_swd_diag.ds18b20;
    char out[48];
    unsigned st = d->scratchpad_ok ? 2U : (d->presence_ok ? 1U : 0U);
    int32_t t10 = d->scratchpad_ok ? scale_x10(d->temp_c) : 0;
    snprintf(out, sizeof(out), "%u,%ld,%u,%u",
             st, (long)t10, (unsigned int)d->resolution_bits, (unsigned int)d->pin_idle_level);
    send_u1_str(0x56U, out);
}

static void publish_water_floats(void) {
    char out[48];
    snprintf(out, sizeof(out), "%u,%u,%u,%u",
             (unsigned int)g_swd_diag.io.water_level,
             (unsigned int)g_swd_diag.io.water_lvl1,
             (unsigned int)g_swd_diag.io.water_lvl2,
             (unsigned int)g_swd_diag.io.water_lvl3);
    send_u1_str(0x57U, out);
}

static void publish_p130(void) {
    const volatile SWD_P130Diag_t *p = &g_swd_diag.p130;
    char out[48];
    snprintf(out, sizeof(out), "%u,%lu",
             (unsigned int)p->adc_raw, (unsigned long)p->adc_mv);
    send_u1_str(0x58U, out);
}

static void publish_eeprom(void) {
    const volatile SWD_EepromDiag_t *e = &g_swd_diag.eeprom;
    char out[36];
    unsigned rw = s_eep_tested ? ((e->rw_test_ok && e->page_test_ok) ? 1U : 2U) : 0U;
    snprintf(out, sizeof(out), "%u,%u,%u,%u,%u,%lu",
             e->detected ? 1U : 0U, (unsigned int)e->dev_addr,
             (unsigned int)e->sda_idle, (unsigned int)e->scl_idle,
             rw, (unsigned long)(e->last_i2c_stat & 0xFFUL));
    send_u1_str(0x59U, out);
}

static void publish_p25(void) {
    const volatile SWD_P25Diag_t *p = &g_swd_diag.p25;
    char out[36];
    unsigned pull = (p->pull_mode == P25_PULL_UP) ? 0U
                    : ((p->pull_mode == P25_PULL_NONE) ? 1U : 2U);
    snprintf(out, sizeof(out), "%u,%u,%u,%u,%u,%lu",
             p->armed ? 1U : 0U, pull,
             (unsigned int)p->pin_level, (unsigned int)p->expected_level,
             p->fault_latched ? 1U : 0U, (unsigned long)p->irq_count);
    send_u1_str(0x5AU, out);
}

static void publish_uart1(void) {
    SWD_Diag_RefreshUart();
    const Protocol_UartPortDiag_t *u1 = Protocol_GetUart1Diag();
    char b1[48];
    snprintf(b1, sizeof(b1), "%lu,%lu,%lu,%u",
             (unsigned long)u1->tx_frames, (unsigned long)u1->rx_frames_ok,
             (unsigned long)u1->rx_frames_err, g_swd_diag.uart.uart1.init_ok ? 1U : 0U);
    send_u1_str(0x5BU, b1);
}

static void publish_uart2(void) {
    SWD_Diag_RefreshUart();
    const Protocol_UartPortDiag_t *u2 = Protocol_GetUart2Diag();
    char b2[48];
    snprintf(b2, sizeof(b2), "%lu,%lu,%lu,%u",
             (unsigned long)u2->tx_frames, (unsigned long)u2->rx_frames_ok,
             (unsigned long)u2->rx_frames_err, g_swd_diag.uart.uart2.init_ok ? 1U : 0U);
    send_u1_str(0x5CU, b2);
}

static void post_delay_ms(uint32_t ms) {
    uint32_t start = ms_ticks;
    while ((uint32_t)(ms_ticks - start) < ms) {
        __NOP();
    }
}

static void publish_boot_status(uint8_t step, uint16_t pass_mask, uint16_t fail_mask) {
    uint8_t pct = (step >= POST_TOTAL_STEPS) ? 100U : (uint8_t)((step * 100U) / POST_TOTAL_STEPS);
    char out[28];
    snprintf(out, sizeof(out), "%u,%u,%u,%u",
             (unsigned int)step, (unsigned int)pct,
             (unsigned int)pass_mask, (unsigned int)fail_mask);
    send_u1_str(0x5EU, out);
}

static void compute_boot_masks(uint16_t *pass_out, uint16_t *fail_out) {
    uint16_t p = 0U, f = 0U;
    /* 0: PT1000 & SPI */
    if (g_swd_diag.max31865.spi_ok != 0U && g_swd_diag.max31865.ch[0].valid != 0U) p |= (uint16_t)(1U << 0);
    else f |= (uint16_t)(1U << 0);
    /* 1: DS18B20 P0.22 */
    if (g_swd_diag.ds18b20.scratchpad_ok != 0U) p |= (uint16_t)(1U << 1);
    else f |= (uint16_t)(1U << 1);
    /* 2: Water Level Floats (passive switches) */
    if (g_swd_diag.active_mask & SWD_DIAG_MASK_IO) p |= (uint16_t)(1U << 2);
    else f |= (uint16_t)(1U << 2);
    /* 3: P1.30 ADC0 */
    if (g_swd_diag.p130.adc_valid != 0U) p |= (uint16_t)(1U << 3);
    else f |= (uint16_t)(1U << 3);
    /* 4: EEPROM 24C256 */
    if (g_swd_diag.eeprom.detected != 0U) p |= (uint16_t)(1U << 4);
    else f |= (uint16_t)(1U << 4);
    /* 5: P2.5 Safety IRQ Guard */
    if (g_swd_diag.p25.armed != 0U && g_swd_diag.p25.fault_latched == 0U) p |= (uint16_t)(1U << 5);
    else f |= (uint16_t)(1U << 5);
    /* 6: Cooling Fan POST snapshot */
    if (s_boot_post_fan_ok) p |= (uint16_t)(1U << 6);
    else f |= (uint16_t)(1U << 6);
    /* 7..11: Pumps 1..5 POST snapshot */
    p |= (uint16_t)(((uint16_t)s_boot_post_pump_pass_mask & 0x1FU) << 7);
    f |= (uint16_t)(((uint16_t)s_boot_post_pump_fail_mask & 0x1FU) << 7);
    /* 12: Heater Soft Check snapshot */
    if (s_boot_post_heater_ok) p |= (uint16_t)(1U << 12);
    else f |= (uint16_t)(1U << 12);
    /* 13: Comm Bus UART1 & UART2 */
    if (g_swd_diag.uart.uart1.init_ok != 0U && g_swd_diag.uart.uart2.init_ok != 0U) p |= (uint16_t)(1U << 13);
    else f |= (uint16_t)(1U << 13);
    if (pass_out) *pass_out = p;
    if (fail_out) *fail_out = f;
}

static void handle_service_command(uint8_t fc, uint8_t len, const char *payload) {
    if (!payload) return;

    switch (fc) {
        case 0x60U: /* STOP ALL actuators safely */
            s_zone_a_active          = false;
            s_zone_b_active          = false;
            s_heater_manual_override = true;
            g_machine.fsm_state      = STATE_STANDBY;
            g_machine.error_code     = ERR_NONE;
            PID_Reset(&s_warm_pid);
            SSR_PwmReset(&s_warm_pwm);
            s_pid_duty_pct           = 0U;
            s_heater_mode            = 0U;
            s_heater_duty            = 0U;
            HWTest_StopAllActuators();
            publish_w50_state();
            s_last_tx_ms = ms_ticks;
            UART3_Printf("[SVC] STOP ALL actuators (heater manual override ON)\n");
            break;

        case 0x61U: /* Digital output control: [id][0|1] (does NOT stop PID/Heater) */
            if (len == 2U && (payload[1] == '0' || payload[1] == '1')) {
                bool on = (payload[1] == '1');
                char id = payload[0];
                if (id >= '1' && id <= '5') {
                    uint32_t mask = (1U << g_hw_pump_pins[id - '1']);
                    if (on) {
                        if (pump_water_ok()) {
                            LPC_GPIO2->FIOSET = mask;
                        } else {
                            LPC_GPIO2->FIOCLR = mask;
                            UART3_Printf("[SVC] Pump %c blocked (water_level=%u <= 1)\n",
                                         id, (unsigned int)g_machine.water_level);
                        }
                    } else {
                        LPC_GPIO2->FIOCLR = mask;
                    }
                } else if (id == '6') {
                    if (on) {
                        if (pump_water_ok()) {
                            LPC_GPIO2->FIOSET = PUMP_PINS_MASK;
                        } else {
                            LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
                            UART3_Printf("[SVC] All pumps blocked (water_level=%u <= 1)\n",
                                         (unsigned int)g_machine.water_level);
                        }
                    } else {
                        LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
                    }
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
                s_heater_manual_override = true;
                g_machine.fsm_state      = STATE_STANDBY;
                g_machine.error_code     = ERR_NONE;
                Heater_Stop();
                PID_Reset(&s_warm_pid);
                SSR_PwmReset(&s_warm_pwm);
                s_pid_duty_pct = 0U;
                s_heater_mode  = mode;
                s_heater_duty  = (mode == 0U || duty == 0U) ? 0U : (uint8_t)duty;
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
                if (len == 14U) {
                    s_w5d_ack_pending = true;
                    s_w5d_last_cmd_ms = ms_ticks;
                }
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

static bool is_esp_display_frame(uint8_t fc, uint8_t len) {
    if (fc >= 0x01U && fc <= 0x10U && len == 32U) return true;
    if (fc >= 0x1AU && fc <= 0x1DU && len >= 1U && len <= 15U) return true;
    if ((fc == 0x20U || fc == 0x30U) && len == 2U) return true;
    if (fc >= 0x40U && fc <= 0x4FU && len == 4U) return true;
    return false;
}

static bool parse_signed_tenths4(const char *payload, int32_t *tenths_out) {
    if (!payload || !tenths_out) return false;
    bool neg = (payload[0] == '-');
    uint32_t mag = 0U;
    if (neg) {
        if (!parse_u32_fixed(&payload[1], 3U, &mag)) return false;
        *tenths_out = -(int32_t)mag;
    } else {
        if (!parse_u32_fixed(payload, 4U, &mag)) return false;
        *tenths_out = (int32_t)mag;
    }
    return true;
}

static void handle_hmi_operating_write(uint8_t fc, uint8_t len, const char *payload) {
    int32_t tenths = 0;
    if (len != 4U || !parse_signed_tenths4(payload, &tenths)) return;

    float val = (float)tenths / 10.0f;
    char wire4[5];

    if (fc == 0x40U) {
        float lo = (g_machine.t_max > g_machine.t_min) ? g_machine.t_min : 0.0f;
        float hi = (g_machine.t_max > g_machine.t_min) ? g_machine.t_max : 99.9f;
        if (val < lo) val = lo;
        if (val > hi) val = hi;
        g_machine.sp_t_operator = val;

        int32_t sp10 = scale_x10(val);
        if (sp10 < -999) sp10 = -999;
        if (sp10 > 9999) sp10 = 9999;
        if (sp10 < 0) snprintf(wire4, sizeof(wire4), "-%03ld", (long)(-sp10));
        else          snprintf(wire4, sizeof(wire4), "%04ld", (long)sp10);
    } else {
        switch (fc) {
            case 0x41U: g_machine.sp_t_hot = val; break;
            case 0x42U: g_machine.sp_fan   = val; break;
            case 0x43U: g_machine.t_max    = val; break;
            case 0x44U: g_machine.t_min    = val; break;
            default: return;
        }
        memcpy(wire4, payload, 4U);
        wire4[4] = '\0';
    }

    (void)HMI_BridgeCacheWrite(fc, 4U, wire4);
    Protocol_SendUart1Write(fc, wire4, 4U);
    Protocol_SendWrite(fc, wire4, 4U);
    s_last_tx_ms = ms_ticks;
    UART3_Printf("[HMI->ESP] W%02X \"%s\"\n", (unsigned int)fc, wire4);

    if (fc == 0x40U) {
        s_heater_manual_override = false;
        if (!s_zone_a_active && !s_zone_b_active &&
            g_machine.pt100_ok && g_machine.temp_pt100 <= READY_TEMP_MIN_C) {
            warming_enter(ms_ticks);
        }
    }
}

void Service_OnUartRx(uint8_t uart_port, char cmd, uint8_t fc,
                      uint8_t len, const char *payload, bool lrc_ok) {
    if (!lrc_ok) return;
    if (uart_port == 1U && cmd == 'W') {
        if (fc >= 0x60U && fc <= 0x66U) {
            handle_service_command(fc, len, payload);
        } else if (fc == 0x67U && len == 2U && payload &&
                   (payload[0] == 'A' || payload[0] == 'B') &&
                   (payload[1] == '0' || payload[1] == '1')) {
            bool is_a     = (payload[0] == 'A');
            bool is_start = (payload[1] == '1');
            uint32_t zmask = is_a ? PUMP_ZONE_A_MASK : PUMP_ZONE_B_MASK;
            if (is_start) {
                bool water_ok = pump_water_ok();
                if (!water_ok) {
                    LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
                    SWD_Diag_RefreshIo();
                    publish_w31_state();
                    publish_w50_state();
                    s_last_tx_ms = ms_ticks;
                    UART3_Printf("[ZONE] Zone %c START blocked (water_level=%u <= 1)\n",
                                 payload[0], (unsigned int)g_machine.water_level);
                } else if (!s_heater_manual_override && g_machine.pt100_ok &&
                           (g_machine.temp_pt100 > READY_TEMP_MIN_C) &&
                           (g_machine.fsm_state == STATE_STANDBY ||
                            g_machine.fsm_state == STATE_RUNNING ||
                            g_machine.fsm_state == STATE_END)) {
                    if (is_a) s_zone_a_active = true;
                    else      s_zone_b_active = true;
                    LPC_GPIO2->FIOSET    = zmask | PUMP5_CIRC_MASK;
                    LPC_GPIO0->FIOSET    = (1U << LED_RUN_PIN);
                    g_machine.fsm_state  = STATE_RUNNING;
                    g_machine.error_code = ERR_NONE;
                    SWD_Diag_RefreshIo();
                    publish_w31_state();
                    publish_w50_state();
                    s_last_tx_ms = ms_ticks;
                    UART3_Printf("[ZONE] Zone %c START (%s, Pump5=ON, FSM=0x%04X)\n",
                                 payload[0], is_a ? "P1+P2" : "P3+P4",
                                 (unsigned int)g_machine.fsm_state);
                }
            } else {
                if (is_a) s_zone_a_active = false;
                else      s_zone_b_active = false;
                LPC_GPIO2->FIOCLR = zmask;
                if (pump_water_ok()) {
                    LPC_GPIO2->FIOSET = PUMP5_CIRC_MASK;
                } else {
                    LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
                }
                exit_running_if_both_idle();
                SWD_Diag_RefreshIo();
                publish_w31_state();
                publish_w50_state();
                s_last_tx_ms = ms_ticks;
                UART3_Printf("[ZONE] Zone %c STOP (activeA=%u activeB=%u, FSM=0x%04X)\n",
                             payload[0], s_zone_a_active ? 1U : 0U,
                             s_zone_b_active ? 1U : 0U,
                             (unsigned int)g_machine.fsm_state);
            }
        } else if (fc >= 0x40U && fc <= 0x44U && len == 4U) {
            handle_hmi_operating_write(fc, len, payload);
        } else if (fc == 0x17U && len == 14U) {
            Protocol_SendWrite(0x17U, payload, len);
            UART3_Printf("[HMI->ESP] W17 Batch Start \"%s\" (FSM=0x%04X)\n",
                         payload ? payload : "", (unsigned int)g_machine.fsm_state);
        } else if (fc == 0x18U && len == 14U) {
            Protocol_SendWrite(0x18U, payload, len);
            exit_running_if_both_idle();
            UART3_Printf("[HMI->ESP] W18 Batch Done \"%s\" (FSM=0x%04X)\n",
                         payload ? payload : "", (unsigned int)g_machine.fsm_state);
        }
    } else if (uart_port == 2U && cmd == 'W') {
        if (is_esp_display_frame(fc, len) && HMI_BridgeCacheWrite(fc, len, payload)) {
            Protocol_SendUart1Write(fc, payload, len);
            s_last_tx_ms = ms_ticks;
            UART3_Printf("[ESP->HMI] W%02X len=%u\n", (unsigned int)fc, (unsigned int)len);
        }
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

    /* Step-by-step top-to-bottom 14-item hardware POST checklist (Fan > Pumps 1..5 > Heater, excl. Drain) */
    uint16_t bpass = 0U, bfail = 0U;
    publish_boot_status(0U, 0U, 0U);

    /* 01 (bit 0): PT1000 4-CH & SPI */
    SWD_Diag_RefreshMax31865All(MAX31865_DRDY_TIMEOUT_MS, g_hw_test_cfg.pt_offset_ohm);
    if (g_swd_diag.max31865.spi_ok != 0U && g_swd_diag.max31865.ch[0].valid != 0U) bpass |= (uint16_t)(1U << 0);
    else bfail |= (uint16_t)(1U << 0);
    publish_spi();
    publish_pt_ch(0U);
    publish_boot_status(1U, bpass, bfail);

    /* 02 (bit 1): DS18B20 Board Sensor (P0.22) */
    SWD_Diag_RefreshDs18b20(true);
    if (g_swd_diag.ds18b20.scratchpad_ok != 0U) bpass |= (uint16_t)(1U << 1);
    else bfail |= (uint16_t)(1U << 1);
    publish_ds18();
    publish_boot_status(2U, bpass, bfail);

    /* 03 (bit 2): Water Level Floats (P2.7-P2.9) */
    SWD_Diag_RefreshIo();
    bpass |= (uint16_t)(1U << 2);
    publish_water_floats();
    publish_boot_status(3U, bpass, bfail);

    /* 04 (bit 3): Analog Input ADC0 (P1.30) */
    SWD_Diag_RefreshP130(P130_MODE_ADC, false);
    if (g_swd_diag.p130.adc_valid != 0U) bpass |= (uint16_t)(1U << 3);
    else bfail |= (uint16_t)(1U << 3);
    publish_p130();
    publish_boot_status(4U, bpass, bfail);

    /* 05 (bit 4): EEPROM 24C256 (I2C1, non-destructive passive probe) */
    SWD_Diag_RefreshEeprom(false);
    if (g_swd_diag.eeprom.detected != 0U) bpass |= (uint16_t)(1U << 4);
    else bfail |= (uint16_t)(1U << 4);
    publish_eeprom();
    publish_boot_status(5U, bpass, bfail);

    /* 06 (bit 5): Safety IRQ Guard (P2.5 EINT3) */
    SWD_Diag_RefreshP25();
    if (g_swd_diag.p25.armed != 0U && g_swd_diag.p25.fault_latched == 0U) bpass |= (uint16_t)(1U << 5);
    else bfail |= (uint16_t)(1U << 5);
    publish_p25();
    publish_boot_status(6U, bpass, bfail);

    /* 07 (bit 6): Cooling Fan (P1.29) — PASS if ADC0 (P1.30) fluctuates when Fan turns ON */
    LPC_GPIO1->FIOCLR = (1U << FAN_PIN);
    LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
    Heater_Stop();
    post_delay_ms(50U);

    uint16_t base_raw = 0U, base_min = 0U, base_max = 0U;
    uint32_t base_mv  = 0U;
    bool base_ok = P130_Adc_ReadAvg(16U, &base_raw, &base_min, &base_max, &base_mv, NULL);
    uint16_t base_spread = (base_max >= base_min) ? (uint16_t)(base_max - base_min) : 0U;

    LPC_GPIO1->FIOSET = (1U << FAN_PIN);
    SWD_Diag_RefreshIo();

    uint16_t overall_min = 4095U, overall_max = 0U;
    uint32_t max_delta_raw = 0U, max_delta_mv = 0U;
    uint8_t  fan_samples = 0U;
    for (uint8_t w = 0U; w < 5U; w++) {
        post_delay_ms(50U);
        uint16_t r_avg = 0U, r_min = 0U, r_max = 0U;
        uint32_t r_mv  = 0U;
        if (P130_Adc_ReadAvg(16U, &r_avg, &r_min, &r_max, &r_mv, NULL)) {
            fan_samples++;
            if (r_min < overall_min) overall_min = r_min;
            if (r_max > overall_max) overall_max = r_max;
            uint32_t d_raw = (r_avg >= base_raw) ? (uint32_t)(r_avg - base_raw) : (uint32_t)(base_raw - r_avg);
            uint32_t d_mv  = (r_mv >= base_mv) ? (r_mv - base_mv) : (base_mv - r_mv);
            if (d_raw > max_delta_raw) max_delta_raw = d_raw;
            if (d_mv  > max_delta_mv)  max_delta_mv  = d_mv;
        }
    }

    LPC_GPIO1->FIOCLR = (1U << FAN_PIN);
    SWD_Diag_RefreshIo();
    post_delay_ms(60U);

    uint16_t on_spread = (overall_max >= overall_min) ? (uint16_t)(overall_max - overall_min) : 0U;
    bool fan_fluct = base_ok && (fan_samples > 0U) &&
                     (max_delta_mv >= POST_FAN_ADC_DELTA_MV ||
                      max_delta_raw >= POST_FAN_ADC_DELTA_RAW ||
                      on_spread >= (uint16_t)(base_spread + POST_FAN_ADC_SPREAD_RAW));
    s_boot_post_fan_ok  = fan_fluct;
    g_post_fan_base_mv  = base_mv;
    g_post_fan_delta_mv = max_delta_mv;
    if (fan_fluct) bpass |= (uint16_t)(1U << 6);
    else bfail |= (uint16_t)(1U << 6);
    UART3_Printf("[BOOT] Fan POST: base=%lumV d_mv=%lu d_raw=%lu spread=%u->%u -> %s\n",
                 (unsigned long)base_mv, (unsigned long)max_delta_mv, (unsigned long)max_delta_raw,
                 (unsigned int)base_spread, (unsigned int)on_spread, fan_fluct ? "PASS" : "FAIL");
    publish_boot_status(7U, bpass, bfail);

    /* 08..12 (bits 7..11): Pumps 1..5 sequentially (20% each) — require water_level > 1, else default FAIL */
    s_boot_post_pump_pass_mask = 0U;
    s_boot_post_pump_fail_mask = 0U;
    for (uint8_t idx = 0U; idx < 5U; idx++) {
        LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
        if (!pump_water_ok()) {
            g_post_pump_mv[idx] = 0U;
            bfail |= (uint16_t)(1U << (7U + idx));
            s_boot_post_pump_fail_mask |= (uint8_t)(1U << idx);
            UART3_Printf("[BOOT] Pump %u (%u%%): water_level=%u <= 1 -> FAULT (NO WATER)\n",
                         (unsigned int)(idx + 1U), (unsigned int)((idx + 1U) * 20U),
                         (unsigned int)g_machine.water_level);
            publish_boot_status((uint8_t)(8U + idx), bpass, bfail);
            continue;
        }
        LPC_GPIO2->FIOSET = (1U << g_hw_pump_pins[idx]);
        SWD_Diag_RefreshIo();

        post_delay_ms(80U);
        uint32_t mv_sum = 0U;
        uint8_t  good_samples = 0U;
        for (uint8_t k = 0U; k < 3U; k++) {
            uint16_t r_avg = 0U, r_min = 0U, r_max = 0U;
            uint32_t r_mv  = 0U;
            if (P130_Adc_ReadAvg(16U, &r_avg, &r_min, &r_max, &r_mv, NULL)) {
                mv_sum += r_mv;
                good_samples++;
            }
            if (k < 2U) post_delay_ms(40U);
        }

        LPC_GPIO2->FIOCLR = (1U << g_hw_pump_pins[idx]);
        SWD_Diag_RefreshIo();
        post_delay_ms(60U);

        uint32_t avg_mv = (good_samples > 0U) ? (mv_sum / good_samples) : 0U;
        g_post_pump_mv[idx] = avg_mv;
        bool pump_ok = (good_samples > 0U && avg_mv > POST_PUMP_ADC_THRESH_MV);
        if (pump_ok) {
            bpass |= (uint16_t)(1U << (7U + idx));
            s_boot_post_pump_pass_mask |= (uint8_t)(1U << idx);
        } else {
            bfail |= (uint16_t)(1U << (7U + idx));
            s_boot_post_pump_fail_mask |= (uint8_t)(1U << idx);
        }
        UART3_Printf("[BOOT] Pump %u (%u%%): ADC0=%lumV (>340mV) -> %s\n",
                     (unsigned int)(idx + 1U), (unsigned int)((idx + 1U) * 20U),
                     (unsigned long)avg_mv, pump_ok ? "PASS" : "FAULT");
        publish_boot_status((uint8_t)(8U + idx), bpass, bfail);
    }

    /* 13 (bit 12): Heater Soft Check (auto-pass if PWM peripheral/pin/safety checks pass) */
    Heater_Stop();
    SWD_Diag_RefreshIo();
    bool pwm_ready = ((LPC_SC->PCONP & (1U << 6)) != 0U) && (g_swd_diag.io.pwm_mr0 > 0U);
    bool safe_off  = (Heater_GetDuty() == 0U) && (g_swd_diag.io.pwm_mr1 == 0U) &&
                     ((LPC_GPIO2->FIOPIN & (1U << HEATER_PWM_PIN)) == 0U);
    bool safety_ok = (g_swd_diag.p25.fault_latched == 0U) &&
                     (g_swd_diag.max31865.ch[0].valid == 0U || g_swd_diag.max31865.ch[0].temp_c < g_machine.t_max);
    s_boot_post_heater_ok = (pwm_ready && safe_off && safety_ok);
    if (s_boot_post_heater_ok) bpass |= (uint16_t)(1U << 12);
    else bfail |= (uint16_t)(1U << 12);
    UART3_Printf("[BOOT] Heater soft check: pwm=%u safeOff=%u safety=%u -> %s\n",
                 pwm_ready ? 1U : 0U, safe_off ? 1U : 0U, safety_ok ? 1U : 0U,
                 s_boot_post_heater_ok ? "AUTO-PASS" : "FAIL");
    publish_w50_state();
    publish_boot_status(13U, bpass, bfail);

    /* 14 (bit 13): Comm Bus UART1 & UART2 */
    SWD_Diag_RefreshUart();
    if (g_swd_diag.uart.uart1.init_ok != 0U && g_swd_diag.uart.uart2.init_ok != 0U) bpass |= (uint16_t)(1U << 13);
    else bfail |= (uint16_t)(1U << 13);
    s_boot_pass_mask = bpass;
    s_boot_fail_mask = bfail;
    g_post_pass_mask = (uint32_t)bpass;
    g_post_fail_mask = (uint32_t)bfail;
    publish_uart1();
    publish_boot_status(POST_TOTAL_STEPS, bpass, bfail);
    UART3_Printf("[BOOT] POST complete (excl. Drain): pass=0x%04X fail=0x%04X pumpFail=0x%02X\n",
                 (unsigned int)bpass, (unsigned int)bfail, (unsigned int)s_boot_post_pump_fail_mask);

    sync_machine_from_diag();

    /* Boot check: ONLY Pump 5 turns ON when water_level > 1; Ready once bath temp > 35.0C */
    s_zone_a_active = false;
    s_zone_b_active = false;
    LPC_GPIO2->FIOCLR = PUMP_PINS_MASK;
    if (pump_water_ok()) {
        LPC_GPIO2->FIOSET = PUMP5_CIRC_MASK;
    }

    if (!g_machine.pt100_ok) {
        warming_stop_to_safe(STATE_ERROR, ERR_PT100_FAULT);
    } else if (g_machine.temp_pt100 <= READY_TEMP_MIN_C) {
        warming_enter(ms_ticks);
    } else {
        g_machine.fsm_state  = STATE_STANDBY;
        g_machine.error_code = ERR_NONE;
        PID_Reset(&s_warm_pid);
        SSR_PwmReset(&s_warm_pwm);
        LPC_GPIO0->FIOSET    = (1U << LED_RUN_PIN);
        warming_step_outputs(ms_ticks, true, true);
    }
    sync_machine_from_diag();

    s_last_tx_ms  = ms_ticks;
    s_last_log_ms = ms_ticks;

    UART3_Printf("[SERVICE MODE] Ready on UART1 (115200 8N1) for Nextion HMI (FSM=0x%04X).\n",
                 (unsigned int)g_machine.fsm_state);
}

void Service_Process(uint32_t now_ms) {
    Protocol_ProcessRx();
    SWD_Diag_Heartbeat();
    HWTest_HeaterDualProcess(now_ms);
    (void)HWTest_PollAllPassive(now_ms, HWTEST_POLL_PASSIVE_ALL);
    Protocol_ProcessRx();
    sync_machine_from_diag();
    now_ms = ms_ticks;
    warming_process(now_ms);
    sync_machine_from_diag();
    now_ms = ms_ticks;

    if ((uint32_t)(now_ms - s_last_log_ms) >= 3000U) {
        s_last_log_ms = now_ms;
        const Protocol_UartPortDiag_t *u1 = Protocol_GetUart1Diag();
        const Protocol_UartPortDiag_t *u2 = Protocol_GetUart2Diag();
        int32_t sp10 = scale_x10(g_machine.sp_t_operator);
        int32_t t010 = scale_x10(g_machine.temp_pt100);
        UART3_Printf("[SVC LIVE] FSM=0x%04X SP=%ld.%ldC T0=%ld.%ldC PID=%u%% | U1(TX=%lu RX=%lu ERR=%lu) U2(TX=%lu RX=%lu ERR=%lu) EEP(det=%u) P25(arm=%u irq=%lu) PT0ok=%u DS18ok=%u ADC=%u lastTX=\"%s\"\n",
                     (unsigned int)g_machine.fsm_state,
                     (long)(sp10 / 10), (long)((sp10 < 0 ? -sp10 : sp10) % 10),
                     (long)(t010 / 10), (long)((t010 < 0 ? -t010 : t010) % 10),
                     (unsigned int)s_pid_duty_pct,
                     (unsigned long)u1->tx_frames, (unsigned long)u1->rx_frames_ok,
                     (unsigned long)u1->rx_frames_err,
                     (unsigned long)u2->tx_frames, (unsigned long)u2->rx_frames_ok,
                     (unsigned long)u2->rx_frames_err,
                     (unsigned int)g_swd_diag.eeprom.detected,
                     (unsigned int)g_swd_diag.p25.armed,
                     (unsigned long)g_swd_diag.p25.irq_count,
                     (unsigned int)g_swd_diag.max31865.ch[0].valid,
                     (unsigned int)g_swd_diag.ds18b20.scratchpad_ok,
                     (unsigned int)g_swd_diag.p130.adc_raw,
                     u1->last_tx_frame[0] ? u1->last_tx_frame : "-");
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
        case 13:
            /* Only echo W5D once (debounced 400ms) after a 14-byte W62 Dual command so
             * periodic telemetry never overwrites Period/Ton while editing on Nextion. */
            if (s_w5d_ack_pending && (uint32_t)(now_ms - s_w5d_last_cmd_ms) >= 400U) {
                s_w5d_ack_pending = false;
                publish_w5d_heater_dual();
            } else {
                sent = false;
            }
            break;
        case 14: {
            char st[5];
            snprintf(st, sizeof(st), "%04X", (unsigned int)g_machine.fsm_state);
            Protocol_SendUart1Write(0x31U, st, 4U);
            break;
        }
        case 15:
            send_u1_temp_x10(0x11U, g_machine.temp_ds18b20, g_machine.ds18b20_ok);
            break;
        case 16:
            if (g_machine.pt100_ok) send_u1_temp_x10(0x12U, g_machine.temp_pt100, true);
            else sent = false;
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
        case 22: {
            unsigned mask = (g_machine.ds18b20_ok ? 1U : 0U) | (g_machine.pt100_ok ? 2U : 0U);
            char m_str[2] = { (char)('0' + mask), '\0' };
            Protocol_SendUart1Write(0x33U, m_str, 1U);
            break;
        }
        case 23:
            compute_boot_masks(&s_boot_pass_mask, &s_boot_fail_mask);
            g_post_pass_mask = (uint32_t)s_boot_pass_mask;
            g_post_fail_mask = (uint32_t)s_boot_fail_mask;
            publish_boot_status(POST_TOTAL_STEPS, s_boot_pass_mask, s_boot_fail_mask);
            break;
        case 24:
            sent = HMI_BridgeEmitNextCached();
            break;
        default:
            sent = false;
            break;
    }
    if (sent) {
        s_last_tx_ms = now_ms;
    }
    if (++s_tx_slot >= 25U) s_tx_slot = 0U;
}
