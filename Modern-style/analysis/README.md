# Phân tích và dữ liệu kiểm tra

| File/thư mục | Dùng để làm gì | Có thể bỏ không? |
| --- | --- | --- |
| [function-map-audit.md](function-map-audit.md) / [JSON](function-map-audit.json) | Rà vị trí function trong HMI, lỗi W12 và bằng chứng trước/sau | Giữ cùng bản HMI hiện tại |
| [ascii-protocol.md](ascii-protocol.md) | Contract UART và mapping hiện tại | Giữ tài liệu chuẩn |
| [nextion/project.json](nextion/project.json) | Metadata HMI gốc cho builder | Không xóa khi còn dùng hmi-core |
| nextion/inspect-hmi.cjs | Đọc lại HMI gốc để tạo metadata | Giữ công cụ |
| ascii-protocol-qa/ | Ba luồng Error/Warming/Ready thực từ C bridge và manifest hash | Tests ascii-native cần các file này |
| [cleanup-plan.json](cleanup-plan.json) | 56 file đã được rà để xóa | Giữ đến khi xử lý danh sách |
| [cleanup-report.json](cleanup-report.json) | Trạng thái dọn thực tế | Hiện ghi chưa xóa do automatic review chặn |

Các ghi chú lịch sử về Zone A/B, W1E và những lần đổi màn hình đã được tổng hợp vào README/protocol hiện tại. Chúng nằm trong danh sách xóa; không lấy các bản lịch sử làm contract hiện hành.

## Metadata template

Từ thư mục dự án:

~~~powershell
node analysis/nextion/inspect-hmi.cjs
~~~

Công cụ đọc ../may_ra_dong.HMI gốc. Không chạy lên bản HMI mới để thay template nếu chưa rà lại hmi-core và builder.

## Fixture UART từ C thật

Tests chạy các byte trong c-bridge-error.uart / c-bridge-warming.uart / c-bridge-ready.uart bằng event code native. Manifest lưu hash của fixture, source C và header. Nếu sửa C bridge rồi tests yêu cầu regenerate, dùng Tiny C Compiler host có trên máy:

~~~powershell
$env:TCC = 'C:\duong-dan\tcc.exe'
node hmi-export/tools/generate-ascii-fixture.cjs 'C:\Users\Noplayer\Documents\PlatformIO\Projects\test1'
~~~

Không cần compiler ARM hoặc nạp phần cứng để tạo fixture. Generator hiện kỳ vọng 44 khung trong một vòng có đủ trường. Những byte này kiểm tra transport/parser và thời điểm xử lý, không chứng minh các cảm biến/ngoại vi đã hoạt động trên thiết bị thật.
