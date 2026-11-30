#ifndef HEATER_H
#define HEATER_H

#include <stdint.h>
#include <stdbool.h>

// Tần số PWM điều khiển thanh nhiệt (Hz)
#define HEATER_PWM_FREQ_HZ      10000U // 10 kHz (Phù hợp MOSFET DC điều khiển thanh nhiệt)

// Khởi tạo ngoại vi PWM1.1 trên chân P2.0 điều khiển thanh nhiệt (Ban đầu tắt 0%)
void    Heater_Init(void);

// Nạp công suất điều khiển thanh nhiệt (Duty Cycle: 0 - 100%)
// Luồng điều khiển: PID(temp_pt100) -> duty -> Heater_SetDuty(duty) -> Phần cứng PWM1.1 (P2.0)
void    Heater_SetDuty(uint32_t duty_percent);

// Đọc công suất thanh nhiệt hiện tại (0 - 100%)
uint8_t Heater_GetDuty(void);

// Thay đổi tần số PWM khi đang chạy (Hỗ trợ dải 5 kHz - 25 kHz)
void    Heater_SetFrequency(uint32_t freq_hz);

// Ngắt dừng thanh nhiệt khẩn cấp / an toàn (Duty = 0%)
void    Heater_Stop(void);

#endif // HEATER_H
