#ifndef SERVICE_HMI_H
#define SERVICE_HMI_H

#include <stdint.h>
#include <stdbool.h>

/* Flat volatile telemetry globals exported for Embedded Live Studio SWD Watch */
extern volatile float    g_temp_pt0;
extern volatile float    g_temp_pt1;
extern volatile float    g_temp_pt2;
extern volatile float    g_temp_pt3;
extern volatile float    g_temp_ds18;
extern volatile float    g_p130_volt;

extern volatile uint32_t g_heater_mode;
extern volatile uint32_t g_heater_duty_cmd;
extern volatile uint32_t g_heater_duty_out;
extern volatile uint32_t g_heater_period_ms;
extern volatile uint32_t g_heater_on_ms;
extern volatile uint32_t g_pumps_mask;
extern volatile uint32_t g_fan_on;
extern volatile uint32_t g_water_level;
extern volatile uint32_t g_pt_valid_mask;
extern volatile uint32_t g_uptime_ms;
extern volatile float    g_temp_setpoint;
extern volatile float    g_pid_out_float;
extern volatile float    g_pid_ui_float;
extern volatile float    g_pid_err_float;
extern volatile uint32_t g_fsm_state;
extern volatile float    g_pid_up_float;
extern volatile uint32_t g_ssr_tick;
extern volatile uint32_t g_error_code;

/* Initialize all hardware diagnostics, safe actuator defaults (ALL OFF),
 * UART1 (Nextion HMI) / UART2 (ESP32) / UART3 (Debug CLI), and Service callbacks. */
void Service_Init(void);

/* Non-blocking main-loop tick: polls sensors/IO/IRQ/UARTs and publishes
 * Service Mode frames (W50..W5C + core W11/W12/W14/W15/W1E/W31/W32/W40) over UART1. */
void Service_Process(uint32_t now_ms);

/* Rx callback registered with Protocol_SetRxCallback for Test1 ASCII frames. */
void Service_OnUartRx(uint8_t uart_port, char cmd, uint8_t fc,
                      uint8_t len, const char *payload, bool lrc_ok);

#endif /* SERVICE_HMI_H */
