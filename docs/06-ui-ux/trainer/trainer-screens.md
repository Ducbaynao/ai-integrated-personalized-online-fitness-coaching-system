# Trainer Screen Specifications

Đọc [GymStar canonical](../references/gymstar-prototype-reference.md): index/unified-role có shell chung và presentation coaching; coach-dashboard/coach-students chỉ là coverage phụ một phần. Không thay shell bằng dashboard riêng hoặc suy mọi TR screen đã có mẫu. Màn thiếu mẫu dùng product specs/shared design system và ghi extension; authority vẫn theo hợp đồng bên dưới.

## TR-01 Trainer Overview

Ưu tiên `Action Required` trước KPI. Section: Today's Sessions, Review Due, High/Medium Attention, Pending Coaching Requests, Unread Messages và Pending AI Recommendations. KPI Active Students nằm sau hàng đợi.

## TR-02 Student List

Filter: Needs Attention, On Track, Inactive, Review Due. Search theo tên. Row/card hiển thị goal, coaching status, last activity, adherence, top signal và next review. Không hiển thị metric ngoài sharing scope.

**F12 Phase 2 (PLANNED, D08):** TR-01/TR-02 có “Tìm học viên” → SH-07 camera/ảnh QR → SH-09 hồ sơ backend và gửi lời mời; SH-08 hiển thị/lưu QR TRAINER thật. Thay UI lookup email cho người mới, không mở Student directory; tìm tên trong danh sách học viên đã có quan hệ vẫn giữ. Student chấp nhận ở Coaching hub. Backend kiểm lại eligibility/accepting-students. [Kế hoạch F12 Dev A](../../07-development/features/phase-2-dev-a-coaching-qr.md).

## TR-03 Student Coaching Workspace

Sticky student header có current goal, mode, relationship, last activity và permission summary. Overview tổng hợp next action; các tab chuyên sâu không làm mất context Student. History hiển thị Goal/Coaching/Plan transitions.

## TR-04 Attention Signal Detail

Loại signal, severity, detected time, status, deterministic rule, evidence references và related trend. Actions: acknowledge, contact Student, request data, open relevant tab, resolve with note. Không gắn nhãn AI.

## TR-05 Plan Builder

Builder theo hierarchy Plan → Day/Session → Exercise → Prescription. Hỗ trợ reorder, duplicate, replace, notes và validation. Publish dialog tóm tắt significant/minor change, affected dates và version behavior.

## TR-06 Goal Proposal Builder

Current vs proposed target/timeline, reason, supporting evidence, effective choice `new version` hoặc `new goal`. UI giải thích rõ khác biệt và việc Student phải xác nhận.

## TR-08 Coaching Review

Review period, progress summary, completion, RPE, nutrition completeness, measurement quality, attention và AI insights. Actions: send feedback, request check-in, update plan, create proposal, schedule follow-up.

## TR-09 Trainer Schedule

Calendar theo timezone, appointment type, conflict và availability. Planned Workout marker tách khỏi appointment marker. Bulk recurring change yêu cầu chọn scope `this`, `this and future`, `series`.

## TR-10 Planned Workout change proposal

Trong TR-03, Trainer có WORKOUT_PLAN VIEW hiện hành xem danh sách/detail đề xuất đổi/hủy một Planned Workout do chính mình tạo cho đúng Student; lọc trạng thái, phân trang và không nhìn dữ liệu của Trainer khác. CONTRIBUTE/MANAGE mới được tạo/rút PENDING. Form tạo lấy occurrence ID/version thật từ lịch, yêu cầu chọn tường minh IANA timezone, local start/end và UTC offsets khi RESCHEDULE; CANCEL có thể nêu lý do. Với occurrence liên kết, reschedule chỉ trong cùng Appointment `CONFIRMED`; cancel buổi tập không tự hủy Appointment. Preview nêu rõ đề xuất PENDING không đổi lịch, Student quyết định sau. Mất quyền/404 che dữ liệu và xóa cache theo Trainer–Student; 409 tải lại và yêu cầu xác nhận mới. Đây không phải luồng Appointment reschedule hàng loạt ở TR-09. Khi chọn Appointment cho đề xuất batch có `COACH_REQUIRED`, form phân trang danh sách và cho tìm cả lịch hẹn bắt đầu sớm hơn cửa sổ mặc định để không loại nhầm một khoảng dài vẫn bao trọn buổi tập.

## TR-11 AI Insight Review

Recommendation card không trộn trong deterministic alert queue. Detail gồm context, evidence, missing data, model/prompt metadata ở mức phù hợp, Accept/Modify/Reject và audit outcome.

## TR-12 Student Data Permission

Danh sách domain data và access level/time scope. `Not shared` khác `No data`. Trainer có thể request access nhưng Student quyết định theo policy.

