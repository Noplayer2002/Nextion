# HMI native — dựng và kiểm tra

Bản hiện tại: [may_ra_dong_ui_preparation_barcode.HMI](build/may_ra_dong_ui_preparation_barcode.HMI), model NX8048P050_011, 800 × 480. [LATEST.md](build/LATEST.md) ghi kết quả compile; [preparation-build.json](build/preparation-build.json) là metadata bàn giao.

## Đầu vào cần giữ

| Đầu vào | Vai trò |
| --- | --- |
| [HMI gốc](../../may_ra_dong.HMI) | Template page/component/font và tài nguyên gốc; builder đọc trực tiếp |
| [project.json](../analysis/nextion/project.json) | Metadata của template; hmi-core.cjs cần file này |
| [current-views](current-views/README.md) | PNG nền, icon và views.json của các trang |
| [fonts](fonts/README.md) | 6 font Segoe UI và metadata |
| tools/ | Builder, parser, codec, renderer, RTC editor và kiểm thử |

Không xóa PNG các trang phụ: renderer không tái tạo toàn bộ nền của chúng. File HMI đã lưu lại trong Editor có thể khác byte với đầu ra raw của builder dù cả hai hợp lệ; không dùng hash khác nhau để tự kết luận file hỏng.

## Lệnh dựng

Chạy từ may-ra-dong-ui, đóng HMI đích trong Nextion Editor trước:

~~~powershell
node hmi-export/tools/build-current-hmi.cjs
~~~

Mặc định ghi build/may_ra_dong_ui_preparation_barcode.HMI. Có thể truyền một tên file khác để dựng bản thử:

~~~powershell
node hmi-export/tools/build-current-hmi.cjs ten-ban-thu.HMI
~~~

Đối số chỉ là tên file; builder vẫn ghi trong build và cập nhật current-structure.json/rtc-write-audit.json. Một bản thử không thay thế tự động metadata bàn giao hoặc LATEST.md. Không ghi đè bản hiện tại khi chỉ muốn kiểm tra thử.

Khi thay màu/mức nước và ba bố cục chính:

~~~powershell
.\hmi-export\tools\build-water-icons.ps1
.\hmi-export\tools\render-main-screens.ps1
node hmi-export/tools/build-current-hmi.cjs
~~~

build-water-icons.cjs tạo định nghĩa vector dùng chung, SVG HTML cần thiết; script PowerShell rasterize PNG. render-main-screens tạo home/monitor/settings và clean-header, cập nhật metadata; các nền phụ được giữ từ lần xuất trước. Đây là renderer code/GDI, không phải screenshot của HTML và không bảo đảm hai bản trùng từng pixel.

## Cấu trúc 22 page

| Page | Chức năng |
| --- | --- |
| home | Preparation: Internet/Settings/USB bên trái, bể ở giữa và 16 barcode bên phải |
| monitor | Running Zone A/B |
| network / settings | Internet chi tiết và menu cài đặt |
| datetime | Xem và mở editor RTC |
| cal_oper / cal_sens / cal_pid | Calib Operating, Sensors, PID |
| setup / setup_t / setup_b / setup_tb | Các biến thể Manual/Timed và Barcode on/off |
| barcode / detail_a / detail_b | 16 barcode và tám túi mỗi zone |
| boot / info / history | Các trang hỗ trợ |
| cal_edit | Editor bàn phím số cho năm tham số Operating |
| rtc_time / rtc_date / rtc_key | Editor giờ, ngày, keypad |

Boot là trang khởi động tạm thời; chỉ Control/Running là màn hình chính. Code native dùng biến toàn cục tại home để giữ cache UART qua đổi trang. Tọa độ hotspot và field lấy từ views.json; một số nút và editor được tạo trực tiếp trong builder.

## Các công cụ chính

| Công cụ | Trách nhiệm |
| --- | --- |
| build-current-hmi.cjs | Ghép 22 page, resource và Program.s; kiểm CRC trước khi ghi |
| hmi-core.cjs / hmi-crc.cjs / hmi-images.cjs | Đọc template, serialize component/page, CRC, encode ảnh |
| ascii-native.cjs | Sinh event code nhận UART Test1 cho mọi page |
| native-data.cjs | Cache, định dạng trường, trạng thái, màu nước, hình ngoại vi |
| calib-editor-native.cjs | Editor, TX LRC và timeout/readback cấu hình |
| rtc-native.cjs | Editor và hai thao tác Save ghi RTC |
| render-main-screens.cjs / .ps1 | Ba nền chính và editor Operating, clean-header và metadata |
| build-water-icons.cjs / .ps1 | SVG và PNG bể nước theo mức/màu |
| rasterize-ui-fonts.ps1 / build-ui-fonts.cjs | Font ZI; xem README fonts |
| export-current.cjs / export-rtc.cjs | Xuất từ browser CDP khi có môi trường riêng phù hợp |
| editor-check.ps1 | Đọc log/chụp Editor và tùy chọn gọi Compile bằng accessibility |
| nextion-script-vm.cjs / *.test.cjs | Kiểm tra event code native và model |
| generate-ascii-fixture.cjs / ascii-bridge-fixture.c | Tạo byte UART fixture từ C bridge thực của Test1 |
| cleanup-workspace.ps1 | Script dọn danh sách đã rà; chỉ để người dùng chạy thủ công |

## Kiểm tra và compile

Bố cục và barcode Preparation: [preparation-ui.md](../analysis/preparation-ui.md). Rà binding nền tảng trước đó: [function-map-audit.md](../analysis/function-map-audit.md). Test hmi-bindings.test.cjs đọc trực tiếp event/component trong HMI, chạy trên cả 22 page. Đóng file HMI trong Nextion Editor trước khi chạy test này; có thể đặt NEXTION_AUDIT_HMI trỏ đến một bản nguồn đóng khác. W12/W1E/W14/W15/W20/W30 không còn chờ W31 để hiển thị, mà hết hạn theo bản tin của từng nhóm.

Builder báo pages=22, checksumsValid=true và rtcWriteHandlers=2. current-structure.json chứa danh sách page/component; rtc-write-audit.json xác nhận Program.s không đặt lại RTC, chỉ hai Save handler ghi ngày/giờ.

Mở HMI trong Nextion Editor rồi Compile. Kết quả bàn giao đã có 0 Errors, 0 Warnings, firmware size 6.972.888 byte; giữ log/ảnh preparation-editor làm bằng chứng của lần đó. Không suy ra rằng phần cứng đã được nạp hoặc đã thử UART chỉ từ kết quả compile.

Kiểm tra CRC một file mà không dựng lại:

~~~powershell
node hmi-export/tools/hmi-crc.cjs hmi-export/build/may_ra_dong_ui_preparation_barcode.HMI
~~~

Tự động đọc log nếu Editor đang mở file đúng:

~~~powershell
$uiEditor = Get-Process -Name 'Nextion Editor' | Where-Object MainWindowTitle -Like '*may_ra_dong_ui_preparation_barcode.HMI*' | Select-Object -First 1
.\hmi-export\tools\editor-check.ps1 -WindowHandle $uiEditor.MainWindowHandle -OutputPrefix "$env:TEMP\nextion-current-check" -Compile
~~~

Helper chỉ dùng cho Compile/read log trong hướng dẫn này. Các thao tác Upload/Debug không nằm trong kiểm tra dựng source.

## Xuất lại từ HTML bằng browser

Exporter yêu cầu server 4173 và một browser CDP thử riêng tại localhost:9227. Nó điều hướng tab page đầu tiên trả về bởi endpoint CDP, vì vậy chỉ kết nối phiên dành riêng cho project, không dùng phiên/tab cá nhân. Không dùng exporter khi không có môi trường đó.

Thứ tự khi đã có CDP riêng:

~~~powershell
node hmi-export/tools/export-current.cjs
node hmi-export/tools/export-rtc.cjs
node hmi-export/tools/build-current-hmi.cjs
~~~

Icon màu và clean-header vẫn cần tạo bằng các công cụ vector/GDI. Các biến thể Settings/Run/RTC phải có trong metadata trước khi build. Lần căn chỉnh Preparation dùng GDI cho ảnh xem trước HMI, 93 Node test và 17 kịch bản DOM; tâm bể/Start x=400, đáy ba cột y=464. Lệnh mở Edge bị duyệt tự động chặn nên không ghi nhận browser QA mới. Xem build/preparation-preview.png và preparation-browser-qa.json.

## Giới hạn tích hợp và dọn file

W31=0005 hiện Warming màu vàng; W31=0000 hiện Ready và mở Start. Dispatcher tính lại warmActive/warmDone trên mỗi W31 hợp lệ, còn các handler Start/Run kiểm tra trực tiếp devState==0 để không giữ quyền chạy từ Ready cũ. Ban đầu Error/khóa. Mã 0006, sai LRC/length không cập nhật trạng thái. Không dùng nhiệt độ hay W32 để quyết định Start. History native và RUN/STOP vẫn chưa nối điều khiển máy/lưu History tương đương trình duyệt. Chu trình gia nhiệt do LPC quyết định.

Chỉ giữ bản HMI current và metadata liên quan sau khi dọn. Hiện các bản cũ/log cũ vẫn còn do lệnh xóa của agent bị duyệt tự động chặn. Danh sách và script thủ công: [README chính](../README.md#dọn-dẹp-đang-chờ-thực-thi).

## Chỉnh Calib / Operating — 18/11/2026

Chạm một giá trị Operating để mở editor. Save gửi đúng một khung :W qua UART1, Cancel/Back không gửi. Chỉ năm trường W40 Operating temperature, W41 Hot temperature, W42 Fan setpoint, W43 Maximum temperature và W44 Minimum temperature được sửa. Sensors/PID vẫn chỉ hiển thị.

Payload gồm đúng 4 ký tự ASCII, scale ×10: 37,5 → 0375; -1,5 → -015. Giới hạn biểu diễn -99,9 đến 999,9 và một chữ số thập phân là giới hạn của wire format, không phải dải vận hành được khuyến nghị cho máy.

UI giữ giá trị đã xác nhận; sau Save chờ LPC trả lại cùng FC/giá trị trong khoảng 3 giây. Khung cũ/khác trường/sai LRC không xác nhận; timeout hiển thị No confirmation. Retry. Không tự retry. Protocol không có transaction ID: đây là xác nhận theo readback, không phải một ACK mới.

**Cần nạp firmware LPC mới** để UART1 nhận được các lệnh này. Source ở Documents/PlatformIO/Projects/test1: hmi_command.c/.h, protocol_lpc.c và defrost_config.h. HMI TX đi vào LPC RXD1 P0.16; HMI RX nhận từ TXD1 P0.15, cùng GND. Build mới nằm ở .pio/build/lpc1768/firmware.bin; chưa nạp thiết bị.

W40 cập nhật sp_t_operator, W41 cập nhật sp_t_hot cho chế độ khử khuẩn; W43/t_max là ngưỡng bảo vệ quá nhiệt bể (mặc định 42°C). W42/W44 lưu RAM, chưa thêm thuật toán fan/min mới. Các giá trị hiện lưu RAM và cache, chưa ghi EEPROM. ESP32 vẫn có thể ghi đè bằng bản cấu hình gửi sau; chưa bổ sung đồng bộ lưu cấu hình lên ESP32/Cloud.

HTML chỉ tạo khung TX xem thử qua event nextion:tx và log phía ngoài màn hình; không mở UART phần cứng. Native HMI phát UART thật khi Save. Target temperature trên Control lấy W40/sp_t_operator theo mục 7.
