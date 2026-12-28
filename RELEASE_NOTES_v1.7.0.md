## TV PC 1.7.0

- **PIN bảo vệ** khóa PWA, lệnh TV, tác vụ PC, nhật ký và cài đặt. Dùng PIN riêng 8–12 số để mở 15 phút. Nhấn **Khóa** để khóa ngay. PIN bảo trì cũ không tự chuyển thành PIN bảo vệ.
- **HTTPS** · Đặt chứng chỉ PEM khớp địa chỉ truy cập và được iPhone tin cậy tại `%LOCALAPPDATA%\TV-PC\https\cert.pem`, đặt khóa riêng tương ứng tại `key.pem` cùng thư mục. Khởi động lại TV PC, quét lại QR và ghép đôi qua HTTPS. Không bỏ qua cảnh báo chứng chỉ. Các biến TVPC_TLS_CERT và TVPC_TLS_KEY được ưu tiên nếu đã cấu hình.
- **Thiết lập** · Mở **Máy tính → Cài đặt** trên iPhone, xác thực bằng **PIN → Mã cài đặt** từ TV một lần. Chọn **Đặt PIN bảo vệ** hoặc **Đổi hoặc xóa PIN**, bật **Bảo vệ toàn bộ remote bằng PIN**, nhập hai lần rồi lưu. Cũng có thể đặt tại http://localhost:8547/remote#pc trên PC đã bật HTTPS.
- **Tương thích** · HTTP qua LAN chỉ dùng mã một lần khi chưa bật TLS. Khi đã cấu hình TLS, các yêu cầu điều khiển từ LAN phải qua HTTPS. Tự động hóa Windows dùng tệp EXE, CMD, BAT hoặc PS1 trên PC. Chọn lại tệp nếu trước đây nhập chuỗi lệnh kèm tham số.
- **Phạm vi** · PIN bảo vệ giao diện remote. Tài khoản Windows tại PC, YouTube Cast và DIAL hoạt động riêng. Không mở cổng ra Internet.
