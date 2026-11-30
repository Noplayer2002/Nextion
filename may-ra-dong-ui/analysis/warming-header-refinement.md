# Điều chỉnh Warming / Start — 17/11/2026

Yêu cầu: dọn nội dung lặp trên taskbar, chỉ để status/time/Wi-Fi, bỏ dải trạng thái dưới, màu Warming vàng, Start nổi bật và mở bằng tín hiệu LPC.

Theo câu trả lời của người dùng, sẽ có function riêng cho Warming hoàn tất; không dùng W31=0000. Vì chưa có mã, Start khóa ở cả HTML/HMI và đường Run phụ, không suy diễn theo nhiệt độ. Chỉ cần cập nhật dispatcher + canStart khi người dùng chốt FC và payload; chưa tự đặt function mới.

Đã dựng lại ba background chính và thêm clean-header 800×63 phủ header cũ trên mọi trang Nextion. Text header crop từ clean-header để không khôi phục label WATER/USB cũ. Hình bể dùng ảnh vector chung, 4 màu theo W12 và mức W1E; không nhiệt độ thì neutral. Mốc 37°C thuộc vàng, 40°C vẫn vàng, trên 40°C đỏ; không sinh lỗi.

Kiểm tra: 75 Node test, 7 DOM scenario, không runtime/resource error. HMI compile 0 lỗi/0 cảnh báo; 2 Save RTC giữ nguyên. Chưa kiểm thử phần cứng, chưa đổi firmware. Xem build/LATEST.md và warming-start-build.json.
