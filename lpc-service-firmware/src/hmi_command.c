#include "hmi_command.h"
#include "protocol_frame.h"
#include <string.h>
#include <stdio.h>
size_t HMI_CommandFormat(uint8_t fc, const char payload[5], char packet[15]) {
    if (fc < 0x40 || fc > 0x44 || !payload || !packet) return 0;
    uint8_t sum = (uint8_t)('W' + fc + 4);
    for (unsigned i=0; i<4; ++i) sum = (uint8_t)(sum + (uint8_t)payload[i]);
    int count = snprintf(packet,15,":W%02X04%.4s%02X\r\n",fc,payload,(uint8_t)(0U-sum));
    return count == 14 ? 14U : 0U;
}
bool HMI_CommandDecode(const char *line, uint8_t *fc, int32_t *tenths, char payload[5]) {
    ProtocolFrame f;
    if (!fc || !tenths || !payload || Protocol_DecodeFrame(line, &f) != PROTOCOL_FRAME_OK ||
        f.command != 'W' || f.function < 0x40 || f.function > 0x44 || f.length != 4) return false;
    bool negative = f.payload[0] == '-';
    int32_t value = 0;
    for (unsigned i = negative ? 1U : 0U; i < 4; ++i) {
        if (f.payload[i] < '0' || f.payload[i] > '9') return false;
        value = value * 10 + f.payload[i] - '0';
    }
    *fc = f.function; *tenths = negative ? -value : value;
    memcpy(payload, f.payload, 4); payload[4] = '\0';
    return true;
}
bool HMI_CommandFeed(HMI_CommandRx *rx, uint8_t byte, HMI_ConfigApply apply) {
    if (!rx || !apply) return false;
    if (byte == ':') { rx->used = 1; rx->line[0] = ':'; rx->cr = false; return false; }
    if (!rx->used) return false;
    if (byte == '\n') {
        bool accepted = false;
        if (rx->cr) {
            uint8_t fc; int32_t tenths; char payload[5];
            rx->line[rx->used] = '\0';
            if (HMI_CommandDecode(rx->line, &fc, &tenths, payload)) accepted = apply(fc, tenths, payload);
        }
        rx->used = 0; rx->cr = false; return accepted;
    }
    if (byte == '\r' && !rx->cr) { rx->cr = true; return false; }
    if (rx->cr || byte < 32 || byte > 126 || rx->used >= sizeof(rx->line)-1) {
        rx->used = 0; rx->cr = false; return false;
    }
    rx->line[rx->used++] = (char)byte;
    return false;
}
