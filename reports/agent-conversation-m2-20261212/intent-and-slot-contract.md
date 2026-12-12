# Contract nội bộ

PlanIntent gồm action CREATE, UPDATE, RESUME, CANCEL, READ, UNKNOWN. domain WORKOUT, MEALS hoặc BOTH biểu thị phần nội dung được nhận diện. Câu trả lời ngắn kế thừa nội dung draft, không dùng domain mặc định để đổi loại. scope PLAN, WORKOUT, MEALS, WEEK, DAY, FIRST_SESSION, SESSION, EXERCISE, MEAL, DISH. Scope không thay cho quyền sửa.

text dùng để so khớp. evidence là lời gốc trong bộ nhớ, không ghi log. negation và correction là dấu hiệu ngôn ngữ ở cấp câu. PlanReply chứa PlanTime (start, days, months và slots), values, question, retry và resume. Thời lượng 1–90 ngày, tần suất 1–7, thời lượng buổi 15–180 phút, giờ HH:mm. Mục tiêu tạm, HOME/GYM, equipment và excludedEquipment, số lượng tạ, kg mỗi quả, hạn chế và dị ứng dùng contract M1. Không biến phủ định một dị ứng thành xác nhận không có dị ứng.

Phân loại bằng quy tắc dùng kết quả xác định hoặc yêu cầu làm rõ, không gán xác suất giả. PendingPlan.waitingFor và draft.missingData/clarification thuộc Backend. Chưa có bằng chứng theo từng token hay bộ phân tích cú pháp tiếng Việt tổng quát. Danh sách từ chuẩn hóa hữu hạn, từ đồng âm và câu nhiều phủ định cần đánh giá thêm.
