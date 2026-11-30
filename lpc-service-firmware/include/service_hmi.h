#ifndef SERVICE_HMI_H
#define SERVICE_HMI_H

#include <stdint.h>
#include <stdbool.h>

/* Initialize all hardware diagnostics, safe actuator defaults (ALL OFF),
 * UART1 (Nextion HMI) / UART2 (ESP32) / UART3 (Debug CLI), and Service callbacks. */
void Service_Init(void);

/* Non-blocking main-loop tick: polls sensors/IO/IRQ/UARTs and publishes
 * Service Mode frames (W50..W5C + core W11/W12/W14/W15/W1E/W31/W32/W40) over UART1. */
void Service_Process(uint32_t now_ms);

/* Rx callback registered with Protocol_SetRxCallback for Test1 ASCII frames. */
void Service_OnUartRx(uint8_t uart_port, char cmd, uint8_t fc,
                      uint8_t len, const char *payload, bool lrc_ok);

#endif /* SERVICE_HMI_H */
