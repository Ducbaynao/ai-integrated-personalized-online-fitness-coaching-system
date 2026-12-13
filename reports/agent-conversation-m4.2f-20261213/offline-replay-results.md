# Replay offline · projections derived

|Ca|A / B / E2.1 slot khớp|QA mới intent/domain/scope|Dữ kiện QA|Hỏi|Routing|
|---|---|---|---|---|---|
|QA02|next_week / light, next_week / light, next_week|CREATE/WORKOUT/PLAN|{'start': 'NEXT_WEEK', 'intensity': 'LIGHT', 'return': 'YES'} []|frequency|TIME, RETURN|
|QA10|— / maintenance / maintenance|READ/KNOWLEDGE/PLAN|{'concept': 'MAINTENANCE'} []|-|TOPIC|
|QA01|— / after_work, available=3, evening / after_work, available=3, evening|INFORM/WORKOUT/PLAN|{'equipment': 'WEIGHTS', 'available': '3', 'window': 'EVENING', 'afterWork': 'YES', 'count': '2'} []|detail|LOCAL, MULTI|
|QA04|— / Wednesday / Wednesday|AVAILABILITY/UNKNOWN/PLAN|{'busy': 'WED', 'overtime': 'YES'} []|action|TIME, MULTI|
|QA18|06:00 / 06:00, session2 / 06:00|UPDATE/WORKOUT/SESSION|{'session': '2', 'time': '06:00'} []|target|LOCAL, TIME, ASCII, UNRESOLVED_EDIT|
|QA17|— / — / —|CREATE/MEALS/PLAN|{'diet': 'VEG'} []|unit|TOPIC, ASCII|
|QA21|— / last / —|UPDATE/WORKOUT/SESSION|{'session': 'LAST'} [('scope', 'WEEK')]|target|NEGATION, LOCAL, TIME, MULTI, UNRESOLVED_EDIT|
|QA20|Thursday / — / —|UPDATE/UNKNOWN/PLAN|{'weekday': 'THU'} [('weekday', 'TUE')]|target|NEGATION, TIME, MULTI, UNRESOLVED_EDIT|
|QA26|— / — / —|UPDATE/MEALS/DISH|{'food': 'RICE', 'meal': 'LUNCH'} [('meal', 'DINNER')]|target|NEGATION, LOCAL, MULTI, UNRESOLVED_EDIT|
|QA28|12:35 / 12:35 / 12:35|UPDATE/UNKNOWN/PLAN|{'time': '12:35'} []|target|TIME, UNRESOLVED_EDIT|
|QA31|— / — / —|UPDATE/MEALS/DISH|{} [('food', 'CHEESE')]|target|UNRESOLVED_EDIT|
|QA32|— / — / —|UPDATE/UNKNOWN/DAY|{'day': 'LAST'} []|target|TIME, CORRECTION, UNRESOLVED_EDIT|
|QA40|14days / 14days / 14days|CREATE/WORKOUT/PLAN|{'days': '14', 'rest': 'SUN', 'start': 'END_MONTH'} [('weekday', 'SUN')]|date|NEGATION, TIME, MULTI|
|QA39|— / 120g, day4 / —|UPDATE/MEALS/DISH|{'meal': 'LUNCH', 'day': '4', 'grams': '120', 'food': 'TOFU'} []|target|LOCAL, TIME, MULTI, UNRESOLVED_EDIT|
|QA38|— / return / return|CREATE/WORKOUT/PLAN|{'return': 'YES', 'avoid': 'RUN_JUMP', 'breakMonths': '2'} [('activity', 'RUN_JUMP')]|frequency|NEGATION, RETURN, MULTI|

12 ca đủ context. QA28/31/32 chỉ quan sát. QA45 không có kết quả. Raw, evidence, slot bị che, chạy validator lại và tái hợp Luna với state mới đều NOT REPLAYABLE. QA chạy luật trên message độc lập, không gọi semantic.

|Nhánh|Intent|Domain|Scope cũ|TP nhãn|Bỏ sót|Hỏi đúng/thừa/sót|
|---|---|---|---|---|---|---|
|A|3/11|7/10|2/12|4/22|18|5/12 / 0 / 7|
|B|5/11|7/10|1/12|14/22|8|11/12 / 0 / 1|
|E2.1|4/11|7/10|2/12|10/22|12|11/12 / 1 / 0|
|QA|10/11|9/10|2/12|21/22|1|12/12 / 0 / 0|

Đối chứng edit scope riêng, chỉ trên bốn yêu cầu sửa cục bộ có đối tượng cụ thể. Review thủ công, không đổi gold V4.1.
|Ca|Scope review|A|B|E2.1|QA|
|---|---|---|---|---|---|
|QA18|SESSION|PLAN|SESSION|PLAN|SESSION|
|QA21|SESSION|PLAN|UNKNOWN|PLAN|SESSION|
|QA26|DISH|DISH|MEALS|DISH|DISH|
|QA39|DISH|PLAN|DAY|PLAN|DISH|
