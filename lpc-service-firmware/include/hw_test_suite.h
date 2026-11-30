#ifndef HW_TEST_SUITE_H
#define HW_TEST_SUITE_H

#include <stdint.h>
#include <stdbool.h>
#include "defrost_config.h"
#include "p130_adc_ds28.h"
#include "p25_irq.h"
#include "swd_diag.h"

#define HWTEST_POLL_PASSIVE_ALL (SWD_DIAG_MASK_MAX31865 | SWD_DIAG_MASK_DS18B20 | \
                                 SWD_DIAG_MASK_EEPROM   | SWD_DIAG_MASK_IO      | \
                                 SWD_DIAG_MASK_P130     | SWD_DIAG_MASK_UART    | \
                                 SWD_DIAG_MASK_P25)

typedef struct {
    uint32_t led_count;
    uint32_t led_ms;
    uint32_t fan_ms;
    uint32_t drain_ms;
    uint32_t pump_ms;
    uint32_t heater_ms;
    uint8_t  heater_pwm_duty;        // Tầng 1: Duty PWM phần cứng (0..100%)
    uint32_t heater_outer_period_ms; // Tầng 2: Chu kỳ phần mềm ngoài (ms)
    uint32_t heater_outer_on_ms;     // Tầng 2: Thời gian bật PWM trong chu kỳ (ms)
    bool     heater_outer_enabled;   // Bật/tắt chế độ điều khiển 2 tầng
    float    pt_offset_ohm;
    uint32_t pt_delay_ms;
    bool     auto_poll_enabled;
    bool     event_print_enabled;
    bool     hmi_bridge_enabled;   // Tự động chạy HMI_BridgeProcess (46 slot, 20ms) trên UART1
    bool     hmi_use_hw_sensors;   // true: lấy nhiệt độ/mức nước thật từ g_swd_diag; false: lấy từ g_machine giả lập
    bool     esp_telem_enabled;    // Tự động bắn telemetry mỗi 1000ms sang ESP32 trên UART2
    bool     uart_monitor_enabled; // In trực tiếp gói RX UART1/UART2 ra UART3
} HWTest_Config_t;

extern HWTest_Config_t g_hw_test_cfg;
extern const uint8_t   g_hw_pump_pins[5];

// Khởi tạo từng khối hoặc toàn bộ ngoại vi test
void HWTest_InitLedsAndFan(void);
void HWTest_InitDrainValve(void);
void HWTest_InitPumps(void);
void HWTest_InitWaterLevel(void);
void HWTest_InitP25Guard(bool arm_irq);
void HWTest_InitUarts(uint32_t baudrate);
void HWTest_InitAllPeripherals(void);
void HWTest_StopAllActuators(void);

// Điều khiển Heater 2 tầng (Tầng 1: Hardware PWM1.1 P2.0, Tầng 2: Software Window)
void HWTest_HeaterDualSet(uint8_t pwm_duty, uint32_t period_ms, uint32_t on_ms, bool enable);
void HWTest_HeaterDualStop(void);
void HWTest_HeaterDualProcess(uint32_t now_ms);
bool HWTest_HeaterDualIsWindowOn(void);

// Đọc mức nước (0..3)
uint8_t HWTest_ReadWaterLevel(bool *l1, bool *l2, bool *l3);

// Các hàm chạy kiểm tra 1 lần dùng chung cho cả modules/* và integrated/*
bool HWTest_RunLeds(bool abort_on_uart);
bool HWTest_RunFan(bool abort_on_uart);
bool HWTest_RunDrain(bool abort_on_uart);
bool HWTest_RunPumps(bool abort_on_uart);
bool HWTest_RunHeater(bool abort_on_uart);
bool HWTest_RunWater(void);
bool HWTest_RunDs18b20(void);
bool HWTest_RunMax31865(void);
bool HWTest_RunEeprom(void);
bool HWTest_RunP130Adc(void);
bool HWTest_RunP130Ds28(void);
bool HWTest_RunP130(void);
bool HWTest_RunP25(void);
bool HWTest_RunUart1(bool check_loopback);
bool HWTest_RunUart2(bool check_loopback);
bool HWTest_RunUarts(void);

// Đọc & in 1 kênh PT1000
void HWTest_ReadAndPrintPt1000Ch(uint8_t ch, uint8_t *out_fault);

// Các hàm Poll() non-blocking dùng chung cho vòng lặp liên tục trong modules/* và integrated/*
void HWTest_PollLedsAndFan(uint32_t now_ms, bool drive_outputs);
void HWTest_PollDrain(uint32_t now_ms, bool drive_outputs);
void HWTest_PollHeater(uint32_t now_ms, bool drive_outputs);
void HWTest_PollPumps(uint32_t now_ms, bool drive_outputs);
bool HWTest_PollWater(uint32_t now_ms);
bool HWTest_PollDs18b20(uint32_t now_ms);
bool HWTest_PollMax31865(uint32_t now_ms);
bool HWTest_PollEeprom(uint32_t now_ms);
bool HWTest_PollP130(uint32_t now_ms);
bool HWTest_PollP25(uint32_t now_ms);
bool HWTest_PollUarts(uint32_t now_ms);

// Quét thụ động toàn bộ cảm biến/EEPROM/IO vào g_swd_diag (không tự bật tải công suất).
// Trả về bitmask SWD_DIAG_MASK_* của các khối vừa phát hiện thay đổi thanh ghi/trạng thái.
uint32_t HWTest_PollAllPassive(uint32_t now_ms, uint32_t mask);

// In báo cáo trạng thái g_swd_diag và bộ đếm thay đổi thanh ghi ra UART3
void HWTest_PrintSwdDiagDump(void);
void HWTest_PrintUartStatus(void);
void HWTest_PrintP25Status(void);

#endif // HW_TEST_SUITE_H
