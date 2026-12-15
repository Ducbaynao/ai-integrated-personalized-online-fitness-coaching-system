# GymStar v5.17 · Admin, ảnh và màn hình cũ · 15/12/2026

> **Quyết định ngày 15/12/2026** · Đã bỏ ảnh tiến độ. Mọi hướng dẫn kiểm tra, khôi phục ảnh này hoặc chạy kịch bản restart qua API ảnh bên dưới chỉ còn giá trị lịch sử. Ảnh xác minh HLV là vấn đề riêng, vẫn mở.

Mốc đối chiếu `a959540a`. Phạm vi đã duyệt là thu gọn Admin. Mọi đề xuất đóng tính năng mobile dưới đây đều chờ Plan và owner. Không đổi dữ liệu, API, quyền, F38, F44, mẫu cá nhân hoặc lịch đã xác nhận.

## Admin

| Nguồn → đích | Ai dùng và dữ liệu | Kết quả |
| --- | --- | --- |
| Trang tổng quan → / | ADMIN hoạt động, dashboard summary | Một truy vấn khi mở và khi làm mới. Giữ số liệu thật, lỗi tải, tra cứu. Chỉ TRAINER_VERIFY thấy hàng đợi PENDING. |
| Người dùng → /users → chi tiết | Quản trị tài khoản dùng chung app, xem vai trò và quyền, thao tác theo quyền máy chủ | Giữ cả lọc quản trị vận hành vì đó là vai trò tài khoản. |
| Hồ sơ HLV → /trainer-applications → chi tiết | TRAINER_VERIFY, hồ sơ từ /coach-application | Giữ tìm kiếm, trạng thái, lịch sử, tài liệu và quyết định có kiểm tra. Ngoại lệ hồ sơ cũ không áp dụng cho hồ sơ có cấu trúc. |
| Bài tập → /exercises → chi tiết, new, edit | CATALOG_MANAGE, quản lý danh mục dùng bởi Kho và lịch | Giữ lọc, vòng đời, media. Không sửa catalog. |
| Cơ sở tri thức → /knowledge → chi tiết | ADMIN đọc, nhập và công bố theo quyền | Công cụ biên tập của Admin. ChatGiHiHi của hai vai trò dùng aiAgentApi, AiAgentConversationService gọi retrieveActiveKnowledge. |

Đường dẫn cũ và trang con đi qua ProtectedRoute rồi hiện “Không tìm thấy trang” có lối về. Gỡ menu và route danh mục thực phẩm, hỗ trợ, kiểm duyệt, hiệu chỉnh, vận hành AI, hạ tầng, truy cập đặc quyền, audit và cấu hình. Gỡ cả banner truy vấn phiên đặc quyền định kỳ, ngoại lệ breadcrumb AI và ba truy vấn hàng đợi. Không thấy điểm gọi còn lại từ năm nhóm qua liên kết, tìm kiếm, thông báo hoặc phím tắt. Các module cũ và test nghiệp vụ vẫn còn riêng. Backend duy trì kiểm tra quyền, audit, xử lý nền, quét và thời hạn quyền. Nếu cần thu hồi phiên đặc quyền đang tồn tại, cần dùng quy trình vận hành có quyền ngoài giao diện thu gọn.

## Kiểm kê chỉ đọc

Chỉ đối chiếu bốn ảnh của học viên QA trong hai ngày và ba tài liệu của hồ sơ synthetic đã xác minh ngày 12/12. Ghép media_files với progress_photos hoặc trainer_verification_documents và trainer_applications, kiểm tra đúng chủ, không xóa, CLEAN. Dùng GET đúng object_key tại hai nguồn QA đã biết, so byte và SHA-256 trong bộ nhớ. Nguồn cũ dừng, bind mount chỉ đọc vào container tạm chạy bản sao tmpfs, cổng loopback riêng, đã dừng và tự hủy. Không liệt kê bucket, không xuất nội dung, khóa hoặc mã định danh.

| Nhóm | Kích thước byte | progress-photo-qa-private cũ | gymstar-qa59-private đang dùng |
| --- | --- | --- | --- |
| Tiến độ ngày 14/12 | 10 853, 99 358, 668 422 | Cả ba khớp độ dài và SHA-256 | Cả ba NoSuchKey |
| Mặt trước, mặt sau, khuôn mặt | 17 549, 78 796, 4 140 | Cả ba khớp độ dài và SHA-256 | Cả ba NoSuchKey |
| PNG đối chứng ngày 15/12 | 10 853 | Không cần truy vấn | Khớp độ dài và SHA-256 |

ProgressPhotoController ủy quyền loadPhotoFile kiểm tra phạm vi rồi tải bằng khóa và bucket cấu hình. TrainerApplicationService ghi nhãn cố định verification-docs, cũng là prefix. AdminTrainerVerificationService dựng khóa từ hồ sơ, media và tên tệp. TrainerDocumentStorageService dùng cùng cấu hình chat.attachments.s3.bucket. Health chỉ kiểm tra dịch vụ. Hai sự cố này do lệch kho, trạng thái CLEAN chỉ mô tả lần quét. Không chuyển bucket theo client hoặc tự dò nguồn khác khi tải thất bại. Không đổi quy tắc truy cập.

Mobile giải thích lỗi từng ảnh, giữ ảnh tốt và cho thử lại khi phù hợp. downloadAuthenticated giữ kiểm tra epoch, hủy và làm mới phiên. Admin phân biệt 404 và lỗi giải mã, giữ xử lý từ chối quyền, hủy tải, giải phóng URL tạm. **Chưa phục hồi sáu tệp vào kho đang chạy.**

### Phương án khôi phục chờ owner

1. Chốt danh sách sáu khóa đúng chủ và đúng hồ sơ qua DB trong môi trường hạn chế. Chạy thử chỉ đọc như trên. Dừng khi khác phiên bản metadata, chủ, trạng thái quét, hash hoặc đích có nội dung khác. Bỏ qua đích đã khớp. Không dùng chung tệp theo kích thước.
2. Sau khi owner duyệt, lập bản sao lưu mã hóa của metadata và cả hai nguồn, kiểm thử khôi phục tách biệt. Giữ nguyên kho hiện tại để bảo toàn PNG mới. Tập dượt trên bản khôi phục, quét lại bằng scanner thật, chỉ tạo object còn thiếu cùng khóa, MIME và phạm vi riêng tư với điều kiện không ghi đè nguyên tử. Dừng nếu kho không hỗ trợ. Lưu biên bản phiên bản trong nơi quản trị hạn chế.
3. Không đổi hàng loạt bucket_name. Giữ nhãn logic của tài liệu. Nếu cần đồng bộ metadata tiến độ thì duyệt riêng từng bản ghi. Đối soát lại cả bảy hash, thử API đúng chủ và quyền Admin, kiểm tra từ chối sai phạm vi trong test cách ly, mở lại ảnh sau chuyển màn và khởi động lại môi trường tách biệt.
4. Khi có sai khác, dừng ghi, đối chiếu biên bản và chỉ hoàn tác các phiên bản mới do lần chạy tạo nếu chúng chưa bị thay đổi. Khôi phục metadata tương ứng từ backup nếu đã chỉnh. Không xóa nguồn, không thay tệp giả, không đảo toàn bộ endpoint.

## Ma trận mobile cho Plan

Đã lần theo 78 file src/app qua import, export lại, require và import động có chuỗi tĩnh bằng TypeScript, gồm ứng viên .native, .web, .ios và .android. Đối chiếu nơi bấm, tham số, test và type Expo. Export Web dùng src/app, có diary, coach, nutrition, planner-library, thiếu meal-plan-library. Một file được import vẫn có thể chứa nhánh không chạy. Không suy ra mọi deep link bên ngoài, mã tải động hay bản native từ kết quả này. Ký hiệu C là đọc code hoặc bản build, T là test, W là quan sát Web, P là bằng chứng Plan trên mốc cũ. Các hàng chỉ có C/T chưa được xác nhận trên Web đăng nhập.

| Vai trò và nguồn → thao tác → URL | Quyền, API và dữ liệu | Bằng chứng và đề xuất cần duyệt |
| --- | --- | --- |
| Chung → đăng ký, xác minh, đăng nhập → /register, /verify-email, /sign-in → /select, /student, /trainer | Auth, onboarding, profile và capability theo phiên. Web mất phiên khi reload | C/T giữ guard. Không coi vào login là bằng chứng URL đã biến mất. |
| Chung → năm tab /, /personalize, /chatbot, /messages, /profile | StudentDailyDiaryHome dùng lịch theo actor và ngày. canCoach mở /coaching kể cả tài khoản kép. Trạng thái đặt lại theo actor, capability và epoch | W học viên thấy năm tab. T mount AppHomeRoute thật, chuyển tài khoản sau đổi ngày, kiểm nút quản lý khi đủ và mất quyền. P HLV có quản lý. Giữ Home chung. |
| Học viên → kcal, ngày và cân ở Home. Link tương thích /diary → DayDiaryModal | STUDENT có hồ sơ. dailyDiaryQueries đọc nutritionApi.day, lịch, buổi thực tế, số đo | W kcal mở Năng lượng đã ghi. C/T Home thay phần xem, Cá nhân hóa thay lập kế hoạch. Chưa thay ghi thực tế và liên kết theo ngày, múi giờ. Giữ /diary đến khi chuyển được ngày, bản nháp, lịch sử và thao tác ghi. |
| Học viên → Nhật ký cũ → /nutrition → chọn danh mục, khẩu phần | nutritionApi.catalogFoods, addCatalogItem, bản ghi theo ngày | C không thấy nút chính. Đề xuất ngừng thêm từ danh mục sau khi có lối đọc lịch sử theo ngày và khẩu phần. Giữ dữ liệu cũ và API. |
| Học viên → DayNutritionLogger → thực phẩm riêng | private-foods theo chủ và nhật ký ăn thực tế | C giữ, chưa có lối ghi tương đương ở bốn bữa dự kiến. |
| Học viên → /nutrition/food-analysis → ước tính từ mô tả → /nutrition | FoodAnalysisScreen còn dùng catalogFoods, phân tích và xác nhận ghi | C giữ tới khi kiểm chứng thay thế AI, ánh xạ khẩu phần, bước xác nhận và lịch sử. Không đóng theo quyết định Admin. |
| Học viên → /coach → lời mời, quan hệ, QR, tin nhắn, đề xuất | STUDENT có hồ sơ. Coaching API, kỳ, /coaching/:id, /coaching/my-qr, /chat, /workout-schedule-proposals, /nutrition/strategy | C không có tab coach. Lời mời có hub, tin có Messages, lịch có PlannerProposals, mục tiêu ăn có chi tiết quan hệ và thông báo. Chờ xác minh quyết định cũ, kỳ tạm dừng và lịch sử trước redirect /coaching. |
| Chung → Cá nhân → /profile/details, /profile/chat-completion, /trainer-profile, /coach-application | API hồ sơ, onboarding và xét duyệt theo chủ. Chỉ đủ điều kiện mới quản lý học viên | W thấy đăng ký HLV. P kiểm bước nhập và 0/3, T kiểm nộp và xét duyệt riêng. Giữ độc lập với /coach. |
| Cá nhân → /goals, /goals/:id, /measurements, /inbody, /progress?section=photos | Phạm vi cá nhân, goal, measurement, progress photo. /progress tổng hợp dùng chung Dashboard | W ảnh đối chứng, T lỗi từng ảnh. Giữ route chung. Chỉ cân nhắc chuyển chế độ tổng hợp về Cá nhân khi đủ lịch sử, bộ lọc và mục tiêu. |
| Học viên → /diary → /workout-plans → new, :id, edit, history, schedule, series | Plan API theo chủ, ngữ cảnh hiện hành, bản khóa, phiên bản cũ và chuỗi | C không tương đương template Kho. Chờ test tài khoản có chuỗi và buổi đang tập trước khi đề xuất ngừng tạo mới. Giữ đọc, tiếp tục tập và lịch sử. |
| Học viên → Cá nhân hóa → /planned-workout-series/:id → /workout-plans/:id/series hoặc schedule → /workouts/schedule/:id | Recurrence, occurrence và phiên bản. /workouts/current, /workouts/:id, /workouts/history là thực thi cá nhân | C giữ cả buổi đã tạo, bắt đầu, kết thúc và tra cứu. Chưa kiểm chuỗi thật. |
| Chung → Cá nhân hóa → /planner-library và /exercises → /exercises/:id | Template tập và bốn bữa, API bài tập. Quyền cá nhân, đề xuất riêng | W mở 40 bài và Back đúng tab. T thêm Back có stack và fallback. Đề xuất dọn app/(app)/meal-plan-library.tsx ngoài root cùng file xuất lại sau rà bản phát hành cũ. Không tạo kho riêng. |
| Chung → Tin nhắn → QR kết bạn, /social-chat/:id, /chat/new, /chat/:id → /chat/linked/:messageId | MessengerScreen, social và coaching chat theo người tham gia, kỳ và quyền xem liên kết | W thấy QR kết bạn. C giữ đường liên kết và Back về /messages, /chat redirect. Không tạo nhóm, không gửi. |
| Chung → CoachingHub → QR huấn luyện /coaching/qr, /coaching/my-qr, /coaching/qr-profile | Hồ sơ phù hợp, canCoach khi mời học viên. /coaching/invite và /coaching/trainers chuyển đúng targetRole hoặc hub | C/T giữ tương thích, phân biệt QR xã hội. Chưa quét thật. |
| Chung → hub → /notifications, /notifications/push → quan hệ hoặc đề xuất | ChatScreens xét loại, vai trò và ID. Học viên mở /workout-schedule-proposals/:id, /workout-change-proposals/:id, /goal-proposals/:id, /nutrition/strategy hoặc /workouts/schedule/:id | C/T giữ cả thông báo cũ, kiểm callback push khi đổi phiên. Chưa thử push native hoặc toàn bộ loại bản ghi thật. |
| HLV → Học viên của tôi → /coaching/:id → sharing, progress, measurements | Quan hệ, kỳ, chia sẻ theo phạm vi. TrainerWorkoutHistory nhận measurements, trả MeasurementsScreen chỉ đọc | P/T/C giữ. Không thấy route cấp scope lịch sử tập cho WorkoutHistoryScreen và WorkoutExecutionScreen. Đề xuất tách nhánh /coaching/:id/workout-history sau rà native, giữ /workouts/history cá nhân. |
| HLV → /coaching/:id/workout-schedule → schedule-proposals → new, :id, revise. Chọn đổi/hủy → change-proposals/new hoặc :id | Lịch cá nhân chỉ đọc. Proposal theo quyền, ngày và thứ tự của LibraryProposal. Chi tiết chuỗi /coaching/:id/planned-workout-series/:id | P luồng thường, T bổ sung deep link ?mode=change khi không còn buổi, trước sửa mất ngày ở nút đi thẳng new, sau sửa truyền date. Chưa thấy nút chính gọi mode này. Giữ F44, đổi/hủy, bản cũ. |
| HLV → link /students/:studentId/workout-plans/:planId → builder | relationshipId, WORKOUT_PLAN và WORKOUT_PLAN_HISTORY. Sửa cần ACTIVE, ALLOWED MANAGE, đúng chủ và ngữ cảnh | C không thấy nguồn chính từ TrainerProgramScreen. Giữ đọc bản cũ và builder dùng chung. Không thêm /coaching/:id/workout-plans/new. |
| Chung → ChatGiHiHi → /chatbot | aiAgentApi và retrieval tri thức đang công bố, tách khỏi phân tích dinh dưỡng | C giữ nguồn. Không mở lại AI Knowledge hay cuộc hội thoại cũ. |

### Nhóm mã cần Plan quyết định riêng

- HomeScreen, TrainerHomeScreen, StudentProfileFooterHub và CapabilitySwitcher chưa có chuỗi import từ router hiện hành. Chuyển test cần thiết sang Home thật rồi mới dọn. Đã đổi tên nhóm test tương thích, bỏ bí danh gây nhầm ở dailyDiaryHome. Giữ assertion nutrition/index, nutrition/strategy trong aiKnowledgeNavigation.
- TrainerDirectoryScreen, StudentLookupScreen, TrainerProgramScreen, TrainerNutritionScreen, TrainerStudentGoalScreen, TrainerCreateScheduleProposalScreen, StudentChangeProposalsScreen chưa thấy được mount. Đề xuất chỉ dọn component sau khi đối chiếu test, nhánh nền tảng, link bản phát hành cũ và phần dùng chung. Không thêm lại program, nutrition, nutrition-strategy, goal, change-proposals/index hay planned-workout-series/new bên coaching.
- AppointmentScreens có gọi TrainerCalendar nhưng thiếu điểm vào từ router. Giữ accountAgenda dùng chung. AiKnowledgeScreen, AiAgentConversationScreen, AttentionReviewScreen, ProgressSummaryScreen tương tự. Giữ route đã đóng ở trạng thái hiện tại. Không xóa API lịch hẹn, tín hiệu hoặc lịch sử AI theo kết luận về UI.

## Kết quả và giới hạn

- Trước sửa, hai file Vitest có 30 ca đỏ, gồm xác thực URL cũ, hai mức quyền, truy vấn nền và ảnh. Sau sửa, Vitest Admin đạt 266/266 trong 38 file, typecheck, lint và build qua. Bốn ca thumbnail Jest đỏ. Ca chọn ngày trong bộ chọn đổi/hủy nhận đường dẫn thiếu date. Sau sửa, chạy riêng bộ điều hướng của Plan được 13 suite, 81/81 với timeout mặc định. Lượt chạy cùng tác vụ nặng từng timeout ở plannerLibraryNavigation. Nhóm bổ sung ảnh, đăng ký, tab, QR, danh mục và lịch đạt 12 suite, 110/110. TypeScript qua. ESLint mobile còn hai cảnh báo dependency của bộ đếm retry và refresh trong ProgressPreview.
- Backend cách ly bằng Testcontainers. TrainerApplicationIntegrationTest, AdminTrainerApplicationIntegrationTest, AdminTrainerVerificationServiceUnitTest, AdminTrainerApplicationControllerUnitTest, TrainerDocumentStorageServiceTest và LiveStorageAndScannerHardeningIntegrationTest qua. Đã chạy lại 31 ca Admin sau khi bổ sung kiểm tra đăng nhập mới sau duyệt. Có kiểm hồ sơ ba vị trí, từ chối cần lý do, nộp lại, duyệt và điều kiện canCoach. Kiểm tải và thử độ bền qua khởi tạo lại service dùng S3Mock và ClamAV riêng. Các bài kiểm độc lập, không chứng minh toàn chuỗi camera thật.
- Web quan sát trước giới hạn chỉ dùng @Browser. Chrome desktop có đúng năm mục khi mở và thu gọn, một hàng đợi dẫn đến ba hồ sơ chờ, đặt lại lọc, xem chi tiết rồi Back. Ở độ rộng kích hoạt drawer thấy năm mục và mở được Người dùng, Tri thức. Ba lần xem từng tài liệu và lần thử lại mặt trước đều báo tệp không khả dụng. Sau đó chỉnh CSS gom nhóm sidebar lên trên, chưa kiểm lại trực quan. Phiên học viên trên bundle cũ mở được PNG đối chứng, đóng, quay lại và thấy ba ảnh cũ lỗi. Chưa kiểm thông báo mobile mới trên Web.
- @Browser không mở được tab khi thử lại. Chưa xác nhận bốn kích thước cụ thể trên bản cuối, quyền hạn chế và URL trực tiếp bằng phiên thật, login/logout Web mới, nộp đủ ảnh qua camera, duyệt thật, thu hồi quyền, ghi đồng thời, khởi động lại kho QA thật và native. Không đổi quyền, gửi tin, áp lịch, tạo ảnh hay duyệt tài khoản demo. Dữ liệu test Spring thuộc DB tạm. QA thật chỉ mở xem, có thể phát sinh log truy cập.
