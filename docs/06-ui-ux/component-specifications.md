# Component Specifications

## Trang chủ và thông báo · 15/12/2026

Trên nền tím, chọn Cân nặng hoặc Đã nạp để xem đường cân nặng hoặc cột kcal thực tế trong 7 ngày kết thúc ở ngày đang xem. Chạm cột, điểm hoặc nhãn ngày để đọc số liệu tại chỗ. Thao tác này giữ nguyên ngày của lịch. Ghi rõ ngày cân gần nhất khi khác ngày đã chọn. Để trống khoảng thiếu số đo và ghi chú lượng nạp tạm tính. Hồ sơ HLV chưa có nhật ký cá nhân chỉ hiện trạng thái trống và lời nhắc hoàn thiện hồ sơ.

Chuông mở /notifications cho cả hai vai trò. Huy hiệu hiển thị tổng chưa đọc theo quyền hiện tại, tối đa 99+ trên màn hình. Danh sách mặc định Tất cả, có bộ lọc Chưa đọc và phân nhóm theo ngày Việt Nam. Mở một dòng để đánh dấu đã đọc và xem thao tác liên quan. Chỉ cập nhật trạng thái sau phản hồi thành công. Giữ thông báo trong ứng dụng độc lập với tùy chọn nhận thông báo đẩy.

## Chat main — owner12/12/2026

Trong chat trực tiếp, sheet chỉ nhắc lại đích gửi khi cần phân biệt người nhận. Nhóm giữ tên nhóm. Bộ chọn giáo án dùng thẻ lịch, tên gốc và khoảng ngày tính đến ngày cuối cùng. Ẩn mã vùng giờ và chú thích lặp ở lịch chỉ xem ngày. Chia sẻ chỉ số dùng thanh chọn ngày của Trang chủ, từng lần đo có giá trị và đơn vị riêng, chỉ gửi sau khi chọn và xác nhận. Chỉ hiện hành động đánh dấu đã đọc nếu API xác nhận có receipt của người nhận. Quyền gửi tin được xét riêng.

`ConversationUi` dùng chung header, avatar/coachRing và style của SOCIAL cho coaching standalone/new/modal. `MessageBubble` có row rộng toàn vùng hội thoại cho separator/HH:mm; text là action, nội dung có tương tác là group trung tính chứa các action độc lập. Không button lồng button, không control giờ lặp; media giữ long-press/custom accessibility action và bàn phím để kiểm giờ. Khoảng mở24px/140ms hoặc tĩnh khi reduced motion; màu theo token GymStar. `OlderMessagesStatus` giữ slot44px để tải/lỗi không đẩy vị trí đọc. `SharedTemplateCalendar` dùng30 ngày tương đối cho legacy, `DatedRangeCalendar` cho ISO range kết thúc loại trừ; cùng summary chỉ đọc từ snapshot, không tự áp lịch. Xem [yêu cầu hiện hành](references/gymstar-prototype-reference.md) và [evidence](../07-development/gymstar-main-chat-qa-20261212.md); implementation không thay nghiệm thu Browser/native.

> Nguồn visual hiện hành: [GymStar prototype](references/gymstar-prototype-reference.md), cập nhật03/12/2026. Các checkpoint Wave/V310 có ngày bên dưới giữ trạng thái source/test tại thời điểm đó; “chưa có Backend”, “chỉ preview”, “chưa triển khai” hoặc NOT RUN không phải kết luận cho mọi checkout hiện tại. Quyết định visual mới không biến implementation thành VERIFIED; kiểm source/runtime/evidence riêng.

## Admin GymStar — UX đợt 1 (04/12/2026)

- Giữ token và font hệ thống hiện tại của Admin worktree. Nền tảng dùng chung có nhãn enum tiếng Việt; giá trị API giữ nguyên và mã chưa biết không được suy thành trạng thái nghiệp vụ.
- `StatePanel` gọn, `QueryErrorPanel` tách lỗi/quyền/không tồn tại/xung đột khỏi rỗng. `TechnicalDetails` là disclosure native, giữ mã nguồn thật và sao chép có phản hồi. Dữ liệu số 0 khác null; ngày hết hạn null không đồng nghĩa vô thời hạn.
- `UserSelect` tìm bằng tên/email/điện thoại qua danh bạ có quyền, debounce và phân trang; chỉ chọn rõ ràng mới chuyển ID cho lệnh hiện có. Giữ focus khi chọn/chọn lại. Phân công Admin chỉ tìm Admin đang hoạt động; server vẫn xét điều kiện và quyền.
- Bảng có một vùng cuộn ngang, cards dùng cột minmax(0,1fr), chuyển một cột ở màn hình hẹp; dialog trap/restore focus, lý do/step-up/busy theo nghiệp vụ hiện có.
- Chi tiết HLV dẫn bằng danh tính; chứng chỉ/tài liệu/ghi chú/lịch sử tách rõ. Lịch sử lấy từ bản ghi persisted dưới `TRAINER_VERIFY`, batch tên người thực hiện qua User directory, không suy lịch sử từ trạng thái cuối. Blob xem/tải đi qua endpoint được xác thực và audit; không dùng URL công khai. Ca kiểm tra và giới hạn ở `docs/admin-ux-progress.md`.

## GymStar 3.10 / V310-01 — 01/12/2026

- Shared five-tab shell: Home, Cá nhân hóa, Chatbot, Tin nhắn, Cá nhân; same session/capability model for Student and Trainer. Retains UI19-006 `routeNames` order, active route/content ownership, queued taps and Web swipe-click suppression. Old catalog/coach routes remain in Stack. Modal/input locks yield the pager.
- `HomeMetricCards` has two equal-width native charts in one row; weight teal, kcal orange. Same source points in `HomeMetricDetail` via `GymStarSheet`. Unknown is a dash; missing dates have no invented points. Current kcal is actual Food Log with completeness in accessibility text and popup; planned meal data is unavailable. No energy-out graphic. UI font follows the current canonical system stack; embedded PDF fonts remain separate.
- Home read-only planned timeline and `ReadOnlyScheduleCalendar` do not register calendar move/log/confirm handlers. Timeline reads the occurrence's exact plan version/session, never actual execution history. Time track is presentation only; recorded timezone stays visible. No meal-plan fixture.
- Prototype content max 440px and padding 22px are explicit layout tokens; calendar on the personalization surface gets extra horizontal room to preserve 44px day targets at 360px. Sheet max 420px, scrollable body, separate backdrop and 44px close/previous/next actions. Actual viewport/accessibility/keyboard verification remains blocked by Browser permission; geometry from source is not visual acceptance.
- Owner's final theme decision supersedes dark Chatbot/QR descriptions below: all surfaces, composer/navigation/modals light; only the live camera image keeps its real appearance.

## Messenger refresh — 05/12/2026

ST-19 (`/messages`, `/chat`, `/chat/[conversationId]`) uses the owner's local `fitness-home-prototype/student-messenger.css` and `student-messenger.js` as its visual reference: purple wash, pill search, horizontal participant strip, rounded conversation cards, coach avatar rings and light composer. `MessengerBackground` renders the wash with the existing SVG dependency on native and web; `MessengerAvatar` uses actual participant names, with no invented photo, presence or unread state. Search is accent-insensitive over loaded conversations. Compose opens the existing coaching relationships; QR retains coaching discovery semantics.

Backend conversation identity, attachments, scoped resource sharing, retry command keys, explicit READ and historical read-only access remain authoritative. Loaded messages render chronologically, with incoming/outgoing grouping. Call actions remain disabled; prototype social groups and friendships do not create product authority. Action targets are at least 44px.

Validation: TypeScript, 34 targeted chat tests and Android Metro bundle passed. Browser inspection used the actual screen components rendered with fixture data at 390px; preview icons were substituted, and this does not establish live backend or physical-device/keyboard acceptance.

## Messenger — điều chỉnh owner 06/12/2026

- Chia sẻ giáo án trong hội thoại: dấu cộng → Chia sẻ lịch → chọn giáo án trong Kho giáo án → xem trước bảng đủ 30 ngày → Gửi lịch. Bỏ chọn khoảng ngày và chọn riêng lịch tập/bữa ăn. Tin nhắn hiển thị thẻ giáo án rút gọn, căn phải nếu bản thân gửi và căn trái nếu người khác gửi. Chạm thẻ mới mở bảng lịch đủ 30 ngày với cùng `ScheduleDayCell`/style của kho; bỏ dòng “Kế hoạch · 30 ngày”, chạm ngày để xem `PlannerDaySummary` chỉ đọc; không có kéo, sửa hoặc áp dụng giáo án của người gửi. Snapshot do backend đọc theo chủ sở hữu và phiên bản, giữ nguyên nội dung đã gửi khi nguồn thay đổi; quyền hội thoại/audience/thu hồi vẫn được kiểm tra.
  Kiểm tra bổ sung: 6 kiểm thử tích hợp PostgreSQL riêng PASS cho quyền nguồn, nguồn đổi, retry, snapshot và thu hồi. Đã quan sát luồng chọn giáo án/bảng đủ 30 ngày/chi tiết bài tập và bữa ăn trên trình duyệt local; không gửi tin vào hội thoại người dùng khi kiểm tra giao diện. Bảng trong tin đã gửi có kiểm thử component, chưa nghiệm thu gửi/nhận trên hai điện thoại thật.
- Bổ sung cùng ngày: giữ thanh avatar cuộn ngang ngay dưới tìm kiếm, song song với danh sách thẻ dọc. Thanh gồm bạn bè đã chấp nhận và HLV hiện tại; nhãn dưới avatar chỉ hiện từ cuối cùng trong họ tên trên một dòng. Nhãn truy cập và tìm kiếm vẫn dùng đầy đủ họ tên. Tìm kiếm lọc cả thanh avatar và các thẻ, chấm online tiếp tục dùng presence thật. Chạm avatar mở luồng trò chuyện hiện có.
- `/messages` dùng thẻ dọc cho cả hội thoại hiện có và bạn bè đã chấp nhận nhưng chưa có hội thoại. Một người có direct thread không bị lặp thành thẻ chưa nhắn. Tìm kiếm không phân biệt dấu/chữ hoa, bao gồm tên bạn chưa nhắn, tên hội thoại và người nhận trong các trang đã tải; giữ tải thêm cho lịch sử phân trang.
- Header chỉ giữ Quét QR và Tạo nhóm chat; bỏ Chọn người trò chuyện ở góc phải. Sheet tạo nhóm không có Quay lại kết nối.
- QR kết bạn mở thẳng camera sau quyền camera, có QR của tôi, Chọn ảnh QR và X của sheet. QR của tôi đổi qua lại QR cá nhân/camera; bỏ dán mã, Xem người dùng, nút bật/tắt camera và Quay lại kết nối. Kết quả quét vẫn cần người dùng gửi lời mời, không tự kết bạn. Từ chối quyền vẫn chọn ảnh được; background/đóng sheet dừng camera.
- Chấm xanh góc dưới phải avatar chỉ dùng snapshot presence đã xác thực từ backend. Không suy online từ đăng nhập, lịch sử truy cập hoặc fixture. Heartbeat15s, hết hạn45s; mất kết nối/background/đổi tài khoản xóa ngay chấm xanh phía client. Presence hiện theo tiến trình backend đơn, chưa chia sẻ giữa nhiều instance.
- Kiểm tra: TypeScript; 33 kiểm thử mobile liên quan và 5 kiểm thử WebSocket backend PASS. Browser local với tài khoản có 10 bạn bè đã kiểm tra thẻ dọc, tìm không dấu, sheet tạo nhóm và chấm xanh thật trên avatar; hai tài khoản thật xác nhận online/offline qua WebSocket. Camera/ảnh QR trên thiết bị thật và viewport360/390/430 chưa được coi là PASS nếu chưa có bằng chứng riêng.

## Quy tắc chung

Mọi component hỗ trợ nội dung dài, localization, dynamic type và trạng thái disabled. Component nghiệp vụ không được chỉ thể hiện đẹp ở dữ liệu mẫu.

## AppButton

- Variant: `primary`, `secondary`, `ghost`, `danger`.
- Size: `medium` 48 px, `large` 54 px.
- State: default, pressed, focused, loading, disabled.
- Destructive action phải ghi rõ đối tượng bị ảnh hưởng; không dùng icon đơn độc.
- Implementation `AppButton` tại `apps/mobile/src/design-system/components`: icon trang trí tùy chọn, nhãn tự xuống dòng, loading giữ nhãn + spinner và chặn thao tác cùng disabled/busy semantics; focus bàn phím có viền. Áp dụng cho Student/Trainer Home và các bề mặt entry/list/overview và hành trình workout detail/form/modal và Coaching hub/profile/relationship/sharing đã ghi trong handoff light UI. Legacy wrapper ngoài phạm vi vẫn giữ nguyên. `onPress` luôn được gọi không có đối số để native press event không trở thành domain/retry intent; disabled/loading chặn dispatch. `accessibilityHint`, style và tone danger cho secondary được hỗ trợ.

## AppCard, AppIcon & NavigationAction

- `AppCard`: surface theo theme, border nhẹ, radius 16, padding 16 và gap 12; không phải press target. Có optional title/icon/message và state loading/empty/error/info; loading dùng progressbar + busy, error dùng alert. Retry dùng AppButton và không truyền press event. Có thể override isDark từ context màn hình và style trình bày; mặc định cũ vẫn tương thích.
- `AppIcon`: dùng `expo-symbols` hiện có (Material Symbols trên Android/web, SF Symbols trên iOS), mặc định 24 px/regular; icon chỉ trang trí, nhãn được cung cấp bởi action cha.
- `NavigationAction`: icon + nhãn + chevron cho hàng, hoặc icon + nhãn trong tile co giãn; touch target tối thiểu 44 px, hỗ trợ xuống dòng và pressed state. Không cắt nhãn tiếng Việt. Optional description tự xuống dòng; action cha là press target duy nhất và callback nhận không đối số.
- ST-01 dùng CTA kế hoạch chính, nhóm tập luyện/theo dõi/coaching-AI, rồi account/capability/logout. Đây là thiết kế bổ sung cho Home hiện có, chưa triển khai các summary dữ liệu trong đặc tả mục tiêu ST-01.

## AppTextField

- State: default, focused, filled, error, disabled, read-only.
- Có label, placeholder, helper/error text và optional leading/trailing action.
- Đơn vị đo hiển thị trong field hoặc selector, không ghép vào label mơ hồ.

## StatusBadge

- Dùng semantic status, không dùng màu đơn độc để truyền đạt ý nghĩa.
- Hỗ trợ các nhóm: draft, pending, active, paused, completed, rejected, warning, error, estimated, unknown.

## MetricCard

Hiển thị label, value, unit, trend, measurement time và source/quality khi cần. Nếu thiếu dữ liệu, value là `—` và ghi `Chưa có dữ liệu`; không hiển thị `0`.

## GoalProgressCard

Hiển thị primary goal, target chính, progress, timeline, active training time và trạng thái. Có entry vào Goal Detail; không đặt nút chỉnh sửa trực tiếp trong `HUMAN_COACH` nếu actor không có authority.

## WorkoutCard

Phân biệt Workout Template, Planned Workout và Completed Workout. Hiển thị planned date và performed date riêng nếu khác nhau. Tag supervision requirement khi session yêu cầu PT.

## WorkoutPlanCard

Hiển thị tên plan, source/creator, duration, số session/exercise, media khi có và CTA theo authority. Với bề mặt chưa có GymStar tương ứng, pattern ảnh phủ/metadata SuperFit chỉ là tham khảo bổ sung, nhưng card không được mang tên `Recommendation` nếu nó không phải AI output.

## ExerciseListItem

Dùng cho Exercise Library, Exercise picker và playlist trong plan. Hiển thị tên, primary muscle, equipment, variation/canonical relation và media availability khi phù hợp. `Archived` hoặc `Unavailable` phải rõ ràng trong historical view và không được chọn cho plan mới. Đây là component sản phẩm cần cho B02; chưa có frame Exercise Library tương ứng được xác minh trong SuperFit.

## ExercisePicker

Component contextual dùng lại catalog query, search, metadata-driven filters, pagination và `ExerciseListItem`; không có production route riêng. Picker dùng single-selection radio semantics, nhận controlled `selectedExercise`, trả typed `ExerciseSummary` khi người dùng xác nhận và hỗ trợ `excludedExerciseIds`. Selection hợp lệ được giữ khi search/filter làm row tạm thời không còn visible; confirm bị khóa khi chưa chọn, khi selection bị exclude hoặc khi catalog chưa sẵn sàng. Static copy và accessibility text dùng tiếng Việt, còn tên Exercise giữ nguyên từ API.

## SearchAndFilterBar

Search input có label truy cập, clear action và trạng thái đang tìm; filter action có touch target tối thiểu 44 × 44 và summary filter đang áp dụng. Phân biệt first-use empty với no-result và cung cấp Clear filter cho no-result.

## NutritionSummaryCard

Hiển thị target và actual tách biệt, day type và logging completeness. Ngày thiếu log phải có nhãn `Dữ liệu chưa đầy đủ` và không tính 0 kcal.

## AttentionSignalCard

Chỉ dành cho deterministic/rule signals. Bắt buộc có loại signal, severity, detected time, evidence ngắn, Student và action phù hợp. Màu warning/danger tùy severity; tuyệt đối không gắn nhãn AI.

## AIRecommendationCard

Bắt buộc có:

- Nhãn `AI Recommendation` và loại recommendation.
- Audience: Student hoặc Trainer.
- Tóm tắt đề xuất.
- Lý do và evidence.
- Dữ liệu đã dùng, dữ liệu thiếu, recency/quality.
- Trạng thái lifecycle.
- `View details` và action theo authority.

Trong `HUMAN_COACH`, Student không được thấy nút tự áp dụng thay đổi plan nếu Trainer là authority.

## ProposalCard

Dùng cho Goal Proposal và Nutrition Proposal. Hiển thị current vs proposed, proposer, reason, effective date/duration, status và Student decision. Accept phải mở confirmation summary trước khi gửi.

## DataQualityBadge

Các nhãn chuẩn: `Confirmed`, `Estimated`, `Corrected`, `Stale`, `Suspect`, `Missing`, `Partial`. Tooltip hoặc info sheet giải thích nguồn và ý nghĩa.

## TimelineEvent

Dùng cho Goal Version, Goal Transition, Coaching Period, Plan Version và audit-visible history. Mỗi event có actor, time, summary và link đến resource nếu có quyền.

## EmptyState

Gồm tiêu đề, giải thích nguyên nhân, primary action và optional secondary action. Không dùng cùng một empty state cho “chưa tạo”, “không có quyền” và “lọc không có kết quả”.

## MobileBottomNavigation

Năm destination theo shell GymStar hiện hành: Home, Cá nhân hóa, Chatbot, Tin nhắn, Cá nhân; icon/label, active state và safe area rõ ràng. Chatbot là destination UI, không phải coaching mode hay business authority.

## AdminDataTable

Hỗ trợ search, filter, sort, pagination, column visibility và row actions theo permission. Bulk action chỉ xuất hiện khi policy cho phép. Sensitive fields masked mặc định.

## AdminActionDialog

Hiển thị target, action, impact, required reason, permission, step-up requirement và audit notice. Hành động nguy hiểm không được hoàn tất chỉ bằng một click từ table.

## DateInputField, DatePickerModal & LocalDateTimeInputField

- `DateInputField` + `DatePickerModal` là thành phần chọn ngày chuẩn cross-platform (Android & Web) thay thế nhập chuỗi `YYYY-MM-DD`: hiển thị ngày tiếng Việt `DD/MM/YYYY`, giữ payload nội bộ `YYYY-MM-DD` không convert qua UTC, không tự điền ngày mặc định khi field đang rỗng, hỗ trợ chọn năm xa/tháng/ngày không áp trần giả trước 1920, xử lý minh bạch ngày không tồn tại khi đổi tháng/năm (không clamp âm thầm), hủy không đổi giá trị, nút xóa cho field tùy chọn, giới hạn `minDate`/`maxDate`/`mondayOnly`, layout responsive theo `useWindowDimensions` bảo đảm chạm tối thiểu `44 × 44` ngay cả ở màn hình `360px` không tràn ngang, `SafeAreaView` và cô lập callback theo operation ID bất biến từng lần mở + unmount/disabled/`sessionKey`.
- `LocalDateTimeInputField` ghép `DateInputField` cho phần ngày với ô giờ `HH:mm` riêng cho các màn lịch hẹn/lịch tập địa phương, mặc định `Asia/Ho_Chi_Minh` (`Giờ Việt Nam`) cho bản ghi mới khi phù hợp và giữ nguyên múi giờ phi Việt Nam/lịch sử cùng phân giải DST UTC offset tường minh.

## MealTypeSelector

- Bộ chọn bữa ăn dùng chung cho Nhật ký dinh dưỡng (`NutritionScreen`) và Phân tích bữa ăn từ mô tả (`FoodAnalysisScreen`), giữ nguyên 5 giá trị enum nghiệp vụ (`BREAKFAST`, `LUNCH`, `DINNER`, `SNACK`, `OTHER`) và nhãn tiếng Việt tương ứng (`Bữa sáng`, `Bữa trưa`, `Bữa tối`, `Bữa phụ`, `Khác`).
- Không tự suy đoán hay tự chuyển bữa ăn theo giờ đồng hồ thiết bị.
- Bảo đảm `accessibilityRole="radiogroup"` / `"radio"`, trạng thái `checked`/`selected`/`disabled`, vùng chạm tối thiểu `44 × 44` (`flexWrap: 'wrap'`, `flexShrink: 1` không cắt chữ khi nhãn dài ở chiều rộng `360px`), và dấu hiệu chọn kép (nền nhấn mạnh, viền `2px` và dấu `✓`) không phụ thuộc duy nhất vào màu sắc hoặc ký tự tròn nhỏ.

## Hiển thị thời điểm không phụ thuộc múi giờ thiết bị

- **Mốc thông thường** (thời gian tin nhắn, thông báo trong ứng dụng, "cập nhật lúc", thời điểm phát hiện/sự kiện của Attention, tạo đề xuất, tạm dừng/cập nhật Goal, hiệu lực phiên bản Goal/Plan, đo cơ thể, nộp/xác minh hồ sơ Trainer, ranh giới chia sẻ và bắt đầu/kết thúc tập thực tế) là `Instant` thông thường: hiển thị theo `Asia/Ho_Chi_Minh` bằng `formatInstantVietnam` / `formatInstantDateVietnam` (`src/localization/instantDisplay.ts`), không đọc múi giờ máy hay điện thoại.
- **Mốc thuộc bản ghi đã lưu** (lịch tập, lịch hẹn gửi trong Chat, bằng chứng 100 ngày, khoảng dự kiến của Attention) giữ múi giờ/ngữ cảnh của bản ghi và hiển thị nhãn múi giờ (kèm offset theo đúng thời điểm, nên DST được phản ánh): dùng `formatRecordedScheduleTime` (bản ghi không có múi giờ hiện UTC kèm ghi chú chưa xác định, không đoán). Ngày đã lưu (`previousLocalDate`, `dueDate`) không bị đổi thành instant.
- **Mốc không có bối cảnh** như `completedAt` của lần xử lý AI vẫn hiện UTC có nhãn (`formatContextFreeInstant`).
- Thiếu giá trị, chỉ có ngày, không có offset/`Z` hoặc không parse được thì hiện "Chưa rõ thời điểm" (hoặc nhãn chưa rõ riêng của màn), không đoán giờ và không hiện "Invalid Date".
- Snapshot Workout Execution không trả timezone đã lưu của Planned Workout: giờ dự kiến trong lịch sử/chi tiết dùng `formatRecordedScheduleTime(instant, null)` để hiện UTC kèm ghi chú múi giờ bản ghi chưa xác định. Không lấy timezone tài khoản hiện tại hoặc đọc lịch đang sống để diễn giải lại snapshot. Giờ tập thực tế dùng quy ước mốc thông thường; duration/timer vẫn là khoảng thời gian.
- Đối chiếu đầy đủ inventory ngoài Chat/Attention, gồm vị trí giữ nguyên, tại [handoff time display consistency](../07-development/p7-time-display-consistency-handoff.md).

## Friendly Timezone Defaults & `TimezoneContextPicker` (`timezoneUtils`)

- Giao diện Mobile thường không hiển thị ô tìm/nhập hay chuỗi mã IANA thô: mọi tạo mới thực sự (`resolveNewRecordDefaultTimezone`) mặc định `Asia/Ho_Chi_Minh` (`Giờ Việt Nam`) bất kể múi giờ tài khoản hay thiết bị.
- Dữ liệu hiện có (`resolveExistingRecordTimezone`, chiến lược/version mục tiêu, lịch hẹn, occurrence, đề xuất, setting đã lưu) được giữ nguyên mã IANA và DST/offset trong dữ liệu/payload, nhưng hiển thị trên UI bằng nhãn tiếng Việt thân thiện phân biệt rõ từng vùng qua `formatTimezoneDisplay` (không gom thành nhãn mơ hồ); bản ghi thiếu múi giờ lịch sử vẫn giữ trạng thái chưa có múi giờ, không gán nhầm sang Việt Nam.
- `TimezoneContextPicker` dùng radio semantics (`44 × 44`, không nhập mã IANA) để chọn hoặc khôi phục ngữ cảnh thân thiện (bao gồm tình huống `409 NUTRITION_TIMEZONE_CONFLICT`) mà không tự động thử hàng loạt múi giờ hoặc bỏ qua xác nhận bắt buộc (xác nhận ngày/ngữ cảnh dinh dưỡng, xác nhận múi giờ đánh giá 100 ngày, opt-in thông báo đẩy theo từng danh mục/phiên, xem trước lịch và chọn UTC offset khi DST nhập nhằng).
- Tập lựa chọn của `TimezoneContextPicker` chỉ gồm giao của danh mục `ZoneId.getAvailableZoneIds()` mà Backend kiểm membership (sinh và đối chiếu bằng `apps/mobile/scripts/generate-backend-timezone-catalog.cjs [--check]` với JDK khớp runtime Backend) và các vùng `moment-timezone` hiển thị được; giữ alias hợp lệ như `Asia/Saigon`. Mã đã lưu nằm ngoài tập này vẫn hiển thị nhãn thân thiện và không bị đổi/canonicalize, nhưng không được đưa ra làm lựa chọn mới.


### Daily Diary Wave 4 search action

AppIcon search uses the platform magnifyingglass/search symbol inside a labelled external 50×50 search action. Clear remains an internal unbordered 44px action; all controls retain accessible labels. Student library is a two-column API catalog grid with honest media fallback; the workout picker retains its list presentation.

AppButton, NavigationAction, CapabilitySwitcher, DateInputField and DatePickerModal accept an optional isDark override (matching AppCard). The Personal surface passes false to keep its verified light presentation, including nested date picker and legacy hub; the legacy optional prop remains for compatibility; current GymStar surfaces use the owner-selected light palette, not OS dark appearance. Initials use the last two Unicode letter/number words and ignore punctuation.

### Daily Diary Wave 5 extensions

- `AppIcon`: `qr`, `flash`, `like` use existing SF/Material mappings and require an action label on their parent control.
- `MonthlyDiaryCalendar`: optional scoped move callback receives a snapshot of the source occurrences and proposed destination date. Hold 400 ms; cancel pre-hold jitter over 10 px; edge navigation every 700 ms. Pointer cancel, window blur, manual navigation, context change and unmount clear timers. Only the server reschedule result changes persisted data. Tap/keyboard source selection remains available.
- Coach dialogs share a light bounded 430px surface with scrollable body, visible close/back and fixed decision footer. Proposal decisions apply the entire proposal; Workout and Nutrition remain independent. Loading, source unavailable, retry, stale version, read-only history and missing authority are explicit.
- Human Coach Chat reuses `ConversationScreen` with an optional light modal presentation, fixed composer, parent-owned memory draft and exact period guard. Full Chat retains attachments and linked resources. Browser WebSocket offers only the documented public protocol plus a credential protocol; server selects only the public protocol.

### Wave 6 Chatbot frontend

`AppIcon` adds menu/compose/microphone/send/voice platform symbols inside labelled minimum 44px actions. The owner decision for GymStar 3.10 supersedes the earlier dark prototype: Chatbot, composer, QR and every modal use the shared light palette. No OS theme switch. Header and composer remain outside the scrollable message region. KeyboardAvoidingView and bounded multiline composer preserve space above StudentBottomNav. Reading above the bottom suppresses automatic scroll and offers an explicit new-message action.

`ChatbotSessionProvider` lives above authenticated Stack, keyed by actor, active capability and auth/capability epochs. Draft/turns are memory only across tabs, never persisted insecurely or sent as a conversation history. Request/conversation generation, abort and captured session guards reject late callbacks. New conversation is a confirmed local display reset, not server deletion. F01 correlation IDs are trace identifiers, not idempotency receipts: uncertain retries require an explicit new-attempt confirmation. Attach/voice explain unsupported capability without opening pickers/permissions; results render once with real provenance/state, no imitation streaming.


### GymStar 3.10 editor / body / report components

Mechanical weight ruler follow-up: fixed red centre needle,70px dial/radius14, moving0.5kg marks (whole/5kg emphasis) at16px/kg; selected decimal value determines exact mark offset. Values use catalog bounds rather than the prototype250kg limit. Readout is a44px exact-entry action. Hold400ms cancels release writes; disable/value/scope changes invalidate the retained gesture and preview. Decoration colors live in `colors.weightDial`; this red needle is instrument decoration, not an alert. InBody numeric/text fields use a wrapping two-column grid; date/time and selects span both columns. Back stays outside content scroll within the safe area and requests guarded departure after dismissing keyboard. Visual/device hit testing is still NOT RUN when Browser access is unavailable.

`PlannerDayEditor` and `PlannerLibrary` use `GymStarSheet`, shared font/tokens, real exercise picker and ephemeral actor/session/recipient drafts. Unsupported combined persistence is disabled with a short local explanation; existing domain routes remain active. `MetricRuler` uses fixed needles and preview-only responder moves; release writes once, hold400ms opens manual input, termination/cross-axis/stale session cancels. `BodyFigure` uses native SVG regions mapped to exact canonical metric identities. `BodyMap` reads accepted time-series values and appends scoped manual measurements; it never writes current values to profile. InBody form mirrors92field schema with accordion, validation and discard; PDF uses only saved accepted sources and real Vietnamese font, with separate source page. Native sharing/device and responsive Browser acceptance are still pending.


`PlannerProposals` shows actual schedule proposal cards with pending/history filters and exact Student identity; it reads all pages with captured session/signal, then opens the existing decision detail. `ConversationScreen` keeps its full composer outside message scroll, max440content, with a44px plus/send action and bounded tools area; no camera/mic grant or simulated call. `TrainerProfileScreen` confirmation stores one frozen intent identity; cancel clears it synchronously and stale confirms/pickers cannot dispatch. Personal gender uses the existing nullable enum PATCH with frozen retry. Colored coach ring uses shared tokens and is not coaching authority.

### Draft navigation and keyboard follow-up

`GymStarSheet` uses the native iOS keyboard avoidance container without changing backdrop/request-close behavior. InBody and the extended Coach application draft use Expo58 `usePreventRemove` for hardware Back, stack gestures and in-app Back; cancel keeps the draft, confirmed discard resumes the exact blocked action once. Retained confirmation cannot navigate after unmount/session invalidation. A clean cold deep link returns to Profile when no prior route exists. InBody export still uses saved values exclusively; this guard adds no persistence or new Backend contract. This follow-up is separate from the preview already approved by the owner.

The same draft guard covers Student/Trainer profile edits and the workout plan builder. Busy commands block discard until their result; authoritative save may release prevention for its success route, without replaying an older exit intent. Supplemental screen Back keeps the current stack and uses a domain parent only for a cold deep link. `/chat` redirects to the canonical Messages tab while conversation detail routes remain supported. Notification callbacks require the current actor/session/capability and never follow an untrusted payload route.

`SavedInbodyExport` owns one frozen saved-data confirmation, duplicate/cancel guards and PDF retry state. Body map tap opens the form; hold400ms opens this confirmation without also opening the form on release. Confirm is inert when source availability or owner scope is lost. InBody history rows are explicitly unsaved drafts (maximum8), separate from saved measurements and excluded from PDF. Native keyboard/share and responsive visual checks remain NOT RUN by the agent.
## Modal bổ sung GymStar 3.10

### Expo Go và hàng avatar Tin nhắn — 06/12/2026

`chatPhotoEnvironment.ts` dùng nhận diện native `isRunningInExpoGo()` cùng Constants fallback cho cả composer và picker, tránh lệch nhánh khi `executionEnvironment` thiếu hoặc không phản ánh Expo Go. Trong Expo Go không gọi MediaLibrary permissions/grid, chọn ảnh qua system picker rồi hiển thị preview. Đã xác minh Metro cổng 8081 chạy từ `apps/mobile` của repo; kết quả thiết bị thật cần tải lại app để xác nhận. Avatar hàng ngang tăng riêng từ 46 lên 58, ô chứa rộng 70; avatar trong danh sách dọc giữ 46. Không đổi Avatar mặc định dùng ở các nơi khác.

### Chọn ảnh trong Expo Go — 06/12/2026

`ChatContentComposer` và `InlinePhotoPicker` dùng trình chọn ảnh hệ thống khi `Constants.executionEnvironment` là `StoreClient` (Expo Go), cũng như trên Web. Nút thư viện mở trực tiếp trình chọn khi chưa có ảnh trong bản soạn. Không gọi quyền đọc toàn bộ thư viện hoặc `getAssetsAsync` trong Expo Go; tránh hiển thị lỗi thiếu quyền giả do giới hạn native của Expo Go. Sau chọn, giữ vùng xem trước/thêm/bỏ ảnh và nút Gửi; đóng/mở bảng giữ bản soạn. Hủy chọn không gửi hoặc xóa nội dung soạn. Bản development/standalone vẫn có lưới ảnh nội bộ theo quyền đã cấp. Giới hạn số ảnh, dung lượng, MIME, frozen retry và xác thực upload không đổi. Kết quả picker đến sau khi mất scope được giải phóng và không thêm vào hội thoại khác. Native picker trên điện thoại thật cần người dùng kiểm tra lại; kiểm thử tự động dùng mock.

### Tin nhắn gọn — 06/12/2026

`MessageBubble` dùng chung cho hội thoại HLV, trực tiếp và nhóm: mặc định chỉ nội dung, chạm để hiện/ẩn ngày giờ và trạng thái. Tên người gửi trong nhóm vẫn giữ để phân biệt thành viên. Xem ngày giờ là UI cục bộ, không tự gửi READ receipt; thao tác đánh dấu đã đọc vẫn tường minh trong phần chi tiết mở rộng. Nút xem ảnh/giáo án giữ hành vi mở nội dung, đồng thời hiện metadata ở ô tin nhắn gốc, không bị wrapper che mất thao tác accessibility. Màn xem giáo án không hiển thị dòng người gửi/“Chia sẻ lúc…”; các snapshot loại khác giữ metadata hiện có. Các tệp chính: `features/chat/MessageBubble.tsx`, `ChatScreens.tsx`, `MessengerScreen.tsx`, `ChatContentCard.tsx`; kiểm thử `chatScreens.test.tsx`, `chatContentRead.test.tsx`.

### Trang chủ theo fitness-home-prototype — 05/12/2026

Timeline Trang chủ phân biệt lịch tập bằng thẻ tím hiện có, lịch ăn bằng thẻ vàng nhạt (`dashboard.energySoft`, viền `energyBorder`, tiêu đề/icon `energyText`), cùng bảng màu bữa ăn trong Cá nhân hóa. Giữ nhãn và biểu tượng để phân biệt ngoài màu sắc.

`StudentDailyDiaryHome` đối chiếu HTML/CSS tại `D:\Projects\fitness-home-prototype`: phần đầu tím chuyển màu với safe area cùng màu, hai thẻ biểu đồ nhỏ, điều hướng ngày và một khung Lịch ăn & tập. `HomeScheduleTimeline` ghép bài tập/bữa ăn đã lưu từ Cá nhân hóa với các Workout occurrence còn hiệu lực theo giờ. Dữ liệu bài tập của occurrence tiếp tục đọc đúng phiên bản/session đã lên lịch, không suy từ giáo án hiện tại. Cột giờ nằm trái, thẻ tím nhạt nằm phải, vạch giờ hiện tại chỉ hiện cho hôm nay khi có đủ vị trí/giờ hợp lệ; không biểu thị đã hoàn thành. Giờ cũ chưa đặt được giữ là chưa biết, không gán giờ giả.

Thẻ calo vẫn đọc Actual Food Log và giữ trạng thái thiếu dữ liệu/partial; kcal của bữa ăn trong lịch có nhãn dự kiến và không tự cộng thành lượng ăn thực tế. Trang chủ chỉ xem lịch, không có thao tác ghi/xóa. Giữ luồng popup biểu đồ, chọn ngày, khóa vuốt và tự phân giao diện theo capability. Không thay giao diện Trang chủ HLV trong lượt này. Đã kiểm tra mã nguồn tham chiếu; so sánh ảnh trực tiếp chưa chạy do browser access host không khả dụng với Opera/Chrome.

Lịch tháng Cá nhân hóa giữ nguyên bố cục `ReadOnlyScheduleCalendar`, nhận thêm gesture từ `PersonalPlannerCalendar`. Timeline soạn ngày dùng chung với Kho giáo án qua `PlannerDayEditor` (timeline mode); lịch thật có nút Lưu kế hoạch. Popup xóa dùng chung `TemplateDayDeleteConfirmation`. Nhấc sau 400 ms, giữ mép 700 ms chuyển tháng, thả ngày đã có lịch yêu cầu xác nhận đổi chỗ; thùng rác chỉ xóa sau xác nhận. Ngày đã qua tối lại khi kéo và không nhận lịch thả vào; nhấc từ quá khứ chỉ sao chép sang hôm nay/tương lai, không xóa hoặc đổi chỗ ngày gốc. Thao tác qua hai tháng ghi atomically và giữ nguyên actual logs.

`SavePlannerTemplateButton` cho lưu nhanh ngày 1–30 của tháng đang xem thành giáo án mới với tên và xác nhận. Sau thành công, bản sao lịch thu nhỏ rồi bay vào icon Kho giáo án; bản gốc không bị xóa. Giảm chuyển động theo cài đặt hệ thống; không phát hiệu ứng khi lưu lỗi. Intent/ID được giữ khi thử lại kết quả chưa xác định. Native visual acceptance chưa được kiểm tra trên điện thoại.

Nút lưu nhanh và tiêu đề popup hiển thị “Lưu vào kho”, bỏ dòng mô tả “Lưu ngày 1–30…” trong popup; định dạng lưu không đổi. Khi nhấc lịch, header, danh mục bài tập, nút lưu, vùng đề xuất và số đếm giảm opacity về 0.15 và chặn tương tác nền. Toàn bộ container lịch được nâng zIndex/elevation, giữ thùng rác nền đặc ở trên các phần phía dưới để chữ không chồng lên nhau. Không bọc thêm container quanh hiệu ứng bay để giữ đúng hệ tọa độ của animation.

`ModalSurface` dùng cho editor/preview toàn màn: SafeAreaView sáng, cột nội dung tối đa 440, KeyboardAvoidingView iOS padding; ScrollView con nhận keyboard insets và giữ tap để tới thao tác cuối. `KeyboardSafeOverlay` dùng cho card popup hiện có, nền ngoài trong suốt để giữ backdrop; không thay onRequestClose, busy guard hoặc lifecycle của Modal chủ quản. Header/close và footer hiện có được giữ, tránh nhân đôi thanh điều hướng.

Coaching/Workout/Execution buttons dùng font UI hệ thống theo reference hiện hành, vùng bấm tối thiểu 44 và nhãn được wrap; busy đồng thời khóa thao tác, kể cả callback được giữ lại. Content supplementary dùng cùng cột handset 440, card trắng và semantic light tokens. Các màn không có HTML riêng là thiết kế bổ sung; chưa xác nhận visual/native khi Browser không truy cập được.


## Chat composer and immutable shared plan — 03/12/2026
Direct/group/coaching reuse one presentation row: four 44px media tools, growing text input with trailing emoji, transparent outlined like/send action. Media preview/recording expands intentionally in a sheet; send and retry authority stays in each conversation command handler.

Shared plan preview/detail reuse SharedSnapshotView, with snapshot-only day selection, chronological meal/workout cards and ordered prescriptions. Version2 adds structured days; version1 display sections remain readable without fetching live plans. Unknown time stays unknown, missing kcal is not summed as zero. Revoke is a secondary confirmed action available only to the sender. Browser/source/platform evidence is recorded separately.


### Điều chỉnh chat trực tiếp của owner — 03/12/2026
Áp dụng cho direct/group/coaching, thay hình ảnh chat cũ tương ứng:
- Header surface trắng/sáng, viền dưới mảnh; quay lại → avatar → tên đậm tối/quan hệ thật → ⓘ. Tên truncate, không dựng online. Bỏ nút gọi thoại/video và khoảng trống; không khôi phục header tím hoặc fade/gradient nền hội thoại.
- Bubble gửi tím GymStar, nhận surface sáng; media/snapshot sở hữu một lớp trình bày, không bọc khung tím lớn hoặc bubble kép. Ảnh giữ tỷ lệ. Metadata gửi/đọc chỉ từ server.
- Voice là pill inline, play/pause trái và tiến trình/thời lượng từ playback engine; không sheet chọn Phát/Tải âm thanh và không download voice. Không tự phát tin nhận, chỉ một player; retry chỉ GET, recheck quyền khi resume/replay, hủy request/resource/listener khi đổi thread/session. Bản ghi nháp vẫn nghe trước/gửi/hủy, không tự gửi sau dừng.
- Composer giữ +/camera/album/mic/field có emoji/like hoặc send trên một hàng, vùng chạm44px. Empty trở40px sau multiline/clear/send/code; tăng tới104px rồi cuộn bên trong. Kiểm CSS360/390/430, focus/disabled/draft/emoji.
- Shared snapshot vẫn read-only theo Home, giữ unknown/time/count/revoke. Riêng tên bữa14px/700; không đổi font PDF.
- ⓘ mở “Chi tiết cuộc trò chuyện”: danh tính/quan hệ thật, profile chỉ khi route/quyền hiện có, nhóm có thành viên. Bốn danh mục Ảnh/Tin nhắn thoại/Lịch ăn & tập/Chỉ số cơ thể dùng metadata keyset20mục từ GET /chat-content/{channel}/{thread}/items, không tải lịch sử/binary để lọc. Chọn mục recheck quyền qua viewer/player/snapshot. Error che dữ liệu cũ; có empty/loading/retry/tải thêm; không suy count toàn bộ.
Implementation và test source không phải Browser/native acceptance. Native và các ca lịch sử NOT RUN chỉ đổi trạng thái khi có evidence mới.


### Recorder inline — bổ sung owner03/12/2026
Ghi âm trực tiếp thay composer bằng một hàng thùng rác / pill tím / gửi. Không modal “Ghi âm” hoặc nút “Bắt đầu ghi”. Tap bắt đầu ngay sau quyền; giữ350ms bắt đầu, thả kết thúc vào preview, không gửi. Click sau hold bị chặn; Enter/Space có thao tác tap tương đương. Pause/resume điều khiển recorder thật; ✓ kết thúc để nghe nháp, preview dùng player inline. Indicator/progress là thời lượng ghi thật, không waveform giả. Text draft bên ngoài recorder được giữ.
Quyền cấp muộn sau hold release phải dọn track và bỏ start. Pointer cancel/mất focus/background/thread/session/unmount dừng và dọn capture; native audio mode được tuần tự hóa giữa các phiên. Giới hạn120giây/10MiB, bản rỗng/quá ngắn bị chặn. Gửi lúc ghi kết thúc hợp lệ rồi upload một lần; retry giữ nguyên draft/commandKey; thành công trở composer, không mất text draft. Giữ private media/scanner/validation và player tin đã gửi không download voice.
Nghiệm thu riêng tap/hold/permission/release-pending/pause/resume/preview/send/retry/cancel/limit/thread/logout, CSS thực360/390/430 và microphone thật→recipient. Unit/audio tổng hợp không thay Browser microphone PASS; native chưa chạy ghi NOT RUN.

## GymStar Admin desktop extension — 03/12/2026

`AdminLayout` groups navigation into Overview, Users/Trainers, Content, Support/Moderation, Operations, Security/Configuration. Desktop sidebar collapses; below 900px it becomes a modal drawer with focus loop, Escape and focus restoration. Account disclosure contains identity, effective permission count and logout. No fake search/notification. `AdminIcon` uses one stroke SVG system.

Tables keep overflow in a named keyboard-focusable region. `ManagedDialog` supplies focus/escape/restore for retained workflow forms; `ConfirmationDialog` is used for reviewed sensitive commands. Query keys include filters, pagination and resource IDs; auth cleanup clears query state. `StatePanel` distinguishes loading/empty/error with retry where supported; unknown operational values stay unknown. Data correction uses its own scoped preview/review/apply page. A persistent privileged-access banner survives navigation and rechecks grants.

Nutrition uses a provenance table with server search/status/pagination and grouped source, nutrient and portion fields. HLV application rows show display names from the privacy-minimal User directory port. Infrastructure views share one navigation entry and tabbed jobs/delivery/media/health workspace; no pretend retry/cancel.

### Admin catalog and correction extension — 05/12/2026

Follow-up 06/12/2026: Trainer queue search submits trimmed name/email to server with status and pagination, resetting page on criteria changes; reset clears all criteria, cancellation/query identity isolate late responses. Correction orders case/type/subject before grant and explains mandatory re-selection. Expired/revoked/denied grants remove preview and step-up; no cached authority. Upload unknown outcomes retry the original expectedVersion; committed write/readback error has read-only refresh, never an automatic repeated write. Supplementary Admin design; Browser results are recorded separately in the canonical progress checklist.

Integration 07/12/2026: Trainer application pages retain the new Admin layout, authenticated document preview/download, partial-query retry and review history. Submitted personal/contact and experience snapshots, declared certificate title and identity-document type labels remain available within that layout; submitted full name takes precedence in list/detail headings. Trainer document storage uses the shared binary storage implementation while retaining identity image decoding and minimum 200×200 validation. Browser visual verification of the combined pages remains NOT RUN.

Exercise images use private authenticated reads, static thumbnails, PNG/JPEG content validation, 10 MiB/16 MP limits and clean scanning before association. Create saves a real draft before attaching its selected image; failed upload retries that draft. Only DRAFT media can change with expectedVersion, increment and audit; detaching retains storage assets. Blob URLs are revoked presentation resources, never persistence. GIF is explicitly unsupported.

Food provenance prioritizes explicit synthetic metadata over legacy default source labels. A source declaration is not verification; missing/conflicting metadata remain distinct. FDC identifiers and original declarations are in source disclosure; nutrients use per100g basis and preserve null versus0. CorrectionComparison presents schema-normalized business fields, actual changes, actor/time/case/reason and Vietnamese validation. Raw snapshots remain closed technical detail within correction permission. User profile absent/null phone PATCH means keep; explicit blank clears to null, with history. Support-case and own active-grant pickers replace internal ID entry where APIs support selection.

### Kho giáo án chung — owner correction 12/12/2026

“Giáo án” gồm kế hoạch tập, ăn hoặc cả hai. Dùng một collection/thẻ trong `PlannerLibraryContent`, một lịch và cách chọn ngày; không nhóm/tab/kho thực đơn riêng. Bản đã lưu mở ở chế độ xem, `PlannerDaySummary` dùng chung `TimelineRow` với `MealPlanDayTimeline` cho bữa ăn của cả nguồn planner và nutrition: giờ bên trái, đường tím, viền vàng; giữ tên/khẩu phần/kcal đã biết và phân biệt giờ gợi ý. Chế độ xem không có thêm/xóa. Cơ chế chỉnh sửa planner hiện có mở bằng thao tác riêng, không đưa vào popup đề xuất.

Thẻ chat có “Xem chi tiết” / “Lưu giáo án”, sau backend thành công hiện “Đã lưu” và vẫn xem được; không nút mở kho hoặc tự điều hướng. Adapter đọc giữ dữ liệu domain gốc và cảnh báo; không mở rộng Apply hay tự ghi lịch/log/target. Chi tiết contract và giới hạn kiểm chứng ở [workflow contract, 12.3](../08-ai/agent-workflow-extension-contracts.md). Thiết bị thật chờ chủ dự án kiểm tra.


### Chat v3 · 12/12/2026

Trong Tin nhắn, ChatAvatar dùng colors.coachRing xanh dương chuyển nhẹ sang lavender hướng 1–2 giờ, khoảng hở lấy nền nơi đặt avatar. Chỉ metadata đủ điều kiện mới bật viền. Ảnh đã có và chữ cái dùng cùng khung. GymStarSheet giữ tiêu đề, ShareSheetBody tách vùng cuộn khỏi nút gửi và đổi giáo án hoặc xác nhận chỉ số. Bộ chọn, thẻ và chi tiết dùng chung tên chỉ số tiếng Việt từ danh mục, giữ nguyên dữ liệu gốc và thời điểm đo.

## GymStar · Unified account decision · 2026-12-12

The trainer dashboard is superseded by Trang chủ, Cá nhân hóa, ChatGiHiHi, Tin nhắn and Cá nhân. A single Home group icon opens Học viên của tôi. Professional status and editing belong with personal information. An eligible coach has no personal goal card. Keep the blue–lavender coach ring. A deferred personal profile cannot block authorized coaching. Self data belongs to the actor. Student data requires a current relationship, period and scope.

Admin assesses document content manually. Three valid independent uploads may share a checksum. Verification, coaching authority and accepting new students are separate. Confirmed appointments appear for both participants, independent of workout lifecycle. A weight drag has a single preview and release value at the needle. See the [implementation and QA record](../07-development/gymstar-unified-1212.md) for limitations.

### Kho giáo án + Apply bữa ăn — owner extension 12/12/2026

Mọi giáo án cá nhân dùng cùng thẻ và hộp thoại xác nhận. Chọn ngày bắt đầu bằng DatePickerModal. Hiện khoảng ngày và “Thay toàn bộ lịch tập và ăn”, kể cả ngày trống. Chỉ bật xác nhận khi đã đọc phiên bản các tháng và lựa chọn đang dùng. Chặn bấm kép, dùng lại commandKey khi chưa rõ kết quả, tải lại bản xem trước khi gặp 409.

`plannerDisplayName` chỉ định dạng hiển thị: giữ tên ngắn tự đặt, thay tên dài/dạng trả lời AI bằng Thực đơn/Lịch tập/Giáo án + số ngày, áp dụng cả bản cũ mà không sửa DB. Card bỏ tiền tố Khoảng ngày và đoạn giải thích sync dài; status ngắn vẫn còn. Card dùng bố cục dọc khi fontScale >1.3 hoặc width <360. Viewer dùng `GymStarSheet` + lịch chung, chọn ngày hiện timeline ngay dưới; header không lặp mô tả AI. Chất lượng chỉ một nhãn ngắn; không in UNVERIFIED hay từng warning generic ở đầu màn. `MealPlanMealContent` dùng chung giữa timeline kho và Home: món, lượng, đơn vị, kcal khi có và cảnh báo dị ứng tại món/bữa; Home giữ thứ tự timeline theo giờ đã lưu, bữa chưa có giờ hiển thị Chưa chọn giờ. Fallback không ghi thành giờ thật. Không thêm/xóa trong viewer; editor planner vẫn là thao tác riêng.

Đây là extension theo yêu cầu trực tiếp, không phải xác nhận parity ảnh/prototype hay Device UAT. Báo cáo: `reports/planner-meal-apply-20261212/handoff.md`.
# Planner Apply runtime correction — 12/12/2026

Apply preview and command failures must render inside the active detail/confirmation sheet. A missing route reports that Backend needs updating; connection/uncertain responses offer retry with the same command identity; version conflicts refresh preview and require confirmation again. No success is emitted before commit. After committed Apply, PlannerSession displays the committed month and a brief “Đã áp dụng giáo án” toast. Only a day tap opens its detail sheet. Meals-only replacement preserves executable workout occurrences using `replacedWorkoutDays`; null/absent keeps legacy behavior. Device verification is separate from automated component tests; see `reports/planner-apply-runtime-20261212/handoff.md`.

## Explicit meal hours in the shared library — 12/12/2026

Đề xuất và chi tiết trong kho chỉ cho xem. Mỗi draft chỉ có một thẻ thao tác ở lượt mới nhất, dù người dùng bổ sung tập hay ăn sau đó. Mọi nguồn dùng chung PlannerDayEditor để thêm, sửa, xóa và đổi giờ. PlannerEvent và TimelineRow xếp chung bài tập và bữa ăn. Liên kết bằng mealId và itemId. Khi chưa có giờ, hiển thị “Chưa chọn giờ” hoặc đánh dấu “Gợi ý”. Chỉ dùng giờ gợi ý trên lịch khi người dùng đồng ý. Lưu thay đổi không tự áp dụng lại. Bằng chứng V93 trước thay đổi nằm trong reports/planner-meal-times-20261212/execution-result.md.

## Lịch cá nhân và Kho giáo án · 12/12/2026

- Dashboard dùng chung trục giờ cho tập và ăn. Hàng giờ hiện tại chỉ thuộc hôm nay, đứng trước các mục trùng giờ và mục chưa có giờ. Màu thời gian không biểu thị hoàn thành.
- Lịch Cá nhân hóa phân biệt ngày đã qua bằng nền trung tính hoặc đỏ nhạt nếu có lịch. Hôm nay màu tím, ngày chọn có gạch dưới. Lịch mẫu giữ số ngày tương đối.
- Chi tiết giáo án có một tên và một thao tác Chỉnh sửa theo quyền. Back đóng lớp trên cùng. Với giáo án có sẵn, sau khi lưu hoặc bỏ thay đổi, trở lại chi tiết và giữ ngày đã chọn nếu còn hợp lệ.
