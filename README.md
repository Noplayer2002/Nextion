# Nextion — Máy Rã Đông Huyết Tương (`v3.1.4`)

Repository lưu trữ mã nguồn giao diện màn hình cảm ứng **Nextion Intelligent `NX8048P050_011` (`800×480`)**, trình mô phỏng **HTML Studio**, bộ công cụ dựng/kiểm tra file `.HMI` bằng Node.js, và **firmware LPC Service Mode** độc lập trên dòng **NXP LPC1758 / LPC1768**.

---

## Cấu trúc thư mục

| Thành phần | Mô tả | Tài liệu / Entry chính |
| --- | --- | --- |
| **`may-ra-dong-v2/`** | Giao diện HMI **v2.1 (17 trang)** phong cách Radiometer + HTML Studio + bộ build/lint/verify `.HMI` | [may-ra-dong-v2/README.md](may-ra-dong-v2/README.md) · [may_ra_dong_v2.HMI](may-ra-dong-v2/hmi/build/may_ra_dong_v2.HMI) · [HTML Studio](may-ra-dong-v2/html/index.html) |
| **`lpc-service-firmware/`** | Project **PlatformIO** độc lập cho `LPC1758/LPC1768` chỉ phục vụ **Service Mode** trên màn hình qua `UART1` (`115200 8N1`) | [lpc-service-firmware/README.md](lpc-service-firmware/README.md) · [platformio.ini](lpc-service-firmware/platformio.ini) · [service_hmi.c](lpc-service-firmware/src/service_hmi.c) |
| **`may-ra-dong-ui/`** | Phiên bản UI nền & thư viện lõi dùng chung (`hmi-crc.cjs`, `hmi-core.cjs`, `read-hmi.cjs`, `nextion-script-vm.cjs`, `protocol.js`, font `.zi`) | [may-ra-dong-ui/README.md](may-ra-dong-ui/README.md) |
| **`may_ra_dong.HMI`** | File `.HMI` gốc bắt buộc dùng làm đầu vào template cho bộ builder | [may_ra_dong.HMI](may_ra_dong.HMI) |

---

## Tính năng chính (`v3.1.4`)

### 1. Màn hình vận hành `may-ra-dong-v2` (17 trang · `0.pa`–`16.pa`)
- **`home` (`page 0`):** Quản lý 2 vùng mẻ (`Zone A` trên `W14` và `Zone B` dưới `W15`, đếm `0 / 8 bags`); cột giữa tách biệt **Bath Temp (`W12` chỉ đọc)**, **Setpoint (`W40` chỉnh `-`/`+`/`Save`)**, và chu trình **`Start (W17)` → `Stop` → `Done (W18)`** theo trạng thái `W31`; các nút đều có hiệu ứng nhấn chìm 3D.
- **Header & Telemetry bền vững:** Các biểu tượng trạng thái mức nước (`W1E` + màu nhiệt độ `W12`), `USB 1/2` (`W30`), `Wi-Fi / Cloud` (`W20`) và dữ liệu cảm biến giữ nguyên sau khi nhận và chỉ ghi đè khi có khung mới của đúng function.
- **System Menu 2×2 (`page 1`):** **Network** (`page 2`), **Date & Time** (`page 3` + editor `rtc_time`/`rtc_date`/`rtc_key`), **Calibration** (`pages 4..6` + keypad `page 8`), và **Service** (`pages 14..16`).
- **Truy cập nhanh:** Nút **`Barcode`** ở thanh dưới mở `page 7` (16 slot `FC01..FC10`, quay về `Home`); nút tròn **`i`** mở `info` (`page 12`); nút **`Data logs`** trên header mở `history` (`page 13`).

### 2. Service Mode (`Menu → Service`, `pages 14..16`) & Firmware LPC (`lpc-service-firmware`)
Tích hợp đầy đủ 11 module test phần cứng từ project `test1`, chia làm 3 tab:
- **Tab 1 — `1. Outputs & PWM` (`svc_out`, `W50`/`W5D` ↔ `W60`–`W62`):**
  - Bật/tắt độc lập 5 bơm tuần hoàn (`P2.1–2.4, P2.6`) + `All 5 Pumps ON/OFF`.
  - Điều khiển **Heater `PWM1.1` (`P2.0`, 10 kHz)**: `OFF`, `25%`, `50%`, `75%`, `100%`, và chế độ **Dual Window** cho phép sửa trực tiếp **chu kỳ `T` (ms)** (`20..60000 ms`) và **thời gian bật `Ton` (ms)** (`0..T`).
  - Bật/tắt Fan (`P1.29`), Drain (`P1.10`), Run/Fault LED (`P0.18`/`P0.17`), và nút đỏ **`STOP ALL`**.
- **Tab 2 — `2. Sensors & Analog` (`svc_sens`, `W51`–`W58` ↔ `W63`):** Đọc 4 kênh PT1000 (`MAX31865 + TMUX1108`), `SPI0 / DRDY P1.18`, `DS18B20 P0.22`, 3 phao mức nước (`P2.7–2.9`), và chuyển chế độ chân đa năng `P1.30` (`ADC0 AD0.4` ↔ `1-Wire DS28`).
- **Tab 3 — `3. Bus, IRQ & UART` (`svc_bus`, `W59`–`W5C` ↔ `W64`–`W66`):** Test đọc/ghi không phá dữ liệu `EEPROM 24C256` (`I2C1`), điều khiển `P2.5 EINT3 Guard` (`Arm`/`Disarm`/`Pull`/`Clear`), theo dõi bộ đếm `UART1` (HMI) / `UART2` (ESP32) + `Ping ESP32` / `Reset Stats`.

---

## Giao thức UART1 (`Test1`)

- Tham số cổng nối tiếp: **`115200 baud, 8N1`**, Nextion bật `recmod=1`.
- Định dạng khung ASCII + LRC bù hai (`sum & 0xFF == 0`):
  ```text
  :W{FC:02X}{LEN:02X}{ASCII_PAYLOAD}{LRC:02X}\r\n
  ```
- **Các nhóm Function Code (`FC`):**
  - `01..10`: Barcode 16 túi (32 byte ASCII/túi).
  - `11..15`, `1A..1E`, `20`, `30..33`, `40..4F`: Nhiệt độ (`W11/12/14/15`), mạng/cloud (`W1A..20`), USB/FSM/lỗi (`W30..33`), hiệu chuẩn & PID (`W40..4F`).
  - `17` / `18`: Gửi timestamp 14 ký tự `YYYYMMDDHHMMSS` khi bấm `Start` (`W17`) và `Done` (`W18`).
  - `50..5D` / `60..66`: Telemetry và lệnh điều khiển **Service Mode** (bao gồm `W62` 14-byte Dual `T/Ton` và `W5D` readback).

---

## Build, Kiểm tra & Mô phỏng nhanh

### 1. Chạy HTML Studio mô phỏng trên trình duyệt
```powershell
node .\may-ra-dong-v2\html\serve.cjs
```

### 2. Render asset, build `.HMI`, lint & chạy test VM (Node.js)
```powershell
Set-Location .\may-ra-dong-v2
powershell -ExecutionPolicy Bypass -File .\hmi\tools\render-screens.ps1
node .\hmi\tools\build-hmi.cjs
node .\hmi\tools\lint-hmi.cjs .\hmi\build\may_ra_dong_v2.HMI
node .\hmi\tools\verify-hmi.cjs .\hmi\build\may_ra_dong_v2.HMI
```

### 3. Build & nạp firmware LPC Service Mode (PlatformIO)
```powershell
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run -d .\lpc-service-firmware
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run -d .\lpc-service-firmware -t upload
```
