# Máy Rã Đông — `Radio-Meter-style` (17 Pages · Test1 Full Protocol + Service Mode)

Dự án `Radio-Meter-style` (`NX8048P050_011`, `800×480`) kết hợp gam màu xanh y tế Radiometer, bộ protocol `Test1` (`115200 8N1`, `recmod=1`, `:W{FC:02X}{LEN:02X}{PAYLOAD}{LRC:02X}\r\n`), và bộ 3 trang **Service Mode** ghép nối trực tiếp với firmware LPC độc lập tại [`../lpc-service-firmware`](../lpc-service-firmware/README.md). Toàn bộ thư viện dựng `.HMI` (`hmi/lib/`) và font (`hmi/fonts/`) đã được đóng gói tự chứa để nhánh `main` hoạt động độc lập.

## Điểm nổi bật
- Trên `home` giữ nút tròn **`i`** để mở nhanh `info` (`page 12`), khôi phục nút **`Data logs`** trên thanh header để mở nhanh `history` (`page 13`), và nút **`Barcode`** ở thanh dưới để mở nhanh `barcode` (`page 7`).
- `System Menu` dùng lưới **2×2** với 4 chức năng: **Network**, **Date & Time**, **Calibration**, **Service** (`page 14..16` — đã thay `Barcodes` bằng `Service`).
- Thanh header đồng bộ 4 icon sprite: **Bình chia vạch mức nước (`wl` `W1E` + màu nhiệt độ `W12`)**, **USB 1 (`usba` `W30`)**, **USB 2 (`usbb` `W30`)**, và **Wi-Fi (`wifi` `W20`)** — mỗi dữ liệu nhận được được giữ cố định và chỉ cập nhật khi có khung mới của đúng function đó.

## Cấu trúc 17 trang (`0.pa` – `16.pa`)
0. **`home`:** 2 mẻ (`Zone A` trên `W14` + đếm túi, `Zone B` dưới `W15` + đếm túi); cột giữa tách rõ **Bath Temp (`W12` chỉ đọc)** + **Setpoint (`W40` chỉnh `-`/`+`/`Save` có kiểm tra đã sửa)** + nút **`Start / Stop / Done`** (mở khóa `Start` khi `W31=0000`, bấm `Start` phát `:W170E{YYYYMMDDHHMMSS}{LRC}\r\n`; kết thúc chu trình qua hết timer / bấm `Stop` / `W31` thoát `0002` về `0000`/`0004` chuyển nút thành `Done`, bấm `Done` phát `:W180E{YYYYMMDDHHMMSS}{LRC}\r\n` và quay lại `Start`); nút **`i`** (`page 12`), **`Menu`** (`page 1`), **`Barcode`** (`page 7`), header **`Data logs`** (`page 13`).
1. **`menu`:** System Menu 2×2 (**Network**, **Date & Time**, **Calibration**, **Service**).
2. **`network`:** Wi-Fi (`W1A`, `W1B`), TCP Server (`W1C`, `W1D`), Cloud (`W20`, giữ trạng thái sau khi nhận đến khi có bản tin mới).
3. **`datetime`:** Đồng hồ `HH : MM : SS` / `YYYY - MM - DD`, chạm để mở `rtc_time` / `rtc_date`.
4. **`cal_oper`:** Tab `Operating` (`W40`..`W44`, trong đó `W43=Max`, `W44=Min`).
5. **`cal_sens`:** Tab `Sensors 1-4` (`W45`..`W4C`).
6. **`cal_pid`:** Tab `PID` (`W4D` Kp, `W4E` Ti, `W4F` Td).
7. **`barcode`:** 16 ô mã túi (`FC01`..`FC10`), cắt dấu cách cuối / xóa bằng 32 dấu cách; nút quay lại về `home`.
8. **`cal_edit`:** Bàn phím số sửa `W40`..`W44` kèm readback 3 giây.
9–11. **`rtc_time`, `rtc_date`, `rtc_key`:** Chỉnh RTC an toàn (kiểm tra năm nhuận, chỉ ghi `rtc0`–`rtc5` khi bấm `Save RTC`).
12. **`info`:** System Information (`Device Overview`, `Software Versions`, nhiệt độ bo mạch `W11`), mở qua nút **`i`** trên `home`.
13. **`history` (`Data Logs`):** Lịch sử vận hành (tự động ghi 5 phiên gần nhất trên HMI khi `W31` chuyển từ `Running` → `Ready`/`End`/`Error`, có nút `Clear logs`), mở qua nút **`Data logs`** trên header.
14. **`svc_out` (Service Tab 1 — Outputs & PWM):** Điều khiển 5 bơm (`P2.1–2.4, P2.6` từng kênh + All ON/OFF), Heater PWM `P2.0` (`OFF, 25%, 50%, 75%, 100%, Dual` kèm chỉnh chu kỳ `T` và `Ton` ms qua `W62` 14-byte / `W5D`), Fan `P1.29`, Drain `P1.10`, Run/Fault LED `P0.18/P0.17`, và **`STOP ALL`** (`W60..W62` / `W50`, `W5D`).
15. **`svc_sens` (Service Tab 2 — Sensors & Analog):** Đọc 4 kênh PT1000 (`MAX31865 + TMUX1108`), trạng thái `SPI0 / DRDY P1.18`, `DS18B20` (`P0.22`), 3 phao mức nước (`P2.7–2.9`), và đọc giá trị số `ADC0` trên `P1.30` (`AD0.4`, `0..4095` / `mV` / `V`) (`W51..W58`).
16. **`svc_bus` (Service Tab 3 — Bus, IRQ & UART):** Kiểm tra `EEPROM 24C256` (`I2C1 P0.0/P0.1`), `P2.5 EINT3 Guard` (`Arm/Disarm/Pull/Clear`), và bộ đếm `UART1` (HMI) / `UART2` (ESP32) + `Ping ESP32` / `Reset Stats` (`W59..W5C` / `W64..W66`).

## Firmware LPC Service Mode đi kèm
Dự án PlatformIO độc lập tại [`../lpc-service-firmware`](../lpc-service-firmware/platformio.ini) phục vụ riêng cho chế độ Service trên màn hình qua `UART1` (`115200 8N1`).

## Kiểm tra & Build
```powershell
powershell -ExecutionPolicy Bypass -File .\hmi\tools\render-screens.ps1
node .\hmi\tools\build-hmi.cjs
node .\hmi\tools\lint-hmi.cjs .\hmi\build\may_ra_dong_v2.HMI
node .\hmi\tools\verify-hmi.cjs .\hmi\build\may_ra_dong_v2.HMI
```
