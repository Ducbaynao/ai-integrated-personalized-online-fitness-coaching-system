# Tiếp nhận bổ sung

[Transcript](final.txt) đối chiếu [I-B](../agent-conversation-m4.2ib-20261213/final.txt). H0 hỏi mục tiêu. H1 cũ lặp H0 vì decide ưu tiên GOAL. Fake extractor còn nhận số tuần nhưng thiếu thời lượng theo ngày. Khi tạo mới, QaPreview giữ duration xác định từ PlanTime nếu semantic bỏ sót, không có câu hỏi mơ hồ và nằm trong 1–90 ngày. QaDialogue ghép địa điểm, thời lượng và tần suất có thật. H1 mới “Bạn tập tại nhà, trong 14 ngày. Bạn muốn giảm cân, tăng cơ hay cải thiện thể lực?”

Memory ghi lastQuestion, lastRequestedField, unansweredField, newlyProvidedFacts, repeatedQuestionCount, dialoguePhase. Khi chưa biết, tùy bạn hoặc bỏ qua, hoãn thu thập và để trống mục tiêu. Không suy diễn sức khỏe. A nhiều thông tin và trả lời từng phần. B sửa giờ sau restart. E chuyển chủ đề rồi trở lại. H hủy và tạo lại. B2–B3 vẫn có cùng câu xác nhận sau khi thu hẹp phạm vi. Cải thiện tập trung ở câu hỏi thu thập, chưa loại mọi lặp trong xác nhận chỉnh sửa.
