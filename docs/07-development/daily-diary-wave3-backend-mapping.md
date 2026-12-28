# Wave 3 — mapping từ source thực tế

> Bản ghi lịch sử. Từ 19/12/2026 đã gỡ hai màn nhật ký và các API ghi tay, gồm ghi buổi ngoài lịch và hoàn thành nhanh. Tra cứu hợp đồng hiện hành trong `contracts/openapi/openapi.yaml`. Trang chủ vẫn đọc năng lượng theo ngày. Đã ngừng cả ước tính món ăn và quản lý mục tiêu dinh dưỡng. Lịch sử và thực hiện buổi đã lên lịch được giữ nguyên.

Actor: Student tự ghi cho chính mình (JWT subject); Home ST-01 → popup ngày; ST-12 giữ nguyên Correct/Preview/Confirm và F06/F07. Measurement ST-10. Domain B07 + Measurement/Progress; không mở rộng AI. Các invariant liên quan T06/T14/T15/T16/T17/T18/T24/T26/T27.

| Thao tác | API/method | Body → response | Quyền/context/version/identity | Hỗ trợ |
|---|---|---|---|---|
| Xem bữa ăn | GET /nutrition/days/{day}?timezone=... | NutritionDay: studentId/date/timezone, version, completeness, noIntakeConfirmed, items, nutrients(total/knownSubtotal/unknownItems) | requireStudent; ngày + timezone lưu; khác timezone trả 409 | Có |
| Lưu mô tả chưa định lượng | POST /nutrition/days/{day}/items | timezone, consumedAt Instant, mealType, description, privateFoodId=null, servings=null, commandKey → NutritionDay | JWT Student owner, consumedAt thuộc day trong timezone; receipt actor+key+payload; transaction/audit; không cần workout | Có, DESCRIPTION_ONLY, nutrients unknown; recalculate PARTIAL |
| Lưu món riêng | POST cùng /items | privateFoodId + servings>0, description=null, cùng context/key → NutritionDay | requireLoggableFood của actor; snapshot deterministic per serving | Có |
| Chọn món riêng | GET /nutrition/private-foods | Food[]: source USER_REPORTED, servingLabel, quantificationStatus, nutrients nullable, version | owner-only | Có, chỉ LOGGABLE được ghi |
| Tạo/sửa món riêng | POST /nutrition/private-foods; PUT /nutrition/private-foods/{id} | name, servingLabel, nullable kcal/macros, expectedVersion khi sửa, commandKey → Food | actor owner; USER_REPORTED provenance; không dùng để giả tổng cả ngày | Có qua màn Nutrition cũ |
| Catalog và phép tính | GET /nutrition/catalog/foods; POST /nutrition/days/{day}/catalog-items | foodId, expectedRevisionId, portionId, quantityBasis(SERVING/GRAM/MILLILITRE), quantity, meal/time/timezone/key → NutritionDay | published revision/conversion được duyệt; Student owner, guarded receipt | Có qua luồng Nutrition cũ |
| Sửa/xóa món | POST /nutrition/items/{id}/correct | expectedVersion, description/privateFoodId/servings, remove, commandKey → NutritionDay | owner + item version; immutable history | Có qua Nutrition cũ |
| Xác nhận đủ ngày/không ăn | POST /nutrition/days/{day}/confirm | timezone, expectedDayVersion, noIntakeConfirmed, commandKey → NutritionDay | explicit Student confirm; không tự gọi sau lưu món/tập | Có qua Nutrition cũ |
| Target ngày | GET /nutrition/strategy/days/{day}?timezone=... | NutritionTargetDay: targetAmount, nutrient/unit, source, goalVersionId, frozen | Student, ngày/timezone, target khác actual; không tạo goal qua Home | Có qua Nutrition cũ |
| F06/F07 | FoodAnalysisScreen và APIs hiện hành | estimate → correction/preview → confirmation, saved intent | giữ guards, body/key/retry hiện hành | Không thay đổi |
| Tổng kcal cả ngày tự báo | Không có command riêng trong NutritionBasicController/Service | Không dùng private food/serving giả | Không được cộng vào item totals | Chưa hỗ trợ; không có ô nhập gây hiểu nhầm |
| Thực đơn HLV | Không có read model thực đơn theo ngày trong controller đang khảo sát | Không tự chuyển plan/target thành Food Log | chỉ tham khảo | Dependency mở; không dựng fixture |
| Cân nặng | GET /measurements?metricCode=WEIGHT&fromDate=...&toDate=...&timezone=...&page=...&size=100&sort=desc | MeasurementPageResponse: content, totalPages, hasMore; VALID observations + unit/time/source | JWT owner; controller nhận fromDate/toDate, client cũ gửi from/to sai; cần sửa hẹp và pagination thật | Có |
| Năng lượng vận động | GET /progress/summary hiện trả ActualSessionFact KHÔNG có caloriesBurnedEstimate | Source record DB có field nhưng read contract không expose | Không tính từ volume/reps/sets; không giả tổng tiêu hao ngày | Chưa có nguồn API hợp lệ; hiển thị Chưa có dữ liệu |
| Lưu tập | Wave 2 POST /workout-executions/unplanned, POST /planned-workouts/{id}/quick-complete và /skip | bodies/version/commandKey đang có → receipt | giữ lifecycle terminal; thêm món không gọi workout | Đã merge PR #197; kiểm regression |

Source đối chiếu: NutritionBasicController + NutritionBasicService.addItem/readDay/recalculate/receipt; NutritionCatalogController/Service; NutritionStrategyController; MeasurementController + MeasurementService.getHistory; WorkoutProgressAggregationQuery.ActualSessionFact và service mapping; nutritionApi.ts; NutritionScreen.tsx; FoodAnalysisScreen.tsx; dailyDiaryQueries.ts.

Thiết kế submit: hai nút lưu độc lập trong cùng popup, trạng thái từng phần. Lưu ăn không gọi mutation workout; lỗi ăn không phát lại phần tập đã lưu. Retry ăn giữ nguyên body/key và khóa đồng bộ chống bấm lặp. Không có thông báo thành công toàn ngày. Draft giữ trong bộ nhớ của phiên, không dùng localStorage.

## Quyết định giao diện và dữ liệu
- Home/calendar/navigation giữ bố cục Wave 1/2. Hai nút lưu tập và ăn có trạng thái riêng, không tuyên bố transaction nguyên tử.
- Chấm nhật ký dinh dưỡng đọc toàn tháng, tối đa 4 yêu cầu đồng thời; không chỉ dùng 7 ngày của biểu đồ. Guard phiên áp dụng cả các lượt đọc tiếp theo.
- Cân nặng lấy lịch sử giảm dần từ ngày sớm nhất backend hỗ trợ đến ngày kết thúc, phân trang đến hết cửa sổ và tìm được số đo VALID gần nhất. KG/G/B07_GRAM/LB được đổi về kg; đơn vị khác không ghép vào chuỗi. Điểm thiếu giữ null; đường/miền chỉ nối các điểm đo thực, text thay thế ghi rõ ngày chưa đo. Ngày gần nhất có cả năm.
- Năng lượng chỉ là intake thực từ NutritionDay; PARTIAL luôn ghi chưa đủ kể cả các món hiện có đã định lượng. COMPLETE không đồng nghĩa mọi nutrient đã xác định. Không gọi Progress để đọc field mà contract không có; vận động giữ null. Target ở sổ dinh dưỡng riêng.
- Counter chỉ trình bày; accessibilityLabel luôn là giá trị đích. Reveal/counter chạy một lần theo phiên đăng nhập, dọn requestAnimationFrame khi blur/unmount và trả tiến độ cuối. Không dùng số animation làm dữ liệu.
- Draft dinh dưỡng nằm trong Map ở Home, tách actor/auth/capability/day/timezone; đóng/mở popup cùng phiên giữ draft và pending body/key. Logout đổi phiên sẽ bỏ store cũ. Không persist sức khỏe vào localStorage.
- Wave 3 không đổi backend/schema và không gọi model, provider, RAG hoặc orchestration.

## Kiểm chứng và QA gate

Người dùng đã QA và duyệt Wave 3 ngày 29/11/2026. Bản thay đổi dùng API/domain hiện có, không đổi schema/backend, không thay luồng Correct/Preview/Confirm hoặc logic AI.

- Focused checks: 47 test PASS qua hai lệnh cuối (41 + 6); regression Nutrition/F06/workout API: 88 test PASS, có chồng lặp.
- Typecheck và lint PASS; typecheck dùng heap 1536 MB sau các lần heap nhỏ hết bộ nhớ. Không đổi timeout, nới assertion hoặc bỏ guard.
- Diff check, OpenAPI lint, UX docs (18 file), AI schemas (12 schema/52 fixtures) PASS.
- Backend package với skipTests và Expo Web export PASS. Không coi Surefire cũ là test mới.
- HTTP thật đã kiểm food-only/workout-only, lỗi một phần/retry, replay không trùng, terminal actual giữ nguyên, USER_REPORTED provenance, unknown/zero, timezone conflict và query số đo.
- Browser đã kiểm 360/390 px, X/Escape, cuộn, giữ draft, unknown → retry thành công, Nutrition đúng context và counter không chạy lại khi Back. 430 px/popup thấp mới kiểm DOM; chưa hoàn tất screenshot/pixel comparison, keyboard phần mềm hoặc native accessibility/Back. Không chạy emulator.
- Home focus invalidation đã thêm và build/check local; cần tiếp tục quan sát khi QA các màn liên quan.
- Năng lượng vận động/tổng tiêu hao, tổng kcal cả ngày tự báo và thực đơn HLV theo ngày còn thiếu nguồn API phù hợp, như bảng mapping. Không dùng fixture hoặc món/khẩu phần giả thay thế.
- DB/config QA chính và các preview được bảo toàn. Báo cáo runtime, backup, credentials local và screenshots nằm ngoài repository; không đưa dump, token, password hoặc bản ghi QA vào patch.
