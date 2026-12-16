#ifndef DEFROST_CONFIG_H
#define DEFROST_CONFIG_H

#include "LPC17xx.h"
#include <stdint.h>
#include <stdbool.h>

// =============================================================================
// 1. CẤU HÌNH PHẦN CỨNG (PINOUT)
// =============================================================================
// Cụm 5 bơm trên Port 2: P2.1, P2.2, P2.3, P2.4, P2.6 (Bỏ P2.5)
#define PUMP1_PIN               1   // P2.1 (Bơm 1)
#define PUMP2_PIN               2   // P2.2 (Bơm 2)
#define PUMP3_PIN               3   // P2.3 (Bơm 3)
#define PUMP4_PIN               4   // P2.4 (Bơm 4)
#define PUMP5_PIN               6   // P2.6 (Bơm 5)
#define PUMP_PINS_MASK          ((1U << PUMP1_PIN) | (1U << PUMP2_PIN) | \
                                 (1U << PUMP3_PIN) | (1U << PUMP4_PIN) | \
                                 (1U << PUMP5_PIN))
#define PUMP_ZONE_A_MASK        ((1U << PUMP1_PIN) | (1U << PUMP2_PIN))
#define PUMP_ZONE_B_MASK        ((1U << PUMP3_PIN) | (1U << PUMP4_PIN))
#define PUMP5_CIRC_MASK         (1U << PUMP5_PIN)
#define PUMP_WATER_OK(lvl)      ((lvl) > 1U) /* Moi dieu kien bat bom yeu cau water_level > 1 (>= 2) */

// Chân giám sát GPIO P2.5 (Ngắt ngoài Port 2 qua EINT3 báo lỗi khi đổi trạng thái bất ngờ)
#define P25_GUARD_PIN           5   // P2.5 (GPIO Input + EINT3 Rising/Falling IRQ)

// Cảm biến mực nước 3 mức trên Port 2: P2.7, P2.8, P2.9 (GPIO Input)
#define WATER_LVL1_PIN          7   // P2.7 (Mức nước 1)
#define WATER_LVL2_PIN          8   // P2.8 (Mức nước 2)
#define WATER_LVL3_PIN          9   // P2.9 (Mức nước 3)
#define WATER_LVL_PINS_MASK     ((1U << WATER_LVL1_PIN) | \
                                 (1U << WATER_LVL2_PIN) | \
                                 (1U << WATER_LVL3_PIN))

// Cấu hình quy định mức nước (Đảo mức logic & Đảo thứ tự chân):
// 1 = Active-LOW: Mức 0V (LOW / phao đóng mass) = CÓ NƯỚC, Mức 3.3V (HIGH) = CẠN (Chuẩn phao công nghiệp)
// 0 = Active-HIGH: Mức 3.3V (HIGH) = CÓ NƯỚC, Mức 0V (LOW) = CẠN
#define WATER_LVL_ACTIVE_LOW    1

// 0 = Thứ tự chân chuẩn: P2.7 (Mức 1 - Min/Đáy), P2.8 (Mức 2 - Mid/Giữa), P2.9 (Mức 3 - Max/Đầy)
// 1 = Đảo thứ tự chân: P2.7 (Mức 3 - Max/Đầy), P2.8 (Mức 2 - Mid/Giữa), P2.9 (Mức 1 - Min/Đáy)
#define WATER_LVL_SWAP_PINS     0

// Thanh gia nhiệt (Heater): Điều khiển xung PWM1.1 (10 kHz)
#define HEATER_PWM_PIN          0   // P2.0 (PWM1.1)

// Đèn chỉ báo LED trạng thái
#define LED_RUN_PIN             18  // P0.18: LED Xanh (RUN / OK / Heartbeat)
#define LED_FAULT_PIN           17  // P0.17: LED Đỏ (ERROR / ALARM)

// Cảm biến nhiệt độ số DS18B20 (Giao thức 1-Wire Digital)
#define DS18B20_PIN             22  // P0.22

// Giao tiếp SPI với cụm 4 IC MAX31865 (Cảm biến RTD PT100 trên Port 1)
#define MAX_DRDY_PIN            18  // P1.18 (DRDY / Data Ready từ MAX31865 về MCU, Active-LOW)
#define MAX_CS_PIN              19  // P1.19 (CS / Enable mạch giải mã)
#define MAX_CLK_PIN             20  // P1.20 (SCK / CLK chung)
#define MAX_DO_PIN              23  // P1.23 (DO / MISO từ MAX31865 về MCU)
#define MAX_DI_PIN              24  // P1.24 (DI / MOSI từ MCU vào MAX31865)

// 3 chân chọn kênh địa chỉ A, B, C cho 4 mạch MAX31865 (Port 1)
#define MAX_ADDR_A_PIN          25  // P1.25 (Bit 0 - Chân chọn A)
#define MAX_ADDR_B_PIN          26  // P1.26 (Bit 1 - Chân chọn B)
#define MAX_ADDR_C_PIN          28  // P1.28 (Bit 2 - Chân chọn C)
#define MAX_ADDR_PINS_MASK      ((1U << MAX_ADDR_A_PIN) | \
                                 (1U << MAX_ADDR_B_PIN) | \
                                 (1U << MAX_ADDR_C_PIN))

// Quạt tản nhiệt bo mạch (P1.29)
#define FAN_PIN                 29      // P1.29: Quạt tản nhiệt bo mạch (Bật khi nhiệt độ bo mạch >= 30°C)
#define FAN_TEMP_ON_THRESHOLD   30.0f   // Ngưỡng nhiệt độ bật quạt (>= 30.0°C)
#define FAN_TEMP_HYSTERESIS     1.0f    // Độ trễ chống rung giật (Tắt khi <= 29.0°C)

// Van xả nước Drain (P1.10)
#define DRAIN_VALVE_PIN         10      // P1.10: Van xả nước (Output Push-Pull: HIGH = Mở/ON, LOW = Đóng/OFF)

// Số lượng cảm biến PT100 (MAX31865) trên bo mạch
#define MAX31865_SENSOR_COUNT   4

// Giao tiếp UART1 với màn hình HMI (115200 8N1 trên P0.15 TXD1, P0.16 RXD1)
#define UART1_TX_PIN            15  // P0.15 (TXD1)
#define UART1_RX_PIN            16  // P0.16 (RXD1)

// Giao tiếp UART2 với ESP32 Gateway (115200 8N1 trên P0.10 TXD2, P0.11 RXD2)
#define UART2_TX_PIN            10  // P0.10 (TXD2)
#define UART2_RX_PIN            11  // P0.11 (RXD2)

// EEPROM 24C256 (Giao tiếp I2C1 trên P0.0 SDA1, P0.1 SCL1)
#define EEPROM_I2C_SDA_PIN      0     // P0.0 (SDA1)
#define EEPROM_I2C_SCL_PIN      1     // P0.1 (SCL1)
#define EEPROM_24C256_I2C_ADDR  0x50U // Địa chỉ I2C 7-bit mặc định (A2=A1=A0=0)

// =============================================================================
// 2. MÁY TRẠNG THÁI (FSM) - W31 STATUS CONTRACT
// =============================================================================
typedef enum {
    STATE_STANDBY   = 0x0000,   // Trạng thái nghỉ / sẵn sàng (ESP32 quy ước 0 là Standby)
    STATE_INIT      = 0x0001,   // Khởi tạo phần cứng & tự kiểm tra
    STATE_RUNNING   = 0x0002,   // Đang chạy rã đông (PID Heater + 5 Bơm)
    STATE_ERROR     = 0x0003,   // Sự cố khẩn cấp (Ngắt tải, bật còi/đèn đỏ)
    STATE_END       = 0x0004    // Hoàn tất mẻ rã đông (Báo End Time sang ESP32)
} FSM_State_t;

// Additional W31 protocol status; the existing controller has no warming
// actuator sequence yet. Publish this only from the controller's warming logic,
// then STATE_STANDBY (0000) when ready. No separate 0006 completion code.
#define STATE_WARMING ((FSM_State_t)0x0005U)

/* Auto-warming Tustin discrete PI parameters (ported from medctek2 HMS p.324) */
#define WARMING_DEFAULT_SP_C       37.0f
#define WARMING_PID_KC_DEFAULT     0.4969f
#define WARMING_PID_TI_DEFAULT     3960.45f
#define WARMING_PID_TD_DEFAULT     0.0f
#define WARMING_PID_PERIOD_MS      250U
#define WARMING_PWM_TICK_MS        100U
#define WARMING_READY_BAND_C       0.2f   /* Ready when temp >= SP - 0.2C for 3s */
#define WARMING_REENTER_BAND_C     1.0f   /* Re-enter WARMING if temp < SP - 1.0C */
#define WARMING_READY_HOLD_MS      3000U
#define READY_TEMP_MIN_C           35.0f  /* Ready / Start unlock when bath temp > 35.0 C */
#define READY_REENTER_HYST_C       0.2f   /* Re-enter WARMING when idle and bath temp <= 34.8 C */
#define WARMING_REQUIRE_WATER      0      /* Set 1 on wet tank to enforce water_level > 0 */

// =============================================================================
// 3. MÃ LỖI PHẦN CỨNG (FC 0x32 SANG ESP32)
// =============================================================================
#define ERR_NONE                0x0000  // Bình thường / Không có lỗi
#define ERR_PT100_FAULT         0xE001  // Mất kết nối / Hỏng cảm biến PT100 (MAX31865)
#define ERR_DS18B20_FAULT       0xE002  // Mất tín hiệu cảm biến 1-Wire DS18B20
#define ERR_OVERTEMP            0xE003  // Quá nhiệt buồng/bể rã đông
#define ERR_DRY_BOIL            0xE004  // Cạn nước buồng gia nhiệt
#define ERR_COMM_TIMEOUT        0xE005  // Mất liên lạc kéo dài

// =============================================================================
// 4. CẤU TRÚC DỮ LIỆU TỪNG KÊNH CẢM BIẾN MAX31865 & TOÀN MÁY
// =============================================================================
typedef struct {
    float       temp_c;             // Nhiệt độ thực tế (°C)
    float       r_ohm;              // Điện trở RTD đo được thô (Ohm)
    uint16_t    raw_adc;            // Giá trị ADC 15-bit (0..32767)
    uint8_t     fault_status;       // Thanh ghi mã lỗi phần cứng (Reg 0x07)
    bool        ok;                 // Cờ báo cảm biến kết nối tốt & hợp lệ
} MAX31865_Sensor_t;

typedef struct {
    // Dữ liệu chi tiết của 4 cảm biến PT100 (Kênh 0..3 qua mạch chọn ABC)
    MAX31865_Sensor_t pt100_sensors[MAX31865_SENSOR_COUNT];

    // Nhiệt độ tổng hợp / kênh chính (°C)
    float       temp_pt100;         // Nhiệt độ buồng/bể chính (PT100)
    float       rtd_res_ohm;        // Điện trở RTD thô kênh chính (Ohm)
    float       temp_ds18b20;       // Nhiệt độ bo mạch / phụ (DS18B20)
    bool        pt100_ok;           // Cờ báo kết nối PT100 tốt
    bool        ds18b20_ok;         // Cờ báo kết nối DS18B20 tốt
    uint16_t    pt100_raw;          // Raw ADC 15-bit kênh chính
    uint8_t     pt100_fault;        // Thanh ghi fault MAX31865 kênh chính

    // Tham số cài đặt từ ESP32 / Cloud hoặc HMI Operating (RAM)
    float       sp_t_operator;      // Nhiệt độ mục tiêu rã đông (mặc định 37.0°C)
    float       sp_t_hot;           // W41: nhiệt độ chế độ khử khuẩn; chưa thêm chu trình
    float       sp_fan;              // FC42: stored config; fan algorithm unchanged
    float       t_max;               // W43: upper tank temperature safety limit
    float       t_min;               // FC44: stored config; not a new safety policy
    float       pid_kp;             // Hệ số P
    float       pid_ti;             // Hệ số I
    float       pid_td;             // Hệ số D

    // Trạng thái vận hành
    FSM_State_t fsm_state;          // Trạng thái FSM hiện tại
    uint16_t    error_code;         // Mã lỗi hiện tại
    uint32_t    run_duration_sec;   // Thời gian mẻ đã chạy (giây)
    uint32_t    target_duration_sec;// Thời gian rã đông cài đặt (giây)
    uint8_t     heater_duty;        // Công suất thanh nhiệt (0 - 100%)
    bool        pumps_active;       // Trạng thái 5 bơm (BẬT / TẮT)
    bool        fan_active;         // Trạng thái quạt tản nhiệt bo mạch (BẬT / TẮT)
    bool        water_lvl1;         // P2.7: Mức 1 (true = HIGH)
    bool        water_lvl2;         // P2.8: Mức 2 (true = HIGH)
    bool        water_lvl3;         // P2.9: Mức 3 (true = HIGH)
    uint8_t     water_level;        // Mức nước hiện tại: 0 (Cạn), 1, 2, 3
} DefrostMachine_t;

extern DefrostMachine_t g_machine;
extern volatile uint32_t ms_ticks;

// =============================================================================
// ĐỊNH THÌ VI-GIÂY CHÍNH XÁC CAO BẰNG DWT CYCLE COUNTER
// =============================================================================
static inline void DWT_Init(void) {
    CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
    DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
}

static inline void delay_us(uint32_t us) {
    if (DWT->CTRL & DWT_CTRL_CYCCNTENA_Msk) {
        uint32_t start = DWT->CYCCNT;
        uint32_t ticks = us * (SystemCoreClock / 1000000U);
        while ((DWT->CYCCNT - start) < ticks);
    } else {
        volatile uint32_t count = us * 33U;
        while (count--) {
            __NOP();
        }
    }
}

#endif // DEFROST_CONFIG_H
