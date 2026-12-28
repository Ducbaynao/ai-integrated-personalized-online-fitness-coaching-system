# Screen States

## Loading

- Skeleton phải phản ánh cấu trúc thật, không dùng spinner toàn màn hình cho dữ liệu từng section.
- CTA gây mutation hiển thị loading riêng và chống double submit.

## Empty

Phân biệt:

- First use: chưa tạo dữ liệu, có CTA bắt đầu.
- No result: filter/search không có kết quả, có Clear filter.
- No activity: kỳ thời gian chưa có hoạt động.
- Not applicable: dữ liệu không áp dụng cho goal hoặc mode hiện tại.

## Error

- Network/server error: retry được.
- Validation error: gắn với field và summary khi form dài.
- Business conflict: mô tả xung đột, dữ liệu liên quan và hành động tiếp theo.
- Stale write/version conflict: yêu cầu reload/review, không ghi đè âm thầm.

## Permission denied

Không hiển thị dữ liệu bị cấm rồi chỉ khóa nút. Thay bằng state giải thích quyền hoặc sharing scope cần thiết. Không tiết lộ sự tồn tại của resource nhạy cảm khi policy cấm.

## Offline

Workout logging có thể lưu draft local nếu sản phẩm hỗ trợ. Các mutation cần server authority như Accept Proposal hoặc admin privileged action phải bị chặn và giải thích rõ.

## Partial và stale data

- Hiển thị thời điểm cập nhật gần nhất.
- Đánh dấu section thiếu dữ liệu.
- Không tính ngày nutrition thiếu log thành 0.
- Không kết luận trend từ một measurement đơn lẻ.

## Success

Success feedback phải nói rõ resource và trạng thái mới. Proposal accepted cần link đến Goal/Nutrition version mới. Reschedule accepted cần hiển thị lịch mới và trạng thái workout liên quan.

## Confirmation

Bắt buộc cho:

- Accept strategic proposal.
- End coaching hoặc switch trainer.
- Replace/start new goal.
- Delete/anonymize/suspend/revoke/publish critical admin action.
- Apply AI-generated plan change khi policy yêu cầu review.

## ChatGiHiHi

| Trạng thái | Hiển thị và thao tác |
|---|---|
| Chưa có tin | Chọn gợi ý để điền câu hỏi hoặc mở luồng ảnh. Ẩn gợi ý khi đã có nội dung soạn. |
| Đang chờ | Một chỉ báo theo tác vụ, kèm thời gian khi chờ lâu. Khóa nút gửi và các lựa chọn đang xử lý. Có thể dừng chờ. |
| Đang hiện văn bản | Hiển thị dần nội dung thông tin đã qua kiểm tra. Khi đã nhận đủ, có thể hiện toàn bộ ngay. Tôn trọng tùy chọn giảm chuyển động. |
| Cần bổ sung | Một câu hỏi kèm lựa chọn. Chọn nhiều có trạng thái đã chọn và bước tiếp tục. Chỉ bước hiện tại nhận câu trả lời. |
| Hoàn thành | Sao chép, chọn văn bản, xem nguồn và đánh giá nếu có. Sửa câu hỏi tạo lượt mới. Chỉ trả lời lại với câu hỏi văn bản đủ điều kiện để tránh lặp thao tác thay đổi dữ liệu. |
| Đã dừng hoặc mất kết nối | Kiểm tra lại kết quả khi máy chủ có thể đang xử lý. Không tự gửi lại. Lượt còn chờ trong lịch sử có nút kiểm tra. |
| Lịch sử | Tìm theo tên trong các trang đã tải, ghim, đổi tên, lưu trữ, khôi phục và xác nhận xóa. Lịch sử tách theo người dùng và vai trò. |

## Phiếu PDF InBody của GymStar

Học viên và HLV dùng chung mẫu A4 khi xuất từ Cá nhân hoặc InBody. Trang tổng quan hiển thị chỉ số đã lưu, ẩn điểm nếu chưa có. Mô hình luôn hiện trên phiếu, màu tím nhạt khi chưa có số đo từng vùng. Luôn hiện tên và đường nối của cả năm vùng. Vùng chưa đo dùng đường tím nhạt và một dấu gạch ngang. Nếu chỉ thiếu một chỉ số, dấu gạch thay đúng giá trị đó. Chú thích “—  Chưa có số đo” xuất hiện một lần khi còn thiếu dữ liệu. Chấm tím biểu thị khối không mỡ, hình thoi cam biểu thị khối mỡ. Trang chi tiết giữ nguồn và khoảng tham chiếu có trên phiếu, tự ngắt trang nếu dài. Số đo riêng lẻ giữ từng thời điểm riêng.

Trang tiến trình cần ít nhất hai thời điểm có cùng chỉ số trên phiếu xác nhận. Bảng và biểu đồ dùng cùng dữ liệu, gộp lần đo hiện tại theo phút và ưu tiên giá trị hiện tại khi trùng. So sánh lấy lần trước gần nhất của từng chỉ số, thay đổi tỷ lệ mỡ tính theo điểm phần trăm. Không lấy dữ liệu từ bản nháp hoặc tự đặt ngưỡng.

## Chuyển cảnh đăng nhập

Khi đăng nhập thành công vào trang chủ Học viên hoặc HLV, logo tím phóng lớn rồi thu về logo trắng trên thanh đầu trang. Lời chào và các nhóm nội dung trượt lên lần lượt. Bỏ qua chuyển cảnh khi khôi phục phiên, chuyển tab, bật giảm chuyển động, cần hoàn thiện hồ sơ hoặc mở liên kết QR. Nếu bàn phím che logo hoặc chưa đo được vị trí bắt đầu, logo phóng lên từ giữa màn hình. Sau khi phóng lớn, logo đợi thanh đầu trang xuất hiện và vị trí đích ổn định qua hai khung hình. Nếu sau 500 ms vẫn đang chờ, logo co giãn nhẹ 8% theo chu kỳ 1,4 giây với quầng sáng và hai sóng tím lệch nhịp. Sau 3 giây hiện “Đang chuẩn bị trang chủ…”. Khi đích ổn định, sóng và chữ mờ dần ngay khi logo thu về góc. Nếu không đo được đích sau 10 giây, hiệu ứng tự đóng để người dùng có thể thao tác.
