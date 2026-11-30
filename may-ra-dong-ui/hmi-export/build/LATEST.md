# HMI hiện tại: Preparation và barcode trên Warming

18/11/2026: **[may_ra_dong_ui_preparation_barcode.HMI](may_ra_dong_ui_preparation_barcode.HMI)**, NX8048P050_011, 800×480, 22 page.

Preparation nằm giữa thanh trên. Internet và Settings cùng cao 136 px, USB bên dưới; cột trái rộng 242 px. Bể và Start căn giữa x=400. Cột barcode thu từ 330 còn 242 px, cao 384 px với 16 dòng 19 px, đáy thẳng hàng USB/Start tại y=464. Danh sách dùng chung với Barcode và Running.

Trong Warming vẫn nhận FC01–10 và hiển thị barcode khi Start khóa. HTML hỗ trợ quét bàn phím + Enter; Nextion nhận qua ESP32/LPC theo protocol hiện có. Start vẫn chỉ mở bằng W31=0000; giữ các sửa W12 và timeout độc lập từ bản trước. Không sửa firmware LPC/ESP32.

Kiểm tra: **93 Node test**, **17 kịch bản DOM**, trong đó 9 bài đọc/chạy event HMI và kiểm tra đủ 22 page. Bố cục được kiểm tra qua thuộc tính HMI; ảnh xem trước GDI dùng số liệu mẫu từ event HMI. Lần căn chỉnh này không chạy lại Edge vì duyệt tự động chặn khởi chạy (`blocked by policy`). Nextion Editor Compile **0 Errors, 0 Warnings**, firmware size **6.972.888 byte**. RTC giữ hai Save handler, không reset lúc boot. Chưa nạp phần cứng.

Chi tiết: [preparation-ui.md](../../analysis/preparation-ui.md), [metadata](preparation-build.json), [ảnh xem trước HMI](preparation-preview.png), [log compile](../preparation-editor.log). Bản function_audit trước đó được giữ làm lịch sử.
