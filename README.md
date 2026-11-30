# Nextion — Máy Rã Đông Huyết Tương (Branch `modern-style`)

Nhánh **`modern-style`** lưu trữ phiên bản giao diện đầu tiên (**`Modern-style/`**, trước đây là `may-ra-dong-ui`) cho màn hình cảm ứng **Nextion Intelligent `NX8048P050_011` (`800×480`)**, cùng **firmware LPC Service Mode** (`lpc-service-firmware/`) và file `.HMI` mẫu gốc.

> **Lưu ý về các nhánh (Branches):**
> - **`main` (mặc định):** Chứa giao diện **`Radio-Meter-style/`** (Radiometer v2.1, 17 trang + Service Mode + Dual Heater PWM `T`/`Ton`).
> - **`modern-style` (nhánh hiện tại):** Chứa giao diện **`Modern-style/`** (bản giao diện Modern đầu tiên cùng tài liệu phân tích protocol, QA và bộ công cụ dựng `.HMI`).

---

## Cấu trúc thư mục trên nhánh `modern-style`

| Thành phần | Mô tả | Mở nhanh |
| --- | --- | --- |
| **`Modern-style/`** | Giao diện **Modern Style** (`nextion-html`, `hmi-export`, `analysis`, `qa`, font `.zi` và các bản `.HMI` build) | [Modern-style/README.md](Modern-style/README.md) · [HTML UI](Modern-style/nextion-html/index.html) · [Protocol UART](Modern-style/analysis/ascii-protocol.md) |
| **`lpc-service-firmware/`** | Project **PlatformIO** độc lập cho `LPC1758/LPC1768` phục vụ Service Mode qua `UART1` (`115200 8N1`) | [lpc-service-firmware/README.md](lpc-service-firmware/README.md) · [platformio.ini](lpc-service-firmware/platformio.ini) |
| **`may_ra_dong.HMI`** | File `.HMI` gốc bắt buộc làm đầu vào template cho bộ builder | [may_ra_dong.HMI](may_ra_dong.HMI) |
| **`Test.zi`** | File font Nextion `.zi` gốc | [Test.zi](Test.zi) |

---

## Mở nhanh trong `Modern-style/`

| Cần làm gì | Đường dẫn |
| --- | --- |
| Xem hướng dẫn chi tiết & tình trạng bản Modern | [Modern-style/README.md](Modern-style/README.md) |
| Xem giao diện HTML mô phỏng | [Modern-style/nextion-html/index.html](Modern-style/nextion-html/index.html) |
| Mở file HMI hiện tại trong Nextion Editor | [Modern-style/hmi-export/build/may_ra_dong_ui_function_audit.HMI](Modern-style/hmi-export/build/may_ra_dong_ui_function_audit.HMI) |
| Xem kết quả compile mới nhất | [Modern-style/hmi-export/build/LATEST.md](Modern-style/hmi-export/build/LATEST.md) |
| Xem đặc tả giao thức UART ASCII (`Test1`) | [Modern-style/analysis/ascii-protocol.md](Modern-style/analysis/ascii-protocol.md) |

---

## Build firmware LPC Service Mode (PlatformIO)

```powershell
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run -d .\lpc-service-firmware
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run -d .\lpc-service-firmware -t upload
```
