# Máy rã đông — workspace UI Nextion

Cập nhật 18/11/2026. Giao diện 800 × 480, màn hình NX8048P050_011. Hai màn hình chính là **Preparation (Control)** và **Running**; Warming là trạng thái màu vàng trên thanh trên.

## Mở đúng bản hiện tại

- [Workspace](may-ra-dong-ui.code-workspace): mở tại thư mục này, không dùng embedded-live-studio để sửa dự án Nextion.
- [HTML](nextion-html/index.html): xem trực tiếp hoặc dùng server cục bộ.
- [HMI hiện tại](hmi-export/build/may_ra_dong_ui_preparation_barcode.HMI): mở bằng Nextion Editor.
- [Kết quả compile](hmi-export/build/LATEST.md): 0 Errors, 0 Warnings; reported firmware size 6.972.888 byte. Chưa xác nhận hoạt động UART trên màn hình thật.

## UI và phần còn chờ

| Khu vực | Hành vi hiện tại |
| --- | --- |
| Thanh trên | Trạng thái thiết bị bên trái, Preparation ở giữa trên home, ngày giờ và Wi-Fi bên phải |
| Preparation / Control | Internet và Settings xếp bên trái, thông tin bể ở giữa; danh sách A1–A8/B1–B8 ở bên phải |
| Ngoại vi | Cụm USB gọn dưới Internet/Settings bên trái; hai cổng đổi hình theo W30 |
| Barcode trên Preparation | Nhận đủ FC01–10 khi đang Warming và Start khóa; cùng cache với Barcode/Running. HTML hỗ trợ máy quét dạng bàn phím + Enter |
| Settings | Date & Time, History, Device information; Calibration nằm trong nhóm nâng cao |
| Running | Zone A/B, mỗi zone 8 túi, timer và chế độ; Run settings và Barcodes là trang phụ |
| Start | Ban đầu khóa; chỉ W31=0000 (Standby/Ready) mở. Warming/Init/Run/Error/End khóa lại |

W31=0005 là Warming màu vàng; Standby cũ W31=0000 là Ready và mở Start. Không dùng mã 0006. Header giữ mapping 0001 Initializing, 0002 Running, 0003 Error, 0004 End hiển thị Ready nhưng chưa cho mở mẻ mới; chỉ 0000 mở Start. Trạng thái cuối được giữ khi UART im lặng; dữ liệu hiển thị hết hạn riêng. Nhiệt độ, W32, mức nước hoặc Wi-Fi không ghi đè FSM.

Các điểm chưa tích hợp:

- Contract Warming/Ready đã nối. Test1 có STATE_WARMING=0005 cho protocol; FSM điều khiển hiện tại chưa có chu trình làm ấm tự động. LPC phải phát 0005 khi làm ấm và 0000 khi sẵn sàng theo điều kiện do LPC quy định. Chi tiết: [warming-fsm.md](analysis/warming-fsm.md).
- Zone A/B lấy W14/W15, có timeout riêng; thiếu cảm biến giữ --, không tự lấy W12 làm số đo zone trên HMI.
- Network và Calib Sensors/PID chỉ hiển thị; Operating đã có editor và gửi W40–W44 xuống LPC.
- RUN/STOP và History HTML là mô phỏng cục bộ; History tối đa 20 bản ghi trình duyệt. Native HMI chưa có lưu History tương đương hoặc lệnh điều khiển máy đã xác nhận trên phần cứng.
- UI chưa có bản tin version đầy đủ và không tự điền version/nhà sản xuất giả.

## Dữ liệu hiển thị

| Dữ liệu | Nguồn |
| --- | --- |
| Nhiệt độ bể | W12, số nguyên đơn vị 0,1°C; W11 không dùng ở UI, W13 tạm bỏ qua |
| Mức nước | W1E: 00 cạn, 01/02/03 tương ứng khoảng 1/3, 2/3, đầy |
| Mục tiêu nhiệt độ | FC40 / sp_t_operator |
| Hai cổng ngoại vi | W30: ký tự đầu Native/USB 1, ký tự sau CH376/USB 2; 0 trống, 1 USB flash, 2 barcode |
| Trạng thái máy | W31, bốn ký tự hex |
| Barcode | FC01–10 hex: 16 ô, tối đa 32 ký tự ASCII mỗi ô |

Màu phần nước theo W12: dưới 35°C xanh dương; 35 đến dưới 37°C xanh lá; 37 đến 40°C vàng; trên 40°C đỏ. **Màu đỏ không tạo lỗi hoặc tự báo hoàn tất.** Thiếu nhiệt độ dùng màu trung tính; thiếu mức nước dùng hình chưa biết. Mỗi nhóm hết hạn sau 8 giây không nhận đúng function của nhóm đó: W12 nhiệt độ bể, W14/W15 zone, W1E mức nước, W20 mạng và W30 ngoại vi. Không cần W31 để các trường này cập nhật. Ngoại vi quá hạn thành chưa biết, khác với cổng trống đã xác nhận.

UART dùng khung riêng Test1 :W…LRC + CRLF, 115200 8N1, Nextion recmod=1. Đây không phải Modbus ASCII chuẩn. Mapping, ví dụ và tính LRC: [protocol](analysis/ascii-protocol.md).

## Cấu trúc cần giữ

~~~text
Nextion/
  may_ra_dong.HMI                 HMI gốc, builder cần đọc
  README.md                      Điểm vào thư mục Nextion
  may-ra-dong-ui/
    README.md
    may-ra-dong-ui.code-workspace
    nextion-html/                UI, assets, mô phỏng và tests
    hmi-export/
      tools/                     Builder, parser native, renderer, font tools
      current-views/             PNG + views.json cần để build, gồm nền trang phụ
      fonts/                     Font ZI và metadata
      build/                     HMI hiện tại, manifest, audit RTC, kết quả compile
      preparation-editor.log / .png
    analysis/
      ascii-protocol.md
      nextion/                   Metadata HMI gốc + công cụ đọc
      ascii-protocol-qa/         Byte UART thực từ C dùng trong tests
      cleanup-plan.json / cleanup-report.json
~~~

[current-views](hmi-export/current-views/README.md) chứa cả nền trang phụ đã xuất trước. Không xóa các PNG đó chỉ vì có công cụ dựng ba màn hình chính: renderer dựng lại home, monitor, settings, cal_edit và clean-header. Fonts và UART fixtures cũng là đầu vào cần giữ.

## Chạy HTML

Từ thư mục may-ra-dong-ui:

~~~powershell
node nextion-html/serve.cjs
~~~

Mở http://127.0.0.1:4173/. Ctrl+C để dừng server. Có thể mở index.html trực tiếp; dữ liệu RTC/History lưu theo origin của trình duyệt nên file trực tiếp và localhost có kho lưu khác nhau. Cách dùng UI và từng module: [README HTML](nextion-html/README.md).

## Dựng HMI

Cần Node.js; dùng Windows/PowerShell khi tái tạo hình hoặc font. **Đóng file HMI đích trong Nextion Editor trước khi ghi lại.**

Dùng nguyên các tài nguyên hiện có:

~~~powershell
node hmi-export/tools/build-current-hmi.cjs
~~~

Sau khi sửa hình mức nước hoặc ba bố cục chính, chạy theo thứ tự:

~~~powershell
.\hmi-export\tools\build-water-icons.ps1
.\hmi-export\tools\render-main-screens.ps1
node hmi-export/tools/build-current-hmi.cjs
~~~

Builder kiểm tra CRC và tạo 22 page, current-structure.json và rtc-write-audit.json. Sau đó mở HMI bằng Nextion Editor và Compile. Các thay đổi làm trực tiếp trong Editor không tự quay về HTML/builder; cần cập nhật source tương ứng trước khi dựng lại để giữ chúng.

Chi tiết công cụ, resource IDs và xuất từ trình duyệt: [README HMI](hmi-export/README.md). Font: [README fonts](hmi-export/fonts/README.md).

## Kiểm tra

Máy hiện dùng Node.js 24. Các unit test không cần phần cứng hay npm package:

~~~powershell
node --test nextion-html/logic.test.cjs nextion-html/operation.test.cjs nextion-html/protocol.test.cjs nextion-html/usb.test.cjs nextion-html/warming-ui.test.cjs nextion-html/calib-write.test.cjs hmi-export/tools/native-data.test.cjs hmi-export/tools/rtc-native.test.cjs hmi-export/tools/ascii-native.test.cjs hmi-export/tools/calib-editor-native.test.cjs hmi-export/tools/protocol7-lpc.test.cjs hmi-export/tools/hmi-bindings.test.cjs
~~~

DOM QA cần jsdom ở thư mục tạm và server 4173 đang chạy:

~~~powershell
npm install --prefix "$env:TEMP\nextion-dom-qa" jsdom --no-audit --no-fund
node nextion-html/qa-main-screens.cjs
~~~

Host test mới cần Tiny C Compiler đầy đủ, đặt TCC trỏ tới tcc.exe nếu cài ở vị trí khác; có thể dùng bản ở %TEMP%/nextion-operating-tools/tcc/tcc.exe trên máy này. Nếu không có compiler, riêng test host được đánh dấu skip; lần xác minh này không có test skip.

Có thể đặt NEXTION_JSDOM trỏ đến module jsdom đã cài, NEXTION_PREVIEW_URL để đổi URL kiểm tra. QA hiện tại: **93 unit test + 17 kịch bản DOM đạt**. DOM QA kiểm tra chức năng; đợt căn chỉnh kiểm tra tâm bể/Start và đủ 16 dòng qua HMI; [ảnh xem trước](hmi-export/build/preparation-preview.png) dựng bằng GDI với số liệu mẫu. Bố cục native dùng vector/GDI và đã Compile trong Nextion Editor. Chi tiết [Preparation](analysis/preparation-ui.md).

## Dọn dẹp đang chờ thực thi

Danh sách [cleanup-plan.json](analysis/cleanup-plan.json) gồm 56 file, khoảng 239 MiB: 9 HMI cũ/thử, metadata cũ, ảnh/log thay thế, hai QA của menu cũ, SVG không dùng và ghi chú lịch sử đã gộp vào tài liệu hiện tại.

**Chưa xóa file nào trong lần dọn ngày 17/11/2026.** Duyệt tự động chặn cả lệnh theo danh sách an toàn và lệnh hẹp chỉ xóa hai QA cũ, trả về “blocked by policy”, không nêu lý do khác. [Báo cáo](analysis/cleanup-report.json) ghi đúng trạng thái này. Các file cũ vẫn còn cho tới khi được xóa thủ công.

Script đã chuẩn bị để người dùng xem và chạy, agent chưa thực thi:

~~~powershell
.\hmi-export\tools\cleanup-workspace.ps1 -WhatIf
.\hmi-export\tools\cleanup-workspace.ps1
~~~

Script chỉ xóa file trong danh sách đã kiểm tra, từ chối thư mục/reparse point, kiểm tra kích thước trước khi xóa và giữ hai HMI bằng SHA-256. Nếu HMI gốc/bản hiện tại đã được sửa sau khi lập kế hoạch, script dừng để rà lại; không bỏ kiểm tra hash. Không tác động project PlatformIO hoặc thư mục embedded-live-studio.

## Chỉnh Calib / Operating — 18/11/2026

Chạm một giá trị Operating để mở editor. Save gửi đúng một khung :W qua UART1, Cancel/Back không gửi. Chỉ năm trường W40 Operating temperature, W41 Hot temperature, W42 Fan setpoint, W43 Maximum temperature và W44 Minimum temperature được sửa. Sensors/PID vẫn chỉ hiển thị.

Payload gồm đúng 4 ký tự ASCII, scale ×10: 37,5 → 0375; -1,5 → -015. Giới hạn biểu diễn -99,9 đến 999,9 và một chữ số thập phân là giới hạn của wire format, không phải dải vận hành được khuyến nghị cho máy.

UI giữ giá trị đã xác nhận; sau Save chờ LPC trả lại cùng FC/giá trị trong khoảng 3 giây. Khung cũ/khác trường/sai LRC không xác nhận; timeout hiển thị No confirmation. Retry. Không tự retry. Protocol không có transaction ID: đây là xác nhận theo readback, không phải một ACK mới.

**Cần nạp firmware LPC mới** để UART1 nhận được các lệnh này. Source ở Documents/PlatformIO/Projects/test1: hmi_command.c/.h, protocol_lpc.c và defrost_config.h. HMI TX đi vào LPC RXD1 P0.16; HMI RX nhận từ TXD1 P0.15, cùng GND. Build mới nằm ở .pio/build/lpc1768/firmware.bin; chưa nạp thiết bị.

W40 cập nhật sp_t_operator, W41 cập nhật sp_t_hot cho chế độ khử khuẩn; W43/t_max là ngưỡng bảo vệ quá nhiệt bể (mặc định 42°C). W42/W44 lưu RAM, chưa thêm thuật toán fan/min mới. Các giá trị hiện lưu RAM và cache, chưa ghi EEPROM. ESP32 vẫn có thể ghi đè bằng bản cấu hình gửi sau; chưa bổ sung đồng bộ lưu cấu hình lên ESP32/Cloud.

HTML chỉ tạo khung TX xem thử qua event nextion:tx và log phía ngoài màn hình; không mở UART phần cứng. Native HMI phát UART thật khi Save. Target temperature trên Control lấy W40/sp_t_operator theo mục 7.
