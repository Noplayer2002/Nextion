# Tài nguyên để dựng HMI

Builder đọc PNG trong thư mục này cùng [views.json](views.json). Đây là đầu vào dựng source HMI, không phải toàn bộ là ảnh chụp trạng thái UI đang chạy.

| Nhóm | Nội dung |
| --- | --- |
| home / monitor / settings | Nền ba bố cục chính, dựng từ vector/GDI |
| cal_edit | Nền editor Operating, nhãn/nút là component native |
| clean-header | Ảnh 800 × 63 phủ nhãn header cũ trên mọi page |
| datetime, network, cal_*, boot, info, history, setup*, barcode, detail_*, rtc_* | Nền trang phụ đã xuất trước, builder vẫn cần |
| usb_0_* / usb_1_* | Hai bộ ảnh ngoại vi: unknown, empty, flash, barcode |
| wifi_0 / wifi_1 | Wi-Fi off/on |
| warming-level-* | Hình bể 104 × 88: chưa biết, trung tính và bốn màu nhiệt độ |
| water-level-* | Resource mức nước cỡ nhỏ được giữ trong thứ tự manifest |
| water-level-preview | Bản xem nhanh năm trạng thái màu, không được nhúng làm page |
| views.json | Tọa độ field/hotspot và biến thể page; gồm 18 web view trước ba RTC editor và một editor Operating |

Không suy ra file dư chỉ vì icon nhỏ hiện không nằm trên taskbar: builder và các phép tính resource ID vẫn giữ chúng trong manifest. Muốn bỏ cần cập nhật danh sách resource và các offset trong builder/native-data trước.

Tái tạo sau khi đổi icon/bố cục, từ may-ra-dong-ui:

~~~powershell
.\hmi-export\tools\build-water-icons.ps1
.\hmi-export\tools\render-main-screens.ps1
node hmi-export/tools/build-current-hmi.cjs
~~~

Renderer ba bố cục không tái tạo các nền trang phụ. Giữ các PNG đó hoặc dùng exporter với browser CDP dành riêng nếu cần xuất lại. Field dynamic như trạng thái/nhiệt độ/RTC có thể trống trên PNG nền vì được đặt bằng component native khi dựng HMI.
