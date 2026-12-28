# TV PC trên máy xem camera

## Mở nhanh

1. Giải nén toàn bộ gói vào một thư mục riêng có quyền ghi trên Windows x64. Chạy **TV-PC.cmd**. Giữ cửa sổ máy chủ mở. Ctrl+C để dừng. Không chạy đồng thời hai bản trên một PC.
2. Mở [trang ghép đôi](http://localhost:8547/remote#pair) trên PC, quét QR bằng iPhone cùng mạng riêng, thêm vào màn hình chính rồi mở lại từ biểu tượng. Tạo mã trên PC và nhập vào điện thoại. Mỗi máy có IP và khóa riêng.
3. Mở **Máy tính → Tài nguyên → Theo dõi máy xem camera**. Chọn ứng dụng camera và số màn hình mong đợi. Chọn 2 nếu đây là máy hai màn hình. Nếu bạn dùng trình duyệt, trạng thái chỉ phản ánh tiến trình trình duyệt. Không kiểm tra được hình bị đứng, camera mất tín hiệu hay tab cụ thể.
4. Chỉ bấm **Bật TV** khi bạn muốn mở cửa sổ YouTube. Máy chủ vẫn nhận Cast qua DIAL. Chỉ dùng trong mạng riêng tin cậy. HTTP mặc định chưa mã hóa. Xem REMOTE.md về TLS.

## Lưu cấu hình chung trên PC từ 1.7.1

Trong **Máy tính → Tài nguyên**, lưu lựa chọn ứng dụng và số màn hình một lần nếu trước đây chỉ đặt trên iPhone. Trong **Ổ đĩa**, lưu ổ dùng để tính, số luồng và tốc độ mỗi luồng. Các thông số này chỉ phục vụ theo dõi và ước tính dung lượng, không thay đổi đầu ghi.

Để lưu từ iPhone, mở quyền cài đặt bằng PIN hoặc mã cài đặt từ TV. Nếu thiết bị khác vừa lưu cùng mục, bản nháp được giữ lại. Chọn tải lại để bỏ bản nháp và nhận giá trị mới trên PC.

## Dữ liệu

- Khi tab Máy tính hiển thị, các máy khách dùng chung một lần đo CPU, GPU, RAM, mạng, I/O và các tiến trình theo nhóm mỗi khoảng 15 giây. Bộ đếm mạng có thể tính cả card ảo. RAM của từng tiến trình là working set và có thể chứa vùng dùng chung.
- Nhiệt GPU lấy từ nvidia-smi. Nhiệt CPU lấy từ LibreHardwareMonitor hoặc OpenHardwareMonitor nếu có WMI. Nhiệt ổ lấy từ bộ đếm độ tin cậy Windows nếu truy cập được. Dấu gạch ngang hoặc thông báo thiếu cảm biến là không có số đo. Không cài driver để lấy dữ liệu.
- Ổ đĩa phân biệt phân vùng vật lý và ổ khác. Ước tính lưu camera dùng bitrate Mbps × số camera × 86400 / 8, dành 10% dung lượng ổ làm dự phòng. Không cộng dung lượng ổ ảo vào ổ máy. Không quét nội dung thư mục hoặc tự xóa tệp.
- Nhật ký lấy tối đa 20 sự kiện mỗi nguồn System và Application trong 7 ngày, mức 1–3. Chỉ trích dòng đầu, giới hạn 240 ký tự, có lọc một số thông tin nhạy cảm. Vẫn có thể có dữ liệu riêng tư. Chỉ ghép đôi thiết bị tin cậy.
- Không thu ảnh camera. Không tự di chuyển cửa sổ khi mở bảng giám sát. Tùy chọn theo dõi lưu trong trình duyệt và chỉ cảnh báo khi bảng điều khiển đang mở.

## Bảo trì

Trong Máy tính → Phần mềm trên PC, chọn **Đặt PIN bảo trì** để dùng lại trên iPhone hoặc **Tạo mã bảo trì một lần**. Mã dùng một lần trong 2 phút, tối đa 5 lần nhập. Trên điện thoại đã ghép đôi, nhập mã để mở quyền 15 phút. Chọn đúng gói và kiểm tra tên, ID trước khi xác nhận. Thay đổi danh sách tác vụ hoặc thiết bị sẽ khóa lại quyền. Quản trị tại localhost không cần mã. Quyền này áp dụng cho quản lý phần mềm, không thay đổi quyền chạy các tệp được PC duyệt trước.

WinGet cần App Installer có nguồn winget. Danh sách chỉ gồm ứng dụng ghép được với ID và phiên bản. Tìm kiếm trả tối đa 25 mục. Không tự chấp thuận giấy phép, không ép đóng ứng dụng hay cho phép WinGet tự khởi động lại. Trình cài có thể yêu cầu UAC, đóng ứng dụng hoặc yêu cầu khởi động lại. Gỡ ứng dụng có thể mất dữ liệu. Chọn giờ bảo trì để tránh gián đoạn ghi hình.

Windows Update quét khi nhấn nút. Chỉ hỗ trợ cài từng bản vá phần mềm đã chấp nhận điều khoản, không cần nhập liệu và không đang chờ khởi động lại. Nếu thiếu quyền, hãy xử lý trực tiếp trong Windows Update. Không chạy dịch vụ dưới quyền quản trị chỉ để vượt giới hạn này. Danh sách bản vá lưu tạm 5 phút, ứng dụng 90 giây, phiếu xác nhận 10 phút. Lịch sử bảo trì giữ 20 lượt gần nhất trong bộ nhớ.

## Nên dùng thêm gì

- Với hai màn hình xem trực tiếp, ưu tiên phần mềm camera hiện tại, giám sát giải mã video, lưu lượng và phát hiện thiếu cửa sổ. Gán một nút mở lại ứng dụng trong Tác vụ. Không tự khởi động lại trình xem khi chưa xác định nguyên nhân.
- Nếu có ghi hình, ưu tiên ổ riêng, kiểm tra dung lượng và chính sách ghi đè của đầu ghi. Nếu lưu trên NVR thì dung lượng PC không phản ánh thời gian lưu NVR.
- Khi không xem camera, PC có thể chạy trình phát nội dung nội bộ hoặc bảng trạng thái nhà thông minh trên màn hình được chọn. Tránh chuyển mã liên tục hoặc cập nhật hàng loạt khi đang ghi hình.
