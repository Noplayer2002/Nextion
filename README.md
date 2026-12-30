# Nextion — Máy Rã Đông Huyết Tương (`main` · `Radio-Meter-style` `ver4.1.2.1`)

Nhánh **`main`** lưu trữ bộ giao diện HMI chính (**`Radio-Meter-style/`**, Radiometer Style **22 trang `0..21`** + Standby Sleep Screen + Service Mode + Welcome Splash + 14-step Startup POST + Disinfection Mode + Basic Setting + Session Error Log + Dual Heater PWM `T`/`Ton` + 3 âm thanh WAV) cho màn hình cảm ứng **Nextion Intelligent `NX8048P050_011` (`800×480`)**, kèm **HTML Studio** và bộ công cụ build/lint/verify tự chứa (`Radio-Meter-style/hmi/lib/`, `hmi/fonts/`).

> **Hợp nhất firmware LPC1758:** Thư mục `lpc-service-firmware/` trước đây đã được hợp nhất hoàn toàn vào project chính [`../May_ra_dong-LPC1758`](../May_ra_dong-LPC1758/README.md) và loại bỏ khỏi repo này.
>
> **Phân chia nhánh (Branches):**
> - **`main` (nhánh hiện tại / mặc định):** Giao diện **`Radio-Meter-style/`** (`ver4.1.2.1`, tự chứa 100%).
> - **`modern-style`:** Giao diện thế hệ đầu tiên **`Modern-style/`** (`git checkout modern-style`).

---

## Cấu trúc thư mục trên nhánh `main`

| Thành phần | Mô tả | Tài liệu / Entry chính |
| :--- | :--- | :--- |
| **`Radio-Meter-style/`** | Giao diện HMI **Radiometer Style (22 trang)** + HTML Studio + 3 file WAV âm thanh + bộ build/lint/verify `.HMI` tự chứa | [`Radio-Meter-style/README.md`](Radio-Meter-style/README.md) · [`may_ra_dong_v2.HMI`](Radio-Meter-style/hmi/build/may_ra_dong_v2.HMI) · [`HTML Studio`](Radio-Meter-style/html/index.html) |
| **`may_ra_dong.HMI`** | File `.HMI` gốc bắt buộc dùng làm đầu vào template cho bộ builder | [`may_ra_dong.HMI`](may_ra_dong.HMI) |
| **`Test.zi`** | File font Nextion `.zi` gốc | [`Test.zi`](Test.zi) |

---

## Tính năng chính (`Radio-Meter-style` · `ver4.1.2.1`)

### 1. Màn hình vận hành & Điều khiển Dual-Zone (22 trang · `0.pa`–`21.pa`)
- **`home` (`page 0`, `125/250` components, `120` ảnh tổng hệ thống gồm `22` screens + `98` sprites):**
  - Biến toàn cục `vscope=1` đã được phân bổ về các trang sở hữu qua `globalOwner()` trong `build-hmi.cjs` để giải phóng dung lượng `home`.
  - Bố cục 3 cột đối xứng **Zone A**, cột giữa **`Set (°C)` → `« Save »` (nháy tick xanh / X đỏ `2s`) → `Temp (°C)` → `STOP ALL` / `WAKE UP` (`W60=0000`/`0002`)**, và **Zone B**.
  - **Pause trái–phải (`Done` / `Continue` `112×112`):** `Done` reset thời gian về `00:00` và gửi ngay `W18` cho riêng Zone đó; `Continue` tiếp tục chạy (`W67`).
  - **Đồng hồ đếm xuôi từ `00:00`:** hiển thị `TIME` khi nghỉ, `TARGET MM:SS` / `ELAPSED` khi chạy; chặn giảm target về `<= elapsed` khi đang chạy.
  - **Zone A & Zone B Start/End độc lập hoàn toàn (`W17`/`W18`):** Nextion chủ động gửi mọi mốc thời gian thực — Start gửi `W67` + `W17` (`15B` `[A|B]YYYYMMDDHHMMSS`, đồng thời set điểm 0 trên LPC); hoàn tất hoặc bấm `Done`/`STOP ALL` gửi ngay `W18` (`16B` `[A|B]YYYYMMDDHHMMSS[D|S]`) bất kể Zone còn lại đang chạy hay nghỉ.
  - **3 mục Barcode phối hợp ESP32 Barcode FSM (`W68` + `W01..W10`/`W16`):** Chạm `barA`/`barB`/`btnOp` gửi `:W68` (`1`/`2`/`3`/`0`), rời `home` gửi `:W68` `'0'`. Nhận chính xác từng slot `W01..W08` (Zone A), `W09..W10` (Zone B) và `W16` (Operator, tự tắt highlight `btnOp`).
- **Header & Telemetry bền vững:** Các biểu tượng mức nước (`W1E`, chỉ hiển thị màu xanh dương), `USB 1/2` (`W30`), `Wi-Fi / Cloud` tròn đầy 3 cung `100°` (`W20`), nút **`Data logs`** hiện dấu **`!`** khi có lỗi/cảnh báo, nhãn FSM chữ in hoa (`READY`, `INITIALIZING`, `RUNNING`, `ERROR`, `STANDBY`, `WARM UP`, `WARNING`).
- **Khởi động hệ thống (`16:welcome` → `17:startup`):** `Program.s` khởi động ở `welcome` tối giản, đặt `baud=115200`, `recmod=1`, `volume=100` rồi tự chuyển vào `startup` hiển thị **checklist 14 bước Boot POST rút gọn có cuộn (`W5E`)**.
- **System Menu 2×3 (`page 1`):** **Network** (`page 2`), **Basic Setting** (`page 3` Date & Time + `page 19` Display & Audio brightness/volume 3D sliders & **`AUTO-SLEEP STANDBY (T1)`** dạng `- xxx +` `OFF / 5..120 min` tự hạ `dim=15` và chuyển sang **`21:standby`** + `pages 8..10` RTC editor), **Calibration** (`pages 4..6` + keypad `page 7`), **Service** (`pages 13..15` đồng bộ nút 3D), **Information** (`page 11`), và **Disinfection** (`page 18`).
- **Màn hình ngủ toàn màn hình (`21:standby`, `15/250` components):** Giao diện tối kèm nút `WAKE UP` mờ ở giữa; chạm bất kỳ vị trí nào để khôi phục độ sáng cũ, gửi `:W6004000283` và trở về `0:home` (tự đánh thức khi nhận `W31 = 0003`).
- **Data Logs & Session Error Log (`12:history` + `20:err_log`, `66/250` components):** Tab bộ lọc 3D đồng bộ (`All` / `Completed` / `Stopped` / `Error Log`), nút `Clear logs` thống nhất. `20:err_log` lưu danh sách **5 sự kiện lỗi/cảnh báo mới nhất trong phiên** kèm mốc thời gian `DD/MM HH:MM:SS`, chống trùng lặp khi `W32` lặp lại, giữ đến khi tắt nguồn hoặc `Clear logs`, giải mã Bitmask 16-bit `W32` với màu Đỏ (Error) / Vàng (Warning).
- **Âm thanh Nextion Box Speaker (`assets/audio/`):** 3 hiệu ứng mono 16-bit PCM WAV 22050 Hz sinh từ `generate-audio.cjs` (`0.wav` touch click, `1.wav` ready chime, `2.wav` alarm), mặc định `volume=100`.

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

## Tài liệu giao thức

- Đặc tả giao thức toàn hệ thống (5 project): [`../SYSTEM_PROTOCOL.md`](../SYSTEM_PROTOCOL.md)
- Đặc tả LPC ↔ Nextion ↔ ESP32: [`../May_ra_dong-LPC1758/docs/PROTOCOL.md`](../May_ra_dong-LPC1758/docs/PROTOCOL.md)
