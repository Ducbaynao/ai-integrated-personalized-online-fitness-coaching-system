# Quy tắc 4.1

[policy.json](policy.json) chứa prompt, quy tắc từng slot, alias và phụ thuộc. [Schema](schema-4.1.json) giữ cấu trúc V4 và enum domain/scope, mở thêm UNKNOWN và OTHER cho Attribute để phân biệt thiếu topic và concept ngoài tập. Không dùng số 1 làm relativeStart.

- NEXT_WEEK, next_week, next week, tuần tới và tuần sau tương đương nếu evidence khớp. LAST_WEEK và THIS_WEEK có nhóm riêng. “Sau một tuần”, “trong một tuần” và tuần thứ hai không phải tuần sau. relativeWeek là số của cửa sổ. Có cả startDate và relativeStart thì chờ resolver và TimeContext Backend. Không tính ngày bằng clock model.
- MAINTENANCE_ENERGY và PROTEIN chỉ suy NUTRITION trong READ KNOWLEDGE có căn cứ. Thiếu topic hoặc UNKNOWN có thể suy riêng. Topic WORKOUT mâu thuẫn bị đánh dấu cả hai trường. Có topic mà không có concept vẫn chấm topic, không tự thêm concept. OTHER không được hỗ trợ.
- HOME, home, At home, ở nhà, tại nhà, nhà là alias giá trị. Xác nhận địa điểm cần hành động tập. Nhà chỉ chứa dụng cụ là INFERRED, tập tại gym có ưu tiên so với nơi cất tạ. Không lấy 3 tối rảnh thay số buổi mong muốn. Không suy cân nặng từ chữ nhỏ hoặc thời gian nghỉ từ chữ lâu.
- NORMALIZED chỉ ghi khi biến đổi alias. Giá trị trả sẵn canonical với source NORMALIZED vẫn là model trả trực tiếp. Không đưa nhãn vào prompt. Thời lượng nghỉ dùng count và DAY/WEEK/MONTH, không suy số nếu thiếu bằng chứng. Giữ WF22 ở Backend.
