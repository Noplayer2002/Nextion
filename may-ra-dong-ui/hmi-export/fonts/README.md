# Font Nextion

Các file ZI hiện tại dùng **Segoe UI Semibold**, gồm 95 ký tự ASCII in được (32–126), chống răng cưa 3 bit. Nội dung dynamic trên HMI dùng tiếng Anh/ASCII; ký hiệu độ và một số nhãn nằm trong ảnh nền. Font hiện tại chưa cung cấp đầy đủ tiếng Việt Unicode.

## File và resource ID

| File source | Chiều cao cell | Tên resource trong HMI | Font ID ở manifest hiện tại |
| --- | ---: | --- | ---: |
| SegoeUI18.zi | 18 | 5.zi | 3 |
| SegoeUI24.zi | 24 | 6.zi | 4 |
| SegoeUI32.zi | 32 | 7.zi | 5 |
| SegoeUI72.zi | 72 | 8.zi | 6 |
| SegoeUI88.zi | 88 | 9.zi | 7 |
| SegoeUI48.zi | 48 | 10.zi | 8 |

Builder còn giữ ba resource font gốc ở đầu manifest. Font ID là vị trí trong manifest, không phải con số ở tên file; không đổi thứ tự bảng nếu chưa cập nhật các field tương ứng. Chiều cao cell gồm khoảng dòng nên chiều cao phần glyph nhìn thấy nhỏ hơn giá trị này.

Metadata: [fonts.json](fonts.json). Giữ sáu ZI và metadata để dựng HMI từ tài nguyên có sẵn; không bắt buộc tái tạo font trong mỗi lần build.

## Tái tạo trên Windows

Cần font Segoe UI Semibold có trên máy, PowerShell và System.Drawing. Từ thư mục may-ra-dong-ui:

~~~powershell
.\hmi-export\tools\rasterize-ui-fonts.ps1
node hmi-export/tools/build-ui-fonts.cjs
node hmi-export/tools/build-current-hmi.cjs
~~~

Bước đầu tạo rasterized.json; bước Node tạo ZI, fonts.json và font-preview.png. Builder font đọc header/codec fixture từ HMI gốc theo hmi-core, không cần thư mục unpacked. Đường dẫn file gốc từ fonts/ là [../../../may_ra_dong.HMI](../../../may_ra_dong.HMI).

Generator kiểm tra glyph đã decode với pixel nguồn đã lượng tử hóa và so pixel count với font Nextion gốc. font-preview.png là bản xem glyph đã decode từ ZI, không phải ảnh GDI đầu vào. Hai file rasterized.json và preview là đầu ra tạo khi cần, không phải điều kiện để dựng HMI nếu đã có ZI.

Sau thay font, mở HMI và Compile trong Nextion Editor. Compile thành công không thay cho kiểm tra chữ dài, dấu âm, số nhiều chữ số và vị trí field trên màn hình thật.
