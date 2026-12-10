#include "hmi_bridge.h"
#include <math.h>
#include <stdio.h>
#include <string.h>

/* Low-level UART belongs to protocol_lpc.c; kept out of this portable module. */
extern void UART1_SendString(const char *text);

static char s_network[4][16];
static char s_config[16][5];
static char s_barcodes[16][33];
static bool s_barcode_seen[16];
static int s_tcp, s_cloud, s_usb_native, s_usb_ch376;
static uint32_t s_last_send;
static uint8_t s_slot;
static uint8_t s_cache_slot;

static bool decimal_value(const char *text, uint8_t length, int32_t *value) {
    if (!text || !length || length > 11) return false;
    uint8_t i = 0;
    bool negative = text[0] == '-';
    if (negative && ++i == length) return false;
    uint32_t magnitude = 0;
    uint32_t limit = negative ? 2147483648U : 2147483647U;
    for (; i < length; ++i) {
        if (text[i] < '0' || text[i] > '9') return false;
        uint32_t digit = (uint32_t)(text[i] - '0');
        if (magnitude > (limit - digit) / 10U) return false;
        magnitude = magnitude * 10U + digit;
    }
    *value = negative ? (int32_t)(0U - magnitude) : (int32_t)magnitude;
    return true;
}

static bool valid_ip(const char *text, uint8_t length) {
    if (length < 7 || length > 15) return false;
    unsigned octet = 0, digits = 0, separators = 0;
    for (uint8_t i = 0; i < length; ++i) {
        char c = text[i];
        if (c >= '0' && c <= '9') {
            if (++digits > 3) return false;
            octet = octet * 10 + (unsigned)(c - '0');
            if (octet > 255) return false;
        } else if (c == '.' && digits && separators < 3) {
            ++separators;
            octet = digits = 0;
        } else return false;
    }
    return separators == 3 && digits > 0;
}

static void copy_text(char *output, const char *text, uint8_t length) {
    memcpy(output, text, length);
    output[length] = '\0';
}

void HMI_BridgeInit(uint32_t now_ms) {
    for (unsigned i = 0; i < 4; ++i) s_network[i][0] = '\0';
    for (unsigned i = 0; i < 16; ++i) {
        s_config[i][0] = '\0';
        s_barcodes[i][0] = '\0';
        s_barcode_seen[i] = false;
    }
    s_tcp = s_cloud = s_usb_native = s_usb_ch376 = -1;
    s_last_send = now_ms;
    s_slot = 0;
    s_cache_slot = 0;
}

bool HMI_BridgeCacheWrite(uint8_t fc, uint8_t length, const char *payload) {
    if (!payload) return false;
    if (fc >= 0x1A && fc <= 0x1C) {
        if (!valid_ip(payload, length)) return false;
        copy_text(s_network[fc - 0x1A], payload, length);
        return true;
    }
    if (fc == 0x1D) {
        int32_t value;
        if (length < 1 || length > 5 || !decimal_value(payload, length, &value) || value < 0 || value > 65535) return false;
        snprintf(s_network[3], sizeof(s_network[3]), "%ld", (long)value);
        return true;
    }
    if (fc == 0x20) {
        if (length != 2 || payload[0] < '0' || payload[0] > '1' ||
            payload[1] < '0' || payload[1] > '3') return false;
        s_tcp = payload[0] - '0';
        s_cloud = payload[1] - '0';
        return true;
    }
    if (fc == 0x30) {
        if (length != 2 || payload[0] < '0' || payload[0] > '2' ||
            payload[1] < '0' || payload[1] > '2') return false;
        s_usb_native = payload[0] - '0';
        s_usb_ch376 = payload[1] - '0';
        return true;
    }
    if (fc >= 0x40 && fc <= 0x4F) {
        int32_t value;
        /* ESP plasma protocol uses exactly four ASCII characters, not an
           arbitrary decimal field. Reject other widths before caching/apply. */
        if (length != 4 || !decimal_value(payload, length, &value)) return false;
        /* Preserve the ESP wire value. Scaling belongs to the HMI renderer. */
        copy_text(s_config[fc - 0x40], payload, length);
        return true;
    }
    if (fc >= 1 && fc <= 16) {
        if (length != 32) return false;
        /* Retain printable barcode text; quotes/backslashes are data in :W,
           never native Nextion commands. Control bytes cannot break a frame. */
        while (length && payload[length - 1] == ' ') --length;
        char *target = s_barcodes[fc - 1];
        for (uint8_t i = 0; i < length; ++i) {
            unsigned char c = (unsigned char)payload[i];
            target[i] = c >= 32 && c <= 126 ? (char)c : '?';
        }
        target[length] = '\0';
        s_barcode_seen[fc - 1] = true;
        return true;
    }
    return false;
}

static bool temperature_is_valid(float value, bool valid) {
    return valid && isfinite(value) && value > -214748352.0f && value < 214748352.0f;
}

static int32_t temperature_tenths(float value, bool valid) {
    /* Guard the conversion even if a failed sensor left NaN or an old value. */
    if (!temperature_is_valid(value, valid)) return 0;
    return (int32_t)(value * 10.0f);
}

static void send_write(uint8_t fc, const char *payload, uint8_t length) {
    /* Exactly the Test1/ESP format: :W + FC(hex byte) + LEN(hex byte) +
       raw printable ASCII data + LRC(hex byte) + CRLF. Not Modbus ASCII. */
    if (!payload || length > 32) return;
    uint8_t sum = (uint8_t)('W' + fc + length);
    for (uint8_t i = 0; i < length; ++i) sum = (uint8_t)(sum + (uint8_t)payload[i]);
    char packet[43];
    int count = snprintf(packet, sizeof(packet), ":W%02X%02X%.*s%02X\r\n",
                         fc, length, (int)length, payload, (uint8_t)(0U - sum));
    if (count > 0 && count < (int)sizeof(packet)) UART1_SendString(packet);
}

void HMI_BridgeProcess(uint32_t now_ms, const HMI_LiveData *live) {
    if (!live || (uint32_t)(now_ms - s_last_send) < 20U) return;
    s_last_send = now_ms;
    char payload[33];
    uint8_t fc = 0, length = 0;
    switch (s_slot) {
        case 0:
            fc = 0x11;
            // FC 0x11: Nhiệt độ bo mạch DS18B20
            length = (uint8_t)snprintf(payload, sizeof(payload), "%ld", (long)temperature_tenths(live->board_temperature, live->board_valid));
            break;
        case 1:
            fc = 0x12;
            // FC 0x12: Nhiệt độ bể nước Cảm biến 1 (PT1000 Zone 1)
            length = (uint8_t)snprintf(payload, sizeof(payload), "%ld", (long)temperature_tenths(live->water_temperature, live->water_valid));
            break;
        case 2:
            fc = 0x31;
            length = (uint8_t)snprintf(payload, sizeof(payload), "%04X", live->device_state);
            break;
        case 3:
            fc = 0x32;
            length = (uint8_t)snprintf(payload, sizeof(payload), "%04X", live->error_code);
            break;
        case 4: {
            unsigned valid = (temperature_is_valid(live->board_temperature, live->board_valid) ? 1U : 0U) |
                             (temperature_is_valid(live->water_temperature, live->water_valid) ? 2U : 0U);
            fc = 0x33;
            payload[0] = (char)('0' + valid);
            length = 1;
            break;
        }
        case 5:
            if (s_tcp >= 0 && s_cloud >= 0) {
                fc = 0x20;
                payload[0] = (char)('0' + s_tcp);
                payload[1] = (char)('0' + s_cloud);
                length = 2;
            }
            break;
        case 6:
            if (s_usb_native >= 0 && s_usb_ch376 >= 0) {
                fc = 0x30;
                payload[0] = (char)('0' + s_usb_native);
                payload[1] = (char)('0' + s_usb_ch376);
                length = 2;
            }
            break;
        case 43:
            if (live->water_level <= 3) {
                fc = 0x1E;
                payload[0] = '0';
                payload[1] = (char)('0' + live->water_level);
                length = 2;
            }
            break;
        case 44:
        case 45: {
            bool valid = s_slot == 44 ? live->zone_a_valid : live->zone_b_valid;
            float value = s_slot == 44 ? live->zone_a_temperature : live->zone_b_temperature;
            if (temperature_is_valid(value,valid)) {
                fc = s_slot == 44 ? 0x14 : 0x15;
                length = (uint8_t)snprintf(payload,sizeof(payload),"%ld",(long)temperature_tenths(value,true));
            }
            break;
        }
        default:
            if (s_slot < 11) {
                unsigned index = s_slot - 7;
                if (s_network[index][0]) {
                    fc = (uint8_t)(0x1A + index);
                    length = (uint8_t)strlen(s_network[index]);
                    memcpy(payload, s_network[index], length);
                }
            } else if (s_slot < 27) {
                unsigned index = s_slot - 11;
                if (s_config[index][0]) {
                    fc = (uint8_t)(0x40 + index);
                    length = 4;
                    memcpy(payload, s_config[index], length);
                }
            } else {
                unsigned index = s_slot - 27;
                fc = (uint8_t)(index + 1);
                length = 32;
                memset(payload, ' ', length);
                memcpy(payload, s_barcodes[index], strlen(s_barcodes[index]));
            }
            break;
    }
    if (fc && length) send_write(fc, payload, length);
    if (++s_slot == 46) s_slot = 0;
}

bool HMI_BridgeEmitNextCached(void) {
    char payload[33];
    for (uint8_t attempt = 0U; attempt < 37U; ++attempt) {
        uint8_t slot = s_cache_slot;
        if (++s_cache_slot >= 37U) s_cache_slot = 0U;

        uint8_t fc = 0U, length = 0U;
        if (slot == 0U) {
            if (s_tcp >= 0 && s_cloud >= 0) {
                fc = 0x20U;
                payload[0] = (char)('0' + s_tcp);
                payload[1] = (char)('0' + s_cloud);
                length = 2U;
            }
        } else if (slot == 1U) {
            if (s_usb_native >= 0 && s_usb_ch376 >= 0) {
                fc = 0x30U;
                payload[0] = (char)('0' + s_usb_native);
                payload[1] = (char)('0' + s_usb_ch376);
                length = 2U;
            }
        } else if (slot <= 5U) {
            unsigned idx = slot - 2U;
            if (s_network[idx][0]) {
                fc = (uint8_t)(0x1AU + idx);
                length = (uint8_t)strlen(s_network[idx]);
                memcpy(payload, s_network[idx], length);
            }
        } else if (slot <= 20U) {
            unsigned idx = (slot - 6U) + 1U; /* Skip W40 (owned by g_machine.sp_t_operator) */
            if (s_config[idx][0]) {
                fc = (uint8_t)(0x40U + idx);
                length = 4U;
                memcpy(payload, s_config[idx], length);
            }
        } else {
            unsigned idx = slot - 21U;
            if (idx < 16U && s_barcode_seen[idx]) {
                fc = (uint8_t)(idx + 1U);
                length = 32U;
                memset(payload, ' ', length);
                memcpy(payload, s_barcodes[idx], strlen(s_barcodes[idx]));
            }
        }

        if (fc != 0U && length != 0U) {
            send_write(fc, payload, length);
            return true;
        }
    }
    return false;
}
