# HTML preview — Preparation / Running

Đây là source xem trước UI 800 × 480. HTML không mở UART hoặc WebUSB. Máy quét dạng bàn phím + Enter nhập được vào danh sách mô phỏng trên Preparation; dữ liệu này không tự gửi xuống controller. Khung ASCII ở panel thử là đầu vào mô phỏng để kiểm tra chính bộ nhận và luồng UI.

## Mở giao diện

Mở [index.html](index.html), hoặc từ thư mục may-ra-dong-ui chạy:

~~~powershell
node nextion-html/serve.cjs
~~~

Địa chỉ mặc định http://127.0.0.1:4173/. Server chỉ bind localhost. Đổi port bằng NEXTION_PREVIEW_PORT; đổi URL QA bằng NEXTION_PREVIEW_URL. Khung tự co theo cửa sổ, tọa độ thiết kế vẫn là 800 × 480.

## Luồng hiện tại

1. Startup ngắn rồi về Control. Mở #home để xem thẳng Control khi kiểm tra.
2. Thanh trên có trạng thái máy bên trái, Preparation ở giữa trên home, RTC mô phỏng và Wi-Fi bên phải.
3. Preparation có Internet và Settings bên trái, cụm USB ngay dưới; thông tin bể ở giữa và đủ 16 barcode bên phải. Không còn các dòng phụ IP/TCP trong nút Internet; chi tiết vẫn ở trang Network.
4. Settings mở Date & Time, History, Info, Calibration. Các trang này quay về Settings; Internet quay về Control.
5. Running giữ Zone A/B và tám túi mỗi zone. Run settings, Barcodes, chi tiết zone là các trang phụ; chi tiết tự quay về monitor sau khoảng 3 giây không tương tác.
6. **Start ban đầu khóa, mở khi nhận W31=0000 (Standby/Ready).** W31=0005 hiện Warming vàng và khóa Start; mọi trạng thái khác 0000 cũng khóa. Điều hướng Setup/Barcode vẫn kiểm tra trạng thái LPC mới nhất trước khi khởi chạy mô phỏng.

Warming là trạng thái W31=0005 màu vàng, không phải tiêu đề màn hình. W31: 0000 Ready, 0001 Initializing, 0002 Running, 0003 Error, 0004 End (header Ready, Start khóa); ban đầu Error. 0006 không dùng. Chỉ 0000 mở Start, không kiểm tra nhiệt độ/mạng/mức nước ở HMI.

## Dữ liệu và ngoại vi

- W12 cập nhật nhiệt độ bể, một chữ số thập phân. W11 không dùng cho UI này; W13 tạm bỏ qua.
- W1E cập nhật mức nước 00/01/02/03. Màu nước: <35 xanh dương, 35–<37 xanh lá, 37–40 vàng, >40 đỏ. Màu chỉ là trình bày. W12/W1E cập nhật độc lập W31, mỗi function có tuổi dữ liệu riêng 8 giây.
- W30 gồm hai ký tự độc lập, Native/USB 1 trước và CH376/USB 2 sau. Giá trị 0 hiển thị ổ cắm, 1 USB flash, 2 đầu đọc barcode. Chưa nhận/quá hạn hiển thị chưa biết; cổng trống đã xác nhận không bị gọi là lỗi.
- Dữ liệu barcode là FC01–10 hex, không phải W30. Mỗi ô tối đa 32 ký tự ASCII; đủ 32 space xóa ô. Danh sách 16 ô có ngay trên Preparation, dùng chung với trang Barcode và chi tiết Zone A/B, không có bộ đếm barcode trên taskbar.
- Network/Calib khởi tạo chờ nhận, không tự áp dụng số demo làm cấu hình thiết bị.
- Protocol và các khung thử: [ascii-protocol.md](../analysis/ascii-protocol.md).

## RTC, phiên và History

HTML dùng đồng hồ máy tính quy đổi sang giờ Việt Nam cộng offset lưu trong localStorage. Save ngày/giờ chỉ sửa đồng hồ mô phỏng, không đổi giờ hệ điều hành hoặc RTC thật. Kiểm tra ngày trong tháng, năm nhuận, năm 2000–2099.

Operation model giữ Manual và Timed. Manual đếm thời gian đã chạy; Timed yêu cầu 1–1440 phút. Các nút khởi chạy chỉ mở khi trạng thái LPC là Standby/Ready (0000); trạng thái mới nhận sẽ cập nhật cả Setup và Barcode mà không xóa bản nháp thời lượng. Logic mô phỏng và unit tests của hai chế độ vẫn được giữ.

Quét ngay trong Warming bằng bàn phím + Enter hoặc ô Scan barcode; tự chuyển tới ô trống kế tiếp, tự bật Use barcode list cho lần chạy. Không cần Ready để nhận mã; Start vẫn chỉ mở bằng W31=0000. Barcode nháp có 16 ô; thao tác thủ công không ghi đè ô đã có mã, chạm tiêu đề Barcodes để mở Clear slot khi cần sửa. Bản tin UART cập nhật đúng ô nhận được. History trình duyệt giữ tối đa 20 bản ghi và không biến phiên trước thành một mẻ máy thật sau reload. Native HMI chưa có lưu History tương đương.

## Các module

| File | Trách nhiệm |
| --- | --- |
| index.html / styles.css | Khung, trang hệ thống và điều khiển xem thử |
| main-screens.css / running-screen.css | Bố cục Control, Settings và Running |
| app.js | Điều hướng, liên kết telemetry với UI, RTC editor |
| protocol.js | Encode/decode, LRC, receiver phân mảnh, mapping dữ liệu |
| warming-ui.js | Màu nước, trạng thái riêng; canStart chỉ nhận W31=0000 |
| usb.js / usb.css | Hình ổ cắm/flash/barcode và trạng thái hai cổng |
| network.js / calib.js | Danh mục trường, định dạng, dữ liệu xem thử |
| operation.js | Logic phiên thuần JavaScript, không gửi lệnh máy |
| workflow.js | Setup/barcode/monitor/detail, cache barcode dùng chung và History cục bộ |
| preparation.js | Danh sách 16 ô trên home, quét bàn phím, chọn ô và bộ đếm |
| support-pages.js / support-pages.css | Startup, Info, History |
| logic.js | RTC helper và bộ nhận HMI gốc giữ cho regression; app hiện dùng protocol.js cho UART Test1 |
| assets/ | SVG nền, Wi-Fi và SVG mức nước đang dùng |

assets/warming-level-*.svg và water-level-0.svg đến water-level-3.svg là bản dư cũ đã nằm trong cleanup-plan; generator đã sửa để không sinh lại. HTML dùng water-level-unknown.svg và water-level-0..3-neutral/blue/green/yellow/red.svg. PNG tương ứng cho HMI nằm trong hmi-export/current-views.

## Kiểm tra

Unit tests từ thư mục dự án: xem [README chính](../README.md#kiểm-tra). DOM regression hiện tại là [qa-main-screens.cjs](qa-main-screens.cjs): 17 kịch bản, cần jsdom và server 4173. Nó kiểm tra điều hướng, RTC, hai cổng USB/barcode, màu nước và khóa Start và dữ liệu gửi riêng trước W31; không dùng browser executable. [qa-preparation-browser.cjs](qa-preparation-browser.cjs) kiểm tra riêng bằng Edge CDP: phím quét + Enter thật, vị trí các vùng và screenshot; cần phiên browser thử riêng ở cổng 9334, server 4173 (đổi qua NEXTION_CDP_URL/NEXTION_PREVIEW_URL).

qa-ui.cjs và qa-protocol.cjs dùng các selector/luồng menu cũ nên đã đưa vào danh sách xóa. Không dùng chúng làm chuẩn kiểm tra UI hiện tại. Những file này vẫn còn tới khi script cleanup được người dùng chạy.

[HMI hiện tại](../hmi-export/build/may_ra_dong_ui_preparation_barcode.HMI) và [hướng dẫn dựng](../hmi-export/README.md). Sửa HTML không tự cập nhật HMI; cần cập nhật renderer/export/metadata rồi dựng và compile lại.

## Chỉnh Calib / Operating — 18/11/2026

Chạm một giá trị Operating để mở editor. Save gửi đúng một khung :W qua UART1, Cancel/Back không gửi. Chỉ năm trường W40 Operating temperature, W41 Hot temperature, W42 Fan setpoint, W43 Maximum temperature và W44 Minimum temperature được sửa. Sensors/PID vẫn chỉ hiển thị.

Payload gồm đúng 4 ký tự ASCII, scale ×10: 37,5 → 0375; -1,5 → -015. Giới hạn biểu diễn -99,9 đến 999,9 và một chữ số thập phân là giới hạn của wire format, không phải dải vận hành được khuyến nghị cho máy.

UI giữ giá trị đã xác nhận; sau Save chờ LPC trả lại cùng FC/giá trị trong khoảng 3 giây. Khung cũ/khác trường/sai LRC không xác nhận; timeout hiển thị No confirmation. Retry. Không tự retry. Protocol không có transaction ID: đây là xác nhận theo readback, không phải một ACK mới.

**Cần nạp firmware LPC mới** để UART1 nhận được các lệnh này. Source ở Documents/PlatformIO/Projects/test1: hmi_command.c/.h, protocol_lpc.c và defrost_config.h. HMI TX đi vào LPC RXD1 P0.16; HMI RX nhận từ TXD1 P0.15, cùng GND. Build mới nằm ở .pio/build/lpc1768/firmware.bin; chưa nạp thiết bị.

W40 cập nhật sp_t_operator, W41 cập nhật sp_t_hot cho chế độ khử khuẩn; W43/t_max là ngưỡng bảo vệ quá nhiệt bể (mặc định 42°C). W42/W44 lưu RAM, chưa thêm thuật toán fan/min mới. Các giá trị hiện lưu RAM và cache, chưa ghi EEPROM. ESP32 vẫn có thể ghi đè bằng bản cấu hình gửi sau; chưa bổ sung đồng bộ lưu cấu hình lên ESP32/Cloud.

HTML chỉ tạo khung TX xem thử qua event nextion:tx và log phía ngoài màn hình; không mở UART phần cứng. Native HMI phát UART thật khi Save. Target temperature trên Control lấy W40/sp_t_operator theo mục 7.
