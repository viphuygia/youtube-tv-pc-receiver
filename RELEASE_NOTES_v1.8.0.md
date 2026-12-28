## TV PC 1.8.0 · Bảng điều khiển Windows

Mở **Máy tính → Tác vụ** để xem thời gian Windows đã chạy và ba nút điều khiển. Task Manager và File Explorer mở trên màn hình PC. Không truyền màn hình hoặc tệp về iPhone.

- **Khởi động lại** cần xác nhận tên máy. TV PC đếm ngược 30 giây, có nút hủy. Khóa phiên, thu hồi quyền, thoát TV PC hoặc đổi danh sách tác vụ trong lúc chờ sẽ hủy yêu cầu. Không ép đóng ứng dụng. Windows có thể yêu cầu xử lý tài liệu chưa lưu. Lệnh đã chuyển cho Windows không thể hủy bằng remote.
- **Trước khi khởi động lại**, lưu công việc và kiểm tra camera. Đăng nhập lại Windows để ứng dụng trong mục khởi động cùng máy chạy. Không có bảo đảm máy sẽ tự đăng nhập hoặc ứng dụng camera tự mở lại.
- **Quyền điều khiển Windows** yêu cầu ghép đôi qua HTTPS và mở quyền cài đặt từ iPhone. Có thể dùng mã cài đặt trên TV hoặc PIN bảo vệ. HTTP qua LAN không mở ba nút này. Trên PC, dùng localhost để thao tác trực tiếp.
- **Máy tính → Cài đặt → Thiết bị & bảo mật** hiển thị thời gian ghép đôi và cho ngắt từng thiết bị. Khi phát hiện lần ghép mới, PWA hiển thị thông báo trong ứng dụng. Không gửi push khi đã đóng.
- **Khóa khi rời PWA** là tùy chọn riêng trên từng trình duyệt đã bật PIN bảo vệ. Khi xuống nền, giao diện khóa và gửi yêu cầu khóa tới PC. Nếu bị ngắt mạng hoặc iOS dừng ứng dụng, máy chủ có thể chỉ khóa khi phiên hết hạn.
- **Passkey** cần PIN bảo vệ, trình duyệt tương thích và tên miền HTTPS nội bộ được iPhone tin cậy. Cấu hình TVPC_TLS_HOST trùng tên trên chứng chỉ, bảo đảm tên phân giải về PC rồi quét QR và ghép đôi lại. Không đăng ký với địa chỉ IP. Trong 2 phút sau khi mở quyền, chọn **Đăng ký passkey**. Khi mở khóa, hệ điều hành có thể dùng Face ID hoặc phương thức xác thực khác. Đổi PIN sẽ gỡ liên kết tất cả passkey trên PC. Mỗi phiên ghép đôi chỉ liên kết một passkey.

[Hướng dẫn HTTPS và PIN](https://github.com/viphuygia/youtube-tv-pc-receiver/blob/v1.8.0/REMOTE.md)
