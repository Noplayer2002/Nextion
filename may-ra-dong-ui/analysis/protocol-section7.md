**Bổ sung rà hiển thị:** [function-map-audit.md](function-map-audit.md) sửa việc các trường dữ liệu chờ W31. HMI hiện tại là may_ra_dong_ui_function_audit.HMI; protocol FC/LRC và firmware LPC của mục 7 không đổi trong lần rà này.

# Đồng bộ mục 7 — 18/11/2026

Bản HMI hiện tại: [may_ra_dong_ui_protocol7.HMI](../hmi-export/build/may_ra_dong_ui_protocol7.HMI). Tài liệu chuẩn HMI đầy đủ: [ascii-protocol.md](ascii-protocol.md).

## Phạm vi lần cập nhật

Theo xác nhận của người dùng, phiên khác đang sửa ESP32. Phiên này chỉ sửa HMI/HTML và LPC Test1, không ghi vào project ESP32. Bảng mục 7 bên dưới có ưu tiên hơn các mô tả cũ ở mục 1–6 trong tài liệu tổng hợp.

| Nhóm | Kết quả HMI / LPC |
| --- | --- |
| W11 / W12 / W13 | Board / bể chính / bể đối chiếu; giữ tạm bỏ qua W11/W13 trên UI |
| W14 / W15 | Zone A / B từ PT1000 kênh 2 / 3; parser nhận số nguyên có dấu ×10, timeout từng zone 8 giây |
| Zone thiếu hoặc NaN | LPC bỏ qua khung zone, HMI không tạo số 0 giả; HMI không fallback sang W12 |
| W40 | Setpoint PID và Target trên Control |
| W41 | Disinfection temperature, lưu cấu hình; chưa thêm chu trình khử khuẩn |
| W43 | t_max, giới hạn bảo vệ quá nhiệt bể, giữ mặc định 42°C để bảo toàn ngưỡng cũ |
| W42 / W44 | Lưu RAM/cache; chưa thay thuật toán quạt hoặc điều kiện nhiệt tối thiểu |
| W20 | Chỉ mạng/TCP LEN=02; bỏ hoàn toàn tác dụng Start/Stop 1 byte |
| W30 | Chỉ ngoại vi USB, không tạo trạng thái máy từ mã này |
| W31 / W32 | UART2 điều khiển bằng payload đúng 4 ký tự hex; W31=0002 Start, 0000 Stop; W32=0000 reset lỗi |
| W1A–1D | IPv4 và port 1–5 chữ số 0–65535; LPC cache kiểm tra định dạng |
| Barcode | Cache LPC nhận đúng 32 byte, bảo toàn 32 ký tự và xóa bằng 32 space |
| HMI TX | Vẫn chỉ Save Operating W40–44; chưa bổ sung RUN/STOP, RTC sync, History qua UART1 |

Snapshot native tăng từ 44 lên **46 slot**, vì bổ sung W14/W15 ở cuối vòng (sau W1E). Tối đa 1 khung/20 ms, khoảng 920 ms/vòng; bỏ qua slot zone chưa hợp lệ. Các trường global và timer mọi page giữ số đo qua đổi trang. Sensor mask W33 giữ hai bit Board/Water theo mục 7, không tự mở rộng thành mask zone.

## Kiểm chứng

84 Node test (gồm C decoder, bridge và các hàm phát nhiệt/Safety_Check thực), 12 kịch bản DOM đạt. Host C bridge kiểm tra 46 slot, bỏ zone thiếu/NaN, W20 không điều khiển máy, port/barcode và LRC. Bài test Safety_Check xác nhận W43 bảo vệ bể độc lập W41; bảo vệ bo mạch trên 50°C vẫn giữ.

HMI: 22 page, CRC hợp lệ, compile Nextion Editor 0 Errors/0 Warnings; reported firmware size 6.937.412 byte. RTC giữ đúng hai Save handler, không reset khi boot. Test1 production build thành công; bài modules/test_uart đã build không upload/không chạy thiết bị. Chưa flash hoặc thử UART trên phần cứng.

## Điểm nối sang phiên ESP32

- Nhiệt độ UART2 chỉ 5 FC 11–15, số nguyên ×10; bỏ 16 và số thập phân.
- HL7 lấy W14/W15, chỉ fallback W12 khi phần cứng chỉ có cảm biến bể chính; không dùng W11 làm Zone A.
- Barcode mỗi ô 33 byte RAM (32 dữ liệu + NUL), bảo toàn khoảng trắng đầu/giữa, xóa được bằng 32 space.
- W30 không còn nhánh “device status”; không gửi Start/Stop W20.
- Hoàn thiện R1B/R30, DNS → IPv4 cho W1C và port theo chiều dài thật.
- Trạng thái Cloud Warming/Ready cần đồng bộ ở phiên ESP32; phiên này không thay TaskFirebase.

## Nguyên văn mục 7 được dùng làm chuẩn

# **7\. QUY HOẠCH THỐNG NHẤT FUNCTION CODE (FC) TOÀN HỆ THỐNG**

Để loại bỏ các điểm lệch nghĩa và chồng chéo giữa **ESP32-S3 Gateway**, **LPC1758/1768** và **Nextion HMI**, toàn bộ hệ thống áp dụng nguyên tắc chuẩn hóa: **1 mã FC \= 1 ý nghĩa duy nhất \= 1 định dạng Payload cố định** xuyên suốt trên cả UART1 và UART2.

## **7.1. Bảng quy hoạch Function Code (FC) chuẩn hóa**

| FC (Hex) | Tên chuẩn hóa | Định dạng Payload | Chiều truyền | Vai trò thống nhất toàn hệ thống |
| :---- | :---- | :---- | :---- | :---- |
| `01–08` | Barcode Zone A | 32 byte ASCII (đệm dấu cách phải) | ESP32 ↔ LPC → HMI | Mã vạch túi máu 1–8 thuộc Zone A |
| `09–10` | Barcode Zone B | 32 byte ASCII (đệm dấu cách phải) | ESP32 ↔ LPC → HMI | Mã vạch túi máu 9–16 thuộc Zone B |
| `11` | Temp Board | Số nguyên có dấu × 10 | LPC → ESP32, HMI | Nhiệt độ bo mạch DS18B20 |
| `12` | Temp Water Main | Số nguyên có dấu × 10 | LPC → ESP32, HMI | Nhiệt độ bể nước chính (PT1000 kênh 0\) |
| `13` | Temp Water Ref | Số nguyên có dấu × 10 | LPC → ESP32, HMI | Nhiệt độ bể đối chiếu (PT1000 kênh 1\) |
| `14` | Temp Zone A | Số nguyên có dấu × 10 | LPC → ESP32, HMI | Nhiệt độ vùng A (hiển thị Zone A trên UI & trường ZONE\_A trong HL7) |
| `15` | Temp Zone B | Số nguyên có dấu × 10 | LPC → ESP32, HMI | Nhiệt độ vùng B (hiển thị Zone B trên UI & trường ZONE\_B trong HL7) |
| `17` | Batch Timestamp | 14 byte ASCII (YYYYMMDDHHMMSS) | LPC → ESP32 | Mốc thời gian bắt đầu (lần 1\) và kết thúc mẻ (lần 2\) |
| `1A` | Local IPv4 | 7–15 byte ASCII | ESP32 → LPC → HMI | Địa chỉ IPv4 Wi-Fi của thiết bị |
| `1B` | Subnet Mask | 7–15 byte ASCII | ESP32 → LPC → HMI | Subnet Mask mạng cục bộ |
| `1C` | Server IPv4 | 7–15 byte ASCII | ESP32 → LPC → HMI | Địa chỉ IPv4 máy chủ TCP LIS/HIS |
| `1D` | Server Port | 1–5 byte chữ số thập phân | ESP32 → LPC → HMI | Cổng TCP Server (0–65535) |
| `1E` | Water Level | 2 byte ("00"–"03") | LPC → HMI, ESP32 | Mức nước bể rã đông (00 cạn, 01 1/3, 02 2/3, 03 đầy) |
| `20` | Net & TCP Status | 2 byte: \[TCP\]\[NET\] | ESP32 → LPC → HMI | Trạng thái kết nối TCP (0/1) và mức mạng Wi-Fi/Cloud (0–3) |
| `30` | USB Status | 2 byte: \[USB1\]\[USB2\] | ESP32 → LPC → HMI | Loại thiết bị cắm tại cổng Native USB và CH376S (0 trống, 1 Flash, 2 Barcode) |
| `31` | FSM State | 4 byte Hex (0000–0005) | LPC ↔ ESP32, LPC → HMI | Trạng thái máy (FSM), điều khiển mẻ từ xa và xung Heartbeat |
| `32` | Error Code | 4 byte Hex (0000, E001–E005) | LPC ↔ ESP32, LPC → HMI | Mã lỗi phần cứng LPC (0000 xóa lỗi) |
| `33` | Sensor Mask | 1 byte ('0'–'3') | LPC → HMI, ESP32 | Mặt nạ bit hợp lệ của cảm biến (Bit 0: bo mạch, Bit 1: bể nước) |
| `40` | `sp_t_operator` | 4 byte số × 10 (dddd / \-ddd) | ESP32/HMI ↔ LPC | Nhiệt độ mục tiêu rã đông (Target / Operating Temperature) |
| `41` | `sp_t_hot` | 4 byte số × 10 (dddd / \-ddd) | ESP32/HMI ↔ LPC | Nhiệt độ chế độ khử khuẩn |
| `42` | `sp_fan` | 4 byte số × 10 (dddd / \-ddd) | ESP32/HMI ↔ LPC | Tham số cài đặt quạt |
| `43` | `t_max` | 4 byte số × 10 (dddd / \-ddd) | ESP32/HMI ↔ LPC | Ngưỡng nhiệt độ tối đa |
| `44` | `t_min` | 4 byte số × 10 (dddd / \-ddd) | ESP32/HMI ↔ LPC | Ngưỡng nhiệt độ tối thiểu |
| `45–4C` | Sensor Calib 1–4 | 4 byte số × 10 (dddd / \-ddd) | ESP32 → LPC → HMI | Giá trị hiệu chuẩn t\_offset\_1..4 và r\_cal\_1..4 cho 4 cảm biến |
| `4D–4F` | PID Kp, Ti, Td | 4 byte số × 10 (dddd / \-ddd) | ESP32 → LPC → HMI | Ba hệ số điều khiển pid\_kp, pid\_ti, pid\_td |

## **7.2. Chi tiết các quy tắc đồng bộ Function Code giữa 3 thành phần**

1. **Nhóm Nhiệt độ cảm biến (FC 11 đến FC 15, loại bỏ FC 16):**  
   1. **Định dạng Payload:** Thống nhất truyền duy nhất dạng **số nguyên có dấu nhân 10** (ví dụ `371` \= 37,1°C; `-15` \= \-1,5°C), không truyền dấu chấm thập phân trên cả UART1 và UART2.  
   2. **Phân tách kênh đo cho HMI và HL7:**  
      1. `FC 11`: Cố định là **nhiệt độ bo mạch DS18B20** (ESP32 ngừng gán `FC 11` vào `ZONE_A` trong bản tin HL7).  
      2. `FC 12` và `FC 13`: Cố định là **nhiệt độ bể nước chính** (PT1000 kênh 0\) và **nhiệt độ bể đối chiếu** (PT1000 kênh 1).  
      3. `FC 14` và `FC 15`: Quy hoạch làm **nhiệt độ Zone A** (PT1000 kênh 2\) và **nhiệt độ Zone B** (PT1000 kênh 3\) để đồng bộ giữa hiển thị Zone A/B trên HMI và trường `ZONE_A`, `ZONE_B` trong bản tin HL7 của ESP32 (trường hợp phần cứng chỉ lắp 1 cảm biến bể nước tại `FC 12` thì ESP32 dùng chung giá trị `FC 12` cho cả hai zone trong HL7).  
      4. `FC 16`: Loại bỏ khỏi bảng nhận của ESP32 để khớp với 5 kênh vật lý (`11`–`15`) trên LPC.  
2. **Nhóm Nhiệt độ mục tiêu và Ngưỡng an toàn (FC 40 và FC 41):**  
   1. `FC 40` (`sp_t_operator`): Thống nhất là **Nhiệt độ mục tiêu rã đông (Target / Operating Temperature)** (mặc định 37,0°C, gửi `"0370"`). LPC dùng `FC 40` làm setpoint cho bộ điều khiển PID và trang Control trên HMI cũng hiển thị `FC 40` tại mục **Target temperature**.  
   2. `FC 41` (`sp_t_hot`): Thống nhất là **Nhiệt độ chế độ khử khuẩn.**  
3. **Giải phóng các Function bị định nghĩa chồng chéo (FC 20 và FC 30):**  
   1. `FC 20` (**Trạng thái TCP & Mạng**): Cố định độ dài `LEN = 02` (`[TCP][NET]`) truyền từ ESP32 → LPC → HMI. Loại bỏ nhánh lệnh điều khiển mẻ 1 byte (`'S'`/`'1'`/`'X'`/`'0'`) trên `FC 20` của UART2; mọi lệnh điều khiển trạng thái máy từ xa quy về duy nhất `FC 31` (`0002` \= Chạy, `0000` \= Dừng).  
   2. `FC 30` (**Trạng thái ngoại vi USB**): Cố định độ dài `LEN = 02` (`[USB1][USB2]`) truyền từ ESP32 → LPC → HMI. Loại bỏ định nghĩa `"Trạng thái thiết bị LPC"` ở chiều LPC → ESP32 trên `FC 30` (do trạng thái máy và lỗi của LPC đã truyền qua `FC 31` và `FC 32`).  
4. **Định dạng Địa chỉ mạng và Cổng TCP (FC 1A đến FC 1D):**  
   1. `FC 1A`, `1B`, `1C`: Cố định định dạng là **chuỗi IPv4 4 octet** ngăn cách bằng dấu chấm, độ dài linh hoạt `7–15 byte` (`LEN` từ `07` đến `0F` hex). Nếu cấu hình Server dùng tên miền (Hostname), ESP32 tự phân giải DNS hoặc chỉ truyền chuỗi IPv4 xuống LPC để tương thích với bộ kiểm tra IPv4 của LPC và giới hạn 32 byte trên HMI.  
   2. `FC 1D` (**TCP Server Port**): Thống nhất độ dài linh hoạt **1–5 chữ số thập phân** (`0`–`65535`). ESP32 phát theo độ dài thực tế hoặc tối đa 5 chữ số cho các cổng từ `10000` trở lên.  
5. **Độ dài Mã vạch Barcode (FC 01 đến FC 10):**  
   1. **Trên đường truyền UART:** Cố định `LEN = 20` hex (**32 byte ASCII**), đệm khoảng trắng bên phải nếu mã ngắn hơn 32 ký tự.  
   2. **Trong bộ nhớ đệm ESP32:** Mở rộng mảng lưu trữ mỗi ô barcode từ 32 lên **33 byte** (`32` ký tự ASCII \+ `1` byte kết thúc chuỗi `\0`) để bảo toàn trọn vẹn mã dài 32 ký tự khi đóng gói bản tin HL7, đồng nhất với LPC và HMI.  
6. **Tập lệnh Đọc (:R) trên UART2 (LPC ↔ ESP32):**  
   1. **Trên UART1 (HMI):** Không sử dụng khung lệnh đọc `:R`.  
   2. **Chiều LPC hỏi ESP32:** Gồm `:R1A` (Local IP), `:R1B` (Subnet Mask), `:R1C` (Server IP), `:R1D` (Server Port), `:R20` (TCP/Net Status) và `:R30` (USB Status).  
   3. **Chiều ESP32 hỏi LPC:** Gồm `:R11`..`:R15` (Nhiệt độ 5 kênh), `:R1E` (Mức nước), `:R31` (FSM State) và `:R32` (Error Code).


