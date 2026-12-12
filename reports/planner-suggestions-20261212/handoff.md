# Giờ bữa ăn và timeline giáo án · 12/12/2026

## Phạm vi và bằng chứng

Working tree ban đầu có 46 dòng trạng thái. Giữ nguyên công việc V92/V93 và các thay đổi có sẵn. Chỉ có văn bản yêu cầu trong thư mục đính kèm, không có bốn ảnh để đối chiếu trực tiếp. Không dùng dữ liệu giả trong app. Test tự động dùng fixture, HTTP giả lập nội bộ và PostgreSQL Testcontainers. Không ghi lịch người dùng, gọi model trả phí, chạy migration dev, restart hay Git write.

| Hạng mục | Trạng thái | Bằng chứng |
|---|---|---|
| Source | PASS | Các test và kiểm tra bên dưới |
| Android bundle | PASS | Metro manifest và bundle thực tế có planner-use-suggestions, useSuggestedTimes, API http://192.168.1.9:8080/api/v1. Expo exp://192.168.1.9:8081 |
| Runtime hiện tại | PASS health, chưa cập nhật | PID 51320 trên 8080 chạy target/meal-time-update-20261212/backend-planner-meal-times-20261212.jar. Health 200. Không hỗ trợ gợi ý mới |
| DB dev | PASS kiểm tra chỉ đọc | digital_fitness, schema fitness, Flyway 93. Dùng JSON hiện có. Không có migration mới |
| API phiên bản mới trên 8080 | NOT RUN | Chờ chủ dự án cho phép chuyển JAR |
| Web, Device UAT | NOT RUN luồng đăng nhập và giáo án | Expo web mở được màn đăng nhập, không có phiên QA. ADB không thấy thiết bị. Không có ảnh trước/sau hoặc bằng chứng về app mở lại trên máy thật |

## Lỗi và cách xử lý

- V93 ghi giờ thủ công. Đề xuất ban đầu thiếu giờ vì schema provider không cấp giờ và bước chuẩn hóa chưa tạo gợi ý. Spring cấp suggestedTime riêng sau khi kiểm tra món và khi đọc bản cũ. Giờ đã chọn ưu tiên cao nhất, sau đó đến giờ nêu theo bữa trong yêu cầu và sở thích đã cung cấp. Các mốc sáng, trưa, phụ, tối là 07:00, 12:00, 15:30, 19:30. Bữa trùng mốc được phân bổ cách 30 phút. Không suy giờ ăn từ thông tin sinh hoạt mơ hồ. Hỗ trợ cú pháp tương đối như “ngày 1 trưa 12:45, ngày 2 trưa 13:15”. Không phải bộ hiểu mọi cách diễn đạt ngày giờ.
- Trước đây Apply có thể ghi trống rồi editor báo đỏ. Giờ SUGGESTED chỉ thành CONFIRMED trên bản lịch sau khi chọn Dùng giờ gợi ý và bấm Áp dụng. PATCH lưu giờ riêng đánh dấu EDITED và chỉ gửi bữa thay đổi. Không thay source lúc Apply. Chặn preview thiếu gợi ý khi gặp server cũ. Trùng giờ với sự kiện đang giữ lại thì từ chối giao dịch và báo giờ/ngày để chỉnh. Lịch cũ thiếu giờ vẫn hiện Chưa chọn giờ và sửa được bằng picker.
- PlannerSession từng gán ngày vào biến mở modal. Nay cập nhật tháng, dọn draft liên quan, đóng trạng thái chỉnh sửa và báo Đã áp dụng giáo án. Xem ngày cần thao tác riêng.
- PlannerDaySummary từng tách bài tập ra khỏi bữa. TimelineRow, PlannerEvent và comparator dùng chung cho đề xuất, kho, lịch và Home. Nối dữ liệu theo ID trước khi sắp xếp, giữ thông số và cảnh báo dị ứng. Loại hàng trống khỏi yêu cầu xác nhận giờ. Không in khẩu phần chưa biết hay lặp giờ trong tiêu đề.
- Gộp ngày bắt đầu/kết thúc vào một hàng. Cảnh báo khi có dữ liệu ở phần lịch sẽ bị thay thế, gồm ngày nghỉ. Kiểm tra DB chỉ đọc tìm mẫu chứa “4 tuần” cho kết quả LEGACY_30_DAY, không có khoảng ngày tường minh. Giữ đúng 30 ngày theo loại mẫu.
- Ghi lịch bữa ăn từng làm rơi replacedWorkoutDays của lần áp dụng trước. Giữ tập hợp ngày đã thay phần tập để tránh hiển thị lại occurrence. Backend chỉ có một active selection cho lần áp dụng gần nhất. Badge ghi rõ phần lịch của giáo án đó. Không suy ra tất cả giáo án cũ còn đóng góp từng ngày, không tạo thêm active selection.

## Ma trận QA tự động

| Kịch bản | Kết quả và phạm vi |
|---|---|
| Chat không nêu thời lượng, nêu rõ 3 ngày | PASS AgentWorkflowRouterTest, ngày bắt đầu và kết thúc mặc định |
| Hỏi dị ứng, trả lời, đổi món, đúng draft và revision | PASS AiNutritionMealPlanIntegrationTest, tăng một lượt mock khi yêu cầu đổi, không đánh giá chất lượng món model thật |
| Catalog rỗng, CUSTOM_REFERENCE, UNVERIFIED, tổng chưa biết | PASS đề xuất, revalidate, chỉ lưu khi ACCEPT. Giờ trưa 12:45 đi từ câu chat đến JSON lưu |
| Bốn mốc mặc định, nhiều bữa phụ, ưu tiên giờ đã chọn, nhiều ngày | PASS MealTimeSuggestionsTest, không sửa input, ổn định khi đọc lại |
| Bản cũ thiếu giờ, sửa một số bữa, đọc lại, chuyển tháng | PASS AiNutritionMealPlanSaveIntegrationTest. PATCH, GET nguồn, Apply qua service, GET tháng qua MockMvc. Ngày 31/01/2027 theo thứ tự ID d,b,a,c là 20:20, 12:45, 08:15, 16:10. Ngày 02/02 là 15:30, 13:15, 16:30, 17:00. Xác nhận giữ giờ của bữa chưa sửa |
| API Apply, thiếu xác nhận, quyền, version, retry đồng thời | PASS HTTP và service với DB tạm. Không nâng trạng thái xác minh, không đổi nhật ký hay mục tiêu |
| Chỉ ăn, chỉ tập, cả hai, tập rồi ăn, giữ bữa trước khi thay tập | PASS MonthlyPlannerIntegrationTest và AiNutritionMealPlanSaveIntegrationTest. Kiểm ngày nghỉ, hai phạm vi khác nhau, ngày 31/12 sang 02/01, rollback khi audit lỗi, giữ ngày đã thay phần tập |
| Đề xuất lịch tập, chỉnh sửa, xác thực lại, ACCEPT, replay, thay nguồn giữa lượt | PASS AiPlanRangeGenerateIntegrationTest, AiPlanRangeAcceptIntegrationTest, AiPlanRangeAcceptConcurrencyIntegrationTest, AiPlanDayPatchAcceptIntegrationTest. Chưa kiểm riêng thay bài bằng lời trên điện thoại |
| A → B, ngày nhuận, quyền và lịch sử | PASS MonthlyPlannerApplyEndToEndIntegrationTest, HTTP và DB tạm |
| Chat thẻ lưu, mở kho, mở ngày, chỉnh giờ, retry và chuyển tài khoản | PASS component Jest, React Query và mock API. Không tự Apply khi lưu |
| Timeline ăn xen tập, giờ gợi ý, khẩu phần, kcal chưa biết, tên dài và cảnh báo | PASS component Jest, kiểm thứ tự theo ID và kiểm dữ liệu nguồn không bị đổi |
| Popup gọn, cảnh báo trùng, server cũ, mất mạng, bấm kép, Back | PASS component và navigation. Kiểm trạng thái selectedDay rỗng sau Apply |
| Cuộn, font lớn, màn hình nhỏ, toast trên máy, cold start, hai chuỗi chat thật end-to-end | NOT RUN cần thiết bị hoặc phiên QA cùng Backend mới |
| Đánh giá lịch đúng mục tiêu cá nhân bằng model thật | NOT RUN không gọi model trả phí |

## File chính trong lượt này

- Backend modules/ai/application/service/NutritionMealPlanService.java, nutrition/MealTimeSuggestions.java, NutritionMealPlanReferenceService.java, NutritionReferenceMealTimeService.java, workout/application/service/MonthlyPlannerService.java.
- Mobile features/chatbot/MealPlanDayTimeline.tsx, WorkflowDraftPreviewSheet.tsx, daily-diary/PlannerSession.tsx, PersonalizationTabScreen.tsx, plannerDraft.ts, plannerPresentation.ts, components/PlannerLibrary.tsx, PlannerDaySummary.tsx, HomeScheduleTimeline.tsx, PlannerMealTimeEditor.tsx, PlannerTimePicker.tsx, services/monthlyPlannerApi.ts, types/aiAgent.ts.
- OpenAPI monthly-planner.yaml, nutrition-reference-times.yaml. Hướng dẫn component-specifications.md và agent-workflow-extension-contracts.md.
- Test Backend MealTimeSuggestionsTest, AiNutritionMealPlanIntegrationTest, AiNutritionMealPlanSaveIntegrationTest, MonthlyPlannerIntegrationTest. Test Mobile plannerMealTimes, plannerSessionApply, savedMealPlanLibrary, plannerLibraryNavigation, aiAgentConversation, chatbotWave6.

## Chuyển phiên bản sau khi được duyệt

Chỉ cập nhật Backend 8080. Xác minh lại PID, hash và DB trước khi dừng dịch vụ, giữ cấu hình hiện tại và Flyway tắt, giữ JAR V93 và backup cũ. Kiểm health, đọc GET nguồn cũ thấy suggestedTime, kiểm Apply bằng tài khoản và phạm vi QA được duyệt, GET tháng đối chiếu giờ theo ID, mở lại Home và Lịch hiện tại. Nếu cần quay lại, chạy lại JAR V93 với cùng cấu hình, không sửa Flyway history. Quay lại JAR không hoàn tác dữ liệu đã ghi. Phiên bản cũ không cung cấp giờ gợi ý.

## Kết quả lệnh và bản đóng gói

- PASS Mobile tập trung 8 suite, 58 test. PASS npm --prefix apps/mobile test -- --runInBand, 207 suite, 1.986 test. Lần đầu có timeout khi chạy song song và assertion cũ gộp giờ vào tên bài, badge thiếu phạm vi. Đã kiểm riêng giờ, tên và phạm vi. Không nâng timeout.
- PASS npm run typecheck:mobile. PASS npm run lint:mobile với 31 cảnh báo, 0 lỗi. PASS npm run validate:openapi và git diff --check.
- PASS pytest -p no:cacheprovider -q tests/test_nutrition_meal_plan_proposer.py tests/test_plan_range_generator.py, 11 test offline và 2 cảnh báo deprecation.
- PASS mvnw.cmd -B -Duser.timezone=UTC -Dtest=... test, PostgreSQL 18 Testcontainers. Hai nhóm độc lập 63 + 26 = 89 test, 0 lỗi, 0 bỏ qua. Nhóm đầu gồm AiNutritionMealPlanSaveIntegrationTest, MonthlyPlannerIntegrationTest, MonthlyPlannerApplyEndToEndIntegrationTest, NutritionMealPlanReferenceHttpTest, AiNutritionMealPlanIntegrationTest, AiPlanDayPatchAcceptIntegrationTest, NutritionMealPlanServiceTest, MealPlanChatPreferencesTest, MealTimeSuggestionsTest, AgentWorkflowRouterTest, NutritionMealPlanAcceptHandlerTest. Nhóm sau gồm AiPlanRangeAcceptIntegrationTest, AiPlanRangeGenerateIntegrationTest, AiPlanRangeAcceptConcurrencyIntegrationTest, PlanRangeGenerationServiceTest, PlanRangeDomainValidatorTest, PlanRangeAcceptHandlerTest, PlanRangeReferenceReviewTest.
- PASS mvnw.cmd -B -DskipTests package. JAR mới services/backend/target/planner-suggestions-20261212/backend-planner-suggestions.jar, SHA256 b19d339adaa1c72bad5cd41ec0f1132640d698aacef17c82aa3f2e6e6e25169e. Đã kiểm tra MealTimeSuggestions.class và trường useSuggestedTimes trong MonthlyPlannerService$Apply.class. JAR chạy cũ không có trường đó. Không cần migration.
- Git status --short có 58 mục cả thay đổi trước đó. Không add, commit hay push. Báo cáo chỉ ghi kết quả local.
