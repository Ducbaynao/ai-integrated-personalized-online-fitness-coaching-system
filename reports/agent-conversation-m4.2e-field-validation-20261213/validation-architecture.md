# M4.2E · CV-13 IN_REVIEW · QA offline

|Tầng|Bằng chứng V4|Cách xử lý 4.1|
|---|---|---|
|A transport|live.py reserve/send ghi reservation trước HTTP rồi unpack kiểm model, status, usage và output. Ba lượt HTTP 200, completed.|Không thay adapter đã khóa. Offline chỉ nhận fixture JSON sau biên transport. Sai endpoint, quota, ledger, usage, model, HTTP, timeout, quyền, digest hoặc lỗi nội bộ phải dừng.|
|B JSON/schema|contract.decode kiểm kích thước, key trùng, ID và kiểu. Ba lượt không có SCHEMA_FAIL.|decode 4.1 có version riêng, cấm ID và lệnh, không chấm JSON lỗi.|
|C normalization|language.facts trả NEXT_WEEK nhưng prompt chỉ nói relativeWeek. Slot.value là chuỗi rộng.|Bảng ALIASES và RULES chung cho validator và prompt.|
|D field|checked gọi validate trên cả danh sách, rồi check ném Reject ngay ở slot/attribute đầu tiên.|Cô lập slot qua check V4, kiểm attribute và từng trường cửa sổ độc lập.|
|E consistency|CONCEPT yêu cầu NUTRITION ngay cả khi concept đủ suy chủ đề. UNSUPPORTED_workoutLocation xảy ra trước khi kiểm cửa sổ.|Bảo toàn mâu thuẫn, suy chủ đề riêng, phân biệt nhà có tạ với nơi tập.|
|F authority|Không có writer, Spring chịu trách nhiệm quyền và WF22.|businessEligible luôn false. Chưa cấp quyền Save, Apply, Delete, target hoặc mutation.|
|G scoring|live.py bắt Reject trước lanes.evaluate, lưu một mã và usage, bỏ mọi slot. Score cũ gộp ngoài nhãn với unsupported.|Giữ chẩn đoán riêng trước khi xem đáp án. Chấm ba lớp trên trường được chỉ định, không tính giá trị phủ định như khẳng định.|

QA02 có thể do giá trị hoặc evidence. QA10 có concept nhưng phụ thuộc topic không thỏa. QA01 location không qua rule. Ba giá trị gốc UNKNOWN. Không thể kết luận model sai hoặc đã sửa ba ca bằng cách đọc ledger. Vẫn có hạn chế khi bỏ dấu tiếng Việt, chia mệnh đề, dùng cụm hẹp hoặc nhầm “tôi/tối”. Không tự cho phép suy luận chưa xác nhận.
