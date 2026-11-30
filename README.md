# Nextion — máy rã đông

Workspace đang dùng: [may-ra-dong-ui.code-workspace](may-ra-dong-ui/may-ra-dong-ui.code-workspace).

| Cần làm gì | Mở ở đâu |
| --- | --- |
| Xem hướng dẫn và tình trạng dự án | [README dự án](may-ra-dong-ui/README.md) |
| Xem UI HTML | [index.html](may-ra-dong-ui/nextion-html/index.html) |
| Mở HMI hiện tại trong Nextion Editor | [may_ra_dong_ui_function_audit.HMI](may-ra-dong-ui/hmi-export/build/may_ra_dong_ui_function_audit.HMI) |
| Xem kết quả compile | [LATEST.md](may-ra-dong-ui/hmi-export/build/LATEST.md) |
| Xem protocol UART | [ascii-protocol.md](may-ra-dong-ui/analysis/ascii-protocol.md) |

[may_ra_dong.HMI](may_ra_dong.HMI) là bản gốc và là đầu vào bắt buộc của builder. Giữ nguyên file này cùng bản HMI hiện tại. Source HTML, parser, tài nguyên, kiểm thử và công cụ dựng lại nằm trong may-ra-dong-ui.

Firmware quản lý riêng tại C:\Users\Noplayer\Documents\PlatformIO\Projects\test1 và May_ra_dong_ver0.3. Thư mục Nextion không phải project firmware PlatformIO.

## Dọn dẹp ngày 17/11/2026

Đã lập [danh sách 56 file cũ](may-ra-dong-ui/analysis/cleanup-plan.json), khoảng 239 MiB: HMI thử/cũ, metadata và ảnh/log thay thế, QA dùng menu cũ, SVG dư. Lệnh xóa của agent bị duyệt tự động chặn với thông báo “blocked by policy”; chưa có file nào bị xóa trong lần này. Xem [báo cáo](may-ra-dong-ui/analysis/cleanup-report.json).

Đã chuẩn bị [script dọn thủ công](may-ra-dong-ui/hmi-export/tools/cleanup-workspace.ps1). Hướng dẫn xem trước và chạy ở README dự án. Những HMI phiên bản cũ còn nằm trong build cho tới khi danh sách này được xử lý; dùng đúng file warming_fsm ở bảng trên.
