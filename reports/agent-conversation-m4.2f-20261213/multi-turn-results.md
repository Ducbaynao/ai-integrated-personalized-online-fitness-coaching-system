# QA nội bộ · 12/12 chuỗi, 60/60 lượt đạt các checkpoint
Clarification precision và recall 18/18 mỗi chỉ số, thừa 0. Target resolution 10/10 lựa chọn tin cậy. 0 lượt executable, không có adapter phát proposal. Retention đo bằng checkpoint bên dưới, không phải toàn bộ state. @ là sự kiện Backend mô phỏng.
|Chuỗi|Lượt|Thông tin kiểm|Hỏi|
|---|---|---|---|
|1|Tạo giáo án giảm cân trong 2 tuần|days=14 goal=LOSS|frequency|
|1|3 buổi|frequency=3 goal=LOSS|start|
|1|Bắt đầu từ tuần sau|start=NEXT_WEEK days=14|-|
|1|Ở nhà|location=HOME|-|
|1|18h|time=18:00 goal=LOSS|-|
|2|Tập hai tuần nghỉ chủ nhật|days=14 rest=SUN|frequency|
|2|ba buổi|frequency=3|start|
|2|tuần tới|start=NEXT_WEEK|-|
|2|đổi ngày bắt đầu sang cuối tháng|start=END_MONTH days=14|date|
|2|ngày 25/12|start=25/12 frequency=3|-|
|3|Tôi chỉ tập được ở nhà|location=HOME|-|
|3|Tôi có hai quả tạ 5kg|count=2 kg=5|-|
|3|18h15|time=18:15|-|
|3|chỉ có dây kháng lực, không có tạ|equipment=BAND !kg !count|-|
|3|ở nhà nhé|location=HOME time=18:15 equipment=BAND|-|
|4|tap 2 tuan|days=14|frequency|
|4|4 buoi|frequency=4|start|
|4|tuan sau|start=NEXT_WEEK|-|
|4|khong phai 4 buoi, chi 3 buoi|frequency=3|-|
|4|18h|days=14 frequency=3 time=18:00|-|
|5|doi gio buoi 2 sang 6h|session=2 time=06:00|target|
|5|@A|session=2 time=06:00|-|
|5|7h30|time=07:30 session=2|-|
|5|Năng lượng duy trì là gì?|concept=MAINTENANCE|-|
|5|quay lại giáo án vừa tạo|session=2 time=07:30|-|
|6|Đổi bài squat buổi 3|exercise=squat session=3|target|
|6|@B|exercise=squat|-|
|6|chỉ bài đó|session=3|-|
|6|giảm số hiệp còn 2 hiệp|sets=2 exercise=squat|-|
|6|giữ nguyên bài khác|exercise=squat sets=2|-|
|7|đổi trưa ngày 4 sang 120g đậu|day=4 meal=LUNCH grams=120 food=TOFU|target|
|7|@A|day=4 grams=120|-|
|7|giữ nguyên món tối|meal=LUNCH|-|
|7|150g|grams=150 food=TOFU|-|
|7|đổi nó sang 12h35|time=12:35 day=4 meal=LUNCH|-|
|8|Thứ tư tăng ca, thứ năm rảnh|busy=WED free=THU|-|
|8|thứ tư rảnh|free=WED !busy|-|
|8|thứ năm bận|busy=THU|-|
|8|không phải thứ ba mà thứ năm|weekday=THU|target|
|8|@A|weekday=THU|-|
|9|cho minh an chay 1t|diet=VEG|unit|
|9|1 tuần|days=7|start|
|9|tuần tới|start=NEXT_WEEK|-|
|9|năng lượng duy trì là gì|concept=MAINTENANCE|-|
|9|tiếp tục giáo án|diet=VEG days=7|-|
|10|@A||-|
|10|đổi giờ buổi cuối sang 20h|session=LAST|-|
|10|@B||-|
|10|đổi giờ buổi 1 sang 8h|session=1|-|
|10|@A|session=LAST time=20:00|-|
|11|đổi buổi 3 sang 8h|session=3|target|
|11|giữ nguyên cả tuần|time=08:00|target|
|11|@B|session=3|-|
|11|@A|!session|-|
|11|@B|time=08:00|-|
|12|tạo giáo án tập 2 tuần|days=14|frequency|
|12|tạm dừng||-|
|12|tiếp tục giáo án|days=14|frequency|
|12|hủy|!days|-|
|12|quay lại giáo án|!days|target|

Context retention 33/33 lần fixture kiểm lại cùng cặp khóa và giá trị đã kỳ vọng trong chuỗi. Không tính phủ định vắng mặt. Không chứng minh giữ mọi dữ kiện ngoài checkpoint.
