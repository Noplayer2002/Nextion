# Máy Rã Đông — `Radio-Meter-style` (`ver4.1.2.1` · 22 Pages · Dual-Zone + Standby Sleep + Service Mode + Boot POST + Error Log)

Dự án `Radio-Meter-style` (`NX8048P050_011`, `800×480`) sử dụng giao diện y tế Radiometer, giao thức `Test1 ASCII + LRC` (`115200 8N1`, `recmod=1`, `:W{FC:02X}{LEN:02X}{PAYLOAD}{LRC:02X}\r\n`), làm việc trực tiếp với **firmware LPC1758 module hóa** tại [`../../May_ra_dong-LPC1758`](../../May_ra_dong-LPC1758/README.md). Toàn bộ thư viện dựng `.HMI` (`hmi/lib/`), font (`hmi/fonts/`) và audio (`hmi/assets/audio/`) đều tự chứa trong thư mục này.

---

## Điểm nổi bật (`ver4.1.2.1`)

- **22 trang (`0.pa` – `21.pa`, `home` `125/250` components, `120` ảnh gồm `22` screens + `98` sprites):** Biến toàn cục `vscope=1` được phân bổ về các trang sở hữu qua `globalOwner()`. Bổ sung **Menu 2×3** (`11:info`, `18:disinfect`), **Basic Setting** (`3:datetime` + `19:basic_av` thanh trượt 3D Brightness/Volume không chữ `%` + `AUTO-SLEEP STANDBY (T1)`), **Session Error Log** (`20:err_log`, `66/250`), và **Standby Sleep Screen** (`21:standby`, `15/250`).
- **`home` bố cục 3 cột đối xứng + Pause ngang + Đếm xuôi:**
  - Zone A / Zone B độc lập hoàn toàn (`W67`, Nextion chủ động gửi mốc thời gian thực `W17` `15B` `[A|B]<14B>` set điểm 0 trên LPC và `W18` `16B` `[A|B]<14B>[D|S]` gửi ngay cho từng Zone kể cả khi Zone còn lại đang chạy hoặc bấm `STOP ALL`); khi `Pause` hiển thị cặp nút `Done` và `Continue` (`112×112`) nằm ngang trái–phải.
  - Cột giữa sắp xếp `Set (°C)` → `« Save »` (nháy tick xanh / X đỏ `2s` theo Readback LPC) → `Temp (°C)` → `STOP ALL` / `WAKE UP` (`W60=0000`/`0002`).
  - Timer đếm xuôi từ `00:00` (`TIME` / `TARGET MM:SS` / `ELAPSED`), không cho giảm Target `<= elapsed` khi đang chạy.
- **3 mục Barcode phối hợp ESP32 Barcode FSM (`W68`) & Nút thẻ nhân viên Operator (`W16`):** Chạm `barA`, `barB` (overlay toggle không tự ẩn) hoặc `btnOp` gửi `:W68` (`1`/`2`/`3`/`0`); rời `home` gửi `:W68` `'0'`. Nhận chính xác từng slot `FC 01..08` (Zone A), `FC 09..10` (Zone B) và `W16` (Operator, tự tắt highlight `btnOp`).
- **Đồng bộ giao diện 3D, Error/Warning & RTC:**
  - Header FSM chữ in hoa (`READY`, `INITIALIZING`, `RUNNING`, `ERROR`, `STANDBY`, `WARM UP`, `WARNING`); `20:err_log` giải mã **Bitmask 16-bit `W32`** theo danh sách 5 sự kiện mới nhất trong phiên (mốc `DD/MM HH:MM:SS`, chống trùng lặp khi `W32` lặp lại, giữ đến khi tắt nguồn hoặc `Clear logs`).
  - Các nút tab Data Logs (`12:history`, `20:err_log`), toggle & preset Service Mode (`13:svc_out`, `14:svc_sens`, `15:svc_bus`) và thanh trượt `19:basic_av` đều dùng sprite 3D đồng bộ giữa `.HMI` và HTML Studio.
  - Biểu tượng Wi-Fi tròn đầy 3 cung `100°`, trình chỉnh ngày/giờ RTC có wrap-around (`12 ↔ 1`, `23 ↔ 0`, `59 ↔ 0`, năm nhuận).
- **Âm thanh Box Speaker (`generate-audio.cjs`):** 3 file WAV 22050 Hz mono 16-bit (`0.wav` bấm nút, `1.wav` hoàn tất/sẵn sàng, `2.wav` cảnh báo), mức âm lượng mặc định **`volume=100`**.
- **Thanh header 4 icon đồng bộ:** Bình mực nước (`W1E`, chỉ hiển thị màu xanh dương), `USB 1` (Flash) & `USB 2` (Scanner) (`W30`), `Wi-Fi / Cloud` (`W20`), và nút **`Data logs`** (có dấu **`!`** khi gặp lỗi/cảnh báo) mở `12:history`.

---

## Cấu trúc 22 trang (`0.pa` – `21.pa`)

| Page | Tên trang | Vai trò & Mã giao thức chính |
| :-: | :--- | :--- |
| `0` | **`home`** | Màn hình chính 3 cột Zone A / `Set`+`« Save »`+`Temp`+`STOP ALL`/`WAKE UP` / Zone B, `W1E` xanh dương, Pause `Done`/`Continue` ngang, đếm xuôi từ `00:00`, toggle barcode 2 Zone & nút thẻ nhân viên Operator (`FC 01..10`, `W16`), `125/250` components |
| `1` | **`menu`** | System Menu 2×3 (**Network**, **Basic Setting**, **Calibration**, **Service**, **Information**, **Disinfection**) |
| `2` | **`network`** | Wi-Fi IP/Mask (`W1A`, `W1B`), TCP Server (`W1C`, `W1D`), Cloud/TCP status (`W20`) |
| `3` | **`datetime`** | Tab Date & Time trong Basic Setting: đồng hồ RTC `HH:MM:SS` / `YYYY-MM-DD`, chạm để chỉnh |
| `4` | **`cal_oper`** | Tab `Operating` (`W40..W44`, cho phép chỉnh 2 chiều tới LPC) |
| `5` | **`cal_sens`** | Tab `Sensors 1-4` (`W45..W4C`, chỉ đọc từ ESP32/LPC) |
| `6` | **`cal_pid`** | Tab `PID` (`W4D..W4F`, chỉ đọc từ ESP32/LPC) |
| `7` | **`cal_edit`** | Bàn phím số chỉnh `W40..W44` kèm chờ Readback Echo `3 giây` |
| `8–10` | **`rtc_time` / `rtc_date` / `rtc_key`** | Chỉnh giờ/ngày RTC an toàn (kiểm tra năm nhuận, chỉ ghi `rtc0..5` khi bấm `Save RTC`) |
| `11` | **`info`** | System Information (hiển thị nhiệt độ bo mạch `W11`, phiên bản thiết bị), truy cập từ Menu 2×3 |
| `12` | **`history`** | Data Logs (tab 3D `All`/`Completed`/`Stopped`, lưu tối đa 5 phiên gần nhất trên HMI), mở từ header `Data logs` |
| `13` | **`svc_out`** | Service Tab 1 — Outputs & Heater PWM (`W50`, `W5D` ↔ `W60..W62`: 5 bơm, Heater PWM/Dual `T`/`Ton`, Fan, Drain, LEDs, `STOP ALL`) |
| `14` | **`svc_sens`** | Service Tab 2 — Sensors & Analog (`W51..W58`: 4× PT1000, SPI0/DRDY, DS18B20, 3 phao nước, ADC0 `P1.30`) |
| `15` | **`svc_bus`** | Service Tab 3 — Bus, IRQ & UART (`W59..W5C` ↔ `W64..W66`: EEPROM 24C256, `P2.5 EINT3`, UART1/UART2 stats + Ping ESP32) |
| `16` | **`welcome`** | Trang splash khởi động tối giản mặc định trong `Program.s` (`volume=100`), tự chuyển sang `startup` |
| `17` | **`startup`** | Màn hình Boot POST 14 bước (`W5E` `step,pct,pass14,fail14`, có cuộn xem chi tiết từng mục) |
| `18` | **`disinfect`** | Giao diện chế độ khử khuẩn (`Disinfection Mode`, gắn với tham số `W41` `sp_t_hot`) |
| `19` | **`basic_av`** | Tab Display & Audio trong Basic Setting: thanh trượt 3D chỉnh độ sáng (`dim`), âm lượng (`volume`), nút `Mute`, và **`AUTO-SLEEP STANDBY (T1)`** (`- xxx +`, `OFF / 5..120 min`) |
| `20` | **`err_log`** | Nhật ký Error & Warning phiên làm việc (`66/250` components): danh sách 5 sự kiện mới nhất kèm `DD/MM HH:MM:SS`, mã `W32`, giải mã Bitmask 16-bit (`Opt..T1`) & màu Đỏ/Vàng, giữ đến khi tắt nguồn hoặc `Clear logs` |
| `21` | **`standby`** | Màn hình ngủ tối toàn màn hình (`15/250` components, `dim=15`, nút `WAKE UP` mờ ở giữa; chạm bất kỳ đâu để wake về `0:home` và gửi `:W6004000283`) |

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

## Tài liệu giao thức

- Firmware điều khiển LPC1758 hợp nhất: [`../../May_ra_dong-LPC1758/README.md`](../../May_ra_dong-LPC1758/README.md)
- Đặc tả giao thức toàn hệ thống (5 project): [`../../SYSTEM_PROTOCOL.md`](../../SYSTEM_PROTOCOL.md)
