# Student Flows

[GymStar canonical](../references/gymstar-prototype-reference.md) là chuẩn visual cho các surface Student đã map; các mục dưới mô tả product flows/screens rộng hơn mock. Loading/error/unknown/permission và phần chưa có HTML là extension. Checkpoint implementation/NOT RUN cũ chỉ áp dụng mốc/source được ghi, không kết luận mọi source hiện tại.

## 1. Onboarding và common account

1. User đăng ký common account.
2. Chọn mục đích hiện tại: tập cho bản thân, coaching học viên hoặc cả hai.
3. Khi chọn tập cho bản thân, tạo Student Profile.
4. Thu thập profile, kinh nghiệm, lịch rảnh, thiết bị, sở thích và hạn chế tự khai báo.
5. Tạo Fitness Goal draft với type, target và timeline.
6. Chọn `SELF_DIRECTED` hoặc tìm/kết nối PT.

Lựa chọn onboarding không phải quyền vĩnh viễn. Student có thể Become a Trainer sau này mà không tạo tài khoản mới.

## 2. Self Directed bắt đầu plan

Trước khi mở form tạo plan ở ST-05 hoặc route `/workout-plans/new`, Mobile đọc current
Coaching context. Chưa từng chọn chế độ hoặc period cũ đã kết thúc: giải thích quyền Tự tập
và đường kết nối PT. Student chọn `Chọn Tự tập`, xem tác động rồi `Xác nhận Tự tập` mới gửi
command thiết lập; chỉ mở form sau khi GET context lại thành công và có SELF_DIRECTED hiệu lực.
GET và nút Lưu không tự tạo/chuyển period. Period tương lai, quan hệ chưa có context phù hợp
hoặc HUMAN_COACH dẫn tới mục Huấn luyện; không tự đổi chế độ. Loading, lỗi mạng và lỗi quyền
được hiển thị riêng và chặn tạo plan. Khi context mất sau lúc nhập, giữ form trong bộ nhớ
của màn hình ở cùng phiên, cho thiết lập tại chỗ hoặc mở Huấn luyện bằng stack push rồi quay
lại `Kiểm tra lại chế độ`. Không persist draft vào localStorage. Đổi account/capability xóa
phiên chỉnh sửa; response cũ không mở form, lưu hoặc điều hướng phiên mới.

1. Student xem Current Goal.
2. Chọn tự tạo plan, dùng template hoặc yêu cầu AI Workout Plan Proposal.
3. AI proposal hiển thị dữ liệu đã dùng và thiếu.
4. Student review, chỉnh sửa hoặc chấp nhận.
5. Backend validate rồi mới kích hoạt plan.

AI không tự activate plan.

Sau khi plan ACTIVE có phiên bản đã xuất bản hiện hành, Student có thể tự chọn nhiều session từ đúng phiên bản trong màn chi tiết plan để xác nhận một đợt lịch. Student chọn thứ Hai đầu tuần, IANA timezone, giờ bắt đầu/kết thúc địa phương và UTC offset cho từng buổi; giờ DST không tồn tại bị chặn, giờ lặp buộc chọn offset. Màn xem trước nêu rõ toàn bộ batch là all-or-nothing. POST chỉ sau xác nhận; activate plan không tự sinh occurrence. Khi server báo stale/409 hoặc lỗi theo item, tải lại nguồn và yêu cầu xem trước lại; lỗi mạng chưa rõ kết quả giữ nguyên body/commandKey khi thử lại. Lịch Student hiển thị occurrence thực do GET trả về, không tạo bản ghi giả trên Mobile.

## 3. Chuyển sang Human Coach

**F12 Phase 2 — PLANNED, D08 ngày 25/11/2026:** Từ ST-17/“Tìm PT”, Student mở SH-07 để quét camera hoặc chọn ảnh QR thật của PT. Backend resolve tư cách TRAINER, kiểm account/eligibility/availability và trả hồ sơ tối thiểu SH-09. Student xem rồi chủ động gửi yêu cầu B03; PT quyết định ở yêu cầu đến. SH-08 hiển thị/lưu QR STUDENT thật cho chiều PT tìm học viên. Không kết bạn; quét/preview/PENDING không đổi mode hoặc cấp sharing. Thay UI tìm PT theo tên, giữ quan hệ và lời mời. [Kế hoạch F12 Dev A và QR01–QR10](../../07-development/features/phase-2-dev-a-coaching-qr.md).

1. Student chọn Trainer hoặc chấp nhận coaching request.
2. Review phạm vi dữ liệu được chia sẻ, gồm loại dữ liệu và time scope.
3. Tạo Coaching Relationship và Coaching Period mới.
4. Goal hiện tại không tự reset.
5. PT có thể tiếp tục plan cũ, tạo plan mới hoặc đề xuất Goal mới.
6. Nếu bắt đầu hành trình mới, Goal cũ chuyển `REPLACED` và history vẫn tồn tại.

## 4. Goal Proposal

1. Student nhận notification hoặc mở tab `Proposals` trong ST-02 / deep-link `/goal-proposals/[proposalId]`.
2. Màn hình Proposal Detail (ST-03) hiển thị bảng so sánh song song giữa Current Version và Proposed Values (Title, Start Date, Target Date, Duration, Objectives, Targets).
3. Student chọn Accept hoặc Reject. Trainer hoặc AI không có quyền thay Student quyết định.
4. Modal xác nhận hiển thị tóm tắt hệ quả tùy theo nội dung đề xuất: ACCEPT có thể tạo version mới hoặc bắt đầu journey mới tùy vào thay đổi primary goal type; REJECT giữ nguyên Goal và version hiện tại. Cho phép nhập ghi chú phản hồi (`decisionNote` tùy chọn khi Accept, bắt buộc khi Reject và không được để trống sau khi trim, tối đa 2000 ký tự).
5. Student xác nhận quyết định; hệ thống gửi request với cơ chế chống double-submit.
6. Backend validate và xử lý quyết định theo hai nhánh nghiệp vụ khi ACCEPT (hoặc đánh dấu `REJECTED` khi Reject):
   - **Cùng Goal journey** (Nếu primary goal type không đổi):
     - Đóng current version (`effectiveUntil = now()`).
     - Tạo `FitnessGoalVersion` tiếp theo trong cùng Fitness Goal.
     - Giữ nguyên Goal identity.
     - Bảo toàn version history.
   - **Goal journey mới** (Nếu primary goal type thay đổi):
     - Goal cũ chuyển sang `REPLACED`.
     - Tạo Fitness Goal mới bắt đầu từ Version 1 (`ACTIVE`).
     - Tạo `Goal Transition` liên kết Goal cũ với Goal mới.
     - Bảo toàn toàn bộ fitness history.
   UI cập nhật trạng thái ngay lập tức.
7. Nếu proposal không còn ở trạng thái PENDING nên không thể quyết định lại, backend trả HTTP 409 với error code `GOAL_PROPOSAL_ALREADY_DECIDED`; nếu base goal version không còn active (đã bị cập nhật trước đó), trả HTTP 409 `STALE_GOAL_PROPOSAL`. Màn hình hiển thị thông báo lỗi xung đột tương ứng để Student refresh dữ liệu.

## 5. Planned workout và actual workout

Student mở đề xuất lịch từ Plan hub, xem từng buổi theo local time, múi giờ và UTC offset mà backend trả về, rồi xác nhận ACCEPT hoặc REJECT toàn bộ. Item `COACH_REQUIRED` hiển thị đường vào Appointment đã chọn; ACCEPT kiểm lại ID/version, quyền và interval trong một giao dịch, không tự thay lịch hẹn đã đổi. ACCEPT chỉ tạo lịch khi backend xác nhận batch thành công; REJECT không tạo buổi tập. Khi phiên bản đề xuất/quyền/lịch hẹn thay đổi, Student tải lại và quyết định lại trên dữ liệu mới; lỗi mạng có thể gửi lại đúng lệnh với cùng commandKey. Tên Trainer/plan/session chỉ là presentation nullable, không suy tên từ ID.

1. Student mở Plan/Calendar.
2. Chọn Planned Workout theo planned date.
3. Start workout và ghi set, rep, load, duration, RPE, note.
4. Nếu thực hiện ngày khác, giữ cả planned date và performed date.
5. Complete workout tạo Actual Workout/Workout Log.
6. Dashboard cập nhật completion và schedule adherence riêng biệt.

Hoàn thành workout không đồng nghĩa đúng lịch.

## 5a. Đề xuất đổi/hủy một Planned Workout

Đề xuất Trainer đổi/hủy **một Planned Workout** là luồng riêng với Appointment: Student mở từ lịch tập hoặc Plan hub, xem giờ cũ, Appointment đang liên kết nếu có và thay đổi được đề xuất, rồi ACCEPT/REJECT proposal PENDING. ACCEPT được backend kiểm lại quyền Trainer, Coaching Period, occurrence version/seal, đúng Appointment ID/version và xung đột trước khi tạo replacement hoặc hủy; REJECT không đổi lịch. Reschedule liên kết chỉ ở trong cùng Appointment và chuyển active link nguyên tử sang successor; cancel chỉ bỏ active dependency, giữ Appointment `CONFIRMED` và gửi thông báo cho Trainer. Proposal stale vẫn đọc và REJECT được, 409 không tự động phát lại ACCEPT. Lỗi mạng chưa rõ kết quả retry cùng commandKey/body. Đây không phải thay đổi Appointment hay cả batch.

## 6. Appointment reschedule

1. Student hoặc Trainer tạo reschedule request.
2. Người còn lại xem current time, proposed time và conflict.
3. Khi Accept, hệ thống revalidate conflict.
4. Appointment thay đổi; Planned Workout chỉ thay đổi khi scope và supervision rule yêu cầu.
5. Nếu PT bận, Student chỉ tự tập khi supervision requirement cho phép.

## 7. Long inactivity và resume

1. Hệ thống hiển thị inactivity period và return-to-training notice.
2. Student chọn tiếp tục Goal hoặc tạo Goal mới.
3. Nếu tiếp tục, UI hiển thị calendar time, active training time và updated projection riêng.
4. Nếu tạo mới, history cũ vẫn trong Lifetime Progress.

## 8. Nutrition logging

1. Student mở Nutrition Today, thấy daily target theo day type.
2. Thêm food bằng search/text/manual hoặc photo.
3. Photo AI trả kết quả ước lượng với confidence và provenance.
4. Student xác nhận hoặc sửa trước khi lưu.
5. Nutrition Summary cập nhật actual và completeness.

Ngày thiếu log không được coi là 0 kcal.

## 9. Measurement check-in

1. Student chọn metric và nhập value, unit, measured time, method.
2. UI validate range và duplicate.
3. Nếu suspect/outlier, yêu cầu xác nhận thay vì chặn mọi trường hợp.
4. Lưu source và quality.
5. Progress phân biệt raw value với trend.

## 10. Goal Pause and Resume

1. **Pause Goal**:
   - Student sở hữu goal đang ở trạng thái `ACTIVE` chọn `Pause Goal` trên ST-02.
   - Modal yêu cầu nhập lý do bắt buộc (1–1000 ký tự, trimmed).
   - Bước xác nhận hiển thị cảnh báo: active training time sẽ bị đóng băng, lịch sử và target dates giữ nguyên.
   - Khi confirm, goal chuyển sang `PAUSED`, banner cảnh báo xuất hiện trên màn hình, nút chuyển thành `Resume Goal`.
2. **Resume Goal**:
   - Student chọn `Resume Goal` từ goal đang `PAUSED`.
   - Modal yêu cầu nhập lý do kích hoạt lại bắt buộc (1–1000 ký tự, trimmed).
   - Bước xác nhận cảnh báo kiểm tra mục tiêu đang chạy.
   - Nếu student đã có một active goal khác cùng thời điểm, hệ thống trả HTTP 409 `ACTIVE_FITNESS_GOAL_ALREADY_EXISTS` và hiển thị alert giải thích: mỗi student chỉ được có tối đa 1 active goal.
   - Nếu thành công, goal chuyển lại `ACTIVE`, các tab overview và targets cập nhật ngay lập tức.

