#include "eeprom_24c256.h"
#include <stddef.h>

// Bit điều khiển khối LPC_I2C1 (dùng để tắt I2C1 khi điều khiển Open-Drain GPIO và cấu hình idle)
#define I2C_CON_AA          (1U << 2)
#define I2C_CON_SI          (1U << 3)
#define I2C_CON_STO         (1U << 4)
#define I2C_CON_STA         (1U << 5)
#define I2C_CON_I2EN        (1U << 6)

#define EEPROM_SDA_MASK     (1U << EEPROM_I2C_SDA_PIN)
#define EEPROM_SCL_MASK     (1U << EEPROM_I2C_SCL_PIN)

static uint32_t    s_last_i2c_stat   = 0U;
static uint32_t    s_i2c_freq_hz     = EEPROM_I2C_DEFAULT_HZ;
static uint32_t    s_half_period_us  = 20U;
static uint32_t    s_quarter_us      = 10U;
static const char *s_last_fail_stage = "NONE";
static uint32_t    s_last_debug_info = 0U;

static void i2c1_configure_pins_i2c(void) {
    // P0.0 -> Function 11 (SDA1), P0.1 -> Function 11 (SCL1) trong PINSEL0 bits [3:0]
    LPC_PINCON->PINSEL0 &= ~((3U << 0) | (3U << 2));
    LPC_PINCON->PINSEL0 |=  ((3U << 0) | (3U << 2));

    // PINMODE0: Mode 00 (Pull-up nội ~30-50k) kết hợp trở pull-up ngoài để tránh nổi chân
    LPC_PINCON->PINMODE0 &= ~((3U << 0) | (3U << 2));

    // Bật Open-Drain cho P0.0 và P0.1 (chân GPIO thường trên LPC1758)
    LPC_PINCON->PINMODE_OD0 |= (EEPROM_SDA_MASK | EEPROM_SCL_MASK);
}

static inline void bb_sda_high(void) {
    LPC_GPIO0->FIOSET = EEPROM_SDA_MASK;
}

static inline void bb_sda_low(void) {
    LPC_GPIO0->FIOCLR = EEPROM_SDA_MASK;
}

static inline void bb_scl_low(void) {
    LPC_GPIO0->FIOCLR = EEPROM_SCL_MASK;
}

static inline bool bb_sda_read(void) {
    return (LPC_GPIO0->FIOPIN & EEPROM_SDA_MASK) != 0U;
}

static inline bool bb_scl_read(void) {
    return (LPC_GPIO0->FIOPIN & EEPROM_SCL_MASK) != 0U;
}

static uint8_t bb_read_bus_bits(void) {
    uint32_t p0 = LPC_GPIO0->FIOPIN;
    uint8_t sda = (p0 & EEPROM_SDA_MASK) ? 1U : 0U;
    uint8_t scl = (p0 & EEPROM_SCL_MASK) ? 1U : 0U;
    return (uint8_t)((sda << 1) | scl);
}

static bool bb_scl_high_wait(void) {
    LPC_GPIO0->FIOSET = EEPROM_SCL_MASK;
    uint32_t start = DWT->CYCCNT;
    uint32_t timeout_ticks = 2000U * (SystemCoreClock / 1000000U);
    bool use_dwt = (DWT->CTRL & DWT_CTRL_CYCCNTENA_Msk) != 0U;
    uint32_t fallback = 20000U;

    while (!bb_scl_read()) {
        if (use_dwt) {
            if ((DWT->CYCCNT - start) >= timeout_ticks) {
                return false;
            }
        } else {
            if (fallback-- == 0U) {
                return false;
            }
        }
    }
    return true;
}

static void bb_bus_acquire(void) {
    /* Tắt khối I2C1 trước khi chuyển sang điều khiển GPIO Open-Drain chính xác trên P0.0/P0.1 */
    LPC_I2C1->I2CONCLR = I2C_CON_I2EN | I2C_CON_STA | I2C_CON_SI | I2C_CON_AA;

    LPC_PINCON->PINMODE0 &= ~((3U << 0) | (3U << 2));
    LPC_PINCON->PINMODE_OD0 |= (EEPROM_SDA_MASK | EEPROM_SCL_MASK);

    /* Nạp mức 1 (Hi-Z Open-Drain) trước khi chuyển PINSEL0 để không tạo xung thấp giả */
    LPC_GPIO0->FIOSET = EEPROM_SDA_MASK | EEPROM_SCL_MASK;
    LPC_GPIO0->FIODIR |= (EEPROM_SDA_MASK | EEPROM_SCL_MASK);
    LPC_PINCON->PINSEL0 &= ~((3U << 0) | (3U << 2));
}

static void bb_bus_release(void) {
    LPC_GPIO0->FIOSET = EEPROM_SDA_MASK | EEPROM_SCL_MASK;
    LPC_GPIO0->FIODIR &= ~(EEPROM_SDA_MASK | EEPROM_SCL_MASK);
    i2c1_configure_pins_i2c();
}

static void bb_send_recovery_clocks(void) {
    bb_sda_high();
    delay_us(s_quarter_us);
    for (uint8_t i = 0U; i < 16U; i++) {
        if (bb_sda_read()) {
            break;
        }
        bb_scl_low();
        delay_us(s_half_period_us);
        if (!bb_scl_high_wait()) {
            break;
        }
        delay_us(s_half_period_us);
    }
    bb_sda_low();
    delay_us(s_quarter_us);
    (void)bb_scl_high_wait();
    delay_us(s_half_period_us);
    bb_sda_high();
    delay_us(50U);
}

static bool bb_start(bool repeated) {
    uint8_t bus_pre = 0U;

    if (repeated) {
        bb_sda_high();
        delay_us(s_quarter_us);
        if (!bb_scl_high_wait()) {
            s_last_i2c_stat = 0x00U;
            return false;
        }
        delay_us(s_half_period_us);
        bus_pre = bb_read_bus_bits();
    } else {
        bb_sda_high();
        if (!bb_scl_high_wait()) {
            bus_pre = bb_read_bus_bits();
            s_last_i2c_stat = 0x00U;
            s_last_debug_info = ((uint32_t)bus_pre << 24) | 0x00000100UL;
            return false;
        }
        delay_us(s_quarter_us);
        if (!bb_sda_read()) {
            bb_send_recovery_clocks();
        }
        bus_pre = bb_read_bus_bits();
        if (bus_pre != 0x03U) {
            s_last_i2c_stat = 0x00U;
            s_last_debug_info = ((uint32_t)bus_pre << 24) | 0x00000200UL;
            return false;
        }
    }

    /* START: SDA kéo xuống LOW khi SCL đang HIGH */
    bb_sda_low();
    delay_us(s_half_period_us);
    uint8_t bus_post_sda = bb_read_bus_bits();
    bb_scl_low();
    delay_us(s_quarter_us);

    if (bus_post_sda != 0x01U) {
        s_last_i2c_stat = 0x00U;
        s_last_debug_info = ((uint32_t)bus_pre << 24) | ((uint32_t)bus_post_sda << 16) | 0x00000300UL;
        return false;
    }

    s_last_i2c_stat = repeated ? 0x10U : 0x08U;
    s_last_debug_info = ((uint32_t)bus_pre << 24) | ((uint32_t)bus_post_sda << 16) |
                        ((uint32_t)(s_last_i2c_stat & 0xFFU) << 8) | 0x01U;
    return true;
}

static void bb_stop(void) {
    bb_sda_low();
    delay_us(s_quarter_us);
    (void)bb_scl_high_wait();
    delay_us(s_half_period_us);
    bb_sda_high();
    /* Đảm bảo bus-free time (tBUF) khi chỉ dùng pull-up nội trở kháng cao */
    delay_us(50U);
}

static bool bb_write_byte(uint8_t byte, uint32_t expected_ack_stat) {
    for (int8_t bit = 7; bit >= 0; bit--) {
        if ((byte & (uint8_t)(1U << (uint8_t)bit)) != 0U) {
            bb_sda_high();
        } else {
            bb_sda_low();
        }
        delay_us(s_quarter_us);
        if (!bb_scl_high_wait()) {
            s_last_i2c_stat = 0x00U;
            return false;
        }
        delay_us(s_half_period_us);
        bb_scl_low();
        delay_us(s_quarter_us);
    }

    /* Nhả SDA cho slave kéo ACK ở xung SCL thứ 9 */
    bb_sda_high();
    delay_us(s_quarter_us);
    if (!bb_scl_high_wait()) {
        s_last_i2c_stat = 0x00U;
        return false;
    }
    delay_us(s_half_period_us);
    bool ack = !bb_sda_read();
    bb_scl_low();
    delay_us(s_quarter_us);

    if (expected_ack_stat == 0x18U) {
        s_last_i2c_stat = ack ? 0x18U : 0x20U;
    } else if (expected_ack_stat == 0x40U) {
        s_last_i2c_stat = ack ? 0x40U : 0x48U;
    } else {
        s_last_i2c_stat = ack ? 0x28U : 0x30U;
    }

    s_last_debug_info = ((uint32_t)byte << 24) | ((ack ? 1UL : 0UL) << 16) |
                        ((uint32_t)(s_last_i2c_stat & 0xFFU) << 8) | 0x02U;
    return ack;
}

static bool bb_read_byte(bool send_ack, uint8_t *out) {
    uint8_t val = 0U;
    bb_sda_high();

    for (uint8_t bit = 0U; bit < 8U; bit++) {
        delay_us(s_quarter_us);
        if (!bb_scl_high_wait()) {
            s_last_i2c_stat = 0x00U;
            return false;
        }
        uint32_t sample_wait = s_half_period_us / 2U;
        if (sample_wait < 1U) sample_wait = 1U;
        delay_us(sample_wait);
        val = (uint8_t)((val << 1) | (bb_sda_read() ? 1U : 0U));
        delay_us(s_half_period_us - sample_wait);
        bb_scl_low();
        delay_us(s_quarter_us);
    }

    if (send_ack) {
        bb_sda_low();
    } else {
        bb_sda_high();
    }
    delay_us(s_quarter_us);
    if (!bb_scl_high_wait()) {
        bb_sda_high();
        s_last_i2c_stat = 0x00U;
        return false;
    }
    delay_us(s_half_period_us);
    bb_scl_low();
    delay_us(s_quarter_us);
    bb_sda_high();

    s_last_i2c_stat = send_ack ? 0x50U : 0x58U;
    if (out) {
        *out = val;
    }
    return true;
}

void EEPROM_CheckBusIdle(bool *sda_high, bool *scl_high) {
    uint32_t p0 = LPC_GPIO0->FIOPIN;
    if (sda_high) *sda_high = (p0 & EEPROM_SDA_MASK) != 0U;
    if (scl_high) *scl_high = (p0 & EEPROM_SCL_MASK) != 0U;
}

bool EEPROM_BusRecover(void) {
    bb_bus_acquire();
    bb_send_recovery_clocks();
    bool ok = bb_sda_read() && bb_scl_read();
    bb_bus_release();
    return ok;
}

void EEPROM_Init(uint32_t i2c_freq_hz) {
    if (i2c_freq_hz == 0U) {
        i2c_freq_hz = EEPROM_I2C_DEFAULT_HZ;
    }
    s_i2c_freq_hz = i2c_freq_hz;

    s_half_period_us = 1000000U / (2U * s_i2c_freq_hz);
    if (s_half_period_us < 2U) {
        s_half_period_us = 2U;
    } else if (s_half_period_us > 100U) {
        s_half_period_us = 100U;
    }
    s_quarter_us = s_half_period_us / 2U;
    if (s_quarter_us < 1U) {
        s_quarter_us = 1U;
    }

    // 1. Cấp nguồn khối ngoại vi I2C1 (Bit 19 PCI2C1 trong PCONP)
    LPC_SC->PCONP |= (1U << 19);

    // 2. Chọn PCLK cho I2C1: PCLK = CCLK / 4 (Bits [7:6] trong PCLKSEL1 = 00)
    LPC_SC->PCLKSEL1 &= ~(3U << 6);

    // 3. Nếu bus bị kẹt trước đó thì phục hồi, đồng thời cấu hình chân I2C1
    EEPROM_BusRecover();

    // 4. Tính bộ chia xung SCL cho I2C1 ở trạng thái chờ
    uint32_t pclk = SystemCoreClock / 4U;
    uint32_t half_period = pclk / (2U * s_i2c_freq_hz);
    if (half_period < 4U) {
        half_period = 4U;
    }

    LPC_I2C1->I2CONCLR = I2C_CON_I2EN | I2C_CON_STA | I2C_CON_SI | I2C_CON_AA;
    LPC_I2C1->I2SCLH   = half_period;
    LPC_I2C1->I2SCLL   = half_period;

    s_last_i2c_stat    = 0U;
    s_last_fail_stage  = "NONE";
    s_last_debug_info  = 0U;
}

bool EEPROM_Probe(uint8_t dev_addr) {
    if (dev_addr > 0x7FU) {
        return false;
    }
    bb_bus_acquire();
    if (!bb_start(false)) {
        bb_bus_release();
        return false;
    }
    bool ack = bb_write_byte((uint8_t)(dev_addr << 1), 0x18U);
    bb_stop();
    bb_bus_release();
    return ack;
}

uint8_t EEPROM_ScanBus(uint8_t start_addr, uint8_t end_addr, uint8_t *found_addrs, uint8_t max_addrs) {
    uint8_t count = 0U;
    if (start_addr < 0x08U) start_addr = 0x08U;
    if (end_addr > 0x77U)   end_addr   = 0x77U;

    for (uint8_t addr = start_addr; addr <= end_addr; addr++) {
        if (EEPROM_Probe(addr)) {
            if (found_addrs && count < max_addrs) {
                found_addrs[count] = addr;
            }
            count++;
        }
    }

    return count;
}

bool EEPROM_WaitReady(uint8_t dev_addr, uint32_t timeout_ms) {
    uint32_t start = ms_ticks;
    /* Chờ tối thiểu 6ms cho chu kỳ ghi nội (tWR) trước khi poll ACK */
    delay_us(6000);
    while (1) {
        if (EEPROM_Probe(dev_addr)) {
            return true;
        }
        if ((ms_ticks - start) >= timeout_ms) {
            return false;
        }
        delay_us(500);
    }
}

bool EEPROM_WriteByte(uint8_t dev_addr, uint16_t mem_addr, uint8_t data) {
    return EEPROM_WriteBuffer(dev_addr, mem_addr, &data, 1U);
}

bool EEPROM_ReadByte(uint8_t dev_addr, uint16_t mem_addr, uint8_t *data) {
    return EEPROM_ReadBuffer(dev_addr, mem_addr, data, 1U);
}

static bool eeprom_write_page_chunk(uint8_t dev_addr, uint16_t mem_addr, const uint8_t *data, uint16_t len) {
    bb_bus_acquire();

    if (!bb_start(false)) {
        s_last_fail_stage = "WRITE_START";
        bb_bus_release();
        return false;
    }
    if (!bb_write_byte((uint8_t)(dev_addr << 1), 0x18U)) {
        s_last_fail_stage = "WRITE_SLA_W";
        bb_stop();
        bb_bus_release();
        return false;
    }
    // 24C256 dùng địa chỉ ô nhớ 16-bit: gửi High Byte trước, Low Byte sau
    if (!bb_write_byte((uint8_t)(mem_addr >> 8), 0x28U)) {
        s_last_fail_stage = "WRITE_ADDR_HI";
        bb_stop();
        bb_bus_release();
        return false;
    }
    if (!bb_write_byte((uint8_t)(mem_addr & 0xFFU), 0x28U)) {
        s_last_fail_stage = "WRITE_ADDR_LO";
        bb_stop();
        bb_bus_release();
        return false;
    }
    for (uint16_t i = 0; i < len; i++) {
        if (!bb_write_byte(data[i], 0x28U)) {
            s_last_fail_stage = "WRITE_DATA";
            bb_stop();
            bb_bus_release();
            return false;
        }
    }
    bb_stop();
    bb_bus_release();

    // Chờ EEPROM hoàn tất chu kỳ ghi vào cell nhớ (tWR tối đa ~5-10ms theo datasheet)
    if (!EEPROM_WaitReady(dev_addr, 50U)) {
        s_last_fail_stage = "WRITE_WAIT_READY";
        return false;
    }
    s_last_fail_stage = "OK";
    return true;
}

bool EEPROM_WriteBuffer(uint8_t dev_addr, uint16_t mem_addr, const uint8_t *data, uint16_t len) {
    if (!data || len == 0U || dev_addr > 0x7FU) {
        return false;
    }
    if (((uint32_t)mem_addr + (uint32_t)len) > EEPROM_24C256_SIZE_BYTES) {
        return false;
    }

    uint16_t offset = 0U;
    while (offset < len) {
        uint16_t curr_addr = (uint16_t)(mem_addr + offset);
        uint16_t page_rem  = (uint16_t)(EEPROM_24C256_PAGE_SIZE - (curr_addr % EEPROM_24C256_PAGE_SIZE));
        uint16_t chunk     = (len - offset < page_rem) ? (uint16_t)(len - offset) : page_rem;

        if (!eeprom_write_page_chunk(dev_addr, curr_addr, &data[offset], chunk)) {
            return false;
        }
        offset = (uint16_t)(offset + chunk);
    }
    return true;
}

bool EEPROM_ReadBuffer(uint8_t dev_addr, uint16_t mem_addr, uint8_t *data, uint16_t len) {
    if (!data || len == 0U || dev_addr > 0x7FU) {
        return false;
    }
    if (((uint32_t)mem_addr + (uint32_t)len) > EEPROM_24C256_SIZE_BYTES) {
        return false;
    }

    bb_bus_acquire();

    // Pha 1: Dummy Write để nạp con trỏ địa chỉ 16-bit vào 24C256
    if (!bb_start(false)) {
        s_last_fail_stage = "READ_START";
        bb_bus_release();
        return false;
    }
    if (!bb_write_byte((uint8_t)(dev_addr << 1), 0x18U)) {
        s_last_fail_stage = "READ_SLA_W";
        bb_stop();
        bb_bus_release();
        return false;
    }
    if (!bb_write_byte((uint8_t)(mem_addr >> 8), 0x28U)) {
        s_last_fail_stage = "READ_ADDR_HI";
        bb_stop();
        bb_bus_release();
        return false;
    }
    if (!bb_write_byte((uint8_t)(mem_addr & 0xFFU), 0x28U)) {
        s_last_fail_stage = "READ_ADDR_LO";
        bb_stop();
        bb_bus_release();
        return false;
    }

    // Pha 2: Repeated START + SLA+R để đọc tuần tự
    if (!bb_start(true)) {
        s_last_fail_stage = "READ_RESTART";
        bb_stop();
        bb_bus_release();
        return false;
    }
    if (!bb_write_byte((uint8_t)((dev_addr << 1) | 0x01U), 0x40U)) {
        s_last_fail_stage = "READ_SLA_R";
        bb_stop();
        bb_bus_release();
        return false;
    }

    for (uint16_t i = 0; i < len; i++) {
        bool send_ack = (i < (len - 1U));
        if (!bb_read_byte(send_ack, &data[i])) {
            s_last_fail_stage = "READ_DATA";
            bb_stop();
            bb_bus_release();
            return false;
        }
    }
    bb_stop();
    bb_bus_release();
    s_last_fail_stage = "OK";
    return true;
}

uint32_t EEPROM_GetLastI2CStatus(void) {
    return s_last_i2c_stat;
}

const char *EEPROM_GetLastFailStage(void) {
    return s_last_fail_stage;
}

uint32_t EEPROM_GetLastDebugInfo(void) {
    return s_last_debug_info;
}
