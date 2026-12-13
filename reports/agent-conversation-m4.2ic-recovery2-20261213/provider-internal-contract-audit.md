# Đối chiếu contract Recovery 2

IB01 Recovery có HTTP 200, completed, 805 + 329 token VERIFIED, decoder và schema OK. Lỗi field lịch sử UNKNOWN. Không có raw để truy ngược. Các chênh lệch dưới đây là khả năng tái hiện bằng fixture độc lập.

Mọi field wire bắt buộc, không null, strict, cấm thuộc tính ngoài schema. Provider không giới hạn độ dài chuỗi tự do hoặc số phần tử ở hai mảng. Các enum wire chính xác như sau.

|Path|Kiểu / enum wire|Python → Spring → nghiệp vụ|
|---|---|---|
|intent|string CREATE UPDATE INFORM READ RESUME CANCEL PAUSE AVAILABILITY LOG|enum → Answer.intent → preview và hỏi lại|
|domain|string WORKOUT MEALS BOTH UNKNOWN KNOWLEDGE|Domain → Answer.domain → kiểm domain hiện tại|
|scope|string PLAN WORKOUT MEALS WEEK DAY FIRST_SESSION SESSION EXERCISE MEAL DISH REFERENCE UNKNOWN|Scope → scope và target dạng loại → giữ local, chặn mở rộng|
|operation|string CREATE READ UPDATE MOVE REPLACE ADD REMOVE KEEP CANCEL RESUME CHANGE_TIME PORTION EDIT INFORM AVAILABILITY LOG PAUSE|enum → Atom → Answer.operation → chọn câu hỏi|
|facts|array |0–64 → List Fact → merge theo tên, tối đa 16 giá trị phân biệt mỗi tên|
|changes|array |0–16 → List String, nhiều thay đổi cần tách|
|clarification|boolean |bool → clarify → Answer.clarify, blocker do Spring xét|
|facts[].name|string date time minutes goal location session day days frequency start window equipment count kg meal food grams diet return avoid intensity allergy exercise sets weekday free busy rest breakMonths concept available afterWork overtime scope activity|Key → Fact.name → khóa memory|
|facts[].value|string |str → Fact2 → Fact.value → danh sách chuỗi theo bảng dưới|
|facts[].evidence|string |1–300 ký tự, span câu hiện tại → Fact.evidence hoặc Answer.changes → đối chiếu lại|
|facts[].negative|boolean |bool → Fact.negative, kiểm mệnh đề → gỡ giá trị, bảo vệ confirmed|
|facts[].corrected|boolean |bool → Fact.corrected, cần dấu hiệu đính chính|
|changes[].kind|string MOVE UPDATE ADD REMOVE KEEP REPLACE|kiểm MOVE/REPLACE/KEEP, chỉ chuyển evidence sang Answer, SemanticEdits xử lý lại|
|changes[].source|string |0–300, nằm trong evidence, bắt buộc khác rỗng với MOVE/REPLACE, không sinh ID|
|changes[].destination|string |như source, không tự chọn đích|
|changes[].evidence|string |1–300 ký tự, span câu hiện tại → Fact.evidence hoặc Answer.changes → đối chiếu lại|

Bản cũ gán DIRECT, confidence 1.0 cho mọi observation. Fact.value là Atom ASCII [A-Za-z0-9_:./-] dài 1–40, evidence 1–300. Fact.confidence bắt buộc số 0–1, Spring yêu cầu ≥0,8. Tên có dấu, chuỗi chứa khoảng trắng, giá trị rỗng, quá dài, evidence rỗng hoặc dài đều có thể qua wire rồi làm Result.model_validate thất bại trước validate_fields. Atom hợp lệ vẫn có thể sai đơn vị, enum, polarity, confirmed hoặc domain. decode còn từ chối toàn bộ nếu một change không có span hoặc source/destination lệch. Trùng khóa, JSON lỗi, sai kiểu hay enum ngoài schema bị chặn trước khi mapping.

R2 giữ version cv13-context-qa1, thêm contract cv13-r2, decision VALID/PARTIAL và executable false. Fact2 có origin PROVIDER, source DIRECT/NORMALIZED/DERIVED, verified true và confidence bắt buộc null. Reference rỗng (giới hạn 80), không lấy ID. constraints và preserved rỗng, conflicts là Key, missing là Atom, đều sinh nội bộ. Backend giữ quyền quyết định. Đối với UPDATE, scope và domain còn được kiểm theo lịch hội thoại. Không có thay đổi contract production.

## Kiểu dữ liệu dùng chung cho các dòng bên dưới

Observation.value bắt buộc string. Envelope R2 chặn trên 300 ký tự hoặc dữ liệu riêng tư, ID, lệnh vượt quyền. Evidence bắt buộc khớp đoạn có ranh giới từ sau fold và chứng minh đúng giá trị, đúng cực tính. Sai thông thường → loại field, PARTIAL. Số nguyên dương → chuỗi thập phân Atom. Enum → mã Atom. Tên tự nhiên 1–100 ký tự NFC, chữ đầu là chữ cái, sau đó chữ, chữ số, khoảng trắng, gạch nối, nháy đơn hoặc ngoặc. Spring kiểm evidence và giữ theo tên trong Map String → List String. SemanticEdits không nhận lệnh trực tiếp từ model.

|Key wire|Wire value → Python canonical / giới hạn|Spring → memory QA|
|---|---|---|
|activity|RUN_JUMP|activity|
|afterWork|không có mapping an toàn, UNSUPPORTED|afterWork|
|allergy|EGG PEANUT MILK hoặc tên tự nhiên|allergy|
|available|không có mapping an toàn, UNSUPPORTED|available|
|avoid|RUN JUMP RUN_JUMP hoặc tên tự nhiên|avoid|
|breakMonths|1–120 theo đơn vị, xem normalization-mapping|breakMonths|
|busy|MON TUE WED THU FRI SAT SUN|busy|
|concept|MAINTENANCE|concept|
|count|1–100 theo đơn vị, xem normalization-mapping|count|
|date|không có mapping an toàn, UNSUPPORTEDYYYY-MM-DD|date|
|day|1–366 theo đơn vị, xem normalization-mapping hoặc LAST|day|
|days|1–366 theo đơn vị, xem normalization-mapping|days|
|diet|VEG|diet|
|equipment|BAND BENCH WEIGHTS NONE|equipment|
|exercise|squat plank hoặc tên tự nhiên|exercise|
|food|TOFU RICE CHEESE CHICKEN SALMON hoặc tên tự nhiên|food|
|free|MON TUE WED THU FRI SAT SUN|free|
|frequency|1–21 theo đơn vị, xem normalization-mapping|frequency|
|goal|GAIN LOSS|goal|
|grams|1–5000 theo đơn vị, xem normalization-mapping|grams / volumeMl / portions|
|intensity|LIGHT|intensity|
|kg|1–500 theo đơn vị, xem normalization-mapping|kg|
|location|HOME GYM|location|
|meal|LUNCH BREAKFAST DINNER SNACK|meal|
|minutes|1–600 theo đơn vị, xem normalization-mapping|minutes|
|overtime|YES|overtime|
|rest|MON TUE WED THU FRI SAT SUN|rest|
|return|YES|return|
|scope|WEEK|scope|
|session|1–366 theo đơn vị, xem normalization-mapping hoặc LAST|session|
|sets|1–100 theo đơn vị, xem normalization-mapping|sets|
|start|NEXT_WEEK END_MONTH hoặc YYYY-MM-DD hoặc D/M|start|
|time|HH:mm, 00:00–23:59|time|
|weekday|MON TUE WED THU FRI SAT SUN|weekday|
|window|EVENING MORNING AFTERNOON|window|
