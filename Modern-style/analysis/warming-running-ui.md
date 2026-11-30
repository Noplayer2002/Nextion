# Tái cấu trúc UI — 17/11/2026

Yêu cầu: chỉ hai màn hình chính Warming/Running; Warming có Info, kết nối ngoại vi; bên trái Internet, bên phải Settings.

Đã thực hiện: bỏ menu lục giác; Warming có nhiệt độ bể lớn, ảnh mức nước, mục tiêu làm ấm, trạng thái LPC và dải USB1/USB2/barcode. Internet và Settings mở từ hai thẻ bên trái/phải. Settings tập trung Date & Time, History, Device information, Calibration nâng cao. Running giữ Zone A/B, timer, Manual/Timed, cài phiên và barcode dạng trang phụ. Những trang con quay về đúng màn hình cha.

Chưa tự đổi màn hình theo FSM vì yêu cầu chưa định nghĩa luồng chuyển trạng thái. W31 chỉ đổi trạng thái thiết bị. Giữ W12, W1E, W13 tạm bỏ qua và hai Save handler RTC.

HTML được kiểm tra bằng9 kịch bản DOM (jsdom), không lỗi runtime/resource.70 test Node đạt. Native HMI21page checksum hợp lệ; ba nền chính+metadata được tạo bằng GDI từ hình vector/code, không phải screenshot trình duyệt. Các nền trang phụ cũ được giữ. Edge thử nghiệm bị automatic approval review chặn, reason: blocked by policy; không có lý do cụ thể khác. Chưa kiểm tra tương tác bằng trình duyệt hoặc UART trên màn hình thật.

Không thay đổi firmware/không nạp máy. RUN/STOP và History vẫn có giới hạn như bản trước.
