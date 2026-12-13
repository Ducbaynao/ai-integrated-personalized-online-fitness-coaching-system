# Kết nối Expo Go qua Wi-Fi

Trên mạng Wi-Fi tin cậy, kết nối điện thoại và máy tính với cùng mạng rồi chạy từ thư mục gốc dự án

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\services\backend\qa\start-mobile.ps1 -Wifi
```

1. Mở Expo Go, chọn **Scan QR code** và quét mã Expo trên máy tính. Không cần USB hay ADB.
2. Trên máy tính, chỉ bấm **Yes** cho IP điện thoại của bạn khi vừa quét mã. Nếu hết thời gian tải, chọn **Hiện mã Expo Go** và quét lại.
3. Khi điện thoại hiện **ChatGiHiHi · QA**, bấm **Cấp phiên QA** trên máy tính, rồi **Quét mã QA** trong ứng dụng. Mã thứ hai cấp phiên thử tối đa 10 phút. Không gửi ảnh mã này.
4. Dùng dữ liệu giả. Khi xong, thoát QA, thu hồi phiên trên máy tính và đóng cửa sổ QR để dừng hai cổng Wi-Fi.

Nếu tên card khác, thêm `-InterfaceAlias "Wi-Fi 2"` theo tên trên máy. Đổi mạng hoặc IP điện thoại thì khởi động lại. Chế độ này dùng HTTP trong mạng nội bộ, chỉ dùng trong mạng tin cậy, không dùng dữ liệu hay thông tin đăng nhập thật. Cầu nối chỉ nghe tại IPv4 riêng của card đã chọn, giới hạn một IP được xác nhận, chuyển 18091 đến Metro và 18080 đến Spring QA. FastAPI và Postgres vẫn ở loopback. Không tắt tường lửa. Mạng khách có thể chặn các thiết bị liên lạc với nhau.

Thêm `-Wifi -Smoke` để kiểm tra bundle và API nội bộ mà không mở cầu nối hoặc yêu cầu điện thoại.

# Kết nối Android qua USB

Trên máy này cần Docker Desktop, Java, Python có Tk, Node, dependency Mobile và AI, adb và JAR đã khóa. Dùng Expo Go hỗ trợ SDK 58. Chỉ nối một điện thoại Android bằng cáp dữ liệu, bật Gỡ lỗi USB, mở khóa và đồng ý với máy tính tin cậy. Kiểm tra `adb devices -l` có một dòng trạng thái device.

Từ thư mục gốc repo chạy PowerShell

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\services\backend\qa\start-mobile.ps1
```

Đợi kiểm tra JAR, Spring, FastAPI, Metro và bundle. Launcher mở Expo Go tại exp://127.0.0.1:18091. Nếu Android chưa đưa app lên trước, mở URL này trong Expo Go. Chỉ tiếp tục khi thấy ChatGiHiHi · QA. Nhấn **Cấp phiên QA** trên máy tính rồi **Quét mã QA** trong app. Cho phép camera, hướng vào mã trên máy tính. Không quét bằng camera hệ thống. Không chụp hay gửi mã.

Thử “Tạo giáo án giảm cân trong 2 tuần.” rồi “Bắt đầu từ tuần sau.” Với chỉnh sửa hãy vào menu chọn chat QA mẫu tương ứng. Chỉ nhập dữ liệu giả. Nếu mất kết nối, giữ phiên launcher, nối lại USB và dùng Kết nối lại nếu reverse còn hiệu lực. Nếu không, thoát launcher và chạy lại với phiên mới. Không dùng LAN.

Thêm `-Smoke` để chạy kiểm tra tự dừng không cần điện thoại. Chế độ này không mở hộp thoại hay cấu hình adb.
