# Student Screen Specifications

[GymStar canonical](../references/gymstar-prototype-reference.md) là chuẩn visual cho các surface Student đã map; các mục dưới mô tả product flows/screens rộng hơn mock. Loading/error/unknown/permission và phần chưa có HTML là extension. Checkpoint implementation/NOT RUN cũ chỉ áp dụng mốc/source được ghi, không kết luận mọi source hiện tại.

## ST-01 Student Home

Thứ tự section:

1. Header: lời chào, coaching context, notification.
2. Action Required: pending proposal, overdue check-in, conflict hoặc missing confirmation.
3. Today: workout và coaching appointment độc lập.
4. Current Goal Progress.
5. Nutrition Today: calories, protein, completeness.
6. Recent AI Recommendation có nhãn riêng.
7. Weekly completion và training continuity.

Không dùng Daily Challenge làm hero mặc định.

## ST-02 Current Goal

Màn hình quản lý Fitness Goal của Student (`/(app)/goals`):

- **Header**: Nút Back, tiêu đề màn hình `Fitness Goal`, hỗ trợ Pull-to-refresh.
- **Status Banner**: Khi Goal ở trạng thái `PAUSED`, hiển thị banner cảnh báo nổi bật (`warningSurface`), ghi rõ thời gian đóng băng active training time, mốc target date và fitness history được bảo toàn nguyên vẹn, kèm `pausedAt` và `statusReason`.
- **Quick Action CTA**:
  - Khi `ACTIVE`: Nút `Pause Goal` mở `PauseResumeGoalModal` (action `pause`).
  - Khi `PAUSED`: Nút `Resume Goal` mở `PauseResumeGoalModal` (action `resume`).
  - Modal bắt buộc nhập lý do (tối đa 1000 ký tự, trimmed, không khoảng trắng rỗng), bước xác nhận 2 giai đoạn (preview reason), chặn double-submit (`isSubmitting` disable button).
- **Navigation Tabs**:
  - `Overview`: Tên Goal, badge trạng thái (`GoalStatusBadge`), số thứ tự Goal Version hiện tại, Start Date, Target Date, Duration (days), thời điểm cập nhật lần cuối, ghi chú trạng thái và danh sách Objectives (Primary / Secondary).
  - `Targets`: Danh sách các chỉ số mục tiêu định lượng (`GoalTarget`). Mỗi card hiển thị tên metric, unit code & symbol, baseline ("Not recorded" nếu null), target value / range ("Unknown" nếu thiếu, tuyệt đối không hiển thị 0 khi missing), target repetitions, target date và notes.
  - `History`: Chia 2 sub-tab có giải thích ngữ nghĩa rõ ràng:
    - `Goal Versions`: Các version / cột mốc chiến lược trong cùng một hành trình goal. Hiển thị version number, badge CURRENT, thời gian hiệu lực (`effectiveFrom` – `effectiveUntil`), change reason, change summary và lock reason.
    - `Transitions`: Lịch sử chuyển tiếp giữa các hành trình fitness goal (`newGoalId`, `previousGoalId`, `transitionReason`, `transitionedAt`, notes).
  - `Proposals`: Danh sách đề xuất thay đổi goal của Student. Filter theo `ALL`, `PENDING`, `ACCEPTED`, `REJECTED`. Mỗi card hiển thị source (STUDENT / TRAINER / AI_ASSISTANCE / SYSTEM). Ghi rõ: AI_ASSISTANCE chỉ là nguồn phát sinh (provenance) của proposal; AI assistance không phải coaching mode, không có business authority; Student vẫn phải trực tiếp review và tự quyết định Accept hoặc Reject. Chạm vào card điều hướng sang ST-03.
- **Empty State**: Khi Student chưa có Active hoặc Paused Goal (HTTP 404), hiển thị card hướng dẫn thân thiện và CTA `Check Goal Proposals` để xem các proposal đang chờ duyệt.

## ST-03 Goal Proposal Detail

Màn hình chi tiết và so sánh đề xuất Fitness Goal (`/(app)/goal-proposals/[proposalId]`):

- **Header**: Nút Back, tiêu đề `Goal Proposal`.
- **Status Banner**: Hiển thị trạng thái proposal (`PENDING`, `ACCEPTED`, `REJECTED`, `CANCELLED`, `EXPIRED`), nguồn đề xuất (`source`), lý do đề xuất (`reason`), thời điểm quyết định (`decidedAt`) và ghi chú quyết định (`decisionNote`).
- **Plan Changes Comparison**: Bảng so sánh trực quan song song (Current vs Proposed):
  - Goal Title: Current Title vs Proposed Title.
  - Start Date: Current Start Date vs Proposed Start Date.
  - Target Date: Current Target Date vs Proposed Target Date.
  - Duration: Current Duration Days vs Proposed Duration Days.
- **Proposed Objectives & Targets**:
  - Danh sách Proposed Objectives với loại mục tiêu, độ ưu tiên Primary/Secondary và notes.
  - Danh sách Proposed Targets với metric name, đơn vị, baseline và proposed target value/range.
- **Decision Actions**:
  - Chỉ hiển thị cho Student khi proposal ở trạng thái `PENDING`. Trainer và AI không thể thay Student quyết định.
  - Nút `Accept Proposal` và nút `Reject Proposal`.
  - Mở Modal xác nhận quyết định: mô tả rõ ràng hệ quả rằng ACCEPT có thể tạo Goal Version tiếp theo (nếu cùng Goal journey) hoặc bắt đầu Goal journey mới (nếu thay đổi primary goal type); REJECT giữ nguyên Goal và version hiện tại. Kèm ô nhập `decisionNote` (tùy chọn với Accept, bắt buộc với Reject và không được để trống sau khi trim, tối đa 2000 ký tự).
  - Chống double-submit, hiển thị loading spinner và disable buttons khi đang gửi request.
  - Sau khi xác nhận thành công, proposal được cập nhật trạng thái:
    - Khi `ACCEPTED`:
      - **Cùng Goal journey** (Primary goal type không đổi): đóng current version, tạo `FitnessGoalVersion` tiếp theo trong cùng Fitness Goal, giữ nguyên Goal identity và bảo toàn version history.
      - **Goal journey mới** (Primary goal type thay đổi): Goal cũ chuyển sang `REPLACED`, tạo Fitness Goal mới bắt đầu từ Version 1 (`ACTIVE`), tạo `Goal Transition` liên kết Goal cũ với Goal mới và bảo toàn toàn bộ fitness history.
    - Khi `REJECTED`: giữ nguyên Goal và version hiện tại.
  - Xử lý lỗi xung đột: Nếu proposal không còn ở trạng thái PENDING nên không thể quyết định lại, hệ thống trả HTTP 409 `GOAL_PROPOSAL_ALREADY_DECIDED`; nếu base goal version không còn active (đã bị cập nhật), trả HTTP 409 `STALE_GOAL_PROPOSAL`. Thông báo rõ ràng cho Student để tải lại dữ liệu mới nhất.

## ST-05 Plan and Calendar

Plan hub hiển thị trạng thái current Coaching context trước CTA tạo plan. Thiếu period:
chọn Tự tập với xác nhận riêng hoặc mở Huấn luyện để kết nối PT. HUMAN_COACH giải thích PT
quyết định giáo án theo quyền hợp lệ; period tương lai/đã kết thúc và quan hệ thiếu context
có hướng dẫn khác nhau. Loading/lỗi mạng/quyền không được suy thành Tự tập. Direct create
route cũng kiểm tra trước form; lỗi context lúc lưu giữ draft trong bộ nhớ của cùng phiên,
khóa Lưu và cho thiết lập/đọc lại context. Không thay đổi lifecycle các plan đã có.

Calendar marker tách appointment, planned workout, completed, missed và rescheduled. Day detail hiển thị hai lifecycle riêng. Filter theo planned/completed/missed.

Từ ST-06 của plan ACTIVE, Student mở `/(app)/workout-plans/[planId]/schedule` để chọn nhiều session thuộc phiên bản đã xuất bản hiện hành. Form yêu cầu tuần anchor thứ Hai, IANA timezone, local start/end và offset UTC rõ ràng cho từng mốc; `COACH_REQUIRED` cần gắn Appointment `CONFIRMED` thật bao trọn buổi, đúng Student/Trainer/Coaching Period. Thiếu supervision metadata không chọn được. Kiểm tra sơ bộ cửa sổ 90 ngày trên Mobile dựa vào từng instant bắt đầu so với đồng hồ thiết bị, không dựa vào week anchor; PostgreSQL time lúc xác nhận là authority cuối cùng. Preview toàn batch trước POST `/planned-workout-batches`; lỗi item hiển thị theo buổi, 409 yêu cầu tải lại/xem trước lại, lỗi mạng chưa rõ kết quả chỉ retry cùng body/commandKey. Xác nhận thành công mở calendar GET để đọc occurrence ID/version thật. Đây là lịch Planned Workout, không phải Appointment hay Actual Workout.

Student có đường vào `/(app)/workout-change-proposals` từ Plan hub và lịch tập. Danh sách chỉ dùng GET `/planned-workout-change-proposals/me`, có trạng thái PENDING/terminal, lọc và phân trang. Detail trình bày giờ cũ, đề xuất RESCHEDULE với IANA timezone/local start-end/UTC offsets hoặc đề xuất CANCEL, tên Trainer/plan/session nullable và lý do Trainer. Với occurrence liên kết, detail mở được đúng Appointment và giải thích đổi lịch chỉ trong cùng Appointment `CONFIRMED`, còn hủy buổi tập không hủy Appointment. PENDING mới cho Student ACCEPT/REJECT sau bước xác nhận; ACCEPT CANCEL quá giờ yêu cầu lý do riêng của Student, không dùng lý do Trainer thay thế. REJECT không thay đổi occurrence và vẫn khả dụng sau khi quan hệ kết thúc. Sau 409 tải lại proposal/lịch, yêu cầu quyết định mới; lỗi mạng chưa rõ kết quả chỉ retry cùng body/commandKey. 403/404 ẩn cache Student. Terminal chỉ đọc; ACCEPT thành công có đường tới occurrence thay thế thật hoặc lịch hiện tại.

## ST-06 Workout Plan Detail

Header có owner/creator, status, duration, current version và source. Danh sách day/session/exercise. Badge `Trainer assigned`, `Student created`, `Template` hoặc `AI proposal accepted`. Minor change không tạo version mới; significant change hiển thị version event.

## ST-07 Workout Execution

Sticky header: exercise progress và timer. Mỗi set có planned vs actual rep/load, complete checkbox, RPE sau exercise hoặc session. Quick actions: substitute, skip with reason, add set, note. Không tự áp dụng AI substitution nếu chưa được authority phê duyệt.

Trong Mobile hiện hành, chỉ chủ buổi tập có tài khoản ACTIVE và hồ sơ Student mới ghi set/thêm hiệp/thay bài/kết thúc khi execution `IN_PROGRESS`. `COMPLETED`, `PARTIALLY_COMPLETED` và `ABORTED` hiển thị kết quả chỉ đọc, gồm trạng thái hiệp và các giá trị actual; thiếu dữ liệu là “Chưa ghi”, đơn vị actual thiếu không suy từ prescription. Backend hiện không có correction set sau terminal. Callback cũ và response đến muộn không được mở lại quyền sửa hoặc thay buổi current mới; retry cùng intent giữ body, identity/key và expectedVersion ban đầu. [Bằng chứng và giới hạn kiểm chứng](../evidence/workout-terminal-ui/README.md).

## ST-09 Progress Dashboard

Tabs `Current Goal` và `Lifetime`. Filters theo time range và metric. Chart phải có data quality, sample count và textual summary. Section gồm body metric trend, training volume, frequency, completion, schedule adherence, nutrition trend, photos và inactivity period.

## ST-10 Measurements

Metric list hiển thị current valid value, trend, last measured time và source. Add Measurement form có unit, time, method, source và note. Optional metric chưa có dữ liệu không cản progress.

## ST-12 Nutrition Today

Header hiển thị day type và target version. Summary: calories, protein, carbs, fat và logging completeness. Meals list, Add Food CTA và daily override marker. Target không được ghi đè bởi actual.

B07 catalog mở từ cùng màn ghi món: chỉ thực phẩm Foundation đã công bố, nêu FDC/release/revision và chỉ cho chọn gram, serving hoặc ml khi phần conversion tương ứng đã được duyệt; không suy ml = gram. Food Log giữ nutrient snapshot của revision đã chọn. Nutrition Strategy cho Student sửa riêng nutrient target của một ngày đã frozen với reason/version/commandKey, trình bày target gốc → target sau sửa và lịch sử actor/lý do; so sánh tiến độ dùng target sau sửa, không sửa actual.

## ST-14 Food Photo Confirmation

Ảnh, detected foods, portion estimate, confidence, nutrition estimate, source và warning. Student sửa food/portion hoặc xác nhận. Trạng thái lưu provenance `ESTIMATED`, sau xác nhận `CONFIRMED`, sau chỉnh sửa `CORRECTED`.

## ST-16 AI Recommendation Detail

Các section: Recommendation, Why, Data used, Missing/uncertain data, Expected impact, Safety/limitations, Decision history. Action thay đổi theo Coaching Mode. Có feedback helpful/not helpful nhưng feedback không tự áp dụng recommendation.

## ST-17 Coaching Profile

Hiển thị current mode, Trainer nếu có, current Coaching Period, relationship status, shared data scope và coaching history. End coaching/switch trainer là flow xác nhận có impact summary.

**F12 Phase 2 (PLANNED, D08):** ST-17 có “Tìm PT” → SH-07 quét camera/chọn ảnh → SH-09 hồ sơ backend và gửi yêu cầu; “Mã QR của tôi” → SH-08 với tư cách STUDENT. Thay màn tìm tên, giữ incoming/outgoing/history; không friendship hoặc tự cấp sharing. [Đặc tả QR thật](../../07-development/features/phase-2-dev-a-coaching-qr.md).

## ST-18 Reschedule Request

Current appointment, proposed slot, timezone, conflict result, recurrence scope và supervision requirement. Accept/decline; khi accept phải revalidate.

## ST-19 Chat

Linked resources (B08 local candidate): Student/Trainer chọn phiên bản Workout Plan đã publish, Planned Workout hoặc Appointment từ API đang có quyền đọc. Tin nhắn chỉ lưu loại/nhãn tối thiểu; màn mở link gọi backend Chat để kiểm cả hai người và period hiện hành, sau đó đọc lại API của owner. Khi không còn quyền, chỉ hiện “Tài nguyên không còn khả dụng”, xóa cache Chat liên quan; không dùng URL trực tiếp. Danh sách chọn đang phân trang phạm vi đầu tiên (20 mục, lịch gần hiện tại), không tuyên bố bao phủ mọi lịch sử. Lỗi mạng giữ nguyên commandKey cho lần gửi lại; lỗi 403/404/409 yêu cầu tải lại và chọn lại.

Conversation theo Coaching Period: Student giữ lịch sử của mình, Trainer chỉ xem period hiện hành có quyền. Local candidate cho chọn JPEG/PNG/PDF tối đa 10 MiB, xem tên/kích thước, gửi lại đúng command key sau lỗi mạng chưa rõ; tải tệp qua backend sau khi kiểm quyền và quét, không mở URL storage. Notification preview không chứa tên tệp/nội dung. Khi quan hệ kết thúc, quyền gửi/đọc tuân policy; retention/account erasure chưa được chốt.

