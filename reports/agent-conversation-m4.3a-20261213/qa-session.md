# Phiên QA

runtime_ic.issue cấp từng phiên độc lập tối đa 600 giây cho cùng học viên mẫu. Hai phiên có chung lịch sử của học viên, thu hồi từng phiên theo nút trên máy tính. QR tạo qua stdin trong bộ nhớ, ẩn sau 60 giây. Ẩn mã không thu hồi phiên. QR là thông tin đăng nhập có thể quét lại đến khi thu hồi hoặc hết hạn. Không chia sẻ.

SecureStore dùng khóa chatgihihi.qa.usb.v1, không lưu nội dung chat trên máy. Xác thực trước khi mở, kiểm tra mỗi 30 giây và khi app active. Hết hạn cục bộ hoặc bị từ chối thì xóa vé. Mất mạng có thể xác thực lại bằng vé còn hạn, sau đó chọn chat cũ ở menu. Đăng xuất xóa vé cục bộ và thử thu hồi từ xa. Nếu mất mạng hãy thu hồi từ bảng điều khiển hoặc chờ hết hạn.

Đã kiểm tra API hai phiên, hết hạn, thu hồi giữa lượt và restart JVM trong cùng runtime. Khởi động mới toàn launcher tạo DB, khóa và lịch sử mới. Khôi phục trên thiết bị chưa nghiệm thu.
