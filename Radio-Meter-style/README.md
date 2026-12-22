# Máy Rã Đông — `Radio-Meter-style` (`ver4.1.2.1` · 18 Pages · Dual-Zone + Service Mode + Boot POST)

Dự án `Radio-Meter-style` (`NX8048P050_011`, `800×480`) sử dụng giao diện y tế Radiometer, giao thức `Test1 ASCII + LRC` (`115200 8N1`, `recmod=1`, `:W{FC:02X}{LEN:02X}{PAYLOAD}{LRC:02X}\r\n`), làm việc trực tiếp với **firmware LPC1758 hợp nhất** tại [`../../May_ra_dong-LPC1758`](../../May_ra_dong-LPC1758/README.md). Toàn bộ thư viện dựng `.HMI` (`hmi/lib/`), font (`hmi/fonts/`) và audio (`hmi/assets/audio/`) đều tự chứa trong thư mục này.

---

## Điểm nổi bật (`ver4.1.2.1`)

- **18 trang (`0.pa` – `17.pa`, `home` `247/250` components, `52` sprites):** Đã có cặp trang khởi động **`16:welcome`** và **`17:startup`** (Boot POST 14 bước rút gọn, có thanh cuộn).
- **`home` bố cục 3 cột đối xứng + Pause ngang + Đếm xuôi:**
  - Zone A / Zone B độc lập (`W67`, `W17`/`W18`); khi `Pause` hiển thị cặp nút `Done` và `Continue` (`112×112`) nằm ngang trái–phải.
  - Cột giữa sắp xếp `PV (C)` → `« Save »` (nháy tick xanh / X đỏ `2s` theo Readback LPC) → `SP (C)`.
  - Timer đếm xuôi từ `00:00` (`TIME` / `TARGET MM:SS` / `ELAPSED`), không cho giảm Target `<= elapsed` khi đang chạy.
- **3 mục Barcode (*dumb barcode*) & Nút thẻ nhân viên Operator:** Overlay 8 túi Zone A / Zone B bật/tắt bằng chạm (không tự ẩn). Footer có nút **thẻ nhân viên Operator ID** (`btnOp`); khi chọn mục nào, khung barcode 32 byte kế tiếp (`FC 01..10` hoặc `16`) ghi vào mục đó (`W16` ghi thẳng vào Operator khi không chọn).
- **Đồng bộ giao diện & RTC:** Header FSM chữ in hoa (`READY`, `INITIALIZING`, `RUNNING`, `ERROR`, `WARM UP`), biểu tượng Wi-Fi tròn đầy 3 cung `100°` (cả header và ô `Network` trong Menu), xóa mọi gợi ý mã `Wxx` khỏi màn hình vận hành, trình chỉnh ngày/giờ RTC có wrap-around (`12 ↔ 1`, `23 ↔ 0`, `59 ↔ 0`, năm nhuận).
- **Âm thanh Box Speaker (`generate-audio.cjs`):** 3 file WAV 22050 Hz mono 16-bit (`0.wav` bấm nút, `1.wav` hoàn tất/sẵn sàng, `2.wav` cảnh báo), mức âm lượng mặc định `volume=75`.
- **Thanh header 4 icon đồng bộ:** Bình mực nước (`W1E` + màu nhiệt độ `W12`), `USB 1` (Flash) & `USB 2` (Scanner) (`W30`), `Wi-Fi / Cloud` (`W20`), và nút **`Data logs`** mở `12:history`.

---

## Cấu trúc 18 trang (`0.pa` – `17.pa`)

| Page | Tên trang | Vai trò & Mã giao thức chính |
| :-: | :--- | :--- |
| `0` | **`home`** | Màn hình chính 3 cột Zone A / PV+`« Save »`+SP / Zone B, Pause `Done`/`Continue` ngang, đếm xuôi từ `00:00`, toggle barcode 2 Zone & nút thẻ nhân viên Operator (`FC 01..10`, `W16`) |
| `1` | **`menu`** | System Menu 2×2 (**Network**, **Date & Time**, **Calibration**, **Service**) |
| `2` | **`network`** | Wi-Fi IP/Mask (`W1A`, `W1B`), TCP Server (`W1C`, `W1D`), Cloud/TCP status (`W20`) |
| `3` | **`datetime`** | Đồng hồ RTC `HH:MM:SS` / `YYYY-MM-DD`, chạm để chỉnh |
| `4` | **`cal_oper`** | Tab `Operating` (`W40..W44`, cho phép chỉnh 2 chiều tới LPC) |
| `5` | **`cal_sens`** | Tab `Sensors 1-4` (`W45..W4C`, chỉ đọc từ ESP32/LPC) |
| `6` | **`cal_pid`** | Tab `PID` (`W4D..W4F`, chỉ đọc từ ESP32/LPC) |
| `7` | **`cal_edit`** | Bàn phím số chỉnh `W40..W44` kèm chờ Readback Echo `3 giây` |
| `8–10` | **`rtc_time` / `rtc_date` / `rtc_key`** | Chỉnh giờ/ngày RTC an toàn (kiểm tra năm nhuận, chỉ ghi `rtc0..5` khi bấm `Save RTC`) |
| `11` | **`info`** | System Information (hiển thị nhiệt độ bo mạch `W11`; lưu ý nút `i` trên `home` đã được gỡ từ bố cục `ver4.x`) |
| `12` | **`history`** | Data Logs (tự lưu tối đa 5 phiên gần nhất trên HMI khi `W31` chuyển từ `Running`), mở từ header `Data logs` |
| `13` | **`svc_out`** | Service Tab 1 — Outputs & Heater PWM (`W50`, `W5D` ↔ `W60..W62`: 5 bơm, Heater PWM/Dual `T`/`Ton`, Fan, Drain, LEDs, `STOP ALL`) |
| `14` | **`svc_sens`** | Service Tab 2 — Sensors & Analog (`W51..W58`: 4× PT1000, SPI0/DRDY, DS18B20, 3 phao nước, ADC0 `P1.30`) |
| `15` | **`svc_bus`** | Service Tab 3 — Bus, IRQ & UART (`W59..W5C` ↔ `W64..W66`: EEPROM 24C256, `P2.5 EINT3`, UART1/UART2 stats + Ping ESP32) |
| `16` | **`welcome`** | Trang splash khởi động mặc định trong `Program.s`, tự chuyển sang `startup` |
| `17` | **`startup`** | Màn hình Boot POST 14 bước (`W5E` `step,pct,pass14,fail14`, có cuộn xem chi tiết từng mục) |

---

## Kiểm tra, Build & Xem trước

```powershell
# Chạy HTML Studio xem trước trên trình duyệt (http://127.0.0.1:4175/)
node .\html\serve.cjs

# Sinh âm thanh, render asset, build file .HMI, lint & chạy test VM
node .\hmi\tools\generate-audio.cjs
powershell -ExecutionPolicy Bypass -File .\hmi\tools\render-screens.ps1
node .\hmi\tools\build-hmi.cjs
node .\hmi\tools\lint-hmi.cjs .\hmi\build\may_ra_dong_v2.HMI
node .\hmi\tools\verify-hmi.cjs .\hmi\build\may_ra_dong_v2.HMI
```

## Tài liệu giao thức & Kế hoạch Release

- Firmware điều khiển LPC1758 hợp nhất: [`../../May_ra_dong-LPC1758/README.md`](../../May_ra_dong-LPC1758/README.md)
- Đặc tả giao thức toàn hệ thống (5 project): [`../../SYSTEM_PROTOCOL.md`](../../SYSTEM_PROTOCOL.md)
- Kế hoạch tính năng, fix xung đột & Release `v1.0.0-GA`: [`../../RELEASE_PLAN.md`](../../RELEASE_PLAN.md)
