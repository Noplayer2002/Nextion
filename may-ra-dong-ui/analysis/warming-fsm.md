# Warming / Ready — W31

Chốt ngày 18/11/2026: W31=0005 là Warming; Standby cũ W31=0000 là Ready và cho phép Start. Không dùng 0006.

| W31 | Header | Start / Run mới |
| --- | --- | --- |
| Chưa nhận | Error, đỏ | Khóa |
| 0000 | Ready, xanh | Mở |
| 0001 | Initializing, vàng | Khóa |
| 0002 | Running | Khóa |
| 0003 | Error, đỏ | Khóa |
| 0004 | Ready (End theo contract cũ) | Khóa; LPC về 0000 để cho mẻ mới |
| 0005 | Warming, vàng | Khóa |

Khung Test1 thực, gồm LRC và CRLF:

~~~text
:W31040005AF\r\n   Warming
:W31040000B4\r\n   Ready
:W31040003B1\r\n   Error
~~~

Header và quyền Start chỉ theo W31 hợp lệ cuối cùng. Nhiệt độ W12, mức nước W1E, W32, sensor mask và mạng không tạo thêm điều kiện. Frame sai LRC/độ dài hoặc mã ngoài 0000–0005 không ghi đè trạng thái. UART im lặng giữ FSM cuối cùng; cơ chế hết hạn số đo/ngoại vi vẫn độc lập.

Native dispatcher tính lại warmActive/warmDone ở mỗi W31; mọi handler Start/Run kiểm tra trực tiếp devState==0, nên Ready cũ không thể vượt qua Warming/Error mới. HTML cập nhật cả quyền Run ở Setup và Barcode khi nhận trạng thái, không xóa bản nháp thời lượng. Manual/Timed vẫn là mô phỏng, chưa có lệnh RUN/STOP xuống LPC.

## Phía LPC

Test1 đã có hằng protocol STATE_WARMING=0005 trong include/defrost_config.h. Protocol_SendFsmState và snapshot UART1 hiện có truyền nguyên mã trạng thái, không cần đổi format/LRC. Tại điểm chuyển trạng thái trong logic điều khiển LPC, phát STATE_WARMING khi bắt đầu làm ấm và STATE_STANDBY khi đã sẵn sàng. Snapshot UART1 đọc g_machine.fsm_state, nên trạng thái trong máy và trạng thái phát phải thống nhất.

Lần cập nhật này **không thêm chu trình điều khiển heater/pump hoặc điều kiện hoàn tất làm ấm** vào FSM_Process. Main hiện vẫn tự đi Init → Standby sau tự kiểm tra. Hằng protocol không tự làm máy đi qua Warming. LPC quyết định tiêu chí chuyển trạng thái; HMI không tự đoán tiêu chí này.

## Bản bàn giao

- [may_ra_dong_ui_warming_fsm.HMI](../hmi-export/build/may_ra_dong_ui_warming_fsm.HMI): 22 trang, giữ editor Operating và RTC.
- Compile Nextion: 0 Errors, 0 Warnings; firmware size 6.926.040 byte.
- 81 Node test và 11 kịch bản DOM đạt. Fixture C thật bổ sung snapshot Warming, chạy qua event code HMI và trở lại Ready.
- Test1 PlatformIO build thành công; binary giữ cùng SHA256 với bản Operating trước đó vì chỉ bổ sung khai báo protocol. Chưa nạp hoặc thử UART trên thiết bị thật.
