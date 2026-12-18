# Nextion — Máy Rã Đông Huyết Tương (`main` · `Radio-Meter-style` `ver4.1.2.1`)

Nhánh **`main`** lưu trữ bộ giao diện HMI chính (**`Radio-Meter-style/`**, Radiometer Style **18 trang `0..17`** + Service Mode + Welcome Splash + 14-step Startup POST + Dual Heater PWM `T`/`Ton` + 3 âm thanh WAV) cho màn hình cảm ứng **Nextion Intelligent `NX8048P050_011` (`800×480`)**, kèm **HTML Studio** và bộ công cụ build/lint/verify tự chứa (`Radio-Meter-style/hmi/lib/`, `hmi/fonts/`).

> **Hợp nhất firmware LPC1758:** Thư mục `lpc-service-firmware/` trước đây đã được hợp nhất hoàn toàn vào project chính [`../May_ra_dong-LPC1758`](../May_ra_dong-LPC1758/README.md) và loại bỏ khỏi repo này.
>
> **Phân chia nhánh (Branches):**
> - **`main` (nhánh hiện tại / mặc định):** Giao diện **`Radio-Meter-style/`** (`ver4.1.2.1`, tự chứa 100%).
> - **`modern-style`:** Giao diện thế hệ đầu tiên **`Modern-style/`** (`git checkout modern-style`).

---

## Cấu trúc thư mục trên nhánh `main`

| Thành phần | Mô tả | Tài liệu / Entry chính |
| :--- | :--- | :--- |
| **`Radio-Meter-style/`** | Giao diện HMI **Radiometer Style (18 trang)** + HTML Studio + 3 file WAV âm thanh + bộ build/lint/verify `.HMI` tự chứa | [`Radio-Meter-style/README.md`](Radio-Meter-style/README.md) · [`may_ra_dong_v2.HMI`](Radio-Meter-style/hmi/build/may_ra_dong_v2.HMI) · [`HTML Studio`](Radio-Meter-style/html/index.html) |
| **`may_ra_dong.HMI`** | File `.HMI` gốc bắt buộc dùng làm đầu vào template cho bộ builder | [`may_ra_dong.HMI`](may_ra_dong.HMI) |
| **`Test.zi`** | File font Nextion `.zi` gốc | [`Test.zi`](Test.zi) |

---

## Tính năng chính (`Radio-Meter-style` · `ver4.1.2.1`)

### 1. Màn hình vận hành & Điều khiển Dual-Zone (18 trang · `0.pa`–`17.pa`)
- **`home` (`page 0`):** Bố cục 3 cột đối xứng **Zone A (`W14`, `W67` `"A1"`/`"A0"`)**, cột giữa **PV (`W12`) + Setpoint (`W40` chỉnh `-`/`+`/`Save`)**, và **Zone B (`W15`, `W67` `"B1"`/`"B0"`)**. Quét mã vạch tự mở lớp phủ **overlay 8 túi theo Zone ngay trên màn hình `home` và tự ẩn sau 5 giây**; đồng thời vẫn phát `W17` / `W18` cho chu trình mẻ.
- **Header & Telemetry bền vững:** Các biểu tượng mức nước (`W1E` + màu nhiệt độ `W12`), `USB 1/2` (`W30`), `Wi-Fi / Cloud` (`W20`) và dữ liệu cảm biến giữ nguyên trạng thái đến khi nhận khung mới (quá 8s mất `W31` mới báo timeout).
- **Khởi động hệ thống (`16:welcome` → `17:startup`):** `Program.s` khởi động ở `welcome`, đặt `baud=115200`, `recmod=1`, `volume=75` rồi tự chuyển vào `startup` hiển thị **checklist 14 bước Boot POST có cuộn (`W5E`)**.
- **System Menu 2×2 (`page 1`):** **Network** (`page 2`), **Date & Time** (`page 3` + editor `pages 8..10`), **Calibration** (`pages 4..6` + keypad `page 7`), và **Service** (`pages 13..15`).
- **Âm thanh Nextion Box Speaker (`assets/audio/`):** 3 hiệu ứng mono 16-bit PCM WAV 22050 Hz sinh từ `generate-audio.cjs` (`0.wav` touch click, `1.wav` ready chime, `2.wav` alarm).

### 2. Service Mode (`Menu → Service`, `pages 13..15`)
- **Tab 1 — `13:svc_out` (`W50`/`W5D` ↔ `W60`–`W62`):** 5 bơm (`P2.1–2.4, P2.6`) + `All 5 Pumps`, **Heater `PWM1.1` (`P2.0`, 10 kHz)** (`OFF`, `25–100%`, chế độ **Dual** chỉnh `T` `20..60000 ms` và `Ton` `0..T`), Fan `P1.29`, Drain `P1.10`, Run/Fault LED, **`STOP ALL`**. *(Bơm và Heater trên LPC bị khóa an toàn khi `water_level <= 1`.)*
- **Tab 2 — `14:svc_sens` (`W51`–`W58`):** 4 kênh PT1000 (`MAX31865 + TMUX1108`), `SPI0 / DRDY P1.18`, `DS18B20 P0.22`, 3 phao nước (`P2.7–2.9`), và `ADC0 P1.30` (`0..4095`, `mV / V`).
- **Tab 3 — `15:svc_bus` (`W59`–`W5C` ↔ `W64`–`W66`):** `EEPROM 24C256` (`I2C1`), `P2.5 EINT3 Guard`, thống kê `UART1`/`UART2` + `Ping ESP32` / `Reset Stats`.

---

## Build, Kiểm tra & Mô phỏng nhanh

### 1. Chạy HTML Studio mô phỏng trên trình duyệt (`http://127.0.0.1:4175/`)
```powershell
node .\Radio-Meter-style\html\serve.cjs
```

### 2. Sinh audio, render asset, build `.HMI`, lint & chạy test VM (Node.js)
```powershell
Set-Location .\Radio-Meter-style
node .\hmi\tools\generate-audio.cjs
powershell -ExecutionPolicy Bypass -File .\hmi\tools\render-screens.ps1
node .\hmi\tools\build-hmi.cjs
node .\hmi\tools\lint-hmi.cjs .\hmi\build\may_ra_dong_v2.HMI
node .\hmi\tools\verify-hmi.cjs .\hmi\build\may_ra_dong_v2.HMI
```

### 3. Build & nạp firmware LPC1758 hợp nhất (PlatformIO)
```powershell
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run -d ..\May_ra_dong-LPC1758
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run -d ..\May_ra_dong-LPC1758 -t upload
```

---

## Tài liệu giao thức liên quan

- Đặc tả giao thức toàn hệ thống (5 project): [`../SYSTEM_PROTOCOL.md`](../SYSTEM_PROTOCOL.md)
- Đặc tả LPC ↔ Nextion ↔ ESP32: [`../May_ra_dong-LPC1758/docs/PROTOCOL.md`](../May_ra_dong-LPC1758/docs/PROTOCOL.md)
