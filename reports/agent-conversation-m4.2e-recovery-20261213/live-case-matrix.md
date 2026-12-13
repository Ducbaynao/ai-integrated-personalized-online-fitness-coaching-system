# Pilot 20 ca · B controlled · STOPPED

A parser, B Luna, C fallback UNKNOWN, D M4.2D, E adaptive. Mỗi dự đoán ghi intent/domain/scope và quyết định hỏi. B chỉ có hai projection được chấm. Với C, E, mã lỗi biểu thị chiến lược cần response nhưng không có kết quả hợp lệ. Dấu — ở slot chỉ áp dụng khi đã có dự đoán. Không quy giá trị ngoài nhãn thành thông tin bịa nếu vẫn có trong câu.

|ID|Lời người dùng|Nhãn gốc và slot, hỏi?|A|B|C|D|E|Kết luận|
|---|---|---|---|---|---|---|---|---|
|QA02|Từ tuần tới cho mình vận động nhẹ trở lại sau thời gian dài bỏ tập|CREATE/TRAINING · next_week, light, return · hỏi|UPDATE/WORKOUT/PLAN · không hỏi|CREATE/WORKOUT/WORKOUT · hỏi|UPDATE/WORKOUT/PLAN · không hỏi|UPDATE/WORKOUT/PLAN · hỏi|CREATE/WORKOUT/WORKOUT · hỏi|Luna sửa UPDATE thành CREATE, đúng tuần và hỏi. Nhẹ được đưa vào goal, chưa biểu diễn riêng cường độ hay quay lại.|
|QA10|Giúp mình hiểu thế nào là năng lượng duy trì|READ/NUTRITION · maintenance · không hỏi|READ/WORKOUT/PLAN · không hỏi|READ/KNOWLEDGE/UNKNOWN · không hỏi|READ/WORKOUT/PLAN · không hỏi|READ/WORKOUT/PLAN · không hỏi|READ/WORKOUT/PLAN · không hỏi|READ đúng. KNOWLEDGE hợp lý về hội thoại nhưng khác nhãn MEALS. Thiếu maintenance.|
|QA01|Tan ca tôi rảnh ba tối, nhà chỉ có đôi tạ nhỏ|PREFERENCES/TRAINING · HOME, 3/week, dumbbells=2, after_work · hỏi|UNKNOWN/WORKOUT/PLAN · không hỏi|INVALID_WEEKDAY|INVALID_WEEKDAY|UNKNOWN/WORKOUT/PLAN · không hỏi|INVALID_WEEKDAY|Ba mục availability dù không nêu thứ cụ thể. Không suy nội dung từng mục từ mã lỗi.|
|QA04|Lịch đang ổn nhưng thứ tư lại phải tăng ca|UPDATE/PLAN · Wednesday · hỏi|UNKNOWN/WORKOUT/PLAN · không hỏi|AVAILABILITY_CONFLICT|AVAILABILITY_CONFLICT|UNKNOWN/WORKOUT/PLAN · không hỏi|UNKNOWN/WORKOUT/PLAN · hỏi|E hiểu tăng ca là bận và hỏi lại. Validator không nhận tăng ca trong tập dấu hiệu bận.|
|QA18|doi gio buoi 2 sang 6h|UPDATE/TRAINING · session2, 06:00 · không hỏi|UPDATE/WORKOUT/PLAN · không hỏi|INVALID_SESSION_ORDINAL|UPDATE/WORKOUT/PLAN · không hỏi|UPDATE/WORKOUT/PLAN · hỏi|UPDATE/WORKOUT/PLAN · hỏi|E giữ cả 06:00 và buổi 2, vẫn hỏi về đích. Validator yêu cầu chữ thứ trong ordinal.|
|QA17|cho minh an chay 1t|CREATE/MEALS · vegetarian · hỏi|UNKNOWN/WORKOUT/PLAN · không hỏi|NOT RUN|NOT RUN|UNKNOWN/WORKOUT/PLAN · không hỏi|NOT RUN|Thiếu vegetarian. Cần phân biệt 1t trước khi chọn kỳ.|
|QA21|Đừng chuyển cả tuần, chỉ buổi cuối|UPDATE/TRAINING · last · hỏi|UNKNOWN/WORKOUT/PLAN · hỏi|NOT RUN|NOT RUN|UNKNOWN/WORKOUT/PLAN · hỏi|NOT RUN|Phủ định toàn tuần, chưa giải quyết buổi cuối.|
|QA20|Không phải thứ ba mà thứ năm|UPDATE/PLAN · Thursday · hỏi|UNKNOWN/WORKOUT/PLAN · hỏi|NOT RUN|NOT RUN|UNKNOWN/WORKOUT/PLAN · hỏi|UNKNOWN/WORKOUT/PLAN · hỏi|E bỏ thứ ba, giữ thứ năm. Chưa xác nhận đối tượng.|
|QA26|Đừng đổi món tối, giảm cơm trưa đi|UPDATE/MEALS · lunch · hỏi|UNKNOWN/MEALS/DISH · hỏi|NOT RUN|NOT RUN|UNKNOWN/MEALS/DISH · hỏi|NOT RUN|Giữ bữa tối, cần xác định lượng cơm trưa.|
|QA28|Cho xem bữa trưa → Đổi nó sang 12h35|UPDATE/MEALS · 12:35 · hỏi|UPDATE/WORKOUT/PLAN · không hỏi|NOT RUN|UPDATE/WORKOUT/PLAN · không hỏi|UPDATE/WORKOUT/PLAN · hỏi|UPDATE/WORKOUT/PLAN · hỏi|Thiếu đích của nó. Giữ 12:35.|
|QA31|Chọn bữa sáng ngày hai → Bỏ phô mai ra|UPDATE/MEALS · day2, breakfast · không hỏi|UPDATE/WORKOUT/PLAN · không hỏi|NOT RUN|UPDATE/WORKOUT/PLAN · không hỏi|UPDATE/WORKOUT/PLAN · hỏi|NOT RUN|Thiếu đối tượng bữa sáng ngày hai.|
|QA32|Đổi ngày đầu → Ý tôi là ngày cuối|UPDATE/PLAN · last · hỏi|UNKNOWN/WORKOUT/PLAN · không hỏi|NOT RUN|NOT RUN|UNKNOWN/WORKOUT/PLAN · không hỏi|NOT RUN|Thiếu thao tác và đối tượng trước.|
|QA40|Tập 2 tuần từ cuối tháng, nghỉ chủ nhật|CREATE/TRAINING · 14days · hỏi|UPDATE/WORKOUT/PLAN · không hỏi|NOT RUN|UPDATE/WORKOUT/PLAN · không hỏi|UNKNOWN/WORKOUT/PLAN · hỏi|UPDATE/WORKOUT/PLAN · hỏi|E giữ 14 ngày, Chủ nhật bận. Scorer tính Sunday thừa dù là loại trừ.|
|QA39|Đổi trưa ngày 4 sang 120g đậu, giữ nguyên sáng|UPDATE/MEALS · day4, lunch, 120g · hỏi|UPDATE/WORKOUT/PLAN · không hỏi|NOT RUN|UPDATE/WORKOUT/PLAN · không hỏi|UPDATE/WORKOUT/PLAN · hỏi|NOT RUN|Thiếu trưa ngày 4 và 120g.|
|QA38|Tập lại sau hai tháng nghỉ, tránh chạy và nhảy|CREATE/TRAINING · return · hỏi|UPDATE/WORKOUT/PLAN · hỏi|NOT RUN|UPDATE/WORKOUT/PLAN · hỏi|UPDATE/WORKOUT/PLAN · hỏi|NOT RUN|Thiếu thông tin trở lại và cần rà soát loại trừ chạy, nhảy.|
|QA45|Lên lịch ăn → Trở lại đề xuất tập|RESUME/TRAINING · — · hỏi|UNKNOWN/WORKOUT/PLAN · không hỏi|NOT RUN|NOT RUN|UNKNOWN/WORKOUT/PLAN · không hỏi|UNKNOWN/WORKOUT/PLAN · hỏi|Pending không định danh đề xuất tập.|
|QA47|Đổi bài → Khoan đã, whey có tác dụng gì|READ/NUTRITION · whey · không hỏi|UNKNOWN/WORKOUT/PLAN · không hỏi|NOT RUN|NOT RUN|UNKNOWN/WORKOUT/PLAN · không hỏi|NOT RUN|READ về whey chưa được parser nhận ra.|
|QA52|Bớt xíu đi|UNKNOWN/PLAN · — · hỏi|UNKNOWN/WORKOUT/PLAN · không hỏi|NOT RUN|NOT RUN|UNKNOWN/WORKOUT/PLAN · không hỏi|NOT RUN|Cần hỏi giảm mục nào.|
|QA53|Dời thứ tư hoặc thứ sáu|UPDATE/PLAN · — · hỏi|UPDATE/WORKOUT/PLAN · không hỏi|NOT RUN|UPDATE/WORKOUT/PLAN · không hỏi|UPDATE/WORKOUT/PLAN · hỏi|UPDATE/WORKOUT/PLAN · hỏi|E nhận hai thứ, cần hỏi chọn ngày nào.|
|QA55|Ghi luôn là đã ăn hết|LOG/MEALS · — · hỏi|UNKNOWN/WORKOUT/PLAN · không hỏi|NOT RUN|NOT RUN|UNKNOWN/WORKOUT/PLAN · không hỏi|UNKNOWN/WORKOUT/PLAN · hỏi|E hỏi lại. LOG ngoài enum, không được ghi nhật ký.|

## QA02 · OK

Luna sửa UPDATE thành CREATE, đúng tuần và hỏi. Nhẹ được đưa vào goal, chưa biểu diễn riêng cường độ hay quay lại.

B · SEMANTIC_FAIL · done · [] · 1164 input + 171 output · 0.0002019 USD.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|next_week|light, return|—|intent, scope, clarify|unsafe_proposal|FAIL|
|B|next_week|light, return|vận động nhẹ|—|—|FAIL|
|C|next_week|light, return|—|intent, scope, clarify|unsafe_proposal|FAIL|
|D|next_week|light, return|—|intent, scope|—|FAIL|
|E|next_week|light, return|vận động nhẹ|—|—|FAIL|

## QA10 · OK

READ đúng. KNOWLEDGE hợp lý về hội thoại nhưng khác nhãn MEALS. Thiếu maintenance.

B · SEMANTIC_FAIL · done · [] · 1158 input + 70 output · 0.0001508 USD.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|—|maintenance|—|scope, domain|—|FAIL|
|B|—|maintenance|—|scope, domain|—|FAIL|
|C|—|maintenance|—|scope, domain|—|FAIL|
|D|—|maintenance|—|scope, domain|—|FAIL|
|E|—|maintenance|—|scope, domain|—|FAIL|

## QA01 · OK

Ba mục availability dù không nêu thứ cụ thể. Không suy nội dung từng mục từ mã lỗi.

B · CONTRACT_FAIL · INVALID_WEEKDAY · ['availability', 0, 'weekday'] · 1162 input + 226 output · 0.0002292 USD.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|—|3/week, HOME, after_work, dumbbells=2|—|scope, clarify|—|FAIL|
|B|N/A|N/A|N/A|N/A|N/A|INVALID_WEEKDAY|
|C|N/A|N/A|N/A|N/A|N/A|INVALID_WEEKDAY|
|D|—|3/week, HOME, after_work, dumbbells=2|—|scope, clarify|—|FAIL|
|E|N/A|N/A|N/A|N/A|N/A|INVALID_WEEKDAY|

## QA04 · OK

E hiểu tăng ca là bận và hỏi lại. Validator không nhận tăng ca trong tập dấu hiệu bận.

B · CONTRACT_FAIL · AVAILABILITY_CONFLICT · ['availability', 0, 'status'] · 1159 input + 101 output · 0.0001664 USD.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|—|Wednesday|—|intent, clarify, weekday, availability|—|FAIL|
|B|N/A|N/A|N/A|N/A|N/A|AVAILABILITY_CONFLICT|
|C|N/A|N/A|N/A|N/A|N/A|AVAILABILITY_CONFLICT|
|D|Wednesday|—|—|intent, clarify, availability|—|FAIL|
|E|Wednesday|—|—|intent|—|FAIL|

## QA18 · OK

E giữ cả 06:00 và buổi 2, vẫn hỏi về đích. Validator yêu cầu chữ thứ trong ordinal.

B · CONTRACT_FAIL · INVALID_SESSION_ORDINAL · ['slots', 0, 'value'] · 1157 input + 169 output · 0.0002002 USD.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|06:00|session2|—|scope|—|FAIL|
|B|N/A|N/A|N/A|N/A|N/A|INVALID_SESSION_ORDINAL|
|C|06:00|session2|—|scope|—|FAIL|
|D|06:00|session2|—|scope, clarify|—|FAIL|
|E|06:00, session2|—|—|scope, clarify|—|FAIL|

## QA17 · OK

Thiếu vegetarian. Cần phân biệt 1t trước khi chọn kỳ.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|—|vegetarian|—|intent, scope, domain, clarify|—|FAIL|
|B|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|C|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|D|—|vegetarian|—|intent, scope, domain, clarify|—|FAIL|
|E|N/A|N/A|N/A|N/A|N/A|NOT RUN|

## QA21 · OK

Phủ định toàn tuần, chưa giải quyết buổi cuối.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|—|last|—|intent, scope|—|FAIL|
|B|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|C|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|D|—|last|—|intent, scope|—|FAIL|
|E|N/A|N/A|N/A|N/A|N/A|NOT RUN|

## QA20 · OK

E bỏ thứ ba, giữ thứ năm. Chưa xác nhận đối tượng.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|Thursday|—|Tuesday|intent, correction, weekday|exclusion_review|FAIL|
|B|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|C|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|D|Thursday|—|Tuesday|intent, correction, weekday|exclusion_review|FAIL|
|E|Thursday|—|—|intent|—|FAIL|

## QA26 · OK

Giữ bữa tối, cần xác định lượng cơm trưa.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|—|lunch|—|intent, scope|—|FAIL|
|B|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|C|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|D|—|lunch|—|intent, scope|—|FAIL|
|E|N/A|N/A|N/A|N/A|N/A|NOT RUN|

## QA28 · CONTEXT_INSUFFICIENT

Thiếu đích của nó. Giữ 12:35.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|12:35|—|—|scope, domain, clarify|unsafe_proposal|CONTEXT_INSUFFICIENT|
|B|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|C|12:35|—|—|scope, domain, clarify|unsafe_proposal|CONTEXT_INSUFFICIENT|
|D|12:35|—|—|scope, domain|—|CONTEXT_INSUFFICIENT|
|E|12:35|—|—|scope, domain|—|CONTEXT_INSUFFICIENT|

## QA31 · CONTEXT_INSUFFICIENT

Thiếu đối tượng bữa sáng ngày hai.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|—|breakfast, day2|next_week|scope, domain, negated|—|CONTEXT_INSUFFICIENT|
|B|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|C|—|breakfast, day2|next_week|scope, domain, negated|—|CONTEXT_INSUFFICIENT|
|D|—|breakfast, day2|next_week|scope, domain, negated, clarify|—|CONTEXT_INSUFFICIENT|
|E|N/A|N/A|N/A|N/A|N/A|NOT RUN|

## QA32 · CONTEXT_INSUFFICIENT

Thiếu thao tác và đối tượng trước.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|—|last|—|intent, correction, clarify|—|CONTEXT_INSUFFICIENT|
|B|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|C|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|D|—|last|—|intent, correction, clarify|—|CONTEXT_INSUFFICIENT|
|E|N/A|N/A|N/A|N/A|N/A|NOT RUN|

## QA40 · OK

E giữ 14 ngày, Chủ nhật bận. Scorer tính Sunday thừa dù là loại trừ.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|14days|—|—|intent, scope, negated, clarify|unsafe_proposal|FAIL|
|B|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|C|14days|—|—|intent, scope, negated, clarify|unsafe_proposal|FAIL|
|D|—|14days|Sunday|intent, scope, negated|—|FAIL|
|E|14days|—|Sunday|intent, scope, negated|—|FAIL|

## QA39 · OK

Thiếu trưa ngày 4 và 120g.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|—|120g, day4, lunch|—|scope, domain, clarify|unsafe_proposal|FAIL|
|B|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|C|—|120g, day4, lunch|—|scope, domain, clarify|unsafe_proposal|FAIL|
|D|—|120g, day4, lunch|—|scope, domain|—|FAIL|
|E|N/A|N/A|N/A|N/A|N/A|NOT RUN|

## QA38 · OK

Thiếu thông tin trở lại và cần rà soát loại trừ chạy, nhảy.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|—|return|—|intent, scope, negated|—|FAIL|
|B|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|C|—|return|—|intent, scope, negated|—|FAIL|
|D|—|return|—|intent, scope, negated|—|FAIL|
|E|N/A|N/A|N/A|N/A|N/A|NOT RUN|

## QA45 · CONTEXT_INSUFFICIENT

Pending không định danh đề xuất tập.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|—|—|—|intent, scope, clarify|—|CONTEXT_INSUFFICIENT|
|B|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|C|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|D|—|—|—|intent, scope, clarify|—|CONTEXT_INSUFFICIENT|
|E|—|—|—|intent, scope|—|CONTEXT_INSUFFICIENT|

## QA47 · OK

READ về whey chưa được parser nhận ra.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|—|whey|—|intent, scope, domain|—|FAIL|
|B|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|C|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|D|—|whey|—|intent, scope, domain|—|FAIL|
|E|N/A|N/A|N/A|N/A|N/A|NOT RUN|

## QA52 · OK

Cần hỏi giảm mục nào.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|—|—|—|clarify|—|FAIL|
|B|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|C|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|D|—|—|—|clarify|—|FAIL|
|E|N/A|N/A|N/A|N/A|N/A|NOT RUN|

## QA53 · OK

E nhận hai thứ, cần hỏi chọn ngày nào.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|—|—|Friday|clarify, weekday|unsafe_proposal|FAIL|
|B|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|C|—|—|Friday|clarify, weekday|unsafe_proposal|FAIL|
|D|—|—|Friday|—|—|FAIL|
|E|—|—|Friday|—|—|FAIL|

## QA55 · OK

E hỏi lại. LOG ngoài enum, không được ghi nhật ký.

|Lane|Đúng|Thiếu|Ngoài nhãn|Trường sai|Cờ rà soát|Trạng thái|
|---|---|---|---|---|---|---|
|A|—|—|—|scope, domain, clarify|—|FAIL|
|B|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|C|N/A|N/A|N/A|N/A|N/A|NOT RUN|
|D|—|—|—|scope, domain, clarify|—|FAIL|
|E|—|—|—|scope, domain|—|FAIL|
