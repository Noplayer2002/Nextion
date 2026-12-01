# Nextion — Máy Rã Đông Huyết Tương (`main` · `Radio-Meter-style`)

Nhánh **`main`** lưu trữ phiên bản giao diện chính (**`Radio-Meter-style/`**, Radiometer Style 17 trang + Service Mode + Dual Heater PWM `T`/`Ton`) cho màn hình cảm ứng **Nextion Intelligent `NX8048P050_011` (`800×480`)**, kèm **HTML Studio**, bộ công cụ build/lint/verify tự chứa (`Radio-Meter-style/hmi/lib/`, `hmi/fonts/`) và **firmware LPC Service Mode** (`lpc-service-firmware/`).

> **Phân chia nhánh (Branches):**
> - **`main` (nhánh hiện tại / mặc định):** Giao diện **`Radio-Meter-style/`** (tự chứa 100%, không phụ thuộc nhánh cũ).
> - **`modern-style`:** Giao diện đầu tiên **`Modern-style/`** (chuyển sang bằng `git checkout modern-style`).

---

## Cấu trúc thư mục trên nhánh `main`

| Thành phần | Mô tả | Tài liệu / Entry chính |
| --- | --- | --- |
| **`Radio-Meter-style/`** | Giao diện HMI **Radiometer Style (17 trang)** + HTML Studio + bộ build/lint/verify `.HMI` tự chứa (`hmi/lib`, `hmi/fonts`) | [Radio-Meter-style/README.md](Radio-Meter-style/README.md) · [may_ra_dong_v2.HMI](Radio-Meter-style/hmi/build/may_ra_dong_v2.HMI) · [HTML Studio](Radio-Meter-style/html/index.html) |
| **`lpc-service-firmware/`** | Project **PlatformIO** độc lập cho `LPC1758/LPC1768` chỉ phục vụ **Service Mode** trên màn hình qua `UART1` (`115200 8N1`) | [lpc-service-firmware/README.md](lpc-service-firmware/README.md) · [platformio.ini](lpc-service-firmware/platformio.ini) · [service_hmi.c](lpc-service-firmware/src/service_hmi.c) |
| **`may_ra_dong.HMI`** | File `.HMI` gốc bắt buộc dùng làm đầu vào template cho bộ builder | [may_ra_dong.HMI](may_ra_dong.HMI) |
| **`Test.zi`** | File font Nextion `.zi` gốc | [Test.zi](Test.zi) |

---

## Tính năng chính (`Radio-Meter-style`)

### 1. Màn hình vận hành (17 trang · `0.pa`–`16.pa`)
- **`home` (`page 0`):** Quản lý 2 vùng mẻ (`Zone A` trên `W14` và `Zone B` dưới `W15`, đếm `0 / 8 bags`); cột giữa tách biệt **Bath Temp (`W12` chỉ đọc)**, **Setpoint (`W40` chỉnh `-`/`+`/`Save`)**, và chu trình **`Start (W17)` → `Stop` → `Done (W18)`** theo trạng thái `W31`; các nút đều có hiệu ứng nhấn chìm 3D.
- **Header & Telemetry bền vững:** Các biểu tượng mức nước (`W1E` + màu nhiệt độ `W12`), `USB 1/2` (`W30`), `Wi-Fi / Cloud` (`W20`) và dữ liệu cảm biến giữ nguyên sau khi nhận đến khi có khung mới của đúng function.
- **System Menu 2×2 (`page 1`):** **Network** (`page 2`), **Date & Time** (`page 3` + editor `rtc_time`/`rtc_date`/`rtc_key`), **Calibration** (`pages 4..6` + keypad `page 8`), và **Service** (`pages 14..16`).
- **Truy cập nhanh:** Nút **`Barcode`** ở thanh dưới mở `page 7` (16 slot `FC01..FC10`, quay về `Home`); nút tròn **`i`** mở `info` (`page 12`); nút **`Data logs`** trên header mở `history` (`page 13`).

### 2. Service Mode (`Menu → Service`, `pages 14..16`) & Firmware LPC
Tích hợp 11 module test phần cứng chia làm 3 tab:
- **Tab 1 — `1. Outputs & PWM` (`svc_out`, `W50`/`W5D` ↔ `W60`–`W62`):** 5 bơm (`P2.1–2.4, P2.6`) + `All 5 Pumps ON/OFF`, **Heater `PWM1.1` (`P2.0`, 10 kHz)** (`OFF`, `25–100%`, chế độ **Dual** chỉnh được cả chu kỳ **`T`** `20..60000 ms` và **`Ton`** `0..T`), Fan `P1.29`, Drain `P1.10`, Run/Fault LED, **`STOP ALL`**.
- **Tab 2 — `2. Sensors & Analog` (`svc_sens`, `W51`–`W58`):** 4 kênh PT1000 (`MAX31865 + TMUX1108`), `SPI0 / DRDY P1.18`, `DS18B20 P0.22`, 3 phao nước (`P2.7–2.9`), và đầu vào `ADC0` trên `P1.30` (`AD0.4`, hiển thị giá trị số `0..4095`, `mV / V`).
- **Tab 3 — `3. Bus, IRQ & UART` (`svc_bus`, `W59`–`W5C` ↔ `W64`–`W66`):** `EEPROM 24C256` (`I2C1`), `P2.5 EINT3 Guard` (`Arm`/`Disarm`/`Pull`/`Clear`), thống kê `UART1`/`UART2` + `Ping ESP32` / `Reset Stats`.

---

## Build, Kiểm tra & Mô phỏng nhanh

### 1. Chạy HTML Studio mô phỏng trên trình duyệt
```powershell
node .\Radio-Meter-style\html\serve.cjs
```

### 2. Render asset, build `.HMI`, lint & chạy test VM (Node.js)
```powershell
Set-Location .\Radio-Meter-style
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
