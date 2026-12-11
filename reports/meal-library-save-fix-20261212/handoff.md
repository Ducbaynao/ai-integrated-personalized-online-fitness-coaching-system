# Sửa tìm lại thực đơn đã lưu — 12/12/2026

## Nguyên nhân có bằng chứng

Luồng WF-27b (nutrition extension, P2-M5/M6, Student tự xác nhận bản tham khảo) đã lưu thành công vào `fitness.nutrition_meal_plans`. Kho giáo án chỉ đọc `monthlyPlannerApi.templates(...)`, không gọi API nutrition. Vì vậy bản lưu đúng domain/đúng chủ sở hữu không có trong dữ liệu mà màn kho hiển thị. API nutrition không có bộ lọc ngày/trạng thái hoặc phân trang che bản mới; danh sách sắp xếp `created_at DESC, id DESC`.

API local xác nhận 2 bản của cùng tài khoản, 2 draft `MEAL_PLAN_SAVED`, trạng thái `UNVERIFIED`, `fullyValidated=false`. Dữ liệu `days` của bản lưu bằng snapshot draft gốc. Không gọi provider hoặc ACCEPT lại các bản đã lưu khi điều tra. Xem `runtime-readback.json` (chỉ metadata, không token/nội dung sức khỏe).

Nút inline gửi `ACCEPT`, đúng draftId/revision và commandKey giữ lại khi retry; chỉ map trạng thái từ phản hồi backend. Trước sửa, thẻ lưu không có liên kết tới bản lưu trong Kho giáo án, còn preview dẫn sang kho thực đơn riêng. Màn kho riêng dùng giao diện chi tiết khác với lịch/timeline đã thống nhất.

Lỗi phụ được kiểm chứng qua HTTP thật: đọc bản của người khác bị chặn nhưng `ResponseStatusException(404)` rơi vào generic advice, trả 500. Regression MockMvc đã thất bại `expected 404, was 500` trước sửa. Endpoint thực đơn nay giữ 404 và không trả nội dung bản lưu.

## Phần sửa trong lượt này

- `PlannerLibraryScreen.tsx`: tích hợp nguồn nutrition hiện mặc định, nhãn “Thực đơn dinh dưỡng” và “Giáo án tập luyện”. Không đổi các chỉnh sửa planner có sẵn.
- `MealPlanLibraryContent.tsx` (mới): list/detail API thật, query key theo tài khoản/auth epoch/capability epoch, refetch khi focus/tải lại, xử lý loading/error/retry/empty, reset selection khi đổi phiên. Liên kết dùng ID receipt hoặc sourceDraftId từ lịch sử chat.
- `InlineWorkflowCard.tsx`, `WorkflowDraftPreviewSheet.tsx`: invalidate kho của actor sau `MEAL_PLAN_SAVED`, liên kết tới đúng bản ở Kho giáo án. Chặn cập nhật inline từ phản hồi của phiên cũ.
- `MealPlanLibraryScreen.tsx`: route cũ dùng chung component kho/viewer, bỏ giao diện chi tiết thứ hai.
- `DatedRangeCalendar.tsx`, `MealPlanDayTimeline.tsx`, `types/aiAgent.ts`: lịch xem không gợi ý chỉnh sửa; timeline giữ tên bữa, tên món cũ/mới, khẩu phần, kcal đã biết; unknown không thành 0. Giờ fallback chỉ hiển thị gợi ý; không ghi giờ vào lịch.
- `NutritionMealPlanReferenceController.java`: giữ HTTP 404/401 tại endpoint này, không thay generic advice toàn ứng dụng.
- Test mới/cập nhật: `savedMealPlanLibrary.test.tsx`, `nutritionMealPlanWorkflow.test.tsx`, `mealPlanDayTimeline.test.tsx`, `AiNutritionMealPlanSaveIntegrationTest.java`, `NutritionMealPlanReferenceHttpTest.java`.
- Cập nhật contract tại `docs/08-ai/agent-workflow-extension-contracts.md` mục 12.3.

Không đổi schema/migration, domain lưu, quyền ACCEPT, source guard hoặc receipt. Không Apply, đổi giáo án ACTIVE, ghi Food Log hoặc đổi Nutrition Target. Không deploy, không Git write, không xóa dữ liệu. Nhiều thay đổi tracked/untracked đã có trước lượt này được giữ nguyên; toàn bộ trạng thái sau sửa ở `git-status-after.txt`.

## Kiểm chứng thực tế

- Backend: **5 test qua**: `AiNutritionMealPlanSaveIntegrationTest`, `NutritionMealPlanAcceptHandlerTest`, `NutritionMealPlanReferenceHttpTest`. PostgreSQL Testcontainers riêng, không migrate DB dev. Bao gồm: trước ACCEPT list rỗng; concurrent ACCEPT/replay đúng một bản, ID giống nhau; list/detail đúng chủ; cross-user/trainer bị chặn; UNVERIFIED giữ cảnh báo; stale validation/source drift bị chặn; Nutrition Target và giáo án ACTIVE có sẵn giữ nguyên snapshot, không thêm Food Log/lịch tập/template.
- Mobile: **38 test qua / 6 suite**: `savedMealPlanLibrary`, `nutritionMealPlanWorkflow`, `mealPlanDayTimeline`, `plannerLibraryNavigation`, `workflowDraftPreview`, `planRangeWorkflowAndLibrary`. Có refetch bản mới trong chính `PlannerLibraryScreen`, đúng link ID, double tap/retry giữ commandKey, không tự ACCEPT, reset khi đổi tài khoản dù detail cũ trả muộn, remount/tìm lại bằng sourceDraftId, lịch qua tháng/năm và timeline chỉ đọc.
- `npm run typecheck`: qua. ESLint các file Mobile sửa: qua, không warning.
- API local thật sau restart: list và detail 2 bản đã tồn tại đọc thành công, owner đúng, days bằng draft, cross-user **404** cho cả hai. Không tạo thêm bản live.
- Android bundle từ Metro: HTTP **200**, chứa component kho chung và API `http://192.168.1.9:8080/api/v1`. Backend health **UP**, Metro running. Không cần restart Expo; bundle đã cập nhật.
- Backend local đã build/restart bằng `target/backend-meal-library-fix.jar`; `--spring.flyway.enabled=false` được truyền rõ. PID/health trong `backend-process.json`. Lần build tên JAR cũ bị Windows khóa; build tên riêng thành công. Bản JAR trước sửa giữ ở `D:/Projects/meal-library-backend-before-1797011183.jar`.
- Log: `D:/Projects/meal-library-backend-tests.log`, `meal-library-http-before.log`, `meal-library-mobile-tests.log`, `meal-library-typecheck.log`, `meal-library-lint.log`, `meal-library-backend-build.log`.
- `git diff --check` toàn working tree vẫn báo dòng trắng cuối `services/ai-service/tests/test_agent_loop.py:3030`, nằm trong thay đổi có sẵn, không sửa ngoài phạm vi.

## Chủ dự án kiểm tra trên điện thoại

1. Reload Expo đang dùng `exp://192.168.1.9:8081`, cùng mạng LAN.
2. Đăng nhập đúng tài khoản → chat → chọn đề xuất thực đơn → bấm lưu. Thẻ chỉ chuyển “Đã lưu” sau backend thành công.
3. Bấm “Xem trong Kho giáo án”: popup mở đúng thực đơn. Hoặc vào Kho giáo án, thực đơn hiện trong nhóm “Thực đơn dinh dưỡng” ngay mặc định.
4. Chọn ngày trong popup lịch → xem timeline giờ bên trái/đường tím/thẻ viền vàng, tên món/khẩu phần/kcal có dữ liệu, cảnh báo chưa xác minh; không thêm/xóa/apply.
5. Đóng/mở lại app và vào kho, kiểm tra bản vẫn đọc được; thử lịch sử chat để mở lại bản đã lưu mà không ACCEPT lại.

**Chưa kiểm chứng:** thao tác và hình ảnh trên điện thoại thật, reload/đóng-mở app thực tế, kích thước/scroll/Back trên native. Test renderer, remount và bundle HTTP không phải nghiệm thu thiết bị. Không chạy model/provider evaluation vì không thay generation.
