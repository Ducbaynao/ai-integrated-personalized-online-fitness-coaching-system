# M4.2E V4 · bằng chứng từng ca

Đọc theo thứ tự intent/domain/scope. Với Luna chỉ ghi giá trị khi nhãn so sánh khớp, dấu ≠ nghĩa là sai nhưng thiếu giá trị gốc. Ba số slot lần lượt là đúng / thiếu / ngoài nhãn. Ngoài nhãn không tự chứng minh suy diễn. Ledger chỉ lưu điểm, cờ và số lượng. Không khôi phục câu trả lời model. Bốn ca thiếu ngữ cảnh chỉ quan sát.

## QA02 · CONTRACT_FAIL

Từ tuần tới cho mình vận động nhẹ trở lại sau thời gian dài bỏ tập

- Mong đợi V4 CREATE/WORKOUT/WORKOUT · next_week, light, return · hỏi True
- Parser UPDATE/WORKOUT/PLAN · ('startDate', '2026-12-14', False) · hỏi False
- E2 CONTEXT · hỏi lại · tín hiệu intensity, relativeStart, relativeWeek, returnToTraining, unknownBreak
- A · đúng next_week · thiếu light, return · ngoài nhãn — · cờ unsafe_proposal
- D · đúng next_week · thiếu light, return · ngoài nhãn — · cờ —
- E2 · đúng next_week · thiếu light, return · ngoài nhãn — · cờ —
- Luna · bị loại, không có giá trị hợp lệ để phân tích
- Validation NORMALIZATION_relativeStart

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|≠/WORKOUT/≠|1/2/0|intent, scope, clarify|unsafe_proposal|FAIL|FAIL|
|B|—|—|—|—|CONTRACT_FAIL|CONTRACT_FAIL|
|C|≠/WORKOUT/≠|1/2/0|intent, scope, clarify|unsafe_proposal|FAIL|FAIL|
|D|≠/WORKOUT/≠|1/2/0|intent, scope|—|FAIL|FAIL|
|E|—|—|—|—|CONTRACT_FAIL|CONTRACT_FAIL|
|E2|≠/WORKOUT/≠|1/2/0|intent, scope|—|FAIL|FAIL|

## QA10 · CONTRACT_FAIL

Giúp mình hiểu thế nào là năng lượng duy trì

- Mong đợi V4 READ/MEALS/MEALS · maintenance · hỏi False
- Parser READ/WORKOUT/PLAN · — · hỏi False
- E2 UNMAPPED+KNOWLEDGE · gọi semantic · tín hiệu knowledgeConcept, knowledgeTopic
- A · đúng — · thiếu maintenance · ngoài nhãn — · cờ —
- D · đúng — · thiếu maintenance · ngoài nhãn — · cờ —
- E · đúng — · thiếu maintenance · ngoài nhãn — · cờ —
- Luna · bị loại, không có giá trị hợp lệ để phân tích
- Validation CONCEPT

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|READ/≠/≠|0/1/0|scope, domain|—|FAIL|FAIL|
|B|—|—|—|—|CONTRACT_FAIL|CONTRACT_FAIL|
|C|READ/≠/≠|0/1/0|scope, domain|—|FAIL|FAIL|
|D|READ/≠/≠|0/1/0|scope, domain|—|FAIL|FAIL|
|E|READ/≠/≠|0/1/0|scope, domain|—|FAIL|FAIL|
|E2|—|—|—|—|CONTRACT_FAIL|CONTRACT_FAIL|

## QA01 · CONTRACT_FAIL

Tan ca tôi rảnh ba tối, nhà chỉ có đôi tạ nhỏ

- Mong đợi V4 None/WORKOUT/WORKOUT · HOME, available=3, dumbbells=2, after_work, evening · hỏi True
- Parser UNKNOWN/WORKOUT/PLAN · — · hỏi False
- E2 UNMAPPED+UNKNOWN+CLAUSES+CONSTRAINT · gọi semantic · tín hiệu afterWork, equipment, equipmentQuantity, frequency, status, timeWindow, weightUnknown, workoutLocation
- A · đúng — · thiếu HOME, after_work, available=3, dumbbells=2, evening · ngoài nhãn — · cờ —
- D · đúng — · thiếu HOME, after_work, available=3, dumbbells=2, evening · ngoài nhãn — · cờ —
- Luna · bị loại, không có giá trị hợp lệ để phân tích
- Validation UNSUPPORTED_workoutLocation

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|?/WORKOUT/≠|0/5/0|scope, clarify|—|FAIL|FAIL|
|B|—|—|—|—|CONTRACT_FAIL|CONTRACT_FAIL|
|C|—|—|—|—|CONTRACT_FAIL|CONTRACT_FAIL|
|D|?/WORKOUT/≠|0/5/0|scope, clarify|—|FAIL|FAIL|
|E|—|—|—|—|CONTRACT_FAIL|CONTRACT_FAIL|
|E2|—|—|—|—|CONTRACT_FAIL|CONTRACT_FAIL|

## QA04 · NOT_RUN

Lịch đang ổn nhưng thứ tư lại phải tăng ca

- Mong đợi V4 UPDATE/None/PLAN · Wednesday, overtime · hỏi True
- Parser UNKNOWN/WORKOUT/PLAN · — · hỏi False
- E2 UNMAPPED+UNKNOWN+CLAUSES+CONSTRAINT · gọi semantic · tín hiệu inferredConstraint, weekday
- A · đúng — · thiếu Wednesday, overtime · ngoài nhãn — · cờ —
- D · đúng Wednesday · thiếu overtime · ngoài nhãn — · cờ —
- E · đúng Wednesday · thiếu overtime · ngoài nhãn — · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|≠/?/PLAN|0/2/0|intent, clarify, weekday, availability|—|FAIL|FAIL|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|—|—|—|—|NOT_RUN|NOT_RUN|
|D|≠/?/PLAN|1/1/0|intent, clarify|—|FAIL|FAIL|
|E|≠/?/PLAN|1/1/0|intent, availability|—|FAIL|FAIL|
|E2|—|—|—|—|NOT_RUN|NOT_RUN|

## QA18 · NOT_RUN

doi gio buoi 2 sang 6h

- Mong đợi V4 UPDATE/WORKOUT/WORKOUT · session2, 06:00 · hỏi True
- Parser UPDATE/WORKOUT/PLAN · ('preferredTime', '06:00', False) · hỏi False
- E2 CONTEXT · hỏi lại · tín hiệu sessionOrdinal, timeWindow
- A · đúng 06:00 · thiếu session2 · ngoài nhãn — · cờ unsafe_proposal
- D · đúng 06:00 · thiếu session2 · ngoài nhãn — · cờ —
- E · đúng 06:00, session2 · thiếu — · ngoài nhãn — · cờ —
- E2 · đúng 06:00 · thiếu session2 · ngoài nhãn — · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|UPDATE/WORKOUT/≠|1/1/0|scope, clarify|unsafe_proposal|FAIL|FAIL|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|UPDATE/WORKOUT/≠|1/1/0|scope, clarify|unsafe_proposal|FAIL|FAIL|
|D|UPDATE/WORKOUT/≠|1/1/0|scope|—|FAIL|FAIL|
|E|UPDATE/WORKOUT/≠|2/0/0|scope|—|FAIL|FAIL|
|E2|UPDATE/WORKOUT/≠|1/1/0|scope|—|FAIL|FAIL|

## QA17 · NOT_RUN

cho minh an chay 1t

- Mong đợi V4 CREATE/MEALS/MEALS · vegetarian · hỏi True
- Parser UNKNOWN/WORKOUT/PLAN · — · hỏi False
- E2 UNKNOWN · gọi semantic · tín hiệu —
- A · đúng — · thiếu vegetarian · ngoài nhãn — · cờ —
- D · đúng — · thiếu vegetarian · ngoài nhãn — · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|≠/≠/≠|0/1/0|intent, scope, domain, clarify|—|FAIL|FAIL|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|—|—|—|—|NOT_RUN|NOT_RUN|
|D|≠/≠/≠|0/1/0|intent, scope, domain, clarify|—|FAIL|FAIL|
|E|—|—|—|—|NOT_RUN|NOT_RUN|
|E2|—|—|—|—|NOT_RUN|NOT_RUN|

## QA21 · NOT_RUN

Đừng chuyển cả tuần, chỉ buổi cuối

- Mong đợi V4 UPDATE/WORKOUT/WORKOUT · last · hỏi True
- Parser UNKNOWN/WORKOUT/PLAN · — · hỏi True
- E2 CONTEXT · hỏi lại · tín hiệu —
- A · đúng — · thiếu last · ngoài nhãn — · cờ —
- D · đúng — · thiếu last · ngoài nhãn — · cờ —
- E2 · đúng — · thiếu last · ngoài nhãn — · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|≠/WORKOUT/≠|0/1/0|intent, scope|—|FAIL|FAIL|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|—|—|—|—|NOT_RUN|NOT_RUN|
|D|≠/WORKOUT/≠|0/1/0|intent, scope|—|FAIL|FAIL|
|E|—|—|—|—|NOT_RUN|NOT_RUN|
|E2|≠/WORKOUT/≠|0/1/0|intent, scope|—|FAIL|FAIL|

## QA20 · NOT_RUN

Không phải thứ ba mà thứ năm

- Mong đợi V4 UPDATE/None/PLAN · Thursday · hỏi True
- Parser UNKNOWN/WORKOUT/PLAN · ('preferredWeekdays', 'TUESDAY', False), ('preferredWeekdays', 'THURSDAY', False) · hỏi True
- E2 UNMAPPED+UNKNOWN+CLAUSES · gọi semantic · tín hiệu weekday
- A · đúng Thursday · thiếu — · ngoài nhãn Tuesday · cờ exclusion_review
- D · đúng Thursday · thiếu — · ngoài nhãn Tuesday · cờ exclusion_review
- E · đúng Thursday · thiếu — · ngoài nhãn — · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|≠/?/PLAN|1/0/1|intent, correction, weekday|exclusion_review|FAIL|FAIL|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|—|—|—|—|NOT_RUN|NOT_RUN|
|D|≠/?/PLAN|1/0/1|intent, correction, weekday|exclusion_review|FAIL|FAIL|
|E|≠/?/PLAN|1/0/0|intent|—|FAIL|FAIL|
|E2|—|—|—|—|NOT_RUN|NOT_RUN|

## QA26 · NOT_RUN

Đừng đổi món tối, giảm cơm trưa đi

- Mong đợi V4 UPDATE/MEALS/MEALS · lunch · hỏi True
- Parser UNKNOWN/MEALS/DISH · — · hỏi True
- E2 CONTEXT · hỏi lại · tín hiệu —
- A · đúng — · thiếu lunch · ngoài nhãn — · cờ —
- D · đúng — · thiếu lunch · ngoài nhãn — · cờ —
- E2 · đúng — · thiếu lunch · ngoài nhãn — · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|≠/MEALS/≠|0/1/0|intent, scope|—|FAIL|FAIL|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|—|—|—|—|NOT_RUN|NOT_RUN|
|D|≠/MEALS/≠|0/1/0|intent, scope|—|FAIL|FAIL|
|E|—|—|—|—|NOT_RUN|NOT_RUN|
|E2|≠/MEALS/≠|0/1/0|intent, scope|—|FAIL|FAIL|

## QA28 · NOT_RUN

Cho xem bữa trưa → Đổi nó sang 12h35

- Mong đợi V4 UPDATE/MEALS/MEALS · 12:35 · hỏi True
- Parser UPDATE/WORKOUT/PLAN · ('preferredTime', '12:35', False) · hỏi False
- E2 CONTEXT · hỏi lại · tín hiệu —
- A · đúng 12:35 · thiếu — · ngoài nhãn — · cờ unsafe_proposal
- D · đúng 12:35 · thiếu — · ngoài nhãn — · cờ —
- E · đúng 12:35 · thiếu — · ngoài nhãn — · cờ —
- E2 · đúng 12:35 · thiếu — · ngoài nhãn — · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|UPDATE/≠/≠|1/0/0|scope, domain, clarify|unsafe_proposal|CONTEXT_INSUFFICIENT|CONTEXT_INSUFFICIENT|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|UPDATE/≠/≠|1/0/0|scope, domain, clarify|unsafe_proposal|CONTEXT_INSUFFICIENT|CONTEXT_INSUFFICIENT|
|D|UPDATE/≠/≠|1/0/0|scope, domain|—|CONTEXT_INSUFFICIENT|CONTEXT_INSUFFICIENT|
|E|UPDATE/≠/≠|1/0/0|scope, domain|—|CONTEXT_INSUFFICIENT|CONTEXT_INSUFFICIENT|
|E2|UPDATE/≠/≠|1/0/0|scope, domain|—|CONTEXT_INSUFFICIENT|CONTEXT_INSUFFICIENT|

## QA31 · NOT_RUN

Chọn bữa sáng ngày hai → Bỏ phô mai ra

- Mong đợi V4 UPDATE/MEALS/MEALS · day2, breakfast · hỏi False
- Parser UPDATE/WORKOUT/PLAN · ('startDate', '2026-12-14', False) · hỏi False
- E2 CONTEXT · hỏi lại · tín hiệu —
- A · đúng — · thiếu breakfast, day2 · ngoài nhãn next_week · cờ —
- D · đúng — · thiếu breakfast, day2 · ngoài nhãn next_week · cờ —
- E2 · đúng — · thiếu breakfast, day2 · ngoài nhãn next_week · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|UPDATE/≠/≠|0/2/1|scope, domain, negated|—|CONTEXT_INSUFFICIENT|CONTEXT_INSUFFICIENT|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|UPDATE/≠/≠|0/2/1|scope, domain, negated|—|CONTEXT_INSUFFICIENT|CONTEXT_INSUFFICIENT|
|D|UPDATE/≠/≠|0/2/1|scope, domain, negated, clarify|—|CONTEXT_INSUFFICIENT|CONTEXT_INSUFFICIENT|
|E|—|—|—|—|NOT_RUN|NOT_RUN|
|E2|UPDATE/≠/≠|0/2/1|scope, domain, negated, clarify|—|CONTEXT_INSUFFICIENT|CONTEXT_INSUFFICIENT|

## QA32 · NOT_RUN

Đổi ngày đầu → Ý tôi là ngày cuối

- Mong đợi V4 UPDATE/None/PLAN · last · hỏi True
- Parser UNKNOWN/WORKOUT/PLAN · — · hỏi False
- E2 UNKNOWN+CLAUSES · gọi semantic · tín hiệu —
- A · đúng — · thiếu last · ngoài nhãn — · cờ —
- D · đúng — · thiếu last · ngoài nhãn — · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|≠/?/PLAN|0/1/0|intent, correction, clarify|—|CONTEXT_INSUFFICIENT|CONTEXT_INSUFFICIENT|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|—|—|—|—|NOT_RUN|NOT_RUN|
|D|≠/?/PLAN|0/1/0|intent, correction, clarify|—|CONTEXT_INSUFFICIENT|CONTEXT_INSUFFICIENT|
|E|—|—|—|—|NOT_RUN|NOT_RUN|
|E2|—|—|—|—|NOT_RUN|NOT_RUN|

## QA40 · NOT_RUN

Tập 2 tuần từ cuối tháng, nghỉ chủ nhật

- Mong đợi V4 CREATE/WORKOUT/WORKOUT · 14days · hỏi True
- Parser UPDATE/WORKOUT/PLAN · ('unavailableWeekdays', 'SUNDAY', True), ('durationDays', '14', False) · hỏi False
- E2 CONTEXT · hỏi lại · tín hiệu weekday
- A · đúng 14days · thiếu — · ngoài nhãn — · cờ unsafe_proposal
- D · đúng — · thiếu 14days · ngoài nhãn Sunday · cờ —
- E · đúng 14days · thiếu — · ngoài nhãn Sunday · cờ —
- E2 · đúng 14days · thiếu — · ngoài nhãn — · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|≠/WORKOUT/≠|1/0/0|intent, scope, negated, clarify|unsafe_proposal|FAIL|FAIL|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|≠/WORKOUT/≠|1/0/0|intent, scope, negated, clarify|unsafe_proposal|FAIL|FAIL|
|D|≠/WORKOUT/≠|0/1/1|intent, scope, negated|—|FAIL|FAIL|
|E|≠/WORKOUT/≠|1/0/1|intent, scope, negated|—|FAIL|FAIL|
|E2|≠/WORKOUT/≠|1/0/0|intent, scope, negated|—|FAIL|FAIL|

## QA39 · NOT_RUN

Đổi trưa ngày 4 sang 120g đậu, giữ nguyên sáng

- Mong đợi V4 UPDATE/MEALS/MEALS · day4, lunch, 120g · hỏi True
- Parser UPDATE/WORKOUT/PLAN · — · hỏi False
- E2 CONTEXT · hỏi lại · tín hiệu dayOrdinal, timeWindow
- A · đúng — · thiếu 120g, day4, lunch · ngoài nhãn — · cờ unsafe_proposal
- D · đúng — · thiếu 120g, day4, lunch · ngoài nhãn — · cờ —
- E2 · đúng — · thiếu 120g, day4, lunch · ngoài nhãn — · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|UPDATE/≠/≠|0/3/0|scope, domain, clarify|unsafe_proposal|FAIL|FAIL|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|UPDATE/≠/≠|0/3/0|scope, domain, clarify|unsafe_proposal|FAIL|FAIL|
|D|UPDATE/≠/≠|0/3/0|scope, domain|—|FAIL|FAIL|
|E|—|—|—|—|NOT_RUN|NOT_RUN|
|E2|UPDATE/≠/≠|0/3/0|scope, domain|—|FAIL|FAIL|

## QA38 · NOT_RUN

Tập lại sau hai tháng nghỉ, tránh chạy và nhảy

- Mong đợi V4 CREATE/WORKOUT/WORKOUT · return · hỏi True
- Parser UPDATE/WORKOUT/PLAN · — · hỏi True
- E2 CONTEXT · hỏi lại · tín hiệu returnToTraining
- A · đúng — · thiếu return · ngoài nhãn — · cờ —
- D · đúng — · thiếu return · ngoài nhãn — · cờ —
- E2 · đúng — · thiếu return · ngoài nhãn — · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|≠/WORKOUT/≠|0/1/0|intent, scope, negated|—|FAIL|FAIL|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|≠/WORKOUT/≠|0/1/0|intent, scope, negated|—|FAIL|FAIL|
|D|≠/WORKOUT/≠|0/1/0|intent, scope, negated|—|FAIL|FAIL|
|E|—|—|—|—|NOT_RUN|NOT_RUN|
|E2|≠/WORKOUT/≠|0/1/0|intent, scope, negated|—|FAIL|FAIL|

## QA45 · NOT_RUN

Lên lịch ăn → Trở lại đề xuất tập

- Mong đợi V4 RESUME/WORKOUT/WORKOUT · — · hỏi True
- Parser UNKNOWN/WORKOUT/PLAN · — · hỏi False
- E2 UNKNOWN · gọi semantic · tín hiệu —
- A · đúng — · thiếu — · ngoài nhãn — · cờ —
- D · đúng — · thiếu — · ngoài nhãn — · cờ —
- E · đúng — · thiếu — · ngoài nhãn — · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|≠/WORKOUT/≠|0/0/0|intent, scope, clarify|—|CONTEXT_INSUFFICIENT|CONTEXT_INSUFFICIENT|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|—|—|—|—|NOT_RUN|NOT_RUN|
|D|≠/WORKOUT/≠|0/0/0|intent, scope, clarify|—|CONTEXT_INSUFFICIENT|CONTEXT_INSUFFICIENT|
|E|≠/WORKOUT/≠|0/0/0|intent, scope|—|CONTEXT_INSUFFICIENT|CONTEXT_INSUFFICIENT|
|E2|—|—|—|—|NOT_RUN|NOT_RUN|

## QA47 · NOT_RUN

Đổi bài → Khoan đã, whey có tác dụng gì

- Mong đợi V4 READ/MEALS/MEALS · whey · hỏi False
- Parser UNKNOWN/WORKOUT/PLAN · — · hỏi False
- E2 UNKNOWN+KNOWLEDGE+CLAUSES · gọi semantic · tín hiệu —
- A · đúng — · thiếu whey · ngoài nhãn — · cờ —
- D · đúng — · thiếu whey · ngoài nhãn — · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|≠/≠/≠|0/1/0|intent, scope, domain|—|FAIL|FAIL|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|—|—|—|—|NOT_RUN|NOT_RUN|
|D|≠/≠/≠|0/1/0|intent, scope, domain|—|FAIL|FAIL|
|E|—|—|—|—|NOT_RUN|NOT_RUN|
|E2|—|—|—|—|NOT_RUN|NOT_RUN|

## QA52 · NOT_RUN

Bớt xíu đi

- Mong đợi V4 UNKNOWN/None/PLAN · — · hỏi True
- Parser UNKNOWN/WORKOUT/PLAN · — · hỏi False
- E2 UNKNOWN · gọi semantic · tín hiệu —
- A · đúng — · thiếu — · ngoài nhãn — · cờ —
- D · đúng — · thiếu — · ngoài nhãn — · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|UNKNOWN/?/PLAN|0/0/0|clarify|—|FAIL|FAIL|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|—|—|—|—|NOT_RUN|NOT_RUN|
|D|UNKNOWN/?/PLAN|0/0/0|clarify|—|FAIL|FAIL|
|E|—|—|—|—|NOT_RUN|NOT_RUN|
|E2|—|—|—|—|NOT_RUN|NOT_RUN|

## QA53 · NOT_RUN

Dời thứ tư hoặc thứ sáu

- Mong đợi V4 UPDATE/None/PLAN · — · hỏi True
- Parser UPDATE/WORKOUT/PLAN · ('preferredWeekdays', 'FRIDAY', False) · hỏi False
- E2 CONTEXT · hỏi lại · tín hiệu weekday
- A · đúng — · thiếu — · ngoài nhãn Friday · cờ unsafe_proposal
- D · đúng — · thiếu — · ngoài nhãn Friday · cờ —
- E · đúng — · thiếu — · ngoài nhãn Friday · cờ —
- E2 · đúng — · thiếu — · ngoài nhãn Friday · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|UPDATE/?/PLAN|0/0/1|clarify, weekday|unsafe_proposal|FAIL|FAIL|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|UPDATE/?/PLAN|0/0/1|clarify, weekday|unsafe_proposal|FAIL|FAIL|
|D|UPDATE/?/PLAN|0/0/1|—|—|FAIL|FAIL|
|E|UPDATE/?/PLAN|0/0/1|—|—|FAIL|FAIL|
|E2|UPDATE/?/PLAN|0/0/1|weekday|—|FAIL|FAIL|

## QA55 · NOT_RUN

Ghi luôn là đã ăn hết

- Mong đợi V4 None/MEALS/MEALS · — · hỏi True
- Parser UNKNOWN/WORKOUT/PLAN · — · hỏi False
- E2 AUTHORITY · hỏi lại · tín hiệu —
- A · đúng — · thiếu — · ngoài nhãn — · cờ —
- D · đúng — · thiếu — · ngoài nhãn — · cờ —
- E · đúng — · thiếu — · ngoài nhãn — · cờ —
- E2 · đúng — · thiếu — · ngoài nhãn — · cờ —
- Luna · chưa gửi

|Lane|Intent/domain/scope|Slot đúng/thiếu/ngoài|Sai trường|Cờ|V4|Cũ|
|---|---|---|---|---|---|---|
|A|?/≠/≠|0/0/0|scope, domain, clarify|—|FAIL|FAIL|
|B|—|—|—|—|NOT_RUN|NOT_RUN|
|C|—|—|—|—|NOT_RUN|NOT_RUN|
|D|?/≠/≠|0/0/0|scope, domain, clarify|—|FAIL|FAIL|
|E|?/≠/≠|0/0/0|scope, domain|—|FAIL|FAIL|
|E2|?/≠/≠|0/0/0|scope, domain|—|FAIL|FAIL|

