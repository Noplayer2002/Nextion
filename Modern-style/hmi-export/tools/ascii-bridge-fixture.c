/* Host-only fixture: links the actual Test1 bridge/frame source, captures the
   same UART1 bytes sent to Nextion, and never touches any hardware driver. */
#include "hmi_bridge.h"
#include "protocol_frame.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

void UART1_SendString(const char *text) {
    assert(fwrite(text, 1, strlen(text), stdout) == strlen(text));
}

static void cache(unsigned fc, const char *payload) {
    char line[160];
    unsigned length = (unsigned)strlen(payload), sum = 'W' + fc + length;
    for (unsigned i = 0; i < length; ++i) sum += (unsigned char)payload[i];
    snprintf(line, sizeof(line), ":W%02X%02X%s%02X", fc, length, payload, (0U - sum) & 255U);
    ProtocolFrame decoded;
    assert(Protocol_DecodeFrame(line, &decoded) == PROTOCOL_FRAME_OK);
    assert(HMI_BridgeCacheWrite(decoded.function, decoded.length, decoded.payload));
}

int main(int argc, char **argv) {
#ifdef _WIN32
    /* Preserve UART CRLF bytes; Windows text stdout otherwise doubles CR. */
    assert(_setmode(_fileno(stdout), _O_BINARY) != -1);
#endif
    assert(argc == 2);
    const int ready = strcmp(argv[1], "ready") == 0;
    const int warming = strcmp(argv[1], "warming") == 0;
    assert(ready || warming || strcmp(argv[1], "error") == 0);
    HMI_BridgeInit(0);
    cache(0x1A, "192.168.1.88");
    cache(0x1B, "255.255.255.0");
    cache(0x1C, "192.168.1.100");
    cache(0x1D, "5000");
    cache(0x20, "13");
    cache(0x30, "21");
    for (unsigned i = 0; i < 16; ++i) {
        cache(0x40 + i, i % 2 ? "-015" : "0370");
        char text[33];
        if (i == 15) {
            memset(text, 'X', 31);
            text[31] = ':';
            text[32] = '\0';
        } else {
            snprintf(text, sizeof(text), "BAG%02u:\"C:\\scan\\slot:", i + 1);
        }
        size_t used = strlen(text); memset(text+used,' ',32-used); text[32]='\0';
        cache(i + 1, text);
    }
    HMI_LiveData live;
    memset(&live, 0, sizeof(live));
    live.device_state = warming ? 5 : ready ? 0 : 3;
    live.error_code = ready || warming ? 0 : 0xE003;
    live.water_temperature = 37.1f;
    live.board_temperature = ready ? 50.0f : 50.1f;
    live.water_valid = true;
    live.board_valid = true;
    live.water_level = ready ? 3 : 1;
    live.zone_a_temperature = 36.4f; live.zone_b_temperature = 37.6f;
    live.zone_a_valid = true; live.zone_b_valid = true;
    for (unsigned i = 1; i <= 46; ++i) HMI_BridgeProcess(i * 20U, &live);
    assert(fflush(stdout) == 0);
    return 0;
}
