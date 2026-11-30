#ifndef SWD_DIAG_H
#define SWD_DIAG_H

#include <stdint.h>
#include <stdbool.h>
#include "defrost_config.h"
#include "p130_adc_ds28.h"
#include "p25_irq.h"

#define SWD_DIAG_MAGIC      0x53574431UL    // 'SWD1'
#define SWD_DIAG_VERSION    0x00020000UL    // v2.0 (Co Poll non-blocking + theo doi doi thanh ghi)

#define SWD_DIAG_MASK_MAX31865  (1U << 0)
#define SWD_DIAG_MASK_DS18B20   (1U << 1)
#define SWD_DIAG_MASK_EEPROM    (1U << 2)
#define SWD_DIAG_MASK_IO        (1U << 3)
#define SWD_DIAG_MASK_P130      (1U << 4)
#define SWD_DIAG_MASK_UART      (1U << 5)
#define SWD_DIAG_MASK_P25       (1U << 6)

typedef struct {
    uint8_t  regs[8];          // Toàn bộ 8 thanh ghi MAX31865 hiện tại (0x00..0x07)
    uint8_t  prev_regs[8];     // 8 thanh ghi ở chu kỳ trước đó (phát hiện biến động)
    uint8_t  reg_diff_mask;    // Bit 0..7: thanh ghi nào vừa đổi ở lần thay đổi gần nhất
    uint8_t  regs_initialized; // 1 = Đã có mẫu gốc để so sánh thay đổi
    uint16_t adc_15bit;        // Giá trị ADC 15-bit ((MSB<<8 | LSB) >> 1)
    uint8_t  valid;            // 1 = Hợp lệ, 0 = Lỗi hoặc mất kết nối
    uint8_t  fault_latched;    // Giá trị Reg 0x07 tại thời điểm đo
    uint8_t  drdy_ready;       // 1 = Chân DRDY (P1.18) báo sẵn sàng trước timeout
    uint8_t  conv_ms;          // Thời gian chuyển đổi ADC thực tế theo DRDY (ms)
    int32_t  r_mohm;           // Điện trở RTD (milli-Ohm)
    int32_t  temp_mc;          // Nhiệt độ (milli-°C)
    float    r_ohm;            // Điện trở RTD (Ohm)
    float    temp_c;           // Nhiệt độ (°C)
    uint32_t reg_change_count; // Số lần bất kỳ thanh ghi nào trong 0x00..0x07 thay đổi
    uint32_t last_change_ms;   // Mốc ms_ticks lần thay đổi thanh ghi gần nhất
} SWD_Max31865Ch_t;

typedef struct {
    uint8_t          spi_loopback_55;
    uint8_t          spi_loopback_aa;
    uint8_t          spi_ok;
    uint8_t          active_ch;
    uint8_t          drdy_level;     // Mức logic hiện tại chân P1.18 (0=Ready, 1=Busy/Idle)
    uint8_t          drdy_timeout;   // 1 = Lần đo gần nhất bị timeout chờ DRDY (P1.18)
    uint8_t          reserved[2];
    uint32_t         scan_count;
    SWD_Max31865Ch_t ch[MAX31865_SENSOR_COUNT];
} SWD_Max31865Diag_t;

typedef struct {
    uint8_t  pin_idle_level;     // Mức logic nhàn rỗi của P0.22 (phải = 1 nhờ pull-up)
    uint8_t  presence_ok;        // 1 = Phát hiện xung Presence từ DS18B20
    uint8_t  rom_ok;             // 1 = Đọc 64-bit ROM (0x33) & CRC8 hợp lệ
    uint8_t  scratchpad_ok;      // 1 = Đọc 9-byte Scratchpad (0xBE) & CRC8 hợp lệ
    uint8_t  rom[8];             // 64-bit ROM (Family 0x28 + Serial 48-bit + CRC)
    uint8_t  scratchpad[9];      // 9-byte Scratchpad (T_LSB, T_MSB, TH, TL, CFG, R0..2, CRC)
    uint8_t  resolution_bits;    // Độ phân giải ADC (9, 10, 11 hoặc 12 bit)
    uint8_t  prev_presence;
    uint8_t  prev_scratchpad_ok;
    int32_t  temp_mc;            // Nhiệt độ (milli-°C)
    float    temp_c;             // Nhiệt độ (°C)
    uint32_t ok_count;
    uint32_t err_count;
    uint32_t change_count;       // Số lần thay đổi trạng thái Presence / Scratchpad
    uint32_t last_change_ms;
} SWD_Ds18b20Diag_t;

typedef struct {
    uint8_t  sda_idle;           // Mức nhàn rỗi P0.0 (phải = 1)
    uint8_t  scl_idle;           // Mức nhàn rỗi P0.1 (phải = 1)
    uint8_t  detected;           // 1 = Phát hiện 24C256 ACK trên I2C1
    uint8_t  dev_addr;           // Địa chỉ 7-bit phát hiện được (mặc định 0x50)
    uint8_t  found_count;        // Số thiết bị phát hiện trong dải 0x50..0x57
    uint8_t  rw_test_ok;         // 1 = Test ghi/đọc 1 byte + khôi phục PASS
    uint8_t  page_test_ok;       // 1 = Test ghi/đọc qua ranh giới trang 64B + khôi phục PASS
    uint8_t  prev_detected;
    uint8_t  found_addrs[8];     // Danh sách địa chỉ I2C ACK
    uint32_t last_i2c_stat;      // Mã trạng thái I2STAT gần nhất
    uint16_t test_mem_addr;      // Địa chỉ ô nhớ dùng để test
    uint16_t reserved2;
    uint8_t  test_wrote[4];      // Mẫu byte ghi thử
    uint8_t  test_read[4];       // Mẫu byte đọc lại
    uint32_t change_count;       // Số lần thay đổi kết nối ACK / bus idle
    uint32_t last_change_ms;
} SWD_EepromDiag_t;

typedef struct {
    uint8_t  water_level;        // Mức nước hiện tại: 0..3
    uint8_t  water_raw_pins;     // Bits [2:0] mức điện áp chân P2.7, P2.8, P2.9
    uint8_t  water_lvl1;
    uint8_t  water_lvl2;
    uint8_t  water_lvl3;
    uint8_t  heater_duty;        // Duty thực tế đọc từ thanh ghi PWM1
    uint8_t  pumps_mask;         // Bits [4:0]: trạng thái thực tế 5 bơm trên Port 2
    uint8_t  fan_on;             // Trạng thái thực tế P1.29
    uint8_t  led_run_on;         // Trạng thái thực tế P0.18
    uint8_t  led_fault_on;       // Trạng thái thực tế P0.17
    uint8_t  drain_on;           // Trạng thái thực tế van xả Drain P1.10
    uint8_t  reserved;
    uint32_t pwm_mr0;
    uint32_t pwm_mr1;
    uint32_t change_count;       // Số lần thay đổi trạng thái GPIO/PWM/Mực nước
    uint32_t last_change_ms;
} SWD_IoDiag_t;

typedef struct {
    uint8_t  mode;               // 0 = ADC0 (AD0.4), 1 = DS28 (1-Wire trên P1.30)
    uint8_t  adc_valid;          // 1 = Đọc AD0.4 thành công
    uint16_t adc_raw;            // Giá trị ADC 12-bit trung bình (0..4095)
    uint16_t adc_min;
    uint16_t adc_max;
    uint32_t adc_mv;             // Điện áp mV (0..3300)
    float    adc_volts;          // Điện áp V (0.000..3.300)
    uint8_t  ds_pin_idle;        // Mức logic P1.30 khi ở chế độ DS28
    uint8_t  ds_presence_ok;     // 1 = Phát hiện xung Presence DS28 trên P1.30
    uint8_t  ds_rom_ok;          // 1 = ROM 64-bit + CRC8 hợp lệ
    uint8_t  ds_scratchpad_ok;   // 1 = Scratchpad 9-byte + CRC8 hợp lệ
    uint8_t  ds_rom[8];
    uint8_t  ds_scratchpad[9];
    uint8_t  ds_res_bits;        // Độ phân giải DS28 (9..12 bit)
    uint16_t prev_adc_raw;
    uint8_t  prev_ds_presence;
    uint8_t  prev_ds_sp_ok;
    uint8_t  reserved2;
    int32_t  ds_temp_mc;         // Nhiệt độ DS28 (milli-°C)
    float    ds_temp_c;          // Nhiệt độ DS28 (°C)
    uint32_t sample_count;       // Số lần lấy mẫu trên P1.30
    uint32_t change_count;       // Số lần đổi trạng thái / ADC lệch >= 16 LSB
    uint32_t last_change_ms;
} SWD_P130Diag_t;

typedef struct {
    uint8_t  init_ok;
    uint8_t  last_cmd;
    uint8_t  last_fc;
    uint8_t  last_len;
    uint32_t tx_frames;
    uint32_t rx_frames_ok;
    uint32_t rx_frames_err;
    uint32_t rx_bytes;
    uint32_t last_rx_ms;
    char     last_payload[36];
} SWD_UartPortDiag_t;

typedef struct {
    uint8_t            hmi_bridge_on;
    uint8_t            esp_telem_on;
    uint8_t            reserved[2];
    uint32_t           change_count;
    uint32_t           last_change_ms;
    SWD_UartPortDiag_t uart1; // HMI Nextion (P0.15/P0.16)
    SWD_UartPortDiag_t uart2; // ESP32 Gateway (P0.10/P0.11)
} SWD_UartDiag_t;

typedef struct {
    uint8_t  armed;           // 1 = Đang bật ngắt giám sát P2.5 (EINT3)
    uint8_t  pull_mode;       // 0 = Pull-Up, 2 = None, 3 = Pull-Down
    uint8_t  pin_level;       // Mức logic hiện tại trên chân P2.5
    uint8_t  expected_level;  // Mức logic chuẩn khi bắt đầu giám sát
    uint8_t  fault_latched;   // 1 = Đã bắt được lỗi đổi trạng thái bất ngờ
    uint8_t  last_edge;       // Cạnh ngắt gần nhất (1=Rising, 2=Falling, 3=Both)
    uint8_t  last_level;      // Mức logic đo được trong ISR gần nhất
    uint8_t  reserved;
    uint32_t irq_count;       // Tổng số lần nhảy vào EINT3_IRQHandler do P2.5
    uint32_t last_irq_ms;     // Mốc ms_ticks lần ngắt gần nhất
    uint32_t change_count;    // Số lần thay đổi trạng thái/ngắt P2.5
    uint32_t last_change_ms;
} SWD_P25Diag_t;

typedef struct {
    uint32_t           magic;              // 0x53574431 ('SWD1')
    uint32_t           version;            // 0x00020000
    uint32_t           heartbeat_ms;       // ms_ticks cập nhật liên tục để Live Studio kiểm tra MCU đang chạy
    uint32_t           cycle_count;        // Số chu kỳ lấy mẫu / heartbeat
    uint32_t           active_mask;        // Cờ bit các module đã lấy mẫu (SWD_DIAG_MASK_*)
    uint32_t           total_change_count; // Tổng số lần phát hiện thay đổi thanh ghi / trạng thái trên toàn bo
    SWD_Max31865Diag_t max31865;
    SWD_Ds18b20Diag_t  ds18b20;
    SWD_EepromDiag_t   eeprom;
    SWD_IoDiag_t       io;
    SWD_P130Diag_t     p130;
    SWD_UartDiag_t     uart;
    SWD_P25Diag_t      p25;
} SWD_Diag_t;

// Vùng nhớ RAM cố định để Live Studio đọc trực tiếp qua SWD
extern volatile SWD_Diag_t g_swd_diag;

// Khởi tạo & cập nhật heartbeat
void SWD_Diag_Init(void);
void SWD_Diag_Heartbeat(void);

// Đọc toàn bộ 8 thanh ghi MAX31865 (0x00..0x07) cho kênh `ch`
void SWD_Diag_ReadMax31865Regs(uint8_t ch, uint8_t regs_out[8]);

// Lấy mẫu đồng bộ 1 lần (dùng cho Unit Test / lệnh thủ công)
void SWD_Diag_RefreshMax31865(uint8_t ch, bool do_1shot, uint32_t conv_wait_ms, float wire_offset_ohm);
void SWD_Diag_RefreshMax31865All(uint32_t conv_wait_ms, float wire_offset_ohm);
void SWD_Diag_RefreshDs18b20(bool do_convert);
void SWD_Diag_RefreshEeprom(bool run_rw_test);
void SWD_Diag_RefreshIo(void);
void SWD_Diag_RefreshP130(P130_Mode_t mode, bool ds_do_convert);
void SWD_Diag_RefreshUart(void);
void SWD_Diag_RefreshP25(void);

// Lấy mẫu Non-blocking (dùng cho vòng lặp Poll() liên tục, không chặn CPU)
// Trả về true nếu chu kỳ này phát hiện có thay đổi thanh ghi / trạng thái mới
bool SWD_Diag_PollMax31865(uint32_t now_ms, float wire_offset_ohm);
bool SWD_Diag_PollDs18b20(uint32_t now_ms);
bool SWD_Diag_PollEeprom(uint32_t now_ms);
bool SWD_Diag_PollIo(uint32_t now_ms);
bool SWD_Diag_PollP130(uint32_t now_ms);
bool SWD_Diag_PollUart(uint32_t now_ms);
bool SWD_Diag_PollP25(uint32_t now_ms);

#endif // SWD_DIAG_H
