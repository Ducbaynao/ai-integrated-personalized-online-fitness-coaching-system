# Kho giáo án: Apply bữa ăn và giao diện gọn — 12/12/2026

## Baseline và nguyên nhân xác minh

HEAD ban đầu `39f92a0`; working tree chỉ có `reports/session-handoff-20261212.md` untracked. Giữ nguyên file đó và không Git write.

Checkpoint `unified-planner-library-20261212` đã thống nhất kho đọc nhưng cố ý chưa mở writer Apply nutrition. Mobile chặn cả `getApplyBlockedReason` và `run`; API Apply planner chỉ tìm trong `monthly_planner_templates`. `monthly_planner_selections.template_id` bắt buộc FK sang bảng planner nên không thể tham chiếu trực tiếp bản `nutrition_meal_plans`. Đây là thiếu chức năng ghi, không phải cache hay chỉ nhãn nút.

Tên nguồn có thể là mô tả AI dài; renderer dùng nguyên văn làm heading/card và in toàn bộ findings/unverified checks ở đầu chi tiết, gây lặp. Dữ liệu gốc hợp lệ không cần rename/recalculate bằng AI.

## Triển khai

- `MonthlyPlannerService` + `MonthlyPlannerController`: adapter đọc nutrition qua `NutritionMealPlanReferencePort`, không truy cập repository của domain khác hoặc tạo planner template giả. Dùng chung transaction, source lock, authority, calendar version, active selection, audit và receipts.
- `POST /planner/nutrition/{id}/apply` Apply bản nutrition đã lưu. `POST /planner/templates/{id}/apply-range` Apply planner tập/kết hợp với ngày bắt đầu mới. Route range riêng ngăn Backend cũ bỏ qua field ngày mới rồi áp nhầm phạm vi; API `/apply` cũ vẫn giữ tương thích.
- `startDate` dịch theo offset từ đầu giáo án, giữ gaps/rest days và xuyên tháng/năm. Luồng mới đòi `replaceConfirmed`, selection version và mọi month version đã đọc ở preview. Source/reference version và account được kiểm lại; phiên bản thay đổi trả 409. Same command/body replay trả cùng receipt; bấm kép/concurrent không tạo trùng.
- Chỉ ăn thay lane bữa ăn, giữ title/phần tập và occurrence; chỉ tập giữ bữa ăn; kết hợp thay cả hai atomically. Tiêu đề ngày của giáo án chỉ ăn không bị hiểu nhầm là bài tập. Lỗi giữa transaction/audit rollback toàn bộ tháng, selection và receipt. Workout đã bắt đầu/hoàn thành vẫn được bảo vệ qua domain hiện có.
- Lịch hiện tại tiếp tục là revision `monthly_planner_revisions` mà Home/Personalize đọc qua API tháng. Không tạo thêm `planned_meals` song song để tránh hai nguồn lịch trùng. `nutritionDay` giữ nguyên items, quantities/units, null nutrients, CUSTOM_REFERENCE, verification, findings, provenance/source date/timezone/draft revision; source reference độc lập vẫn giữ nguyên. Không ghi Food Log, target, actual execution hoặc thay active Workout Plan. Chỉ giờ thực sự lưu trong source được đưa vào lịch; fallback slot không thành giờ thật.
- Mobile `usePlannerLibrary`: dùng `DatePickerModal` sẵn có, đọc các month/selection versions trước khi bật xác nhận, mô tả ngắn lane và range thay thế (kể cả ngày nghỉ). Preview/callback gắn actor/auth/capability; đọc muộn không bật xác nhận của account khác. Retry uncertain giữ nguyên command/body. Sau commit, cập nhật/invalidate các cache tháng/selection/diary/schedule rồi callback điều hướng hiện có.
- `plannerDisplayName`: giữ tên ngắn tự đặt, dùng Thực đơn/Lịch tập/Giáo án + số ngày cho tên dài/dạng mô tả AI, áp dụng ngay cho bản cũ. Chỉ định dạng hiển thị, không rename dữ liệu. Card chỉ tên/range/trạng thái hoặc Apply; bỏ tiền tố Khoảng ngày và giải thích sync dài. Bố cục dọc khi cỡ chữ lớn/viewport hẹp.
- Viewer dùng popup `GymStarSheet` và lịch/day summary chung, không tạo viewer thực đơn khác; không lặp heading/mô tả dài. Một nhãn “Dinh dưỡng chưa xác minh”; không in mã UNVERIFIED hoặc hàng chục generic findings ở đầu màn. Cảnh báo dị ứng/hạn chế cụ thể vẫn tại món/bữa. `MealPlanMealContent` dùng lại giữa timeline kho và Home, giữ portion/kcal đã biết/unknown và thứ tự giờ đã lưu. Viewer không có thêm/xóa; editor planner vẫn vào qua thao tác riêng.
- Contract OpenAPI, workflow contract mục 12.4, component spec, traceability và database model được cập nhật; checkpoint lịch sử không bị ghi đè.

## Migration V92 — chưa chạy DB dev

`V92__planner_nutrition_selection.sql` chỉ mở rộng `monthly_planner_selections`:

1. Cho `template_id` nullable, giữ FK cũ.
2. Thêm `nutrition_plan_id` với FK tới bản nutrition gốc, deferred trong transaction để tương thích quy trình account erasure hiện có.
3. CHECK bắt buộc đúng một source, thêm partial index cho nutrition source.

Không có bảng mới, backfill/copy hay xóa dữ liệu; giữ unique một ACTIVE selection/student và selection history. ALTER cần schema lock ngắn. Đã kiểm bằng Flyway trên PostgreSQL18/pgvector Testcontainers; **không chạy V92 trên DB dev**. Backend mới cần V92 trước khi khởi động; không khởi động bản mới với Flyway tự migrate dev.

## Kiểm chứng

Các lệnh chạy từ repo root trừ Maven tại `services/backend`; JVM UTC, chỉ fixture/mock/offline provider. Chi tiết kết quả cuối trong `verification.json`.

Kết quả cuối đã đọc từ log và exit JSON:

- Backend: **66 tests, 0 failure/error/skipped, BUILD SUCCESS, exit 0** — `D:/Projects/planner-final-backend.log`.
- Full Mobile: **205 suites / 1.973 tests PASS, exit 0** — `D:/Projects/planner-final-mobile-full.log`.
- Typecheck: exit 0. Lint: exit 0, 0 errors/31 warnings ngoài phần sửa. OpenAPI: valid.
- `git diff --check`: qua. 20 tracked files sửa; file mới gồm presentation helper, API transport test, V92 và report/evidence này. Handoff session untracked có sẵn được giữ nguyên.

Một lượt full Mobile trước đó có 1 navigation timeout 5 giây khi chạy song song với Backend. Ca đó PASS khi chạy riêng; sau đó full suite PASS mà không sửa timeout, bỏ test hoặc nới assertion. Log lần timeout giữ ở `D:/Projects/planner-mobile-navigation-timeout.log`. Sau gián đoạn, sandbox thường lỗi khởi tạo tiến trình 1920; đã đọc lại log bằng chế độ thực thi thay thế để xác nhận kết quả, không suy PASS từ việc tiến trình biến mất.

```text
npm --prefix apps/mobile test -- --runInBand
npm run lint:mobile
npm run typecheck:mobile
npm run validate:openapi
./mvnw -B -Duser.timezone=UTC -Dtest=AiNutritionMealPlanSaveIntegrationTest,MonthlyPlannerIntegrationTest,MonthlyPlannerApplyEndToEndIntegrationTest,WorkoutExecutionConcurrencyIntegrationTest,WorkflowFeatureFlagsAndRollbackIntegrationTest,AiNutritionMealPlanIntegrationTest,AiPlanDayPatchAcceptIntegrationTest test
```

Backend ca trực tiếp: save chưa Apply không đổi lịch; nutrition CUSTOM không phụ thuộc food catalog; chọn ngày/xuyên tháng/gaps/unknown time-kcal/UNVERIFIED; đọc lại Backend/source không đổi; explicit confirmation, stale revision/calendar/selection, cross-user, account revocation; same-key concurrent/replay; mixed rollback sau ghi hai tháng; meal-only title không đổi workouts; workout-only giữ meals; HTTP endpoint mới; A → B và source-lock concurrency. Ca bảo toàn dùng active Workout Plan với version khóa hợp lệ, workout occurrence, Food Log và Nutrition Target thật trong fixture, so sánh digest toàn bộ row trước/sau (không log payload sức khỏe).

Mobile ca trực tiếp: cùng kho/calendar/day view; tên cũ dài và 25 warning trùng; một nhãn chất lượng; picker chọn start; phạm vi thay thế; chặn bấm kép; retry body nguyên bản; 409 không cập nhật cache thành công; auth switch; cập nhật cache từ response Backend; Home đọc rich portion/cảnh báo/unknown time; transport dùng route range mới, client cũ giữ route cũ; hồi quy navigation/drag/Apply và font test.

Không chạy toàn bộ Backend 27 phút trong task này; chạy các lớp trực tiếp liên quan và hồi quy. Không chạy AI/Mobile provider trả phí, deploy hoặc GitHub Actions mới; local PASS không xác nhận CI GitHub.

## Runtime, ảnh và thiết bị

- Không restart Metro/Backend/AI/DB, không đổi cấu hình dev hay môi trường điện thoại. Chưa cài bản Backend mới vào dev vì không tự chạy migration. Không khẳng định điện thoại đang nhận đủ bản sửa Backend.
- Hai ảnh người dùng nhắc không xuất hiện trong attachment mà agent nhận được; đã bám mô tả chi tiết và component/checkpoint hiện tại. Prototype path trong canonical reference cũng không tồn tại trên máy này. Không tuyên bố đối chiếu screenshot/prototype visual.
- Renderer/HTTP/unit tests đã kiểm nội dung và hành vi; **Browser/native visual và Device UAT: NOT RUN**, gồm large-font thực, scroll/Back/native modal và restart app thật. Không đổi trạng thái nghiệm thu của chủ dự án.

Sau khi chủ dự án cho chạy V92 theo quy trình và khởi động Backend/build Mobile đúng workspace:

1. Kho → chọn bản thực đơn cũ/tên dài → kiểm tên ngắn/card gọn → mở popup lịch → chọn ngày, xem món/khẩu phần/cảnh báo.
2. Áp dụng → chọn ngày bắt đầu bằng picker → đọc range/lane thay thế → xác nhận. Về lịch hiện tại, chọn các ngày tương ứng và kiểm dữ liệu đọc từ Backend; đóng/mở app đọc lại.
3. Thử chỉ tập, chỉ ăn, kết hợp và đổi A → B; ngày ngoài phạm vi giữ nguyên, chỉ ăn không thay workouts. Bấm nhanh/retry không trùng; stale preview phải yêu cầu thử lại.
4. Kiểm Food Log/Target/actual workout/active Workout Plan không đổi bởi Apply bữa ăn; dữ liệu chưa xác minh không thành verified và bữa chưa đặt giờ vẫn chưa có giờ thật.
