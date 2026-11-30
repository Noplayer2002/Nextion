## Chỉnh Calib / Operating — 18/11/2026

Chạm một giá trị Operating để mở editor. Save gửi đúng một khung :W qua UART1, Cancel/Back không gửi. Chỉ năm trường W40 Operating temperature, W41 Hot temperature, W42 Fan setpoint, W43 Maximum temperature và W44 Minimum temperature được sửa. Sensors/PID vẫn chỉ hiển thị.

Payload gồm đúng 4 ký tự ASCII, scale ×10: 37,5 → 0375; -1,5 → -015. Giới hạn biểu diễn -99,9 đến 999,9 và một chữ số thập phân là giới hạn của wire format, không phải dải vận hành được khuyến nghị cho máy.

UI giữ giá trị đã xác nhận; sau Save chờ LPC trả lại cùng FC/giá trị trong khoảng 3 giây. Khung cũ/khác trường/sai LRC không xác nhận; timeout hiển thị No confirmation. Retry. Không tự retry. Protocol không có transaction ID: đây là xác nhận theo readback, không phải một ACK mới.

**Cần nạp firmware LPC mới** để UART1 nhận được các lệnh này. Source ở Documents/PlatformIO/Projects/test1: hmi_command.c/.h, protocol_lpc.c và defrost_config.h. HMI TX đi vào LPC RXD1 P0.16; HMI RX nhận từ TXD1 P0.15, cùng GND. Build mới nằm ở .pio/build/lpc1768/firmware.bin; chưa nạp thiết bị.

W40 cập nhật sp_t_operator, W41 cập nhật sp_t_hot — source LPC hiện dùng W41 làm ngưỡng bảo vệ nhiệt bể. W42–W44 nhận và lưu vào sp_fan/t_max/t_min; chưa thêm thuật toán fan hoặc quy tắc min/max mới. Các giá trị hiện lưu RAM và cache, chưa ghi EEPROM. ESP32 vẫn có thể ghi đè bằng bản cấu hình gửi sau; chưa bổ sung đồng bộ lưu cấu hình lên ESP32/Cloud.

HTML chỉ tạo khung TX xem thử qua event nextion:tx và log phía ngoài màn hình; không mở UART phần cứng. Native HMI phát UART thật khi Save. Target temperature trên Control vẫn lấy W41/sp_t_hot.

Kiểm tra ngày 18/11/2026: 81 Node test (bao gồm giải mã C thật nhận khung sinh bởi event code HMI), 10 kịch bản DOM đạt; PlatformIO LPC build thành công; native HMI 22 trang compile 0 lỗi/0 cảnh báo. Chưa thử UART trên phần cứng.
