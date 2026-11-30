#include "protocol_frame.h"
#include <string.h>

static int hex_digit(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

static bool hex_byte(const char *text, uint8_t *value) {
    int high = hex_digit(text[0]);
    int low = hex_digit(text[1]);
    if (high < 0 || low < 0) return false;
    *value = (uint8_t)((high << 4) | low);
    return true;
}

ProtocolFrameResult Protocol_DecodeFrame(const char *line, ProtocolFrame *frame) {
    if (!line || !frame) return PROTOCOL_FRAME_INVALID;
    size_t size = strlen(line);
    if (size < 6 || line[0] != ':' || (line[1] != 'W' && line[1] != 'R')) {
        return PROTOCOL_FRAME_INVALID;
    }
    uint8_t fc, length = 0, received, sum;
    if (!hex_byte(line + 2, &fc)) return PROTOCOL_FRAME_INVALID;
    sum = (uint8_t)(line[1] + fc);
    if (line[1] == 'W') {
        if (size < 8 || !hex_byte(line + 4, &length) || length > 128 ||
            size != (size_t)length + 8) return PROTOCOL_FRAME_INVALID;
        sum = (uint8_t)(sum + length);
        for (size_t i = 0; i < length; ++i) sum = (uint8_t)(sum + (uint8_t)line[6 + i]);
        if (!hex_byte(line + 6 + length, &received)) return PROTOCOL_FRAME_INVALID;
    } else {
        if (size != 6 || !hex_byte(line + 4, &received)) return PROTOCOL_FRAME_INVALID;
    }
    if ((uint8_t)(sum + received) != 0) return PROTOCOL_FRAME_BAD_LRC;
    frame->command = line[1];
    frame->function = fc;
    frame->length = length;
    if (length) memcpy(frame->payload, line + 6, length);
    frame->payload[length] = '\0';
    return PROTOCOL_FRAME_OK;
}

ProtocolBatchCommand Protocol_LegacyBatchCommand(uint8_t fc, uint8_t length,
                                                const char *payload) {
    (void)fc; (void)length; (void)payload;
    /* Section 7: FC20 is networking only; commands use FC31. */
    return PROTOCOL_BATCH_NONE;
}
