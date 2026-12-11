# Một Kho giáo án — đính chính của chủ dự án, 12/12/2026

## Nguyên nhân luồng bị tách

ACCEPT của workout tạo planner template; ACCEPT của nutrition tạo bản tham khảo trong `nutrition_meal_plans`. Bản sửa trước chỉ đưa một section nutrition vào màn kho, dùng query/thẻ/viewer riêng và thêm link mở kho trên thẻ chat. Cách đó tìm được bản lưu nhưng vẫn còn hai trải nghiệm. Đính chính hiện tại thay phương án này; checkpoint/bằng chứng trước đó vẫn được giữ ở `reports/meal-library-save-fix-20261212/`.

## Triển khai hiện tại

- `services/plannerLibraryApi.ts` (Mobile): adapter đọc hai API domain thành cùng model `PlannerTemplate` và cùng collection của kho. Không tạo bản sao DB, không gộp với bản khác, không thêm exercise cho thực đơn. Bản nutrition cũ vẫn đọc qua ID gốc; giữ snapshot dinh dưỡng/provenance nguyên bản trong model đọc.
- `components/PlannerLibrary.tsx`: cùng query/cache/controller, một vòng render thẻ, cùng lịch dated/legacy và cách chọn ngày. Bản đã lưu mở ở chế độ xem; chọn ngày hiện `PlannerDaySummary`. Cơ chế chỉnh sửa planner/kéo-thả/xóa/sửa ngày hiện có nằm sau nút “Chỉnh sửa giáo án”. Nguồn nutrition được chặn save/apply ở controller để không vô tình viết bản tham khảo vào planner. Lỗi tải giữ lại kho và cho chọn bản để thử lại; phản hồi detail của actor/request cũ bị bỏ qua.
- `PlannerDaySummary.tsx`, `MealPlanDayTimeline.tsx`, `plannerDraft.ts`, `monthlyPlannerApi.ts`: dùng chung timeline bữa ăn cho ngày chỉ tập, chỉ ăn, hoặc cả hai. Giữ tên bữa/món, khẩu phần/đơn vị, kcal đã biết, timezone, ngày, cảnh báo. Legacy meal giữ nguyên chuỗi món/giờ có sẵn; không suy ra khẩu phần từ chuỗi. Giờ fallback chỉ gợi ý, không ghi lịch. Chế độ xem không thêm/xóa.
- `PlannerLibraryScreen.tsx`: bỏ section/nhãn/kho nutrition riêng. Các export/route legacy meal-library chỉ dùng lại màn/controller chung; không có renderer hay entry điều hướng riêng.
- `InlineWorkflowCard.tsx`, `WorkflowDraftPreviewSheet.tsx`: hai hành động chính “Xem chi tiết” / “Lưu giáo án”; sau backend xác nhận hiện “Đã lưu”, tiếp tục xem được, không nút mở kho/không tự chuyển màn. Cả `MEAL_PLAN_SAVED` và `SAVED_TO_LIBRARY` invalidate cache chung đúng actor/auth epoch/capability epoch. Cache có suffix `unified` để bản JS mới không dùng collection cũ chỉ có workout.
- Cập nhật các test liên quan, workflow contract mục 12.3, component spec và traceability. Không sửa schema, backend writer, source guard, idempotency hoặc quyền. Không cần migration.

Ranh giới ghi vẫn là contract đã có: nutrition snapshot đã ACCEPT là bản tham khảo bất biến; không bổ sung command chỉnh sửa snapshot hoặc Apply bữa ăn trong lượt này. Apply bữa ăn cần phạm vi riêng; UI giải thích và vô hiệu hóa Apply cho nguồn đó. Lưu giáo án không thay selection ACTIVE/lịch hiện tại, Food Log, actual workout hoặc Nutrition Target, không nâng UNVERIFIED.

## Kiểm chứng

- **95 test Mobile / 10 suite qua**: `savedMealPlanLibrary`, `nutritionMealPlanWorkflow`, `mealPlanDayTimeline`, `monthlyPlannerLibrary`, `plannerLibraryNavigation`, `templateCalendarDrag`, `planRangeWorkflowAndLibrary`, `workflowDraftPreview`, `aiAgentConversation`, `chatbotWave6`.
- Ca mới dùng controller và renderer kho thật: 3 kiểu nội dung đều xuất hiện trong cùng list/card/calendar/day view; chưa ACCEPT không có bản mới; ACCEPT trên thẻ chat invalidate chính cache đang gắn với kho; bản mới xuất hiện, vẫn ở chat, không có nút mở kho; tiếp tục xem chi tiết; double tap chỉ gửi một command. Retry giữ commandKey/revision trong test inline. Đọc lại sau remount, qua tháng/năm, unknown kcal và actor switch/detail trả muộn được kiểm tra. Các test sửa/kéo-thả/xóa/Apply workout cũ vẫn qua sau khi vào chế độ chỉnh sửa rõ ràng.
- **5 test backend qua** trên Testcontainers PostgreSQL cô lập: `AiNutritionMealPlanSaveIntegrationTest`, `NutritionMealPlanAcceptHandlerTest`, `NutritionMealPlanReferenceHttpTest`. Bao gồm ACCEPT/replay/concurrent không trùng, ID bản lưu, list/detail, cross-user/trainer, revision/validation/source drift, UNVERIFIED và giữ nguyên giáo án ACTIVE/Nutrition Target/không thêm log/lịch. Không migrate DB dev.
- Typecheck và ESLint các file Mobile thay đổi: qua.
- API dev thật: hai bản nutrition đã lưu từ trước vẫn đọc được; owner đúng, `days` bằng draft gốc, UNVERIFIED/fullyValidated=false giữ nguyên, tài khoản khác nhận 404. Không ACCEPT lại bản live, không tạo dữ liệu kiểm thử trên DB dev, không gọi provider. Metadata trong `runtime-readback.json`.
- Log: `D:/Projects/unified-library-tests.log`, `unified-library-backend-tests.log`, `unified-library-typecheck.log`, `unified-library-lint.log`.

## Bản local/dev và kiểm tra điện thoại

Expo thực tế: **`exp://192.168.1.9:8081`**. API trong Android bundle: **`http://192.168.1.9:8080/api/v1`**. Bundle tải HTTP 200, có adapter/day viewer chung, không còn testID của nút mở kho trên chat. Backend health UP; Metro running.

Trong lượt đính chính này **không restart backend/AI/DB**, vì không sửa các component đó. Metro hiện có đã bundle lại mã Mobile trong working tree; không cần đổi địa chỉ Expo hoặc migration. Backend local vẫn là JAR đã restart ở lượt trước (`backend-meal-library-fix.jar`, Flyway tắt). Reload Expo để nạp bundle cuối.

1. Chat → xem đề xuất thực đơn → **Lưu giáo án**. Chỉ sau phản hồi thành công mới **Đã lưu**; app vẫn ở chat, vẫn **Xem chi tiết**, không nút mở kho.
2. Tự vào **Kho giáo án** qua entry hiện có → bản vừa lưu nằm cùng các giáo án khác, cùng kiểu thẻ.
3. Mở bản → lịch chung → chọn ngày → đúng bài tập/bữa ăn. Kiểm giờ bên trái/đường tím/viền vàng, tên món/khẩu phần/kcal/cảnh báo; chế độ xem không thêm/xóa.
4. Kiểm bản chỉ tập, chỉ ăn và bản có cả hai; đóng/mở app, vào kho đọc lại cả bản cũ và mới; xác nhận lịch đang dùng không đổi sau lưu.

**Thiết bị: NOT RUN, chờ chủ dự án nghiệm thu.** Không tuyên bố test renderer/remount/HTTP bundle là đã thao tác trên điện thoại. Chưa nghiệm thu visual/scroll/Back/kích thước native hoặc đóng/mở app thật. Inventory UI máy tính không có cửa sổ app Mobile/thiết bị để điều khiển; không thao tác các cửa sổ cá nhân khác.

Giữ nguyên thay đổi hiện có ngoài phạm vi. Không deploy, Git write hoặc xóa dữ liệu. Trạng thái toàn working tree sau sửa được chụp bằng lệnh chỉ đọc ở `git-status-after.txt`; nhiều file trong đó đã thay đổi từ trước lượt này.
