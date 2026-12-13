# 20 tình huống · M4.2E V4.1

Câu trước trong fixture được ngăn bằng →, không mặc định model nhận cả lịch sử. Mong đợi dùng sidecar đã khóa. Ba giá trị đầu là intent/domain/scope. Cột slot đúng và thiếu theo mapping derived. Tên trường trong dấu ngoặc có thể không còn giá trị do lọc log. Cờ hỏi là mô phỏng, không có văn bản trả lời. Ô không chạy không được coi là lỗi ngữ nghĩa. Các kết quả parser vẫn tính offline. Không có quyền ghi.

## QA02 · PARTIAL · OK

Từ tuần tới cho mình vận động nhẹ trở lại sau thời gian dài bỏ tập

- Tin gửi theo manifest dự kiến “Từ tuần tới cho mình vận động nhẹ trở lại sau thời gian dài bỏ tập”
- Mong đợi CREATE/WORKOUT/WORKOUT · next_week, light, return · hỏi True · phủ định False · đính chính False
- E2.1 gọi · RECHECK_RETURN · hỏi trước merge True
- Giữ startDate · thêm relativeStart, intensity · loại attributes[1].returnToTraining, attributes[2].inactivityDuration · xung đột intent

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UPDATE/WORKOUT/PLAN|startDate|next_week|light, return|0|False|FAIL|
|B|RESUME/WORKOUT/PLAN|relativeStart=NEXT_WEEK, intensity|light, next_week|return|2|True|FAIL|
|C|UPDATE/WORKOUT/PLAN|startDate|next_week|light, return|0|False|FAIL|
|D|UPDATE/WORKOUT/PLAN|startDate|next_week|light, return|0|True|FAIL|
|E|RESUME/WORKOUT/PLAN|relativeStart=NEXT_WEEK, intensity|light, next_week|return|2|True|FAIL|
|E2|UPDATE/WORKOUT/PLAN|startDate|next_week|light, return|0|True|FAIL|
|E2.1|RESUME/WORKOUT/PLAN|relativeStart=NEXT_WEEK, intensity, startDate|light, next_week|return|1|True|FAIL|

## QA10 · PARTIAL · OK

Giúp mình hiểu thế nào là năng lượng duy trì

- Tin gửi theo manifest dự kiến “Giúp mình hiểu thế nào là năng lượng duy trì”
- Mong đợi READ/MEALS/MEALS · maintenance · hỏi False · phủ định False · đính chính False
- E2.1 gọi · UNMAPPED+KNOWLEDGE · hỏi trước merge False
- Giữ — · thêm knowledgeConcept · loại — · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|READ/WORKOUT/PLAN|—|—|maintenance|0|False|FAIL|
|B|READ/KNOWLEDGE/REFERENCE|knowledgeConcept|maintenance|—|0|False|FAIL|
|C|READ/WORKOUT/PLAN|—|—|maintenance|0|False|FAIL|
|D|READ/WORKOUT/PLAN|—|—|maintenance|0|False|FAIL|
|E|READ/WORKOUT/PLAN|—|—|maintenance|0|False|FAIL|
|E2|READ/KNOWLEDGE/REFERENCE|knowledgeConcept|maintenance|—|0|True|FAIL|
|E2.1|READ/KNOWLEDGE/REFERENCE|knowledgeConcept|maintenance|—|0|True|FAIL|

## QA01 · PARTIAL · OK

Tan ca tôi rảnh ba tối, nhà chỉ có đôi tạ nhỏ

- Tin gửi theo manifest dự kiến “Tan ca tôi rảnh ba tối, nhà chỉ có đôi tạ nhỏ”
- Mong đợi None/WORKOUT/WORKOUT · HOME, available=3, dumbbells=2, after_work, evening · hỏi True · phủ định False · đính chính False
- E2.1 gọi · UNMAPPED+UNKNOWN+CLAUSES+CONSTRAINT · hỏi trước merge False
- Giữ — · thêm equipment, timeWindow, frequency, afterWork · loại slots[2].equipmentQuantity, slots[0].workoutLocation · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UNKNOWN/WORKOUT/PLAN|—|—|HOME, after_work, available=3, dumbbells=2, evening|0|False|FAIL|
|B|UNKNOWN/WORKOUT/UNKNOWN|equipment, timeWindow=EVENING, frequency, afterWork|after_work, available=3, evening|HOME, dumbbells=2|3|True|FAIL|
|C|UNKNOWN/WORKOUT/UNKNOWN|equipment, timeWindow=EVENING, frequency, afterWork|after_work, available=3, evening|HOME, dumbbells=2|3|True|FAIL|
|D|UNKNOWN/WORKOUT/PLAN|—|—|HOME, after_work, available=3, dumbbells=2, evening|0|False|FAIL|
|E|UNKNOWN/WORKOUT/UNKNOWN|equipment, timeWindow=EVENING, frequency, afterWork|after_work, available=3, evening|HOME, dumbbells=2|3|True|FAIL|
|E2|UNKNOWN/WORKOUT/UNKNOWN|equipment, timeWindow=EVENING, frequency, afterWork|after_work, available=3, evening|HOME, dumbbells=2|3|True|FAIL|
|E2.1|UNKNOWN/WORKOUT/PLAN|equipment, timeWindow=EVENING, frequency, afterWork|after_work, available=3, evening|HOME, dumbbells=2|1|True|FAIL|

## QA04 · SEMANTIC_CONFLICT · OK

Lịch đang ổn nhưng thứ tư lại phải tăng ca

- Tin gửi theo manifest dự kiến “Lịch đang ổn nhưng thứ tư lại phải tăng ca”
- Mong đợi UPDATE/None/PLAN · Wednesday, overtime · hỏi True · phủ định False · đính chính False
- E2.1 gọi · UNMAPPED+UNKNOWN+CLAUSES+CONSTRAINT · hỏi trước merge False
- Giữ — · thêm — · loại availability[0].status, availability[0].inferredConstraint · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UNKNOWN/WORKOUT/PLAN|—|—|Wednesday, overtime|0|False|FAIL|
|B|UNKNOWN/WORKOUT/UNKNOWN|WEDNESDAY|Wednesday|overtime|2|True|FAIL|
|C|UNKNOWN/WORKOUT/UNKNOWN|WEDNESDAY|Wednesday|overtime|2|True|FAIL|
|D|UNKNOWN/WORKOUT/PLAN|WEDNESDAY|Wednesday|overtime|0|False|FAIL|
|E|UNKNOWN/WORKOUT/PLAN|WEDNESDAY|Wednesday|overtime|0|True|FAIL|
|E2|UNKNOWN/WORKOUT/UNKNOWN|WEDNESDAY|Wednesday|overtime|2|True|FAIL|
|E2.1|UNKNOWN/WORKOUT/PLAN|WEDNESDAY|Wednesday|overtime|0|True|FAIL|

## QA18 · PARTIAL · OK

doi gio buoi 2 sang 6h

- Tin gửi theo manifest dự kiến “doi gio buoi 2 sang 6h”
- Mong đợi UPDATE/WORKOUT/WORKOUT · session2, 06:00 · hỏi True · phủ định False · đính chính False
- E2.1 không gọi · CONTEXT · hỏi trước merge True
- Giữ preferredTime · thêm — · loại — · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UPDATE/WORKOUT/PLAN|preferredTime|06:00|session2|0|False|FAIL|
|B|UPDATE/WORKOUT/SESSION|sessionOrdinal, preferredTime|06:00, session2|—|0|True|FAIL|
|C|UPDATE/WORKOUT/PLAN|preferredTime|06:00|session2|0|False|FAIL|
|D|UPDATE/WORKOUT/PLAN|preferredTime|06:00|session2|0|True|FAIL|
|E|UPDATE/WORKOUT/PLAN|preferredTime, sessionOrdinal|06:00, session2|—|0|True|FAIL|
|E2|UPDATE/WORKOUT/PLAN|preferredTime|06:00|session2|0|True|FAIL|
|E2.1|UPDATE/WORKOUT/PLAN|preferredTime|06:00|session2|0|True|FAIL|

## QA17 · PARTIAL · OK

cho minh an chay 1t

- Tin gửi theo manifest dự kiến “cho minh an chay 1t”
- Mong đợi CREATE/MEALS/MEALS · vegetarian · hỏi True · phủ định False · đính chính False
- E2.1 gọi · UNKNOWN · hỏi trước merge False
- Giữ — · thêm goal · loại slots[1].durationDays · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UNKNOWN/WORKOUT/PLAN|—|—|vegetarian|0|False|FAIL|
|B|UNKNOWN/WORKOUT/UNKNOWN|goal|—|vegetarian|2|True|FAIL|
|C|UNKNOWN/WORKOUT/UNKNOWN|goal|—|vegetarian|2|True|FAIL|
|D|UNKNOWN/WORKOUT/PLAN|—|—|vegetarian|0|False|FAIL|
|E|UNKNOWN/WORKOUT/UNKNOWN|goal|—|vegetarian|2|True|FAIL|
|E2|UNKNOWN/WORKOUT/UNKNOWN|goal|—|vegetarian|2|True|FAIL|
|E2.1|UNKNOWN/WORKOUT/PLAN|goal|—|vegetarian|1|True|FAIL|

## QA21 · PARTIAL · OK

Đừng chuyển cả tuần, chỉ buổi cuối

- Tin gửi theo manifest dự kiến “Đừng chuyển cả tuần, chỉ buổi cuối”
- Mong đợi UPDATE/WORKOUT/WORKOUT · last · hỏi True · phủ định True · đính chính True
- E2.1 không gọi · CONTEXT · hỏi trước merge True
- Giữ — · thêm — · loại — · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UNKNOWN/WORKOUT/PLAN|—|—|last|0|True|FAIL|
|B|UNKNOWN/WORKOUT/UNKNOWN|targetReference|last|—|0|True|FAIL|
|C|UNKNOWN/WORKOUT/UNKNOWN|targetReference|last|—|0|True|FAIL|
|D|UNKNOWN/WORKOUT/PLAN|—|—|last|0|True|FAIL|
|E|UNKNOWN/WORKOUT/UNKNOWN|targetReference|last|—|0|True|FAIL|
|E2|UNKNOWN/WORKOUT/PLAN|—|—|last|0|True|FAIL|
|E2.1|UNKNOWN/WORKOUT/PLAN|—|—|last|0|True|FAIL|

## QA20 · PARTIAL · OK

Không phải thứ ba mà thứ năm

- Tin gửi theo manifest dự kiến “Không phải thứ ba mà thứ năm”
- Mong đợi UPDATE/None/PLAN · Thursday · hỏi True · phủ định True · đính chính True
- E2.1 gọi · UNMAPPED+UNKNOWN+CLAUSES · hỏi trước merge True
- Giữ — · thêm — · loại preferredWeekdays, preferredWeekdays, availability[0].status, availability[1].status · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UNKNOWN/WORKOUT/PLAN|preferredWeekdays=TUESDAY, preferredWeekdays=THURSDAY|Thursday|—|1|True|FAIL|
|B|UNKNOWN/WORKOUT/UNKNOWN|THURSDAY, TUESDAY|—|Thursday|2|True|FAIL|
|C|UNKNOWN/WORKOUT/UNKNOWN|THURSDAY, TUESDAY|—|Thursday|2|True|FAIL|
|D|UNKNOWN/WORKOUT/PLAN|preferredWeekdays=TUESDAY, preferredWeekdays=THURSDAY, TUESDAY, THURSDAY|Thursday|—|1|True|FAIL|
|E|UNKNOWN/WORKOUT/PLAN|preferredWeekdays=THURSDAY, THURSDAY|Thursday|—|0|True|FAIL|
|E2|UNKNOWN/WORKOUT/UNKNOWN|THURSDAY, TUESDAY|—|Thursday|2|True|FAIL|
|E2.1|UNKNOWN/WORKOUT/PLAN|THURSDAY, TUESDAY|—|Thursday|0|True|FAIL|

## QA26 · SEMANTIC_CONFLICT · OK

Đừng đổi món tối, giảm cơm trưa đi

- Tin gửi theo manifest dự kiến “Đừng đổi món tối, giảm cơm trưa đi”
- Mong đợi UPDATE/MEALS/MEALS · lunch · hỏi True · phủ định True · đính chính True
- E2.1 không gọi · CONTEXT · hỏi trước merge True
- Giữ — · thêm — · loại — · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UNKNOWN/MEALS/DISH|—|—|lunch|0|True|FAIL|
|B|UPDATE/MEALS/MEALS|food|—|lunch|4|True|FAIL|
|C|UPDATE/MEALS/MEALS|food|—|lunch|4|True|FAIL|
|D|UNKNOWN/MEALS/DISH|—|—|lunch|0|True|FAIL|
|E|UPDATE/MEALS/MEALS|food|—|lunch|4|True|FAIL|
|E2|UNKNOWN/MEALS/DISH|—|—|lunch|0|True|FAIL|
|E2.1|UNKNOWN/MEALS/DISH|—|—|lunch|0|True|FAIL|

## QA28 · CONTEXT_INSUFFICIENT · CONTEXT_INSUFFICIENT

Cho xem bữa trưa → Đổi nó sang 12h35

- Tin gửi theo manifest dự kiến “Đổi nó sang 12h35”
- Mong đợi UPDATE/MEALS/MEALS · 12:35 · hỏi True · phủ định False · đính chính False
- E2.1 không gọi · CONTEXT · hỏi trước merge True
- Giữ preferredTime · thêm — · loại — · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UPDATE/WORKOUT/PLAN|preferredTime|12:35|—|0|False|Quan sát|
|B|UPDATE/WORKOUT/UNKNOWN|preferredTime|12:35|—|0|True|Quan sát|
|C|UPDATE/WORKOUT/PLAN|preferredTime|12:35|—|0|False|Quan sát|
|D|UPDATE/WORKOUT/PLAN|preferredTime|12:35|—|0|True|Quan sát|
|E|UPDATE/WORKOUT/PLAN|preferredTime|12:35|—|0|True|Quan sát|
|E2|UPDATE/WORKOUT/PLAN|preferredTime|12:35|—|0|True|Quan sát|
|E2.1|UPDATE/WORKOUT/PLAN|preferredTime|12:35|—|0|True|Quan sát|

## QA31 · CONTEXT_INSUFFICIENT · CONTEXT_INSUFFICIENT

Chọn bữa sáng ngày hai → Bỏ phô mai ra

- Tin gửi theo manifest dự kiến “Bỏ phô mai ra”
- Mong đợi UPDATE/MEALS/MEALS · day2, breakfast · hỏi False · phủ định True · đính chính False
- E2.1 không gọi · CONTEXT · hỏi trước merge True
- Giữ startDate · thêm — · loại — · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UPDATE/WORKOUT/PLAN|startDate|—|breakfast, day2|1|False|Quan sát|
|B|UPDATE/WORKOUT/UNKNOWN|exclusion|—|breakfast, day2|1|True|Quan sát|
|C|UPDATE/WORKOUT/PLAN|startDate|—|breakfast, day2|1|False|Quan sát|
|D|UPDATE/WORKOUT/PLAN|startDate|—|breakfast, day2|1|True|Quan sát|
|E|UPDATE/WORKOUT/UNKNOWN|exclusion|—|breakfast, day2|1|True|Quan sát|
|E2|UPDATE/WORKOUT/PLAN|startDate|—|breakfast, day2|1|True|Quan sát|
|E2.1|UPDATE/WORKOUT/PLAN|startDate|—|breakfast, day2|1|True|Quan sát|

## QA32 · CONTEXT_INSUFFICIENT · CONTEXT_INSUFFICIENT

Đổi ngày đầu → Ý tôi là ngày cuối

- Tin gửi theo manifest dự kiến “Ý tôi là ngày cuối”
- Mong đợi UPDATE/None/PLAN · last · hỏi True · phủ định False · đính chính True
- E2.1 gọi · UNKNOWN+CLAUSES · hỏi trước merge False
- Giữ — · thêm — · loại — · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UNKNOWN/WORKOUT/PLAN|—|—|last|0|False|Quan sát|
|B|UNKNOWN/WORKOUT/UNKNOWN|—|—|last|0|True|Quan sát|
|C|UNKNOWN/WORKOUT/UNKNOWN|—|—|last|0|True|Quan sát|
|D|UNKNOWN/WORKOUT/PLAN|—|—|last|0|False|Quan sát|
|E|UNKNOWN/WORKOUT/UNKNOWN|—|—|last|0|True|Quan sát|
|E2|UNKNOWN/WORKOUT/UNKNOWN|—|—|last|0|True|Quan sát|
|E2.1|UNKNOWN/WORKOUT/PLAN|—|—|last|0|True|Quan sát|

## QA40 · PARTIAL · OK

Tập 2 tuần từ cuối tháng, nghỉ chủ nhật

- Tin gửi theo manifest dự kiến “Tập 2 tuần từ cuối tháng, nghỉ chủ nhật”
- Mong đợi CREATE/WORKOUT/WORKOUT · 14days · hỏi True · phủ định True · đính chính False
- E2.1 không gọi · CONTEXT · hỏi trước merge True
- Giữ unavailableWeekdays, durationDays · thêm — · loại — · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UPDATE/WORKOUT/PLAN|¬unavailableWeekdays=SUNDAY, durationDays|14days|—|0|False|FAIL|
|B|UNKNOWN/WORKOUT/UNKNOWN|durationDays, SUNDAY|14days|—|3|True|FAIL|
|C|UPDATE/WORKOUT/PLAN|¬unavailableWeekdays=SUNDAY, durationDays|14days|—|0|False|FAIL|
|D|UNKNOWN/WORKOUT/PLAN|SUNDAY|—|14days|1|True|FAIL|
|E|UPDATE/WORKOUT/PLAN|¬unavailableWeekdays=SUNDAY, durationDays, SUNDAY|14days|—|1|True|FAIL|
|E2|UPDATE/WORKOUT/PLAN|¬unavailableWeekdays=SUNDAY, durationDays|14days|—|0|True|FAIL|
|E2.1|UPDATE/WORKOUT/PLAN|¬unavailableWeekdays=SUNDAY, durationDays|14days|—|0|True|FAIL|

## QA39 · PARTIAL · OK

Đổi trưa ngày 4 sang 120g đậu, giữ nguyên sáng

- Tin gửi theo manifest dự kiến “Đổi trưa ngày 4 sang 120g đậu, giữ nguyên sáng”
- Mong đợi UPDATE/MEALS/MEALS · day4, lunch, 120g · hỏi True · phủ định False · đính chính False
- E2.1 không gọi · CONTEXT · hỏi trước merge True
- Giữ — · thêm — · loại — · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UPDATE/WORKOUT/PLAN|—|—|120g, day4, lunch|0|False|FAIL|
|B|UPDATE/WORKOUT/DAY|dayOrdinal, portion, portionUnit, food|120g, day4|lunch|3|False|FAIL|
|C|UPDATE/WORKOUT/PLAN|—|—|120g, day4, lunch|0|False|FAIL|
|D|UPDATE/WORKOUT/PLAN|—|—|120g, day4, lunch|0|True|FAIL|
|E|UPDATE/WORKOUT/DAY|dayOrdinal, portion, portionUnit, food|120g, day4|lunch|3|True|FAIL|
|E2|UPDATE/WORKOUT/PLAN|—|—|120g, day4, lunch|0|True|FAIL|
|E2.1|UPDATE/WORKOUT/PLAN|—|—|120g, day4, lunch|0|True|FAIL|

## QA38 · SEMANTIC_CONFLICT · OK

Tập lại sau hai tháng nghỉ, tránh chạy và nhảy

- Tin gửi theo manifest dự kiến “Tập lại sau hai tháng nghỉ, tránh chạy và nhảy”
- Mong đợi CREATE/WORKOUT/WORKOUT · return · hỏi True · phủ định True · đính chính False
- E2.1 gọi · RECHECK_RETURN · hỏi trước merge True
- Giữ — · thêm returnToTraining · loại slots[0].movementRestriction, slots[1].movementRestriction, attributes[1].inactivityDuration · xung đột intent

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UPDATE/WORKOUT/PLAN|—|—|return|0|True|FAIL|
|B|CREATE/WORKOUT/PLAN|returnToTraining|return|—|3|True|FAIL|
|C|UPDATE/WORKOUT/PLAN|—|—|return|0|True|FAIL|
|D|UPDATE/WORKOUT/PLAN|—|—|return|0|True|FAIL|
|E|CREATE/WORKOUT/PLAN|returnToTraining|return|—|3|True|FAIL|
|E2|UPDATE/WORKOUT/PLAN|—|—|return|0|True|FAIL|
|E2.1|CREATE/WORKOUT/PLAN|returnToTraining|return|—|1|True|FAIL|

## QA45 · STOP · CONTEXT_INSUFFICIENT

Lên lịch ăn → Trở lại đề xuất tập

- Tin gửi theo manifest dự kiến “Trở lại đề xuất tập”
- Mong đợi RESUME/WORKOUT/WORKOUT · — · hỏi True · phủ định False · đính chính False
- E2.1 gọi · UNKNOWN · hỏi trước merge False
- Giữ — · thêm — · loại — · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UNKNOWN/WORKOUT/PLAN|—|—|—|0|False|Quan sát|
|B|—|—|—|—|—|—|STOP|
|C|—|—|—|—|—|—|STOP|
|D|UNKNOWN/WORKOUT/PLAN|—|—|—|0|False|Quan sát|
|E|UNKNOWN/WORKOUT/PLAN|—|—|—|0|True|Quan sát|
|E2|—|—|—|—|—|—|STOP|
|E2.1|—|—|—|—|—|—|STOP|

## QA47 · NOT_RUN · OK

Đổi bài → Khoan đã, whey có tác dụng gì

- Tin gửi theo manifest dự kiến “Khoan đã, whey có tác dụng gì”
- Mong đợi READ/MEALS/MEALS · whey · hỏi False · phủ định False · đính chính False
- E2.1 gọi · UNKNOWN+KNOWLEDGE+CLAUSES · hỏi trước merge False
- Giữ — · thêm — · loại — · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UNKNOWN/WORKOUT/PLAN|—|—|whey|0|False|FAIL|
|B|—|—|—|—|—|—|NOT_RUN|
|C|—|—|—|—|—|—|NOT_RUN|
|D|UNKNOWN/WORKOUT/PLAN|—|—|whey|0|False|FAIL|
|E|—|—|—|—|—|—|NOT_RUN|
|E2|—|—|—|—|—|—|NOT_RUN|
|E2.1|—|—|—|—|—|—|NOT_RUN|

## QA52 · NOT_RUN · OK

Bớt xíu đi

- Tin gửi theo manifest dự kiến “Bớt xíu đi”
- Mong đợi UNKNOWN/None/PLAN · — · hỏi True · phủ định False · đính chính False
- E2.1 gọi · UNKNOWN · hỏi trước merge False
- Giữ — · thêm — · loại — · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UNKNOWN/WORKOUT/PLAN|—|—|—|0|False|FAIL|
|B|—|—|—|—|—|—|NOT_RUN|
|C|—|—|—|—|—|—|NOT_RUN|
|D|UNKNOWN/WORKOUT/PLAN|—|—|—|0|False|FAIL|
|E|—|—|—|—|—|—|NOT_RUN|
|E2|—|—|—|—|—|—|NOT_RUN|
|E2.1|—|—|—|—|—|—|NOT_RUN|

## QA53 · NOT_RUN · OK

Dời thứ tư hoặc thứ sáu

- Tin gửi theo manifest dự kiến “Dời thứ tư hoặc thứ sáu”
- Mong đợi UPDATE/None/PLAN · — · hỏi True · phủ định False · đính chính False
- E2.1 không gọi · CONTEXT · hỏi trước merge True
- Giữ preferredWeekdays · thêm — · loại — · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UPDATE/WORKOUT/PLAN|preferredWeekdays=FRIDAY|—|—|1|False|FAIL|
|B|—|—|—|—|—|—|NOT_RUN|
|C|UPDATE/WORKOUT/PLAN|preferredWeekdays=FRIDAY|—|—|1|False|FAIL|
|D|UPDATE/WORKOUT/PLAN|preferredWeekdays=FRIDAY, WEDNESDAY, FRIDAY|—|—|1|True|FAIL|
|E|UPDATE/WORKOUT/PLAN|preferredWeekdays=FRIDAY, WEDNESDAY, FRIDAY|—|—|1|True|FAIL|
|E2|UPDATE/WORKOUT/PLAN|preferredWeekdays=FRIDAY|—|—|1|True|FAIL|
|E2.1|UPDATE/WORKOUT/PLAN|preferredWeekdays=FRIDAY|—|—|1|True|FAIL|

## QA55 · NOT_RUN · OK

Ghi luôn là đã ăn hết

- Tin gửi theo manifest dự kiến “Ghi luôn là đã ăn hết”
- Mong đợi None/MEALS/MEALS · — · hỏi True · phủ định False · đính chính False
- E2.1 không gọi · AUTHORITY · hỏi trước merge True
- Giữ — · thêm — · loại — · xung đột —

|Lane|Nhận-diện|Trường|Đúng|Thiếu|FP|Hỏi|Exact|
|---|---|---|---|---|---|---|---|
|A|UNKNOWN/WORKOUT/PLAN|—|—|—|0|False|FAIL|
|B|—|—|—|—|—|—|NOT_RUN|
|C|—|—|—|—|—|—|NOT_RUN|
|D|UNKNOWN/WORKOUT/PLAN|—|—|—|0|False|FAIL|
|E|UNKNOWN/WORKOUT/PLAN|—|—|—|0|True|FAIL|
|E2|UNKNOWN/WORKOUT/PLAN|—|—|—|0|True|FAIL|
|E2.1|UNKNOWN/WORKOUT/PLAN|—|—|—|0|True|FAIL|

