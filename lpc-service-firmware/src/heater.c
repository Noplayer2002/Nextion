#include "heater.h"
#include "defrost_config.h"

// Biến nội bộ lưu trữ giá trị duty hiện tại của thanh nhiệt (0 - 100%)
static uint8_t s_heater_duty = 0;

static void heater_pin_to_gpio(bool high) {
    LPC_GPIO2->FIODIR |= (1U << HEATER_PWM_PIN);
    if (high) {
        LPC_GPIO2->FIOSET = (1U << HEATER_PWM_PIN);
    } else {
        LPC_GPIO2->FIOCLR = (1U << HEATER_PWM_PIN);
    }
    LPC_PINCON->PINSEL4 &= ~(3U << 0); // P2.0 = GPIO (00)
}

static void heater_pin_to_pwm(void) {
    LPC_PINCON->PINSEL4 = (LPC_PINCON->PINSEL4 & ~(3U << 0)) | (1U << 0); // P2.0 = PWM1.1 (01)
}

void Heater_Init(void) {
    // 1. Cấp nguồn khối ngoại vi PWM1 (Bit 6 PCPWM1 trong PCONP)
    LPC_SC->PCONP |= (1 << 6);

    // 2. Chọn xung nhịp PCLK cho PWM1: PCLK = CCLK = 96MHz
    LPC_SC->PCLKSEL0 &= ~(3U << 12);
    LPC_SC->PCLKSEL0 |=  (1U << 12);

    // 3. Giữ chân P2.0 ở mức GPIO 0V (Pull-Down) trong lúc thiết lập bộ đếm PWM1 để tránh gai HIGH
    LPC_PINCON->PINSEL4     &= ~(3U << 0);
    LPC_PINCON->PINMODE4    |=  (3U << 0); // Pull-Down nội (Mode 11 -> 0V mặc định)
    LPC_PINCON->PINMODE_OD2 &= ~(1U << HEATER_PWM_PIN); // Chế độ Push-pull 3.3V tiêu chuẩn
    LPC_GPIO2->FIOCLR        =  (1U << HEATER_PWM_PIN);
    LPC_GPIO2->FIODIR       |=  (1U << HEATER_PWM_PIN);

    // 4. Thiết lập chu kỳ PWM (10 kHz):
    // Prescaler = 0 -> Số tick = SystemCoreClock / HEATER_PWM_FREQ_HZ (9600 tick ở 96MHz)
    LPC_PWM1->PR = 0;
    LPC_PWM1->MR0 = SystemCoreClock / HEATER_PWM_FREQ_HZ;

    // 5. Khởi tạo Duty 0% (Thanh nhiệt ban đầu TẮT hoàn toàn 0V để đảm bảo an toàn)
    LPC_PWM1->MR1 = 0;
    LPC_PWM1->MCR = (1 << 1);            // Tự động Reset bộ đếm TC khi khớp chu kỳ MR0
    LPC_PWM1->LER = (1 << 0) | (1 << 1); // Chốt nạp thanh ghi đệm LER (MR0 và MR1)
    LPC_PWM1->PCR = (1 << 9);            // Bật ngõ ra PWM1.1 (Bit 9)

    // 6. Kích hoạt bộ đếm thời gian PWM1
    LPC_PWM1->TCR = (1 << 1);             // Reset TC
    LPC_PWM1->TCR = (1 << 0) | (1 << 3); // Enable Counter & PWM Mode

    // 7. Giữ P2.0 ở GPIO LOW (0V) cho mức 0%; chỉ chuyển sang PWM1.1 khi 1..99%
    heater_pin_to_gpio(false);

    s_heater_duty = 0;
    g_machine.heater_duty = 0;
}

void Heater_SetDuty(uint32_t duty_percent) {
    // Giới hạn dải công suất trong khoảng [0%, 100%]
    if (duty_percent > 100U) {
        duty_percent = 100U;
    }

    if (duty_percent == 0U) {
        // 0% (OFF): Xuất thẳng GPIO LOW (0) trên P2.0
        heater_pin_to_gpio(false);
        LPC_PWM1->MR1 = 0U;
        LPC_PWM1->LER |= (1U << 1);
    } else if (duty_percent == 100U) {
        // 100% (ON): Xuất thẳng GPIO HIGH (1 = 3.3V) trên P2.0
        heater_pin_to_gpio(true);
        LPC_PWM1->MR1 = LPC_PWM1->MR0;
        LPC_PWM1->LER |= (1U << 1);
    } else {
        // 1..99%: Xuất xung phần cứng PWM1.1 trên P2.0
        uint32_t match_val = (LPC_PWM1->MR0 * duty_percent) / 100U;
        if (match_val == 0U) {
            match_val = 1U;
        }
        LPC_PWM1->MR1 = match_val;
        LPC_PWM1->LER |= (1U << 1);
        heater_pin_to_pwm();
    }

    s_heater_duty = (uint8_t)duty_percent;
    g_machine.heater_duty = s_heater_duty;
}

void Heater_SetFrequency(uint32_t freq_hz) {
    // Giới hạn dải tần số an toàn (1 kHz đến 50 kHz, tiêu chuẩn 5 kHz - 25 kHz)
    if (freq_hz < 1000U)  freq_hz = 1000U;
    if (freq_hz > 50000U) freq_hz = 50000U;

    LPC_PWM1->MR0 = SystemCoreClock / freq_hz;
    LPC_PWM1->LER |= (1 << 0); // Chốt chu kỳ MR0 mới

    // Tự động tính lại số tick MR1 theo chu kỳ MR0 mới để giữ nguyên % Duty hiện tại
    Heater_SetDuty(s_heater_duty);
}

uint8_t Heater_GetDuty(void) {
    return s_heater_duty;
}

void Heater_Stop(void) {
    Heater_SetDuty(0);
}
