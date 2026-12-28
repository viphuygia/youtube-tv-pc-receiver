# Kiểm tra bảo mật TV PC 1.7.0

Phạm vi gồm rà soát mã, kiểm thử tự động trên Windows và thử giao diện Chrome mô phỏng iPhone trong môi trường riêng. Chưa đánh giá độc lập, chưa kiểm tra iPhone thật, Wi-Fi hay cấu hình Windows của PC camera.

## Đã kiểm tra

| Hạng mục | Kết quả |
|---|---|
| PIN bảo vệ | Chỉ thiết bị ghép đôi qua HTTPS được dùng PIN cố định để mở toàn bộ remote. PIN bảo trì cũ không được tự cấp thêm quyền. |
| Lưu trữ | Kiểm tra cấu hình thử không lưu PIN rõ. PIN mới dùng scrypt với salt ngẫu nhiên riêng, N=32768, r=8, p=3. |
| Giới hạn thử | Chặn sau 5 lần sai trong 15 phút, kể cả sau khi chạy lại máy chủ. Mã cài đặt dùng một lần trên TV cho phép khôi phục. |
| Thời hạn | Đồng hồ mô phỏng xác nhận phiên đã mở không được đổi PIN sau 2 phút và bị khóa sau 15 phút. |
| Phân quyền | Kiểm tra thiết bị chưa ghép, phiên bị thu hồi, đổi PIN, khóa thủ công và chặn tác vụ khi khóa. |
| Giao diện | Mô phỏng ghép đôi, xác thực trên TV, đặt PIN, khóa, mở lại, điều khiển âm lượng, khóa nhanh. Chứng chỉ tự ký chỉ dùng để thử; trình duyệt không đăng ký được service worker trong lần thử này. |
| Thư viện | npm audit không báo lỗ hổng đã biết tại thời điểm kiểm tra. |

Chạy lại bằng npm run lint, npm run test:pc và npm audit. Kiểm tra HTTPS cần OpenSSL, bao gồm bản đi kèm Git for Windows. Kiểm tra số bài bị bỏ qua trước khi kết luận.

## Rủi ro còn lại

- HTTP chưa mã hóa. Chỉ dùng kết nối HTTPS có chứng chỉ được tin cậy cho việc điều khiển PC. Không chuyển tiếp các cổng dịch vụ ra Internet.
- Windows, ứng dụng chạy trên localhost, tài khoản GitHub cung cấp bản cập nhật và tệp do chủ PC duyệt là các thành phần cần tin cậy. PIN PWA không khóa các thành phần này. Không chạy TV PC bằng tài khoản quản trị để mở rộng quyền.
- Người có quyền sửa tệp tác vụ có thể thay đổi nội dung thực thi. Chỉ chọn tệp trong thư mục được giới hạn quyền ghi. Nhật ký và đầu ra tác vụ có thể chứa dữ liệu riêng.
- YouTube Cast và DIAL là kênh riêng trên LAN. PIN không thay thế kiểm soát mạng hoặc khóa màn hình Windows.
- Bản này không cung cấp terminal quản trị từ xa. Xem REMOTE.md để cấu hình HTTPS, ghép đôi và thu hồi thiết bị.
