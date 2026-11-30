#ifndef P25_IRQ_H
#define P25_IRQ_H

#include <stdint.h>
#include <stdbool.h>
#include "defrost_config.h"

#define P25_EDGE_NONE       0U
#define P25_EDGE_RISING     (1U << 0)
#define P25_EDGE_FALLING    (1U << 1)
#define P25_EDGE_BOTH       (P25_EDGE_RISING | P25_EDGE_FALLING)

typedef enum {
    P25_PULL_UP   = 0U, // PINMODE4 = 00: Kéo lên nội (mặc định nhàn rỗi HIGH)
    P25_PULL_NONE = 2U, // PINMODE4 = 10: Không kéo nội (dùng mạch ngoài)
    P25_PULL_DOWN = 3U  // PINMODE4 = 11: Kéo xuống nội (nhàn rỗi LOW)
} P25_PullMode_t;

typedef struct {
    uint8_t  armed;           // 1 = Đang bật ngắt cạnh lên/xuống trên P2.5 (EINT3)
    uint8_t  pull_mode;       // P25_PullMode_t (0=PullUp, 2=None, 3=PullDown)
    uint8_t  expected_level;  // Mức logic chuẩn khi bắt đầu giám sát (0 hoặc 1)
    uint8_t  last_level;      // Mức logic đọc được trong lần ngắt gần nhất
    uint8_t  last_edge;       // Cạnh kích hoạt ngắt gần nhất (P25_EDGE_*)
    uint8_t  fault_latched;   // 1 = Đã bắt được lỗi đổi trạng thái bất ngờ
    uint8_t  pending_report;  // 1 = ISR vừa kích hoạt, chờ in cảnh báo ra UART3
    uint8_t  reserved;
    uint32_t irq_count;       // Tổng số lần nhảy vào EINT3_IRQHandler do P2.5
    uint32_t last_irq_ms;     // Mốc ms_ticks của lần ngắt gần nhất
} P25_IrqState_t;

// Khởi tạo chân P2.5 ở chế độ GPIO Input (Pull-Up mặc định) và bật ngắt nếu arm_irq=true
void P25_Init(bool arm_irq);

// Đổi chế độ điện trở kéo nội cho P2.5 và cập nhật lại mức chuẩn (không tạo ngắt giả)
void P25_SetPullMode(P25_PullMode_t mode);

// Bật giám sát ngắt cạnh lên & cạnh xuống trên P2.5 (lấy mức hiện tại làm chuẩn, xóa cờ lỗi cũ)
void P25_Arm(void);

// Tắt ngắt giám sát P2.5
void P25_Disarm(void);

// Xóa cờ lỗi đang chốt, tắt LED Đỏ (P0.17) và cập nhật lại mức chuẩn hiện tại
void P25_ClearFault(void);

// Đặt lại toàn bộ thống kê ngắt & xóa lỗi
void P25_ResetStats(void);

// Đọc trực tiếp mức logic hiện tại của chân P2.5 (0 hoặc 1)
uint8_t P25_ReadLevel(void);

// Kiểm tra NVIC của EINT3_IRQn đã được bật hay chưa
bool P25_IsNvicEnabled(void);

// Lấy bản sao trạng thái P2.5 an toàn (atomic)
void P25_GetSnapshot(P25_IrqState_t *out);

// Đọc và xóa cờ pending_report do ISR đặt; trả về true nếu vừa có ngắt báo lỗi mới
bool P25_ConsumePendingReport(P25_IrqState_t *out);

// Đổi mã cạnh ngắt sang chuỗi mô tả ("NONE", "RISING", "FALLING", "BOTH")
const char *P25_EdgeToStr(uint8_t edge);

// Đổi chế độ kéo nội sang chuỗi mô tả ("PULL_UP", "NONE", "PULL_DOWN")
const char *P25_PullModeToStr(uint8_t pull_mode);

#endif // P25_IRQ_H
