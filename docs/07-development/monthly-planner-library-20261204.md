# Kho giáo án theo lịch tháng — 04/12/2026

## Kéo lịch trong bản soạn giáo án — 05/12/2026

### Cá nhân hóa dùng chung trình soạn ngày và thao tác kéo

- Giữ nguyên lịch tháng, thứ, nút chuyển tháng, màu ngày và viền hôm nay. Chạm ngày hiện tại/tương lai mở trực tiếp timeline dùng chung với trình soạn giáo án: thêm bài tự nhập hoặc từ thư viện, bữa ăn linh hoạt, giờ bắt buộc/không trùng, xem/sửa qua thẻ và popup xác nhận xóa. Có nút Lưu kế hoạch để ghi lịch thật; kho giáo án vẫn độc lập.
- Giữ 400 ms để nhấc ngày có kế hoạch; di chuyển trước ngưỡng 10 px hủy giữ để cuộn bình thường. Giữ sát mép 700 ms chuyển tháng và giữ nguyên lịch nguồn trên tay. Hỗ trợ ngày 31 và độ dài tháng thực tế. Thả vào ngày trống chuyển lịch; thả vào ngày có kế hoạch hỏi đổi chỗ; thả vào thùng rác hỏi xóa bằng cùng component xác nhận.
- Không chỉnh sửa hoặc thả lịch vào ngày đã qua. Trong lúc kéo, các ngày quá khứ tối lại. Có thể nhấc bản soạn lịch tháng trong quá khứ để sao chép sang hôm nay/tương lai, kể cả khác tháng; ngày gốc giữ nguyên và không hiện thùng rác. Ngày đích có lịch yêu cầu xác nhận thay thế bằng bản sao, không đổi chỗ với quá khứ. API chỉ ghi tháng đích khi sao chép khác tháng. Lịch thực thi cũ vẫn được xem/quản lý qua module Workout; không biến occurrence thành bản soạn hoặc ghi đè ngày có occurrence khi kéo. HUMAN_COACH và Trainer vẫn chịu kiểm tra quyền tại backend.
- `PUT /planner/calendars` nhận tối đa hai tháng với phiên bản đã đọc và một commandKey. Khóa actor, kiểm tra quyền/phiên bản/ngày, lưu cả hai revision và domain cancellation trong cùng transaction. Lỗi rollback cả hai tháng; retry dùng nguyên payload/key và trả receipt cũ. Không sửa actual workout/food logs hoặc Nutrition Goal. Dùng ngày rỗng rõ ràng khi xóa/chuyển nguồn để cập nhật lịch và bảo toàn lịch sử.
- App chỉ công bố thay đổi lịch sau phản hồi thành công; lỗi kết nối giữ thao tác để thử lại nguyên vẹn. Cảm giác kéo sát mép và hiển thị bàn phím trên điện thoại cần kiểm tra trực tiếp qua Expo Go.
- Nút Lưu vào Kho giáo án chụp riêng ngày 1–30 của tháng đang xem (gồm bản soạn hiện tại), yêu cầu tên và xác nhận rồi dùng API lưu template độc lập; không tự lưu/áp dụng lên tháng hiện tại. Thử lại dùng đúng template ID và commandKey cũ. Sau khi server xác nhận, bản sao lịch thu nhỏ rồi bay đến icon kho trong 1,1 giây; lịch gốc được phục hồi sau hiệu ứng. Tôn trọng Reduce Motion, bỏ qua chuyển động nếu không đo được vị trí; không diễn hiệu ứng thành công khi API lỗi. Callback hết phạm vi/unmount không phát hiệu ứng. Component: `SavePlannerTemplateButton.tsx`; kiểm thử: `savePlannerTemplateButton.test.tsx` và `personalPlannerCalendar.test.tsx`.
- Tệp thay đổi cho phần Cá nhân hóa: `PersonalizationTabScreen.tsx`, `components/PersonalPlannerCalendar.tsx`, `components/PlannerDayEditor.tsx`, `components/ReadOnlyScheduleCalendar.tsx`, `components/templateCalendarDrag.ts`, `services/monthlyPlannerApi.ts`, `MonthlyPlannerController.java`, `MonthlyPlannerService.java`, `contracts/openapi/openapi.yaml`, `contracts/openapi/monthly-planner.yaml`, `docs/06-ui-ux/component-specifications.md` và kiểm thử `personalPlannerCalendar.test.tsx`, `plannerLibraryNavigation.test.tsx`, `MonthlyPlannerIntegrationTest.java`. Giữ nguyên thay đổi có sẵn, không stage/commit/push.
- Kiểm chứng: 36 kiểm thử mobile liên quan và 15 kiểm thử backend PostgreSQL đạt; API batch được kiểm tra qua Spring MVC. Backend đã đóng gói/chạy lại, health `UP`, Android bundle HTTP `200`. Chưa kiểm tra cảm giác kéo trên điện thoại thật.

- Tâm ô ngày đang kéo bám đúng điểm chạm. Quy đổi tọa độ gesture sang tọa độ cửa sổ bằng vị trí đo của chính Pressable nhận gesture để tránh lệch do thanh hệ thống; khung gốc giữ native view để đo chính xác. Cùng phép quy đổi dùng cho ô đích và thùng rác.
- Thả vào ngày trống để chuyển toàn bộ lịch. Thả vào ngày đã có lịch mở popup xác nhận đổi toàn bộ lịch giữa hai ngày; đóng popup giữ nguyên cả hai ngày.
- Trong lúc kéo, hiện vùng thùng rác gần cuối màn hình. Vùng này đổi màu khi ngón tay đi vào; thả tay trong vùng mở popup xác nhận xóa toàn bộ kế hoạch của ngày nguồn với nền xung quanh mờ đi. Chỉ nút Xóa màu đỏ mới xóa; Giữ lại, X hoặc chạm nền đều giữ nguyên lịch. Xác nhận xóa kết thúc ở khung lịch bên ngoài. Hủy kéo hoặc thả ngoài vùng hợp lệ giữ nguyên dữ liệu.
- Di chuyển, đổi chỗ và xóa chỉ cập nhật bản soạn giáo án. Chỉ nút Lưu giáo án mới ghi API; không tự áp dụng vào lịch Cá nhân hóa. Giữ nguyên bài tập, bữa ăn, giờ, thông số và định danh khi chuyển/đổi ngày.
- Xác nhận xóa từ thùng rác và nút Xóa trong ngày dùng chung `TemplateDayDeleteConfirmation`: khung tối đa 360, tiêu đề gọn, hai nút Giữ lại/Xóa rộng bằng nhau và nền xung quanh mờ đi. Không dùng header lớn/nút X của `GymStarSheet` cho xác nhận xóa nhanh.
- Kiểm thử renderer và controller kiểm tra tọa độ, đổi chỗ có xác nhận, xóa qua thùng rác, hủy kéo và payload lưu. Cảm giác kéo và vị trí hiển thị thực tế cần kiểm tra thêm trên điện thoại qua Expo Go.

## Sửa lỗi không lưu được giáo án — 05/12/2026

- Tiến trình trên cổng 8080 chạy JAR đóng gói lúc 20:10:49 ngày 04/12, trong khi DTO mới được biên dịch lúc 02:57 ngày 05/12. Đọc metadata JAR cũ xác nhận thiếu `Exercise.itemId` và `Exercise.order`; app mới gửi các trường này và Jackson được cấu hình từ chối trường lạ.
- Đóng gói lại và chạy đúng JAR mới lúc 03:28 ngày 05/12. Kiểm tra artifact xác nhận có cả hai trường. Helper `D:\Projects\start-fitness-backend.ps1` đóng gói trước khi chạy JAR để tránh khởi động lại artifact cũ; giữ nguyên cấu hình/database và tắt indexing tự động. JAR trước sửa được giữ ở `D:\Projects\planner-save-fix-backend-before.jar`.
- Backend bổ sung ngày vào lý do validation và trả lỗi định dạng an toàn. `monthlyPlannerErrors.ts` chỉ hiển thị thông báo người dùng từ error boundary planner tương ứng HTTP 4xx; không đưa lỗi server/stack trace ra giao diện. `PlannerLibrary.tsx` giữ bản soạn khi lưu thất bại.
- Bổ sung kiểm thử trong `MonthlyPlannerIntegrationTest.java`: PUT payload đúng định dạng mobile mới qua Spring MVC, commit vào PostgreSQL cô lập, GET đọc lại bài thư viện/bài tự nhập/thông số bỏ trống/giờ/bữa ăn/itemId/order; retry không nhân bản. Payload thiếu giờ bị từ chối với lý do đúng ngày và không tạo mẫu.
- Kết quả: **11 kiểm thử backend**, **9 kiểm thử mobile**, TypeScript, ESLint tệp liên quan và `git diff --check` PASS. Backend qua Wi-Fi hiện tại `192.168.81.3:8080` trả health `UP`; Android bundle HTTP `200` và có API URL đúng IP Wi-Fi.
- Các tệp bổ sung/chỉnh trong lượt sửa này: `MonthlyPlannerService.java`, `MonthlyPlannerErrorAdvice.java`, `MonthlyPlannerIntegrationTest.java`, `monthlyPlannerErrors.ts`, `PlannerLibrary.tsx`, `monthlyPlannerErrors.test.ts`, `monthlyPlannerLibrary.test.tsx`, tài liệu này và helper khởi động ngoài repo. Các thay đổi agent đã làm trước đó được giữ nguyên; `git status --short` vẫn modified/untracked, không stage/commit/push. Chưa thao tác lưu trên tài khoản thật hoặc xác nhận trực tiếp trên điện thoại.

Quy tắc do chủ dự án chốt: mỗi giáo án là mẫu ngày 1–30. Bấm **Áp dụng** thay toàn bộ ngày 1–30 của tháng hiện tại theo múi giờ tài khoản; ngày trống trong mẫu cũng thay ngày tương ứng thành ngày nghỉ. Ngày 31 giữ nguyên; tháng Hai bỏ qua các ngày không tồn tại, không dồn sang tháng sau.

## Giao diện và dữ liệu

- Kho mở từ biểu tượng phía trên trang Cá nhân hóa. Danh sách là các thanh ngang, phần tên mở lịch chi tiết và nút Áp dụng riêng bên phải.
- Chi tiết là lịch 30 ngày, chọn ngày để xem/sửa tên, giờ, bài tập, hiệp/lần/giây/tạ và bữa ăn dự kiến. Xong quay về lịch; Lưu giáo án lưu mẫu vào PostgreSQL. Sửa mẫu không tự sửa những tháng đã áp dụng.
- Tạo mẫu lấy các ngày đang soạn/đã lưu của tháng đang xem, giới hạn ngày 1–30. Không có mẫu thì hiển thị trạng thái trống, không tạo dữ liệu minh họa.
- Trang Cá nhân hóa và Home đọc cùng phiên bản lịch tháng. Lưu một ngày không xóa lịch các ngày khác. Chỉnh bữa ăn riêng không hủy buổi tập đã xác nhận của ngày đó.
- Các bảng `monthly_planner_templates`, `monthly_planner_revisions`, `monthly_planner_months`, `monthly_planner_receipts` do backend quản lý. Lịch tháng lưu snapshot bất biến, có actor, phiên bản, nguồn mẫu và thời điểm; con trỏ tháng trỏ đến snapshot mới nhất.

## Quyền, lịch sử và ghi đồng thời

- Mẫu chỉ được tài khoản sở hữu đọc/sửa. Lịch hiện tại và Apply yêu cầu Student Profile của chính actor. Trainer có thể soạn mẫu riêng; áp dụng trực tiếp cho học viên qua quan hệ huấn luyện chưa nằm trong API này.
- Học viên có hồ sơ hợp lệ được tự quản lý lịch và giáo án cá nhân trong cả SELF_DIRECTED và HUMAN_COACH. Không cần HLV duyệt. HLV chỉ xem lịch tập theo quyền hiện hành, thay đổi qua đề xuất. Giữ buổi đã xác nhận và lịch sử, kiểm tra trùng giờ khi áp dụng và khi nhận đề xuất. Không đổi quyền AI hoặc mục tiêu chiến lược.
- Version của mẫu và lịch tháng, command key, khóa theo Student/actor và transaction PostgreSQL bảo vệ các lần lưu/áp dụng cạnh tranh. Retry giữ nguyên body/key; conflict không tự động áp dụng lại bằng phiên bản mới. Replay qua ranh giới tháng trả receipt của thao tác cũ.
- Các buổi Workout còn `SCHEDULED`, chưa bắt đầu, trong ngày bị thay được hủy qua `WorkoutScheduleChangeUseCase` trong cùng transaction, có lịch sử/audit của module Workout. Các buổi đã bắt đầu/đã thực hiện và Actual Workout/Food Log không bị xóa. Lỗi domain làm rollback toàn bộ thay lịch tháng.
- Không đổi Nutrition Goal/Target. Calo ở mẫu là dự kiến, không đưa vào actual intake. Bài tập được kiểm lại qua cổng danh mục Exercise khi lưu/áp dụng.
- Luồng xóa tài khoản loại bỏ nội dung lịch/mẫu/receipt riêng tư qua cổng erasure hiện có của module Workout.

## Ranh giới triển khai

Đây là lịch thiết kế bài tập và bữa ăn của planner. Các ngày mới không được tự chuyển thành executable `PlannedWorkoutOccurrence`: mẫu chỉ có Exercise ID, chưa có Variation, khoảng giờ kết thúc và thông tin giám sát/Appointment để tạo occurrence hợp lệ. Không dùng các ngày thiết kế này làm dữ liệu workout đã thực hiện hoặc làm evidence completion/adherence của Progress Engine. Các luồng ghi nhật ký và lịch thực thi riêng vẫn giữ nguyên hợp đồng.

## Kiểm chứng

Kiểm thử PostgreSQL cô lập bao gồm thay ngày trống, giữ ngày 31, tháng Hai, khác chủ sở hữu, stale version, retry và apply cạnh tranh. Kiểm thử React bao gồm mở lịch 30 ngày, sửa/lưu mẫu, Apply, retry mất kết nối và conflict. Kiểm tra TypeScript, ESLint và OpenAPI. Kiểm tra hiển thị/camera/tương tác trên điện thoại thật cần kiểm thử bằng Expo Go; không suy diễn từ renderer thành native visual acceptance.

Kết quả chạy: PostgreSQL integration **7/7 PASS** (gồm xóa dữ liệu riêng tư khi erasure), React **28/28 PASS** (gồm đổi phiên khi Apply đang chờ), TypeScript/ESLint/OpenAPI và `git diff --check` đều PASS. Backend khởi động lại thành công, health qua Wi-Fi `UP`; Flyway xác nhận migration `71` thành công; Android bundle qua Metro HTTP `200`.

Các tệp chính của thay đổi: `PersonalizationTabScreen.tsx`, `StudentDailyDiaryHome.tsx`, `components/PlannerLibrary.tsx`, `components/PlannerDayEditor.tsx`, `components/PlannerDaySummary.tsx`, `monthlyPlanner.ts`, `monthlyPlannerQueries.ts`, `services/monthlyPlannerApi.ts`; backend `MonthlyPlannerService.java`, `MonthlyPlannerController.java`, `MonthlyPlannerErrorAdvice.java`, `WorkoutAccountErasureService.java`, migration `V71__monthly_planner_library.sql`; hợp đồng `contracts/openapi/monthly-planner.yaml` và các tham chiếu trong `openapi.yaml`; các kiểm thử planner và mock Home/navigation liên quan.

`git status --short`: các tệp trên ở trạng thái modified/untracked, chưa stage/commit. Các thay đổi đã có từ những yêu cầu trước về tự chọn vai trò, bỏ nút/chữ và bố cục Cá nhân hóa được giữ nguyên; không thực hiện Git write operation.


## Integration with main ? 05/12/2026

The monthly planner migration is now `V78__monthly_planner_library.sql`; its SQL is unchanged. Main retains `V71__user_social_links.sql` and V72?V77. The V71 result recorded above is historical. A local database that already applied the former monthly-planner V71 needs a verified backup/restore and an exact checksum-guarded history remap to V78 before running main migrations V71?V77. Do not reset the database, change applied SQL, disable validation, or run blanket Flyway repair. Keep out-of-order enabled only for this controlled catch-up, then validate with normal ordering.


Verification for this integration: clean backend build and 25 PostgreSQL-backed tests passed across MonthlyPlannerIntegrationTest, AdminOperationsRoleMigrationIntegrationTest, SavedReportPrerequisiteIntegrationTest, ChatContentIntegrationTest and ChatSnapshotPrescriptionTest. A verified full backup was restored to an isolated PostgreSQL 18.6/pgvector clone. Both the upgraded clone and a fresh database migrated/validated through V78. The live database then received the same checksum-guarded metadata remap and main migrations; original rows across all 265 pre-existing tables were preserved, with only the expected OPERATIONS_ADMIN role and SYSTEM_CONFIG_MANAGE role-permission link added. Final Flyway validation used out-of-order=false. Backend readiness, AI health and Expo status returned HTTP 200; unauthenticated social-chat access returned 401; Android bundle returned 200 with the LAN API URL. These checks do not establish physical-phone chat or microphone acceptance. Private backup and execution evidence remain outside the repository in `D:\Projects\migration-v71-reconcile-20261205`; do not commit the database dump.
