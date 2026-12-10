#include "LPC17xx.h"
#include "defrost_config.h"
#include "service_hmi.h"
#include "uart_debug.h"
#include <stdint.h>
#include <stdbool.h>

DefrostMachine_t g_machine = {
    .temp_pt100          = 0.0f,
    .rtd_res_ohm         = 0.0f,
    .temp_ds18b20        = 0.0f,
    .pt100_ok            = false,
    .ds18b20_ok          = false,
    .pt100_raw           = 0U,
    .pt100_fault         = 0U,
    .sp_t_operator       = WARMING_DEFAULT_SP_C,
    .sp_t_hot            = 42.0f,
    .sp_fan              = 30.0f,
    .t_max               = 42.0f,
    .t_min               = 35.0f,
    .pid_kp              = WARMING_PID_KC_DEFAULT,
    .pid_ti              = WARMING_PID_TI_DEFAULT,
    .pid_td              = WARMING_PID_TD_DEFAULT,
    .fsm_state           = STATE_STANDBY,
    .error_code          = ERR_NONE,
    .run_duration_sec    = 0U,
    .target_duration_sec = 1800U,
    .heater_duty         = 0U,
    .pumps_active        = false,
    .fan_active          = false,
    .water_lvl1          = false,
    .water_lvl2          = false,
    .water_lvl3          = false,
    .water_level         = 0U
};

volatile uint32_t ms_ticks = 0U;

void SysTick_Handler(void) {
    ms_ticks++;
}

int main(void) {
    SystemCoreClockUpdate();
    SysTick_Config(SystemCoreClock / 1000U);
    DWT_Init();
    UART3_Init(UART3_DEBUG_BAUDRATE);

    Service_Init();

    while (1) {
        Service_Process(ms_ticks);
    }
    return 0;
}
