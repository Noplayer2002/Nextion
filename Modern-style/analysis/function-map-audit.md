# Rà soát function HMI và sửa hiển thị W12

Cập nhật 18/11/2026. Bản hiện tại: [may_ra_dong_ui_function_audit.HMI](../hmi-export/build/may_ra_dong_ui_function_audit.HMI).

## Lỗi đã tái hiện

Trên bản source trước sửa, W12 đã giải mã đúng vào nhiệt độ bể nhưng ô số trên Control/Warming vẫn đòi rxAge của W31 <8 giây. Vì vậy gửi riêng W12 trong simulator không có W31 sẽ nhận được dữ liệu mà vẫn thấy `--`. W12 mới cũng bị ẩn nếu chỉ W31 đã cũ.

Bằng chứng chạy event code đọc từ HMI được dựng bằng source trước sửa: [trước](function-audit-before.json). Sau sửa: [sau](function-audit-after.json).

| Tình huống | Trước | Sau |
| --- | --- | --- |
| Chưa nhận W31, gửi W12=375 | Cache 375 nhưng số `--`, header Error | Số 37.5, header vẫn Error |
| Nhận W31=0005 | Số hiện khi heartbeat còn mới | Header Warming, số theo W12 |
| W31 cũ, gửi W12=382 mới | Cache 382 nhưng số `--` | Số 38.2, header giữ Warming |
| Không có W12 mới trong 8 giây | `--` | `--`; W31 mới không làm mới số đo |

## Vị trí các function

Các FC dưới đây là hex. Bảng đầy đủ kèm tên component, tọa độ, kích thước và hash nguồn HMI: [function-map-audit.json](function-map-audit.json).

| Function | Đích hiển thị / hành vi |
| --- | --- |
| W12 | Số nhiệt độ bể trong Control/Warming; màu phần nước khi có W1E hợp lệ |
| W14 / W15 | Zone A / B ở Running và đúng trang chi tiết tương ứng |
| W40 | Target temperature tại Control và Operating temperature trong Calib |
| W41 | Disinfection temperature trong Calib, không ghi đè Target |
| W42 / W43 / W44 | Fan / Maximum / Minimum trong Calib; đúng cả vị trí tile và mã Save |
| W45–W4C | Offset / R Cal của đúng bốn cảm biến, chỉ đọc |
| W4D–W4F | Kp / Ti / Td đúng thứ tự, chỉ đọc |
| W1A / W1B | Local IP / Subnet mask ở trang Network |
| W1C / W1D | TCP server IP / Port ở trang Network |
| W20 | Internet trên Control, Wi-Fi header, Wi-Fi/TCP/Cloud ở Network |
| W30 | Hai icon USB 1/USB 2; Native trước, CH376 sau |
| W1E | Hình mức nước bể 00–03 |
| W31 | Header mọi trang; chỉ 0000 mở Start, 0005 Warming, 0003 Error |
| W32 | Cache mã lỗi, chưa có ô mã lỗi riêng; không ghi đè W31 |
| W33 | Cache sensor mask; không chặn số W12 đã nhận hoặc đổi FSM |
| FC01–08 | Barcode Zone A, đúng ô 1–8 ở danh sách và chi tiết |
| FC09–10 | Barcode Zone B, đúng ô 9–16 ở danh sách và chi tiết |
| W11 / W13 | Bo mạch / bể đối chiếu: UI hiện vẫn bỏ qua theo contract |
| FC16 / W17 | Không có binding UI; W17 không sửa RTC |

Không phát hiện tráo W12 với W11/W14/W15 hoặc tráo W43 Maximum với W44 Minimum. Ô nhiệt độ trên hai trang chi tiết đã mở rộng để chứa số âm và đơn vị C. Các component đã kiểm tra không trùng tên hoặc vượt khung 800×480.

## Quy tắc cập nhật sau sửa

W12, W14, W15, W1E, W20 và W30 có tuổi dữ liệu riêng 8 giây. Mỗi function/nhóm chỉ được làm mới bởi bản tin hợp lệ của chính nó. Không cần W31 để số đo, mạng hoặc icon USB cập nhật. W31 vẫn là nguồn duy nhất của trạng thái máy và quyền Start; frame dữ liệu khác không tự tạo Ready/Error/Warming.

Native có các biến tuổi tách biệt: waterAge, zoneAAge, zoneBAge, levelAge, netAge, usbAge; rxAge dành riêng cho W31. Tên boardAge cũ không còn được dùng làm tuổi nhiệt độ bể. HTML dùng timestamp riêng tương ứng. Số đo native được render bởi timer 1000 ms; parser chạy 50 ms trên mọi trang.

Parser native cũng đã siết W1D tối đa 5 chữ số và giới hạn chiều dài số nguyên nhiệt độ khớp HTML. Không đổi mã FC, LRC, thang ×10, lệnh Save Operating hoặc firmware LPC/ESP32 trong lần này.

## Thử nhanh trong luồng RX UART của simulator

Gửi khung sau, dùng hai byte CR/LF thật ở cuối:

```text
:W1203375F5\r\n
```

Nhiệt độ bể phải thành 37.5 sau nhịp render tiếp theo, kể cả chưa có W31. Header có thể vẫn là Error cho tới khi nhận trạng thái LPC. Muốn thử riêng nhãn Warming, gửi thêm:

```text
:W31040005AF\r\n
```

Nếu chỉ phát một lần, số đo sẽ về `--` sau khoảng 8 giây; để thử liên tục, phát W12 định kỳ. W31 gửi đều không thay thế bản tin W12. Giá trị 37.5 hoặc -1.5 có dấu chấm là giá trị người dùng đọc, payload UART phải là 375 hoặc -15.

## Kiểm tra đã chạy

- 91 Node test, 0 fail/0 skip; 13 kịch bản DOM đạt.
- 7 test đọc trực tiếp component/event từ file HMI, kiểm tra đủ 22 page: nhiệt độ trước W31, Warming/Error, các nhóm hết hạn độc lập, tọa độ Network/Calib, 5 tile Save thực, 16 ô barcode, Zone A/B và frame phân mảnh qua chuyển trang.
- Nextion Editor compile: 0 Errors, 0 Warnings; reported firmware size 6.945.004 byte, 22 page.
- Hai Save handler RTC giữ nguyên, không đặt RTC lúc boot. Chưa nạp hoặc kiểm thử UART trên màn hình vật lý. Event runtime là kiểm tra mã đã đóng gói, không phải mô phỏng vẽ pixel của Nextion Debugger.

Log: [tests](../hmi-export/function-audit-tests.log), [DOM](../hmi-export/function-audit-dom.json), [compile](../hmi-export/function-audit-editor.log). Công cụ: [read-hmi.cjs](../hmi-export/tools/read-hmi.cjs), [hmi-bindings.test.cjs](../hmi-export/tools/hmi-bindings.test.cjs).

Đóng file HMI trong Nextion Editor trước khi chạy lại test đọc artifact; hoặc đặt NEXTION_AUDIT_HMI trỏ tới một bản nguồn đã đóng. File protocol7 trước đó đang được mở/khóa nên bằng chứng trước sửa dùng bản dựng lại từ source chưa sửa; không ghi đè bản người dùng đang mở.
