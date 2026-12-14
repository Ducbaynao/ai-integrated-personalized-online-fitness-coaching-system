# GymStar v5.14

## F10 · Đổi thời lượng

Trên PostgreSQL 18 thử nghiệm, POST /api/v1/planned-workout-change-proposals/{id}/decisions với ACCEPT, expectedProposalVersion 0 và khóa mới trả 409 WORKOUT_SCHEDULE_DUPLICATE khi đổi 60 thành 30 phút. hasSourceInstant tìm cả buổi nguồn. Sau khi bỏ tự đối chiếu và chỉ sửa V33, cùng ca trả 409 WORKOUT_SCHEDULE_CHANGE_PROPOSAL_STALE. V46 còn một index duy nhất cùng khóa bao gồm cả buổi RESCHEDULED.

V95 thay cả hai index trong giao dịch. Giữ nguyên V31 vì buổi thay thế không mang schedule_batch_id. Khóa buổi nguồn, kiểm tra quyền và phiên bản, chuyển buổi cũ sang RESCHEDULED, ghi lịch sử rồi tạo buổi thay thế. Giữ cả hai exclusion constraint cho SCHEDULED. Trùng hoàn toàn hai mốc trả 400 WORKOUT_SCHEDULE_NO_CHANGE. Kiểm thử durationOnlyChain xác minh HTTP, retry và chuỗi 60 → 30 → 45 → 60.

## Giao diện và QA

F11–13 phân loại mã lỗi, không lặp khối lỗi, kiểm tra điều kiện chuỗi rỗng trong sheet, giảm nhãn múi giờ lặp. F14 phân nhóm theo giờ kết thúc, quyền tập muộn do availableActions quyết định. F15–16 giữ delta 0, ẩn baseline khi không so sánh được, nhóm ngày và mở ghi chú. F17 lỗi chọn ảnh nằm ngoài vùng cuộn. F18 phân biệt 404 và lỗi tải. F19 hiển thị giờ xử lý và ngày đo theo nguồn.

Không thay polling F09. Các số 1,244 / 0,867 / 1,133 giây thuộc v5.13. Cần kiểm lại hai phiên độc lập, console Web, ảnh qua scanner, các màn thấp và thiết bị thật. Không suy ra kết quả hiển thị từ CI.

## QA Web và API · 14/12/2026

Hai phiên Web localhost và 127.0.0.1 trên 18153. Giáo án hhh ngày 07/01/2027 đã được tạo, chấp nhận, đổi 45 → 60 phút, dời 07:00 → 10:00 và hủy. Từ nhấn xác nhận đến khi DOM HLV thay đổi là 1,232 / 1,228 / 0,794 giây. HLV vẫn thấy 0 buổi ở 5,071 / 12,024 / 15,678 giây sau hủy. Không có lỗi console trong các lần đọc hai tab. Đã kiểm tra fallback Bird-dog và quay lại, InBody, giữ draft khi đổi giáo án và chia sẻ chỉ số. Đã đo vị trí lỗi và nút lưu trong sheet ảnh tại cả 6 viewport. Phát hiện xuống dòng đơn vị phút và hàng số đo cao, đã chỉnh sau vòng này.

API QA ngày 31/12/2026 đã thử 30 → 45 → 60 → 30 phút, đổi giờ và hủy. JPEG, PNG trả 201 và đọc lại 200, văn bản trả 400. Hai fixture còn trong QA. Chưa nghiệm thu thiết bị thật, thu hồi quyền ảnh trực tiếp hoặc mô phỏng scanner từ chối trên hệ thống đang chạy.
