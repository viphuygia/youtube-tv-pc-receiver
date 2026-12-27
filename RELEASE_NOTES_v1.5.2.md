## TV PC Agent 1.5.2

Ghép đôi ngay trên màn hình TV, kể cả khi bạn chỉ có một iPhone.

1. Trong cửa sổ YouTube TV trên Windows, mở **Cài đặt** hoặc **QR Remote** ở góc trên bên phải.
2. Chọn **Tạo PIN** trong mục **Ghép đôi iPhone**.
3. Chuyển lại TV PC trên iPhone, nhập 6 số và bấm **Ghép đôi**.

PIN chỉ hiện sau khi bấm nút, có đồng hồ đếm ngược và tự ẩn khi ghép xong. Mã dùng một lần trong 2 phút, bị hủy khi tạo mã mới hoặc nhập sai 5 lần. PIN không nằm trong URL hay mã QR. Mã bảo trì vẫn tách riêng.

Nếu chỉ chạy máy chủ, bạn vẫn có thể mở http://localhost:8547/remote#pair trên PC để tạo mã. Dùng mạng riêng tin cậy vì HTTP mặc định chưa mã hóa.

**Cập nhật** — Bản Git dùng nút Cập nhật trên TV. Với EXE, thoát TV PC rồi chạy bộ cài mới. Với ZIP, dừng máy chủ và giải nén đè vào thư mục cũ. Bộ cài Windows x64 chưa ký số.
