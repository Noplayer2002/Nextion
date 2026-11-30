# Protocol HMI — máy rã đông

Cập nhật: **18/11/2026 — chuẩn mục 7**. Mục 7 của đặc tả tổng hợp có ưu tiên khi khác các mục 1–6 cũ. Xem [bản quy hoạch và bàn giao](protocol-section7.md). Tài liệu tổng hợp giao tiếp đang triển khai giữa Nextion và LPC1758 trong PlatformIO Test1, đối chiếu với HTML preview và bridge ESP32. Mọi FC trong tài liệu là **hexadecimal**, ví dụ FC10 = ô barcode thứ 16, FC11 = nhiệt độ bo mạch.

Bản HMI đối chiếu: [may_ra_dong_ui_function_audit.HMI](../hmi-export/build/may_ra_dong_ui_function_audit.HMI), NX8048P050_011, 800×480, 22 trang. Đây là **khung ASCII riêng Test1 có LRC**, không phải Modbus ASCII chuẩn: không có slave address, thanh ghi hoặc function Modbus 03/06/10. FC bên dưới là mã nghiệp vụ của dự án.

## 1. Kết nối và chiều truyền

```text
ESP32  <-- UART2 / protocol Test1 -->  LPC1758  <-- UART1 -->  Nextion
                                          trạng thái/config -->
                                          <-- sửa Operating
```

| Thuộc tính | Cấu hình |
| --- | --- |
| UART HMI tại LPC | UART1, 115200 baud, 8 data bits, no parity, 1 stop bit |
| LPC → Nextion | P0.15 / TXD1 → RX của Nextion |
| Nextion → LPC | TX của Nextion → P0.16 / RXD1 |
| Tham chiếu tín hiệu | GND chung |
| Chế độ Nextion | `recmod=1`, tự phân tích bộ đệm nhận trên mọi page |
| LPC ↔ ESP32 | UART2, 115200 8N1; P0.10 TXD2 / P0.11 RXD2 |

Nextion đặt `baud=115200` và `recmod=1` trong Program.s. Dữ liệu UART1 không dùng các lệnh gán Nextion như `home.xxx.val=...`, không có đuôi `FF FF FF` hay gói touch-event chuẩn Nextion trong contract này. Lệnh nội bộ của page vẫn dùng ngôn ngữ Nextion, nhưng đó không phải dữ liệu nhận từ LPC.

HTML chỉ mô phỏng khung TX/RX, chưa mở serial hoặc kết nối thiết bị. Native HMI phát UART thật khi Save Operating.

## 2. Cấu trúc khung W

Dùng cùng cấu trúc cho cả hai chiều UART1:

```text
:W{FC:02X}{LEN:02X}{ASCII_PAYLOAD}{LRC:02X}\r\n
```

| Thành phần | Độ dài | Ý nghĩa |
| --- | --- | --- |
| `:` | 1 byte | Bắt đầu khung, ASCII 0x3A |
| `W` | 1 byte | Loại khung write/publish, ASCII 0x57 |
| FC | 2 ký tự hex | Một byte function code |
| LEN | 2 ký tự hex | Một byte, số byte ASCII của payload |
| PAYLOAD | LEN byte | ASCII thô; không đổi từng ký tự sang cặp hex |
| LRC | 2 ký tự hex | Một byte checksum |
| CR LF | 2 byte | Kết thúc: 0x0D 0x0A |

Tổng kích thước = **LEN + 10 byte**. HMI nhận tối đa 32 byte payload (`LEN=20` hex), tương ứng khung tối đa 42 byte. Gói Operating đi từ HMI có LEN=04, tổng 14 byte. Giới hạn 128 byte của decoder UART2 LPC không mở rộng giới hạn UART1/HMI này.

Hex trong FC/LEN/LRC chấp nhận chữ hoa hoặc thường; bên phát dùng chữ hoa. Payload dùng ASCII in được 0x20–0x7E, không phải UTF-8 tiếng Việt. Không chèn khoảng trắng phân cách vào khung. Các chuỗi `\r\n` trong ví dụ là cách biểu diễn; khi truyền phải phát hai byte CR/LF thật.

### 2.1. Tính LRC

```text
sum = 0x57 + FC_byte + LEN_byte + tổng các byte ASCII của payload
LRC = (-sum) & 0xFF
Khung hợp lệ khi (sum + LRC_byte) & 0xFF == 0
```

Không cộng dấu `:`, CR/LF hoặc các ký tự hex của FC/LEN như byte ASCII. Ví dụ Ready:

```text
FC = 0x31; LEN = 0x04; payload = "0000"
sum = 0x57 + 0x31 + 0x04 + 4 × 0x30 = 332
LRC = (-332) & 0xFF = 0xB4
Khung: :W31040000B4\r\n
```

Không có transaction ID, sequence number, địa chỉ thiết bị hay ACK/NACK riêng. Một khung đúng LRC còn phải qua kiểm tra FC và cấu trúc payload trước khi cập nhật ứng dụng.

## 3. LPC → HMI: danh mục function

| FC | LEN / payload | Nguồn, ý nghĩa và hành vi HMI |
| --- | --- | --- |
| 01–10 | 32 byte ASCII, đệm space bên phải | 16 ô barcode; xem mục 7 |
| 11 | Số nguyên nhiệt độ ×10 | Nhiệt độ bo mạch DS18B20 trong LPC; UI hiện bỏ qua |
| 12 | Số nguyên có dấu ×10 | Nhiệt độ bể chính, ưu tiên hiển thị; xem mục 4 |
| 13 | Nhiệt độ bể từ cảm biến đối chiếu | UI tạm bỏ qua, không dùng kiểm tra lỗi |
| 14 | Số nguyên có dấu ×10 | Zone A / PT1000 kênh 2 |
| 15 | Số nguyên có dấu ×10 | Zone B / PT1000 kênh 3 |
| 17 | 14 ký tự timestamp trong protocol LPC/ESP32 | Chưa nhận để chỉnh RTC hoặc lưu History trên HMI |
| 1A | IPv4 ASCII, 7–15 byte | IP của thiết bị/gateway ESP32 |
| 1B | IPv4 ASCII, 7–15 byte | Subnet mask |
| 1C | IPv4 ASCII, 7–15 byte | TCP server IP |
| 1D | 1–5 chữ số thập phân, 0–65535 | TCP server port |
| 1E | 2 byte: `00`/`01`/`02`/`03` | Mức nước; xem mục 4 |
| 20 | 2 byte: TCP 0/1, rồi mức mạng 0–3 | Trạng thái TCP và Wi-Fi/Cloud; xem mục 6 |
| 30 | 2 byte, mỗi byte là `0`/`1`/`2` | Loại ngoại vi USB 1 và USB 2; xem mục 7 |
| 31 | 4 ký tự hex, `0000`–`0005` | FSM và heartbeat; xem mục 5 |
| 32 | 4 ký tự hex | Mã lỗi LPC, `0000` xóa mã đang lưu; xem mục 5 |
| 33 | 1 byte: `0`–`3` | Sensor validity mask; xem mục 4 |
| 40–4F | 4 byte: `dddd` hoặc `-ddd` | Toàn bộ 16 tham số Calib ×10; xem mục 8 |

FC17 thuộc LPC/ESP32, chưa có dispatcher HMI. FC16 bị loại bỏ; FC14/15 đã nối vào hai zone. Các FC khác chưa có binding sẽ không cập nhật dữ liệu HMI. Network/USB/Calib nhận từ ESP32 được LPC cache và phát lại, không phải HMI tự truy vấn mạng.

## 4. Nhiệt độ, mức nước, sensor mask

### 4.1. W12 — nhiệt độ bể

Giá trị hiển thị = số nguyên ASCII / 10. Ví dụ `371` hoặc `0371` = 37,1°C; `-1` = −0,1°C. Không gửi dấu chấm, dấu phẩy, đơn vị °C hoặc dấu `+` trong payload. Contract parser hiện nhận số nguyên có độ lớn tối đa 2.147.483.647; đây là giới hạn kỹ thuật, không phải dải cảm biến.

W12 không phải nhiệt độ bo mạch. W11 không ghi đè W12; W13 đang tắt chức năng đối chiếu. Zone A/B nhận W14/W15 theo PT1000 kênh 2/3, với tuổi dữ liệu riêng 8 giây. Chưa nhận/quá hạn giữ `--`. LPC bỏ qua phát zone khi cảm biến thiếu/lỗi, không phát 0 giả. HMI không tự lấy W12 làm nhiệt độ hai zone; fallback W12 chỉ thuộc HL7/ESP32 khi phần cứng chỉ có cảm biến bể chính.

### 4.2. W1E — mức nước bằng hình

| Payload | Ý nghĩa | Hình hiển thị |
| --- | --- | --- |
| `00` | Cạn | Không có phần nước |
| `01` | Mức 1 | Khoảng 1/3 bể |
| `02` | Mức 2 | Khoảng 2/3 bể |
| `03` | Mức 3 | Đầy bể |

Chỉ nhận đúng hai ký tự; `1`, `001`, `04` không hợp lệ. Chưa có hoặc quá hạn dùng hình chưa biết, khác với `00` đã xác nhận cạn.

Màu phần nước dựa trên W12, độc lập với mức:

| Nhiệt độ | Màu |
| --- | --- |
| <35°C | Xanh dương |
| 35°C đến <37°C | Xanh lá |
| 37°C đến 40°C, gồm cả 40°C | Vàng |
| >40°C | Đỏ |

Màu đỏ không tạo Error hoặc tự báo làm ấm hoàn tất. Có mức hợp lệ nhưng chưa có nhiệt độ thì dùng màu trung tính.

### 4.3. W33 — mask cảm biến

| Payload | Ý nghĩa bit do bridge LPC phát |
| --- | --- |
| `0` | Cả hai chưa hợp lệ |
| `1` | Bit 0: bo mạch hợp lệ |
| `2` | Bit 1: nước hợp lệ |
| `3` | Cả hai hợp lệ |

UI hiện lưu mask nhưng không dùng nó để chặn W12 đã nhận hoặc ghi đè FSM. W33 không làm mới tuổi W12. Bridge có thể phát số 0 khi cảm biến không hợp lệ, kèm bit tương ứng bị xóa; do UI hiện không chặn theo mask, không được coi một số đo 0,0°C là bằng chứng cảm biến đang tốt. Không có sentinel lỗi nhiệt độ riêng trong contract HMI.

## 5. FSM, Ready / Warming / Error và Start

### 5.1. W31 — nguồn quyết định trạng thái

| Payload | Trạng thái LPC | Header HMI | Cho phép Start mới |
| --- | --- | --- | --- |
| Chưa nhận | Chưa biết | Error, đỏ | Không |
| `0000` | Standby cũ / Ready | Ready, xanh | **Có** |
| `0001` | Init | Initializing, vàng | Không |
| `0002` | Running | Running | Không |
| `0003` | Error | Error, đỏ | Không |
| `0004` | End | Ready theo mapping hiện tại | Không; chờ LPC về 0000 |
| `0005` | Warming | Warming, vàng | Không |

**Không dùng mã `0006`.** Trình tự hiển thị khi LPC phát `0005 → 0000 → 0003` là `Warming/khóa → Ready/mở → Error/khóa`. Mỗi W31 hợp lệ thay thế trạng thái trước; Ready không bị chốt vĩnh viễn. Native cập nhật lại warmActive/warmDone, các handler Start/Run kiểm tra trực tiếp devState==0. HTML áp dụng cùng điều kiện cho Control, Setup và Barcode.

Điều kiện duy nhất phía HMI để mở Start là FSM mới nhất bằng 0000. Không thêm điều kiện nhiệt độ, nước, Wi-Fi, W32 hoặc sensor mask. Điều kiện hoàn tất làm ấm và bảo vệ máy do LPC quyết định. Mất heartbeat giữ nguyên FSM cuối. W31 không phải điều kiện để W12/mức nước/zone/mạng/USB được cập nhật; từng nhóm hết hạn theo bản tin của chính nhóm đó tại mục 10.

Test1 có hằng protocol `STATE_WARMING=0x0005`. FSM điều khiển hiện tại vẫn đi Init → Standby sau tự kiểm tra, chưa thêm chu trình làm ấm heater/pump. Hằng này không tự khiến LPC phát Warming. Khi tích hợp chu trình đó, trạng thái `g_machine.fsm_state` phải nhất quán với thông báo chuyển trạng thái vì snapshot UART1 lấy từ trường này.

### 5.2. W32 — mã lỗi

| Mã hex | Hằng trong Test1 | Ý nghĩa |
| --- | --- | --- |
| 0000 | ERR_NONE | Không lỗi / xóa mã lỗi nhận trước |
| E001 | ERR_PT100_FAULT | Lỗi PT100/MAX31865 |
| E002 | ERR_DS18B20_FAULT | Lỗi DS18B20 |
| E003 | ERR_OVERTEMP | Quá nhiệt |
| E004 | ERR_DRY_BOIL | Cạn nước gia nhiệt |
| E005 | ERR_COMM_TIMEOUT | Timeout giao tiếp |

Đây là danh mục mã khai báo trong firmware, không khẳng định mọi mã đều đang được phát bởi tất cả nhánh điều khiển. W32 lưu mã chẩn đoán, không tự đổi header hoặc khóa/mở Start. Muốn báo Error trên HMI, LPC phát W31=0003. W32=0000 không tự xóa trạng thái Error của W31. HMI không tự suy Error khi W12 >50°C.

## 6. Network

### 6.1. W1A–W1D — địa chỉ

IPv4 có 4 octet, mỗi octet 0–255, ngăn cách bằng dấu chấm. Chỉ truyền địa chỉ, không thêm nhãn hoặc prefix. Ví dụ W1A=`192.168.1.88`, W1B=`255.255.255.0`, W1C=`192.168.1.100`, W1D=`5000`. Địa chỉ hiển thị là cache nhận từ LPC/ESP32; bản thân chuỗi IP không chứng minh kết nối đang hoạt động.

### 6.2. W20 — hai trạng thái độc lập

Payload có đúng hai chữ số: `[TCP][NETWORK]`.

| Vị trí | Giá trị | Ý nghĩa |
| --- | --- | --- |
| Đầu: TCP | 0 / 1 | Chưa kết nối / Đã kết nối TCP server |
| Sau: NETWORK | 0 | Wi-Fi chưa kết nối |
| Sau: NETWORK | 1 | Có Wi-Fi, chưa xác nhận Cloud |
| Sau: NETWORK | 2 | Cloud error |
| Sau: NETWORK | 3 | Online, đã xác nhận kết nối Cloud |

Ví dụ `13`: TCP connected, Cloud online. `01`: TCP offline, Wi-Fi linked. Không suy TCP từ Wi-Fi hoặc trạng thái Ready. Icon Wi-Fi bật khi NETWORK >0 và W20 còn mới. Dòng Internet trên Control lần lượt hiện Offline / Wi-Fi linked / Cloud error / Online; quá hạn W20 hiện Waiting.

Chưa có FC HMI cho SSID, password, MAC, DNS, gateway hoặc sửa cấu hình Network. W20 hai byte trên UART1 không phải lệnh Start. Nhánh W20 một ký tự S/1/X/0 trên UART2 đã bị loại bỏ. Chỉ W31=0002 yêu cầu chạy, W31=0000 yêu cầu dừng trên UART2; UART1 vẫn không nhận các lệnh điều khiển này từ HMI.

## 7. USB và barcode

### 7.1. W30 — loại ngoại vi

Payload gồm `[USB1_NATIVE][USB2_CH376]`, mỗi ký tự độc lập:

| Giá trị | Thiết bị | Hình |
| --- | --- | --- |
| `0` | Cổng trống đã xác nhận | Ổ cắm |
| `1` | USB flash | USB flash |
| `2` | Máy quét barcode | Barcode reader |

Ví dụ `12`: USB 1 là flash, USB 2 là barcode. Hai icon ở vùng nội dung Control; chưa nhận/quá hạn là unknown, không được giả thành cổng trống. W30 không mang dữ liệu barcode, dung lượng USB hoặc xác nhận ghi file. Gắn reader không tự tạo mã túi.

### 7.2. FC01–FC10 — 16 ô barcode

FC01–08 tương ứng Zone A, túi 1–8; FC09–10 hex tương ứng Zone B, túi 9–16. Mỗi payload **đúng 32 byte ASCII**, thêm space bên phải nếu mã ngắn hơn. Toàn bộ 32 space xóa ô. HMI bỏ space cuối, giữ space đầu và ký tự ở giữa; mã đủ 32 byte không cần đệm.

Dấu `:`, nháy kép và backslash là dữ liệu. Parser dùng LEN để xác định cuối payload, không cắt khung tại dấu hai chấm bên trong mã. Byte không in được/ngoài ASCII được bridge LPC thay bằng `?`; không gửi CR/LF trong mã. Dữ liệu được lưu qua chuyển page và hiển thị trong danh sách Barcode/Zone A/B.

## 8. Toàn bộ tham số Calib W40–W4F

Tất cả dùng LEN=04 và số nguyên ASCII nhân 10: `0375` = 37,5; `-015` = −1,5; `0000` = 0,0. Không gửi `37.5`, `375` hoặc `0x0177`. Dạng hợp lệ là `dddd` hoặc `-ddd`, dải biểu diễn −99,9 đến 999,9. Đây là giới hạn wire format, không phải dải vận hành cho máy. R Cal và PID cũng đang scale ×10 theo contract; không tự đổi thang đo dựa vào tên tham số.

| FC | Key | Nhãn / nhóm | HMI sửa và gửi xuống LPC? |
| --- | --- | --- | --- |
| 40 | sp_t_operator | Operating temperature / Operating | Có |
| 41 | sp_t_hot | Disinfection temperature / Operating | Có |
| 42 | sp_fan | Fan setpoint / Operating | Có |
| 43 | t_max | Maximum temperature / Operating | Có |
| 44 | t_min | Minimum temperature / Operating | Có |
| 45 | t_offset_1 | Sensor 1 temperature offset / Sensors | Không, chỉ nhận |
| 46 | r_cal_1 | Sensor 1 R Cal / Sensors | Không, chỉ nhận |
| 47 | t_offset_2 | Sensor 2 temperature offset / Sensors | Không, chỉ nhận |
| 48 | r_cal_2 | Sensor 2 R Cal / Sensors | Không, chỉ nhận |
| 49 | t_offset_3 | Sensor 3 temperature offset / Sensors | Không, chỉ nhận |
| 4A | r_cal_3 | Sensor 3 R Cal / Sensors | Không, chỉ nhận |
| 4B | t_offset_4 | Sensor 4 temperature offset / Sensors | Không, chỉ nhận |
| 4C | r_cal_4 | Sensor 4 R Cal / Sensors | Không, chỉ nhận |
| 4D | pid_kp | Proportional Kp / PID | Không, chỉ nhận |
| 4E | pid_ti | Integral Ti / PID | Không, chỉ nhận |
| 4F | pid_td | Derivative Td / PID | Không, chỉ nhận |

Lưu ý mapping **W43 = Maximum, W44 = Minimum**, dù thứ tự sắp trên UI có thể khác. Target temperature ở Control lấy **W40/sp_t_operator**. LPC dùng W40 làm mục tiêu PID, W41 là tham số nhiệt độ khử khuẩn, W43/t_max là ngưỡng bảo vệ quá nhiệt bể. Giữ mặc định W43=42°C để bảo toàn ngưỡng cũ; chưa thêm chu trình khử khuẩn.

W42–W44 lưu RAM/cache; W43/t_max đã là ngưỡng quá nhiệt bể. W42/W44 chưa thêm thuật toán fan/min mới. W45–W4C là cache hiển thị, không chứng minh hệ số đã được áp dụng vào driver cảm biến. LPC có nhánh nhận PID từ ESP32/UART2 nhưng HMI không ghi PID; việc thấy giá trị PID không tự chứng minh bộ PID đang chạy đã tái khởi tạo theo hệ số đó.

## 9. HMI → LPC: Save Operating và readback

Bộ nhận UART1 LPC chỉ chấp nhận lệnh `W`, FC40–44, LEN=04, đúng định dạng số và LRC, kết thúc CRLF. Không nhận lệnh FSM, sensor, Network, PID, RUN/STOP, reset lỗi hoặc `R` từ HMI.

Trình tự:

1. Chạm một giá trị Operating để mở editor, lấy giá trị đã nhận làm bản nháp. Mở editor hoặc Cancel/Back không gửi.
2. Người dùng sửa và Save. HMI gửi một khung W40/W41/W42/W43/W44; không đổi ngay cache xác nhận thành số vừa nhập.
3. LPC kiểm tra khung, cập nhật trường RAM và cache Calib tương ứng, rồi gửi lại cùng FC/payload qua UART1.
4. HMI xác nhận khi nhận khung hợp lệ **cùng FC và cùng giá trị số** đang chờ. Khung khác trường/giá trị không báo thành công, dù khung dữ liệu hợp lệ vẫn có thể cập nhật readout.
5. Chỉ có một yêu cầu chờ xác nhận; chặn Save lặp khi còn pending. Hết khoảng 3 giây báo `No confirmation. Retry.`, cho người dùng thử lại, không tự retry. HTML dùng 3000 ms; native đếm nhịp giây RTC nên không phải deadline chính xác từng mili giây.

Ví dụ người dùng đặt Operating temperature = 37,5°C:

```text
HMI → LPC: W40, LEN=04, payload=0375
LPC → HMI: W40, LEN=04, payload=0375  (readback)
```

Không có ACK FC riêng hoặc transaction ID. Một snapshot cũ trùng FC/giá trị có thể thỏa điều kiện xác nhận; readback không chứng minh đã ghi EEPROM. Sau timeout, frame đến muộn vẫn có thể cập nhật readout nhưng không xác nhận giao dịch đã hết hạn.

Config hiện lưu RAM, chưa lưu qua mất điện, chưa đồng bộ ghi ngược lên ESP32/Cloud. Bản cấu hình ESP32 gửi sau có thể ghi đè giá trị HMI vừa đặt. Trạng thái “Confirmed by LPC” chỉ xác nhận readback, không cam kết lưu bền vững hay tác động đầy đủ lên actuator.

Cần firmware Test1 có UART1 RX và hmi_command.c để dùng chức năng ghi; firmware cũ chỉ phát snapshot sẽ không nhận Save. HTML phát frame bằng event `nextion:tx` và log ngoài display, chưa có transport UART phần cứng.

## 10. Thời gian, snapshot và xử lý lỗi nhận

| Cơ chế | Hiện tại |
| --- | --- |
| Parser native | Timer 50 ms trên mọi page |
| Giới hạn mỗi tick | Tối đa 8 khung hoặc 64 bước dò; không xử lý vô hạn |
| Khung phân mảnh | Giữ bộ đệm qua các tick và đổi page |
| Khung dở không tiến triển | Khoảng 1 giây thì bỏ dần để dò lại |
| Heartbeat | Chỉ W31 hợp lệ làm mới rxAge; không dùng rxAge để chặn dữ liệu của các FC khác |
| Hết hạn dữ liệu | 8 giây riêng cho W12, W1E, W14, W15, W20 và W30; không chờ W31 |
| FSM khi UART im lặng | Giữ trạng thái cuối; không tự suy Error/Ready |
| Network/ngoại vi quá hạn W20/W30 riêng | Waiting/unknown; không giả thành offline/cổng trống đã nhận |
| Cache cấu hình và địa chỉ | Giữ qua chuyển page và khi readout live quá hạn |
| Bridge snapshot LPC | 46 slot, tối đa một khung mỗi 20 ms, vòng đủ slot khoảng 920 ms |

Thứ tự slot: W11, W12, W31, W32, W33, W20, W30, W1A–1D, W40–4F, FC01–10, W1E, W14, W15. Slot Network/USB/Calib chưa biết sẽ bị bỏ qua; barcode trống vẫn được phát 32 space để xóa dữ liệu cũ trên màn hình. LPC cache được replay khi Nextion khởi động lại mà không cần HMI phát yêu cầu đọc. LPC khởi động lại làm mất cache RAM, cần ESP32 gửi lại dữ liệu liên quan.

Readback Operating được gửi ngay từ xử lý UART1, ngoài lịch snapshot. Hai nguồn phát chạy ở main loop; ISR UART1 chỉ đưa byte vào ring buffer. Ring RX LPC có 256 byte; main loop xử lý có giới hạn 64 byte UART1 mỗi lượt, tràn bộ đệm thì bỏ luồng dở và đồng bộ lại. Không gửi dồn không giới hạn chỉ vì mỗi frame còn đúng LRC.

Sai header, LRC, LEN, CRLF, payload hoặc FC chưa hỗ trợ không được ghi đè dữ liệu của trường đó. Không có NACK tự động; quá hạn Save chỉ cho biết chưa nhận xác nhận, không kết luận chắc chắn LPC chưa áp dụng lệnh.

## 11. Các phần chưa có protocol HMI

- Start/Run/Stop hiện là luồng mô phỏng UI, chưa phát lệnh điều khiển mẻ xuống LPC. Start mở chỉ là quyền thao tác UI, không phải ACK máy đã chạy. Không lấy lệnh UART2 của ESP32 để tự coi HMI đã hỗ trợ.
- HMI không có lệnh `:R...` để chủ động đọc dữ liệu. Cơ chế R của LPC/ESP32 ở UART2 không phải cơ chế đọc UART1 này.
- Date & Time sửa RTC nội bộ Nextion qua hai Save handler, không truyền ngày/giờ xuống LPC. Program.s không đặt lại RTC khi boot. HTML dùng offset localStorage riêng, không sửa RTC phần cứng.
- Chưa có khung đồng bộ RTC, đọc/ghi History, log vào USB/SD, truy vấn firmware version, SSID/MAC/password hoặc cấu hình Network từ HMI.
- History HTML lưu tối đa 20 bản ghi trong trình duyệt; native chưa có giao thức History tương đương.
- Zone A/B đã có W14/W15; chưa thêm thuật toán làm ấm/khử khuẩn tự động vào FSM LPC.

## 12. Ví dụ khung đầy đủ

Các ví dụ dưới được sinh và kiểm tra bằng encoder/parser hiện tại. Mỗi hàng là một khung hoàn chỉnh, gồm CRLF; chuỗi barcode được đệm đủ 32 byte. Các hàng RX là LPC→HMI. Với W40–44, khung cũng dùng được cho chiều TX HMI→LPC và chiều readback.

| FC | Payload (trong dấu nháy) | Frame | Ý nghĩa |
| --- | --- | --- | --- |
| 12 | `"371"` | `:W1203371F9\r\n` | Nhiệt độ bể 37,1°C |
| 12 | `"-1"` | `:W1202-137\r\n` | Nhiệt độ bể −0,1°C |
| 1E | `"00"` | `:W1E020029\r\n` | Mức nước 00 |
| 1E | `"01"` | `:W1E020128\r\n` | Mức nước 01 |
| 1E | `"02"` | `:W1E020227\r\n` | Mức nước 02 |
| 1E | `"03"` | `:W1E020326\r\n` | Mức nước 03 |
| 31 | `"0000"` | `:W31040000B4\r\n` | Ready, mở Start |
| 31 | `"0001"` | `:W31040001B3\r\n` | Initializing |
| 31 | `"0002"` | `:W31040002B2\r\n` | Running |
| 31 | `"0003"` | `:W31040003B1\r\n` | Error |
| 31 | `"0004"` | `:W31040004B0\r\n` | End, Start khóa |
| 31 | `"0005"` | `:W31040005AF\r\n` | Warming |
| 32 | `"E003"` | `:W3204E0039B\r\n` | Mã lỗi quá nhiệt |
| 32 | `"0000"` | `:W32040000B3\r\n` | Xóa mã lỗi nhận trước; không đổi W31 |
| 33 | `"3"` | `:W3301342\r\n` | Mask hai cảm biến hợp lệ |
| 1A | `"192.168.1.88"` | `:W1A0C192.168.1.881D\r\n` | Local IP |
| 1B | `"255.255.255.0"` | `:W1B0D255.255.255.0F3\r\n` | Subnet mask |
| 1C | `"192.168.1.100"` | `:W1C0D192.168.1.100F9\r\n` | TCP server IP |
| 1D | `"5000"` | `:W1D045000C3\r\n` | TCP server port |
| 20 | `"13"` | `:W20021323\r\n` | TCP connected, Cloud online |
| 30 | `"12"` | `:W30021214\r\n` | USB 1 flash, USB 2 barcode |
| 01 | `"BAG-A01                         "` | `:W0120BAG-A01                         CF\r\n` | Barcode ô 1; đủ 32 byte kể cả space |
| 10 | `"                                "` | `:W1020                                79\r\n` | Xóa barcode ô 16 |
| 40 | `"0375"` | `:W4004037596\r\n` | sp_t_operator — hai chiều |
| 41 | `"0375"` | `:W4104037595\r\n` | sp_t_hot — hai chiều |
| 42 | `"0375"` | `:W4204037594\r\n` | sp_fan — hai chiều |
| 43 | `"0375"` | `:W4304037593\r\n` | t_max — hai chiều |
| 44 | `"0375"` | `:W4404037592\r\n` | t_min — hai chiều |
| 45 | `"-015"` | `:W4504-0159D\r\n` | t_offset_1 — chỉ RX HMI |
| 46 | `"0375"` | `:W4604037590\r\n` | r_cal_1 — chỉ RX HMI |
| 47 | `"0375"` | `:W470403758F\r\n` | t_offset_2 — chỉ RX HMI |
| 48 | `"0375"` | `:W480403758E\r\n` | r_cal_2 — chỉ RX HMI |
| 49 | `"0375"` | `:W490403758D\r\n` | t_offset_3 — chỉ RX HMI |
| 4A | `"0375"` | `:W4A0403758C\r\n` | r_cal_3 — chỉ RX HMI |
| 4B | `"0375"` | `:W4B0403758B\r\n` | t_offset_4 — chỉ RX HMI |
| 4C | `"0375"` | `:W4C0403758A\r\n` | r_cal_4 — chỉ RX HMI |
| 4D | `"0375"` | `:W4D04037589\r\n` | pid_kp — chỉ RX HMI |
| 4E | `"0375"` | `:W4E04037588\r\n` | pid_ti — chỉ RX HMI |
| 4F | `"0375"` | `:W4F04037587\r\n` | pid_td — chỉ RX HMI |


Để tạo khung khác từ workspace:

~~~powershell
node -e "process.stdout.write(require('./nextion-html/protocol.js').encode(0x40,'0375'))"
~~~

## 13. Source đối chiếu và phạm vi xác minh

| Thành phần | Source |
| --- | --- |
| Encode/decode và mapping HTML | [protocol.js](../nextion-html/protocol.js) |
| Trạng thái và quyền Start HTML | [warming-ui.js](../nextion-html/warming-ui.js) |
| Danh mục Calib / giao dịch Save HTML | [calib.js](../nextion-html/calib.js), [calib-write.js](../nextion-html/calib-write.js) |
| Liên kết RX/TX với UI HTML | [app.js](../nextion-html/app.js), [workflow.js](../nextion-html/workflow.js) |
| Parser UART trên Nextion | [ascii-native.cjs](../hmi-export/tools/ascii-native.cjs) |
| Binding trạng thái / dữ liệu native | [native-data.cjs](../hmi-export/tools/native-data.cjs) |
| Native Save Operating | [calib-editor-native.cjs](../hmi-export/tools/calib-editor-native.cjs) |
| Khởi động / UART / page timers | [build-current-hmi.cjs](../hmi-export/tools/build-current-hmi.cjs) |
| LPC snapshot UART1 | Test1: src/hmi_bridge.c, include/hmi_bridge.h |
| LPC nhận Operating và readback | Test1: src/hmi_command.c, src/protocol_lpc.c |
| LPC frame decoder / enum và mã lỗi | Test1: src/protocol_frame.c, include/defrost_config.h |
| ESP32 / cache nguồn | May_ra_dong_ver0.3: src/LpcProtocol.cpp |

Firmware nằm tại C:\Users\Noplayer\Documents\PlatformIO\Projects\test1 và May_ra_dong_ver0.3. Chỉ sửa HMI/HTML không tự cập nhật firmware trong hai project này.

Bản Preparation đã kiểm tra 93 test Node, 17 kịch bản DOM; decoder C thật nhận lệnh Operating và fixture C bridge đi qua parser native. HMI compile 0 Errors / 0 Warnings; Đợt căn chỉnh hiện tại kiểm tra bố cục qua thuộc tính native và ảnh GDI; không chạy lại Edge vì duyệt tự động chặn khởi chạy. Quét bàn phím tiếp tục được kiểm tra bằng DOM. Firmware không sửa hoặc build lại trong đợt UI này. Đây là kết quả kiểm tra source/build, chưa phải xác nhận UART hoặc máy đã chạy trên phần cứng; chưa nạp thiết bị. [Metadata build](../hmi-export/build/preparation-build.json).

Các ví dụ ở mục 12 đã được kiểm tra lại với cả parser HTML và event code native khi cập nhật tài liệu này. Các bảng mô tả hành vi hiện tại, không tự cấp thêm FC hoặc thay đổi thuật toán máy.

## 14. Rà chức năng hiển thị W12 và binding toàn HMI

Đã sửa lỗi số đo W12 đúng trong cache nhưng vẫn bị ẩn khi chưa có hoặc quá hạn W31. Gửi riêng `:W1203375F5\r\n` là đủ để cập nhật nhiệt độ bể 37,5°C (sau nhịp render native tối đa khoảng 1 giây). Warming/Ready/Error và Start vẫn chỉ theo W31. Các nhóm W1E/W14/W15/W20/W30 cũng có tuổi dữ liệu riêng; khung khác FC hoặc sai định dạng không làm mới nhóm đó.

Bảng vị trí, bằng chứng trước/sau và test trên event đã đóng gói: [function-map-audit.md](function-map-audit.md), [JSON](function-map-audit.json). Parser native cũng kiểm tra port W1D không quá 5 chữ số và giới hạn độ dài số nhiệt độ khớp HTML. Không thay format/LRC hoặc firmware LPC/ESP32 trong lần rà này.


## 15. Barcode trên màn hình Preparation

Preparation hiển thị đủ FC01–10 hex qua 16 dòng A1–A8/B1–B8 và bộ đếm. Nhận barcode vẫn hoạt động khi W31=0005 (Warming), chưa có W31 hoặc Start khóa. Parser UART chạy trên mọi page; không thêm FC mới, không cần W30 báo máy quét mới cho phép hiển thị dữ liệu FC01–10. W30 chỉ mô tả ngoại vi. Khung đúng FC chỉ định có thể thay thế hoặc xóa ô; barcode không hết hạn theo heartbeat.

HTML cho nhập mô phỏng bằng máy quét bàn phím + Enter. Thao tác này chọn ô trống, không gửi UART; dữ liệu dùng chung với trang Barcode/Running. Nextion thật nhận barcode qua luồng ESP32/LPC hiện có. Chi tiết bố cục và cách thử: [preparation-ui.md](preparation-ui.md).
