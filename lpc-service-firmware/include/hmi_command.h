#ifndef HMI_COMMAND_H
#define HMI_COMMAND_H
#include <stdbool.h>
#include <stdint.h>
#include <stddef.h>
typedef struct { char line[24]; size_t used; bool cr; } HMI_CommandRx;
typedef bool (*HMI_ConfigApply)(uint8_t fc, int32_t tenths, const char payload[5]);
/* HMI may write only Operating FC40..44, exactly four signed decimal chars.
   This interface cannot issue start/stop/reset or overwrite telemetry. */
bool HMI_CommandDecode(const char *line, uint8_t *fc, int32_t *tenths, char payload[5]);
bool HMI_CommandFeed(HMI_CommandRx *rx, uint8_t byte, HMI_ConfigApply apply);
size_t HMI_CommandFormat(uint8_t fc, const char payload[5], char packet[15]);
#endif
