#ifndef MAX31865_H
#define MAX31865_H

#include <stdint.h>
#include <stdbool.h>
#include "defrost_config.h"

// =============================================================================
// CẤU HÌNH THÔNG SỐ CẢM BIẾN PT1000 & IC MAX31865 (PHẦN CỨNG SSP0)
// =============================================================================
// Sử dụng ngoại vi SPI phần cứng SSP0 trên P1.20 (SCK0), P1.23 (MISO0), P1.24 (MOSI0)
// Tốc độ xung nhịp SPI phần cứng (Bộ chia Prescaler CPSR từ PCLK 24MHz, giá trị chẵn 2..254):
// 24 = 1.0 MHz (Khuyên dùng: cực kỳ ổn định khi truyền qua 2 con TMUX1108)
// 12 = 2.0 MHz (Tốc độ cao gấp 8 lần trước đây)
// 6  = 4.0 MHz (Tốc độ tối đa an toàn dưới ngưỡng 5MHz của MAX31865)
#define MAX31865_HW_SPI_CPSR        24      // Mặc định 1.0 MHz

// Điện trở tham chiếu chuẩn Rref cho PT1000:
// Trở trên mạch thực tế in mã SMD '4021' = 402 * 10^1 = 4020 Ohm (4.02k 0.1% chuyên dụng cho PT1000)
#define MAX31865_RREF               4020.0f // Rref = 4020 Ohm (4.02k 0.1%)
#define MAX31865_R0                 1000.0f // R0 của PT1000 tại 0°C (1000 Ohm)
#define MAX31865_ALPHA              3.85f  // Hệ số nhiệt tiêu chuẩn PT1000 (Ohm/°C)
// Bù trừ nội trở đường dây và switch TMUX1108 (Ohm):
// Với mạch đo 2-dây qua 2 con TMUX1108, Ron mỗi con ~2.0 Ohm -> tổng 2 con ~4.0 Ohm.
// Mặc định để 0.0f. Nếu cắm trở mẫu 1000 Ohm mà biến r_ohm hiện 1004.0 Ohm thì điền 4.0f vào đây để bù trừ.
#define MAX31865_WIRE_OFFSET_OHM    5.0f

// Bù trừ offset nhiệt độ trực tiếp (°C): T_sau_bu = T_do_duoc + g_max31865_temp_offset_c
// Ví dụ: cảm biến đọc thấp hơn thực tế 1.5°C -> đặt +1.5f; đọc cao hơn 1.5°C -> đặt -1.5f.
#define MAX31865_TEMP_OFFSET_C      -0.23f

// Cấu hình chế độ đấu dây:
// 0 = 2-dây: Đo trực tiếp 2 cực điện trở qua 2 con TMUX1108 (PHÙ HỢP TEST VỚI TRỞ 1K 2 CHÂN)
// 1 = 3-dây: Chế độ 3-dây (chỉ dùng khi cắm đầu dò PT1000 3-dây thật có đủ 3 đường)
#define MAX31865_USE_3WIRE          0        // Tạm thời để 0 để test con trở 1k 2 chân

// Chu kỳ đo giữ cho mỗi kênh cảm biến (ms):
// Mỗi kênh đo trong 250ms -> Quét trọn vẹn 4 kênh mất đúng 1000ms (1 giây).
// 250ms giúp tụ lọc analog TMUX1108 xả/nạp ổn định 100%, triệt tiêu hoàn toàn nhiễu chéo giữa các kênh.
#define MAX31865_CHANNEL_DWELL_MS   250     // 250ms cho mỗi kênh

// Timeout dự phòng (ms) khi chờ chân DRDY (P1.18, Active-LOW) báo chuyển đổi ADC hoàn tất.
// MAX31865 lọc 50Hz mất ~62.5ms (tối đa 66ms); timeout 85ms đảm bảo không treo nếu hở chân DRDY.
#define MAX31865_DRDY_TIMEOUT_MS    85U

// Số kênh quét thực tế:
// 1 = Tạm đóng quét tuần tự, chỉ đo duy nhất 1 kênh cố định (Kênh 1 / Cảm biến 1 trên bo mạch)
// 4 = Quét tuần tự lần lượt cả 4 kênh (mỗi kênh 250ms)
#define MAX31865_ACTIVE_CHANNELS    4

// Kênh đo duy nhất khi ACTIVE_CHANNELS = 1:
// 0 = Kênh 1 (C=0, B=0, A=0) -> Cảm biến 1 (Kênh chính bể rã đông)
// 1 = Kênh 2 (C=0, B=0, A=1) -> Cảm biến 2
// 2 = Kênh 3 (C=0, B=1, A=0) -> Cảm biến 3
// 3 = Kênh 4 (C=0, B=1, A=1) -> Cảm biến 4
#define MAX31865_SINGLE_CH_INDEX    0

// Cấu hình thanh ghi Config (0x00):
#if MAX31865_USE_3WIRE
    #define MAX31865_CFG_1SHOT      0xB3    // 1011 0011b: 3-dây 1-Shot lọc 50Hz
    #define MAX31865_CFG_IDLE       0x91    // 1001 0001b: 3-dây Idle
#else
    #define MAX31865_CFG_1SHOT      0xA3    // 1010 0011b: 2-dây 1-Shot lọc 50Hz (Không kiểm tra chân thứ 3)
    #define MAX31865_CFG_IDLE       0x81    // 1000 0001b: 2-dây Idle
#endif
#define MAX31865_CFG_CLEAR_FAULT    (MAX31865_CFG_IDLE | 0x02U)

// Biến offset nhiệt độ trực tiếp (°C) có thể sửa runtime qua code, CLI hoặc SWD Live Watch
extern volatile float g_max31865_temp_offset_c;

// Đặt / đọc biến offset nhiệt độ trực tiếp (°C)
void  MAX31865_SetTempOffset(float offset_c);
float MAX31865_GetTempOffset(void);

// Khởi tạo GPIO (SPI cho MAX31865 duy nhất + 3 chân A, B, C cho 2x TMUX1108)
void MAX31865_Init(void);

// Chọn kênh cảm biến 0..3 trên 2 con TMUX1108PWR qua 3 chân A(P1.25), B(P1.26), C(P1.28)
void MAX31865_SelectChannel(uint8_t channel);

// Đọc / Ghi thanh ghi của con MAX31865 duy nhất
uint8_t MAX31865_ReadReg(uint8_t reg);
void    MAX31865_WriteReg(uint8_t reg, uint8_t val);

// Kiểm tra và chờ chân DRDY (P1.18, Active-LOW) báo dữ liệu ADC sẵn sàng
bool    MAX31865_IsDataReady(void);
bool    MAX31865_WaitDataReady(uint32_t timeout_ms, uint32_t *elapsed_ms_out);

// Máy trạng thái Non-blocking quét tuần tự 4 kênh PT1000 mỗi 250ms tổng chu kỳ
void MAX31865_Process(uint32_t current_time);

#endif // MAX31865_H
