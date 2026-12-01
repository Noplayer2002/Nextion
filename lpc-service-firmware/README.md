# LPC Service Mode Firmware (`LPC1758 / LPC1768`)

Standalone PlatformIO firmware dedicated to running **Service Mode** on the Nextion HMI (`Radio-Meter-style`, pages `14..16: svc_out / svc_sens / svc_bus`) over **UART1 (`P0.15 TXD1`, `P0.16 RXD1`, `115200 8N1`)**.

All hardware drivers and the 11 test modules are derived from `test1`:
1. 5 Circulation Pumps (`P2.1..P2.4, P2.6`)
2. Heater PWM1.1 (`P2.0`, 10 kHz direct duty & dual-stage software window)
3. Cooling Fan (`P1.29`)
4. Drain Valve (`P1.10`)
5. Run / Fault LEDs (`P0.18`, `P0.17`)
6. Water Level 3-Float Inputs (`P2.7..P2.9`)
7. Board Temp DS18B20 1-Wire (`P0.22`)
8. 4-Ch PT1000 MAX31865 + TMUX1108 + DRDY (`P1.18`)
9. Analog Input `P1.30` (`ADC0 AD0.4`, 12-bit raw + mV/V)
10. EEPROM `24C256` (`I2C1 P0.0/P0.1`)
11. `P2.5` External IRQ (`EINT3`) & `UART1`/`UART2` diagnostics

## Build & Flash
```powershell
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run -d .
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run -d . -t upload
```

## Service Mode Protocol (`Test1` ASCII + LRC on UART1)
### Commands: HMI → LPC (`FC 0x60..0x66`)
| FC | Payload | Action |
| --- | --- | --- |
| `60` | `"0000"` | STOP ALL actuators immediately |
| `61` | `"[id][0\|1]"` | `1..5`=Pump1..5, `6`=All Pumps, `7`=Fan, `8`=Drain, `9`=Run LED, `A`=Fault LED |
| `62` | `"[mode][DDD]"` or `"[mode][DDD][PPPPP][TTTTT]"` | Heater: `0000`=OFF, `1025`..`1100`=Direct PWM %, or 14-byte Dual `2{DDD}{T_ms:05}{Ton_ms:05}` (`T` `20..60000` ms, `Ton <= T`) |
| `63` | `"0"` | Trigger immediate `P1.30` (`ADC0 AD0.4`) sample refresh |
| `64` | `"1"` | Run non-destructive EEPROM `24C256` byte & page-boundary R/W test |
| `65` | `"0".."3"` | `P2.5` EINT3: `0`=Disarm, `1`=Arm, `2`=Clear Fault, `3`=Cycle Pull Mode |
| `66` | `"0"` / `"1"` | UART: `1`=Ping ESP32 (`:R317D\r\n` on UART2), `0`=Reset UART counters |

### Telemetry: LPC → HMI (`FC 0x50..0x5C`, published round-robin every 25 ms)
| FC | Meaning |
| --- | --- |
| `50` | 15-byte packed state `[P1..P5][FAN][DRN][LEDG][LEDR][HMODE][HD2..0][P130M][P25ARM]` |
| `51..54` | PT1000 Ch0..Ch3 temperature, RTD resistance (Ohm), status/fault |
| `55` | MAX31865 SPI0 loopback & DRDY `P1.18` conversion timing |
| `56` | DS18B20 (`P0.22`) temperature, resolution, CRC status |
| `57` | Water level `0..3` + raw pins `P2.7..P2.9` |
| `58` | `P1.30` ADC0 numeric reading (`ADC:raw (mV / V)`) |
| `59` | EEPROM `24C256` ACK address, `I2C1` bus idle, R/W pass/fail |
| `5A` | `P2.5` EINT3 Armed, Pull mode, logic levels, IRQ count, Fault status |
| `5B` / `5C` | `UART1` (HMI) & `UART2` (ESP32) TX/RX/ERR counters |
| `5D` | 10-byte Heater Dual timing `[PPPPP][TTTTT]` (period `T` ms & `Ton` ms) |
