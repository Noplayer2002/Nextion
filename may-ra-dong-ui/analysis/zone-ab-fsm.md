# Khôi phục Zone A/B và trạng thái chỉ theo LPC – 24/10/2026

Yêu cầu mới của người dùng thay thế các điều kiện Ready/Error trong các báo cáo
ngày 23/10. Bản HMI: `hmi-export/build/may_ra_dong_ui_zone_ab_fsm.HMI`.

## Run monitor

- Khôi phục hai thẻ **Zone A · 01–08** và **Zone B · 09–16**.
- Cả hai dùng dải màu UI ban đầu; mở chi tiết đúng nhóm 8 barcode và đúng zone.
- Không hiển thị Water/PT100 hoặc Board/DS18B20 như tên hai ngăn.
- Cập nhật 30/10: W12 là nhiệt độ bể, W13 tạm không sử dụng; không gán hai số đo này thành nhiệt độ ngăn.
- Test1 hiện chưa có bản tin riêng cho hai zone, nên số đo zone phần cứng là `--`.
  Các ô mô phỏng Zone A/B của HTML độc lập với Water và Board.

## Ready/Error chỉ theo W31

| FSM nhận hợp lệ qua W31 | Chỉ báo |
|---|---|
| Chưa nhận | Error |
| 0000 Standby | Ready |
| 0001 Init | Error |
| 0002 Running | Ready |
| 0003 Error | Error |
| 0004 End | Ready |

W31 Standby một mình đủ để Ready, kể cả trong trang Boot. W12, W32, W33,
nhiệt độ, cờ cảm biến và tuổi dữ liệu không làm thay đổi chỉ báo Ready/Error.
Khi không có W31 mới, giữ trạng thái FSM cuối. Các chỉ báo mạng và ô số đo có
thể đánh dấu dữ liệu chưa có/quá hạn riêng; chúng không sửa trạng thái thiết bị.

Vẫn kiểm tra cấu trúc/LRC của W31; khung lỗi hoặc giá trị ngoài FSM 0–4 bị bỏ qua.
Mặc định Error chỉ vì chưa có FSM, không phải kết luận LPC đang gặp sự cố.
HMI không dùng mã lỗi W32 để tự giữ Error nữa.

Không thay đổi firmware Test1, Safety_Check, PID hoặc logic điều khiển tải.
LPC quyết định các điều kiện an toàn và phát W31 tương ứng. Giao tiếp `:W…`
115200/recmod=1, Network, Calib, USB, barcode và editor RTC được giữ.

## Kiểm tra

- 64 test Node đạt, gồm trạng thái chỉ theo W31 và luồng C bridge → parser HMI.
- 14 kịch bản protocol browser và 7 nhóm luồng UI/RTC đạt; không có lỗi JS.
- Nextion Editor compile **0 Errors, 0 Warnings**, reported firmware size
  6.988.572 byte. Log `hmi-export/zone-ab-fsm-editor.log`.
- Chưa nạp hoặc chạy thử trên thiết bị thật.
