#ifndef PROTOCOL_FRAME_H
#define PROTOCOL_FRAME_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct {
    char command;
    uint8_t function;
    uint8_t length;
    char payload[129];
} ProtocolFrame;

typedef enum {
    PROTOCOL_FRAME_OK = 0,
    PROTOCOL_FRAME_INVALID,
    PROTOCOL_FRAME_BAD_LRC
} ProtocolFrameResult;

typedef enum {
    PROTOCOL_BATCH_NONE = 0,
    PROTOCOL_BATCH_START,
    PROTOCOL_BATCH_STOP
} ProtocolBatchCommand;

/* Input is one complete line without CR/LF. Header hex represents byte values. */
ProtocolFrameResult Protocol_DecodeFrame(const char *line, ProtocolFrame *frame);
/* Compatibility API: FC20 never controls a batch; always returns NONE. */
ProtocolBatchCommand Protocol_LegacyBatchCommand(uint8_t fc, uint8_t length,
                                                const char *payload);

#endif
