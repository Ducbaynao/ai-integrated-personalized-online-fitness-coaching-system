# GymStar v5.15 · Bàn giao ngày 14/12/2026

Nhánh codex/gymstar-v56-ui-qa, Draft PR #230. Mốc ban đầu b67c98cb. Các thay đổi chỉ ở Mobile, Admin và tài liệu. Không đổi backend, hợp đồng API, dữ liệu nguồn bài tập, ảnh, seed, logo hay mô hình AI.

## Phạm vi và cách kiểm lại

| Hạng mục | Thay đổi và điểm cần kiểm trực tiếp |
| --- | --- |
| F20 | Kho chung cho hai vai trò. Tìm tên không dấu, xóa từ khóa, mở thẻ, menu sửa, tạo bằng dấu cộng. Kiểm vị trí khi quay về và tên dài. |
| F21 | Tên riêng ở nội dung, nút áp dụng và xác nhận ngoài vùng cuộn. Ghi chú dài mở rộng. Kiểm lịch qua năm, ngày nghỉ và bản chia sẻ. |
| F22 | Tạo 30 ngày hoặc theo khoảng, chọn ngày cuối tính cả ngày đó, gửi ngày kết thúc loại trừ. Dùng giới hạn mặc định 90 ngày của dịch vụ. Khóa đổi khoảng khi nháp đã có ngày để bảo toàn nội dung. Kiểm lưu, mở lại và hủy chỉnh sửa. |
| F23 | Lỗi ở vùng xác nhận. Cuộn đến món thiếu tên đầu tiên hoặc đầu form bài tập. Kiểm bàn phím và nhiều món ở màn thấp. |
| F24 | Số bộ lọc tính cả nhóm cơ. Xem trước kết quả rỗng, dùng lại đặt lại và bộ lọc nâng cao. |
| F25 | Tóm tắt bài đã chọn có ảnh và tên xuống dòng. Đổi bài hoặc nhập thủ công. Kiểm ID và thông số khi quay lại. |
| F26 | Rút gọn thẻ chụp, mở rộng hướng dẫn và quyền riêng tư. Giữ thông báo trước camera, không dùng giấy tờ thật. |
| F27 | Hiện ngày bắt đầu khi khác buổi đầu. Cần thử chuyển nhanh học viên và quay về lịch riêng. |
| F28 | Gợi ý ở trạng thái trống, điền nháp không gửi. Viền focus theo chủ đề, giới hạn chiều cao nhập. |
| F29 | Gọn phần đầu, cuộn danh sách bạn và báo kết quả rỗng. Cần kiểm tên dài, QR và nhóm khi mất mạng. |
| F30 | Gắn nhãn, gom bộ lọc nhật ký, đặt lại. Sửa mô tả tri thức và hồ sơ HLV. |
| F31 | Giữ các ca v5.14 đã đạt. Không kiểm lại ảnh thật, lỗi scanner hoặc storage, thu hồi quyền, hồ sơ dài, đồng bộ hai phiên và chat trực tiếp. |
| F32 | Cập nhật digital-fitness-ui, checklist, tài liệu giao diện chuẩn và điều hướng. |

## Trạng thái môi trường

Web http://localhost:18153 và Admin http://127.0.0.1:18154. Expo Go exp://192.168.1.6:18153. Hai API ở cổng 18155 và 18152 đều dùng gymstar_qa58_matrix, trạng thái DB, scanner và storage UP. Metro chạy CI, cần khởi động lại khi sửa mã. Bundle Web, Android và iOS trả HTTP 200. Web có TemplatePeriod, foodOffsets và template-detail-apply. Chưa kiểm giao diện máy thật.

## Ma trận nghiệm thu

Browser của phiên chat báo Local browser access is unavailable for this chat, kể cả khi chọn tab đã mở và tạo tab riêng. Không dùng desktop thay thế. Không có ảnh chụp hoặc kết quả ghi dữ liệu trực tiếp v5.15. Không thực hiện ghi lên dữ liệu QA. Hai ảnh fixture v5.14 không bị thao tác.

| Màn | Kích thước | Kết quả |
| --- | --- | --- |
| Kho, tạo, sửa, chi tiết, áp dụng, lịch, bữa ăn, bài tập, bộ lọc | 360×400, 360×540, 360×780, 390×844, 430×932, 1366×768 | BLOCKED |
| Cá nhân hóa HLV, đăng ký, ChatGiHiHi, nhóm, QR | Cùng sáu kích thước | BLOCKED |
| Admin nhật ký, tri thức, hồ sơ và màn chung | 360×540, 390×844, trung gian, 1366×768 | BLOCKED |
| Expo Go, icon và splash độc lập | Android và iOS thật | NOT RUN |

Trên điện thoại cùng mạng, kiểm bàn phím ở lỗi nhập, cuộn trong sheet, nút quay lại, lưu giáo án qua năm, mở lại, xem ảnh và giữ nháp chat. Chỉ kiểm icon và splash bằng bản standalone có sẵn. Không cấp quyền camera hoặc gửi ảnh định danh thật để QA.

## Kiểm thử

Admin qua 243 ca trong 38 tệp, typecheck và lint. Mobile chạy các ca kho giáo án, điều hướng, lịch, thực đơn, bài tập, chat và ảnh. Ca thao tác dài vượt 5 giây khi máy đang đóng gói, chạy lại cục bộ với giới hạn 20 giây. Không thay đổi timeout hay bỏ assertion trong repo. TypeScript không báo lỗi. Kiểm tra tài liệu UX qua 18 tệp. Đối chiếu kết quả cuối với CI của đúng commit trên PR #230.
