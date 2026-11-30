# Preparation / Warming — 18/11/2026

Bản HMI: [may_ra_dong_ui_preparation_barcode.HMI](../hmi-export/build/may_ra_dong_ui_preparation_barcode.HMI), NX8048P050_011, 800 × 480, 22 page. Warming vẫn là trạng thái W31=0005; Preparation là tiêu đề giữa thanh trên của home.

## Bố cục home

| Vùng | Tọa độ thiết kế x, y, rộng, cao | Nội dung |
| --- | --- | --- |
| Preparation | 285, 16, 230, 32 | Tâm nằm tại x=400; trạng thái trái, RTC/Wi-Fi phải |
| Internet | 24, 80, 242, 136 | Nút mở Network và trạng thái W20; bỏ các dòng phụ IP/TCP |
| Settings | 24, 228, 242, 136 | Nút mở Settings; bỏ các dòng mô tả phụ |
| USB | 24, 376, 242, 88 | Hai hình USB 1/2 theo W30, dưới hai nút |
| Thông tin bể | 282, 80, 236, 304 | W12, hình mức W1E/màu theo W12, Target W40 |
| Start | 282, 400, 236, 64 | Khóa trừ khi W31=0000 |
| Barcode | 534, 80, 242, 384 | 16 dòng A1–A8/B1–B8, bộ đếm, tiêu đề mở trang Barcode |

Danh sách native dùng `prepCode0`…`prepCode15`, mỗi dòng 178 × 19 tại x=582, y=118+19×slot; đọc `home.bc0`…`home.bc15`. Bộ đếm `prepCount` đếm các ô không rỗng. Các trang Barcode và chi tiết zone đọc cùng cache; không tạo một danh sách riêng cho Preparation. Bảng tọa độ trong function-map-audit.md là ảnh chụp của lần rà trước; bảng trên và current-views/views.json là bố cục hiện tại.

## Quét trong Warming

Nextion nhận barcode từ ESP32/LPC bằng FC01–10 hex, payload tối đa 32 ký tự ASCII theo protocol hiện có. Không thêm FC mới hoặc lệnh UART từ HMI. Parser vẫn chạy trên mọi page, kể cả home khi Start khóa hoặc chưa nhận W31. Các ô không hết hạn theo heartbeat; khung mới thay thế đúng ô được chỉ định, 32 space xóa ô đó. W30 chỉ hiển thị loại ngoại vi, không chặn bản tin barcode.

HTML hỗ trợ máy quét dạng bàn phím có hậu tố Enter ngay trên home, hoặc nhập vào ô Scan barcode. Quét thành công tự bật Use barcode list, chọn ô trống kế tiếp và cập nhật danh sách dùng chung với Barcode/Running. Không ghi đè bằng thao tác nhập thủ công; chạm tiêu đề Barcodes để mở quản lý/Clear slot. Hết 16 ô giữ nguyên dữ liệu. Khi phiên mô phỏng đang Running hoặc W31=0002, ô nhập Preparation bị khóa; bản tin UART thử vẫn cập nhật ô chỉ định. Nhập trong panel UART hoặc trang khác không bị chuyển sang ô quét.

HTML chỉ mô phỏng nhập barcode, không truyền nó xuống LPC. Nextion thật dùng đầu đọc qua ESP32/LPC hiện có. Không sửa hai project firmware trong đợt bố cục này; chưa thử đầu đọc hoặc nạp màn hình thật.

## Xác minh

- 93 Node test đạt, gồm 9 bài chạy event đọc từ HMI đã lưu bằng Editor. Nhận 16 FC khi Warming/Start khóa, giữ danh sách qua đổi trang và xóa đúng ô đều đạt.
- 17 kịch bản DOM đạt: quét, không ghi đè, danh sách dùng chung, điều hướng, RTC, Calib, màu nước và quyền Start.
- Lần căn chỉnh này kiểm tra tâm bể/Start tại x=400 và đáy USB/Start/barcode tại y=464 bằng event/thuộc tính native. [Ảnh xem trước](../hmi-export/build/preparation-preview.png) dựng bằng GDI với số liệu mẫu lấy từ event HMI; không phải ảnh trình duyệt hoặc màn hình thật. Lệnh mở Edge để kiểm tra bị duyệt tự động chặn (`blocked by policy`), ghi rõ trong [kết quả browser](../hmi-export/build/preparation-browser-qa.json).
- Nextion Editor 1.68.2 Compile: **0 Errors, 0 Warnings**, firmware size **6.972.888 byte**. [Log](../hmi-export/preparation-editor.log), [ảnh Editor](../hmi-export/preparation-editor.png).
- RTC vẫn chỉ có hai Save handler; các binding W12/W1E/W14/W15/W20/W30/W31/W40–4F giữ nguyên nguồn. W31=0000 vẫn là điều kiện duy nhất mở Start.


## Căn chỉnh chiều dọc

Internet và Settings cùng cao 136 px; hai cột ngoài rộng 242 px, thông tin bể rộng 236 px đặt đúng giữa màn hình. Các khe ngang 16 px, đáy ba cột tại y=464. Barcode có 16 hàng cao 19 px, giữ một dòng mỗi mã. Mã dài vẫn lưu đủ 32 ký tự và xem ở trang Barcode khi cột home không đủ rộng. Nút Start nằm giữa, ngay dưới bể. Không đổi nguồn dữ liệu hoặc điều kiện Warming/Ready.
