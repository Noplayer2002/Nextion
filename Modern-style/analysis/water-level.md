# Mức nước W1E — 30/10/2026

W1E đã tồn tại trong Protocol_SendWaterLevel của Test1 để gửi UART2; không trùng ý nghĩa.

- Payload đúng hai ký tự ASCII: 01 / 02 / 03. Giữ hỗ trợ 00 (cạn) vì LPC có trạng thái này.
- Ví dụ mức 01: :W1E020128\r\n, gồm LEN=02, LRC=28.
- HTML và HMI dùng biểu tượng bể nước 52×44 bên phải WATER; 01/02/03 tương ứng 1/3, 2/3, đầy. Không hiện mã số LVL. Giữ Zone A/B.
- Chưa nhận hoặc W1E/W31 quá 8 giây: biểu tượng bể xám. Chỉ W1E hợp lệ làm mới tuổi mức nước.
- W1E không quyết định Ready/Error, vẫn chỉ W31. Không dùng W13 kiểm tra lỗi.
- Sửa HMI_LiveData, main.c và hmi_bridge.c trong PlatformIO test1 để truyền water_level thực qua UART1. Thêm slot cuối, vòng snapshot 44 slot × 20 ms = 880 ms. UART2 không thay đổi.
- Đồng thời sửa tham chiếu protocolBoardReceived còn sót trong HTML từ lần đổi W12: nhiệt độ bể dùng protocolWaterReceived và không bị mask W33 chặn.

67 kiểm thử Node đạt, gồm byte UART thực từ C bridge. Build LPC thành công. HMI 20 trang compile 0 Errors, 0 Warnings, firmware size 7,010,680 byte. Chưa nạp thiết bị.

Edge thử nghiệm bị duyệt tự động chặn: blocked by policy, không có lý do cụ thể; chưa chạy QA trình duyệt.
