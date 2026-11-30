#include "p25_irq.h"
#include <string.h>

#define P25_PIN_MASK        (1U << P25_GUARD_PIN)
#define P25_PINSEL4_SHIFT   (P25_GUARD_PIN * 2U) /* Bits [11:10] */
#define P25_PINSEL4_MASK    (3U << P25_PINSEL4_SHIFT)

static volatile P25_IrqState_t s_p25;

static inline void p25_apply_pull_mode_reg(P25_PullMode_t mode) {
    uint32_t bits = ((uint32_t)mode & 0x03U) << P25_PINSEL4_SHIFT;
    LPC_PINCON->PINMODE4 = (LPC_PINCON->PINMODE4 & ~P25_PINSEL4_MASK) | bits;
}

void P25_Init(bool arm_irq) {
    __disable_irq();
    /* Tắt ngắt P2.5 trước khi cấu hình chân */
    LPC_GPIOINT->IO2IntEnR &= ~P25_PIN_MASK;
    LPC_GPIOINT->IO2IntEnF &= ~P25_PIN_MASK;
    LPC_GPIOINT->IO2IntClr  =  P25_PIN_MASK;

    /* Chọn chức năng GPIO cho P2.5 (PINSEL4[11:10] = 00), Push-Pull/Input chuẩn, Pull-Up nội */
    LPC_PINCON->PINSEL4     &= ~P25_PINSEL4_MASK;
    p25_apply_pull_mode_reg(P25_PULL_UP);
    LPC_PINCON->PINMODE_OD2 &= ~P25_PIN_MASK;
    LPC_GPIO2->FIODIR       &= ~P25_PIN_MASK;

    memset((void *)&s_p25, 0, sizeof(s_p25));
    s_p25.pull_mode = (uint8_t)P25_PULL_UP;
    __enable_irq();

    /* Chờ mức điện áp trên chân P2.5 ổn định sau khi bật điện trở kéo */
    delay_us(50);

    uint8_t lvl = P25_ReadLevel();
    __disable_irq();
    s_p25.expected_level = lvl;
    s_p25.last_level     = lvl;
    LPC_GPIOINT->IO2IntClr = P25_PIN_MASK;
    __enable_irq();

    if (arm_irq) {
        P25_Arm();
    }
}

void P25_SetPullMode(P25_PullMode_t mode) {
    bool was_armed = (s_p25.armed != 0U);

    __disable_irq();
    LPC_GPIOINT->IO2IntEnR &= ~P25_PIN_MASK;
    LPC_GPIOINT->IO2IntEnF &= ~P25_PIN_MASK;
    LPC_GPIOINT->IO2IntClr  =  P25_PIN_MASK;

    p25_apply_pull_mode_reg(mode);
    s_p25.pull_mode = (uint8_t)mode;
    __enable_irq();

    delay_us(50);

    uint8_t lvl = P25_ReadLevel();
    __disable_irq();
    s_p25.expected_level = lvl;
    s_p25.last_level     = lvl;
    LPC_GPIOINT->IO2IntClr = P25_PIN_MASK;
    if (was_armed) {
        LPC_GPIOINT->IO2IntEnR |= P25_PIN_MASK;
        LPC_GPIOINT->IO2IntEnF |= P25_PIN_MASK;
        s_p25.armed = 1U;
    }
    __enable_irq();
}

void P25_Arm(void) {
    uint8_t lvl = P25_ReadLevel();

    __disable_irq();
    LPC_GPIOINT->IO2IntEnR &= ~P25_PIN_MASK;
    LPC_GPIOINT->IO2IntEnF &= ~P25_PIN_MASK;
    LPC_GPIOINT->IO2IntClr  =  P25_PIN_MASK;

    s_p25.expected_level = lvl;
    s_p25.last_level     = lvl;
    s_p25.fault_latched  = 0U;
    s_p25.pending_report = 0U;
    s_p25.armed          = 1U;

    /* Bật đồng thời ngắt cạnh lên và cạnh xuống trên P2.5 -> EINT3_IRQn */
    LPC_GPIOINT->IO2IntEnR |= P25_PIN_MASK;
    LPC_GPIOINT->IO2IntEnF |= P25_PIN_MASK;
    NVIC_SetPriority(EINT3_IRQn, 2U);
    NVIC_ClearPendingIRQ(EINT3_IRQn);
    NVIC_EnableIRQ(EINT3_IRQn);
    __DSB();
    __enable_irq();
}

void P25_Disarm(void) {
    __disable_irq();
    LPC_GPIOINT->IO2IntEnR &= ~P25_PIN_MASK;
    LPC_GPIOINT->IO2IntEnF &= ~P25_PIN_MASK;
    LPC_GPIOINT->IO2IntClr  =  P25_PIN_MASK;
    s_p25.armed = 0U;
    __DSB();
    __enable_irq();
}

void P25_ClearFault(void) {
    uint8_t lvl = P25_ReadLevel();

    __disable_irq();
    s_p25.fault_latched  = 0U;
    s_p25.pending_report = 0U;
    s_p25.expected_level = lvl;
    LPC_GPIOINT->IO2IntClr = P25_PIN_MASK;
    LPC_GPIO0->FIOCLR = (1U << LED_FAULT_PIN);
    __enable_irq();
}

void P25_ResetStats(void) {
    uint8_t lvl = P25_ReadLevel();

    __disable_irq();
    s_p25.irq_count      = 0U;
    s_p25.last_irq_ms    = 0U;
    s_p25.last_edge      = P25_EDGE_NONE;
    s_p25.fault_latched  = 0U;
    s_p25.pending_report = 0U;
    s_p25.expected_level = lvl;
    s_p25.last_level     = lvl;
    LPC_GPIOINT->IO2IntClr = P25_PIN_MASK;
    LPC_GPIO0->FIOCLR = (1U << LED_FAULT_PIN);
    __enable_irq();
}

uint8_t P25_ReadLevel(void) {
    return (LPC_GPIO2->FIOPIN & P25_PIN_MASK) ? 1U : 0U;
}

bool P25_IsNvicEnabled(void) {
    return (NVIC->ISER[(uint32_t)EINT3_IRQn >> 5] &
            (1UL << ((uint32_t)EINT3_IRQn & 0x1FU))) != 0UL;
}

void P25_GetSnapshot(P25_IrqState_t *out) {
    if (!out) return;
    __disable_irq();
    out->armed          = s_p25.armed;
    out->pull_mode      = s_p25.pull_mode;
    out->expected_level = s_p25.expected_level;
    out->last_level     = s_p25.last_level;
    out->last_edge      = s_p25.last_edge;
    out->fault_latched  = s_p25.fault_latched;
    out->pending_report = s_p25.pending_report;
    out->reserved       = 0U;
    out->irq_count      = s_p25.irq_count;
    out->last_irq_ms    = s_p25.last_irq_ms;
    __enable_irq();
}

bool P25_ConsumePendingReport(P25_IrqState_t *out) {
    bool has_pending = false;
    __disable_irq();
    if (s_p25.pending_report != 0U) {
        s_p25.pending_report = 0U;
        has_pending = true;
        if (out) {
            out->armed          = s_p25.armed;
            out->pull_mode      = s_p25.pull_mode;
            out->expected_level = s_p25.expected_level;
            out->last_level     = s_p25.last_level;
            out->last_edge      = s_p25.last_edge;
            out->fault_latched  = s_p25.fault_latched;
            out->pending_report = 0U;
            out->reserved       = 0U;
            out->irq_count      = s_p25.irq_count;
            out->last_irq_ms    = s_p25.last_irq_ms;
        }
    }
    __enable_irq();
    return has_pending;
}

const char *P25_EdgeToStr(uint8_t edge) {
    switch (edge) {
        case P25_EDGE_RISING:  return "RISING";
        case P25_EDGE_FALLING: return "FALLING";
        case P25_EDGE_BOTH:    return "BOTH";
        default:               return "NONE";
    }
}

const char *P25_PullModeToStr(uint8_t pull_mode) {
    switch (pull_mode) {
        case P25_PULL_UP:   return "PULL_UP";
        case P25_PULL_NONE: return "NONE";
        case P25_PULL_DOWN: return "PULL_DOWN";
        default:            return "UNKNOWN";
    }
}

void EINT3_IRQHandler(void) {
    uint32_t stat_r = LPC_GPIOINT->IO2IntStatR & P25_PIN_MASK;
    uint32_t stat_f = LPC_GPIOINT->IO2IntStatF & P25_PIN_MASK;

    if (stat_r != 0U || stat_f != 0U) {
        /* Xóa cờ ngắt Port 2.5 ngay lập tức để tránh kẹt ngắt lặp */
        LPC_GPIOINT->IO2IntClr = P25_PIN_MASK;

        uint8_t cur_level = (LPC_GPIO2->FIOPIN & P25_PIN_MASK) ? 1U : 0U;
        uint8_t edge = (uint8_t)((stat_r ? P25_EDGE_RISING : 0U) |
                                 (stat_f ? P25_EDGE_FALLING : 0U));

        s_p25.irq_count++;
        s_p25.last_edge      = edge;
        s_p25.last_level     = cur_level;
        s_p25.last_irq_ms    = ms_ticks;
        s_p25.fault_latched  = 1U;
        s_p25.pending_report = 1U;

        /* Báo lỗi phần cứng tức thì: bật LED Đỏ (P0.17) */
        LPC_GPIO0->FIOSET = (1U << LED_FAULT_PIN);
        __DSB();
    }
}
