#ifndef HMI_BRIDGE_H
#define HMI_BRIDGE_H

#include <stdbool.h>
#include <stdint.h>

typedef struct {
    uint16_t device_state;
    uint16_t error_code;
    float water_temperature;
    float board_temperature;
    bool water_valid;
    bool board_valid;
    uint8_t water_level; /* 0 (empty), 1, 2, 3; FC1E uses two ASCII digits. */
    float zone_a_temperature, zone_b_temperature;
    bool zone_a_valid, zone_b_valid;
} HMI_LiveData;

void HMI_BridgeInit(uint32_t now_ms);
/* Call only after complete frame length and LRC validation. No machine control. */
bool HMI_BridgeCacheWrite(uint8_t fc, uint8_t length, const char *payload);
/* Emits at most one Test1 :W frame every 20 ms; no catch-up burst.
   UART1 115200 8N1, CRLF + LRC; Nextion must use recmod=1.
   FC33 is the display-only sensor validity mask (ASCII '0'..'3'). */
void HMI_BridgeProcess(uint32_t now_ms, const HMI_LiveData *live);

/* Emits at most one cached ESP32 display frame over UART1; returns true if sent. */
bool HMI_BridgeEmitNextCached(void);

#endif
