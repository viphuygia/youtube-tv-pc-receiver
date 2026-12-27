## TV PC Agent 1.5.0

- Dùng remote trên iPhone, thêm vào Màn hình chính và ghép đôi bằng mã dùng một lần.
- Theo dõi CPU, RAM, GPU, nhiệt độ khi có cảm biến, ổ đĩa, số màn hình, trạng thái cửa sổ camera và nhật ký Windows.
- Mở ứng dụng đã chọn trên PC và xem kết quả trong terminal giới hạn của TV PC.
- Quản lý từng ứng dụng WinGet và bản vá Windows Update bằng mã bảo trì riêng. Không tự động cập nhật hàng loạt.

### Chọn cách cập nhật

- **Máy dùng Git ở commit 0d259f5** — Mở Cập nhật từ GitHub, chọn Kiểm tra lại rồi Cập nhật và khởi động lại. Giữ kết nối mạng trong lúc cài thư viện. Nếu có chỉnh sửa cục bộ, hãy sao lưu trước.
- **Máy đã cài bằng EXE** — Thoát TV PC rồi chạy bộ cài Windows x64 bên dưới để thay máy chủ đã đóng gói.
- **Máy xem camera** — Giải nén gói TV-PC-Windows-x64-v1.5.0.zip vào thư mục riêng và chạy TV-PC.cmd. Không chạy hai bản cùng cổng. Gói này kèm Node.js và không tự mở cửa sổ TV toàn màn hình.

### Ghép đôi sau khi nâng cấp

Mở http://localhost:8547/remote#pair trên PC. Quét QR bằng iPhone cùng Wi-Fi, thêm remote vào Màn hình chính rồi mở biểu tượng TV PC và nhập mã do PC tạo. Điện thoại phải ghép đôi lại. Phím tắt iOS cũ gọi API bằng GET cần chuyển sang Mở URL với đường dẫn /remote#hide.

HTTP mặc định chưa mã hóa. Chỉ dùng trong mạng riêng tin cậy, không chuyển tiếp cổng ra Internet. Bộ cài chưa ký số. Xem [hướng dẫn remote](https://github.com/viphuygia/youtube-tv-pc-receiver/blob/v1.5.0/REMOTE.md) và [hướng dẫn camera và bảo trì](https://github.com/viphuygia/youtube-tv-pc-receiver/blob/v1.5.0/CAMERA.md).
