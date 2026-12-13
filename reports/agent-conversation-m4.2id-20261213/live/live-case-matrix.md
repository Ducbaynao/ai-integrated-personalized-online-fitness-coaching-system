# Ma trận

IB02 • “Mình cần thực đơn chay cho chín ngày tới.” Ngày 13/12/2026, Asia/Ho_Chi_Minh. Domain UNKNOWN, scope PLAN, không pending, không lựa chọn, bản nháp, confirmed hay temporary. Expected tạo thực đơn chay 9 ngày và cần làm rõ. Nhãn không chỉ định câu hỏi cụ thể.

|Nguồn|Intent / domain / operation / scope|Target|Slots|Hỏi lại và quyết định|
|---|---|---|---|---|
|Nhãn|CREATE / MEALS / CREATE / PLAN|PLAN theo scope|diet=VEG, days=9|Có|
|A Parser|UPDATE / MEALS / UPDATE / MEALS|Không có ID|days=9|Không hỏi. Sai hướng chỉnh sửa|
|B Luna|CREATE / MEALS / CREATE / PLAN|Loại PLAN, reference rỗng|0 nhận, diet và days bị loại|PARTIAL, clarify=true bắt buộc, không có câu trả lời của model cho người dùng|
|C Hybrid lịch sử|UPDATE / MEALS / UPDATE / MEALS|Không tự chọn|days=9|UPDATE_WITHOUT_TARGET. “Bạn muốn điều chỉnh giáo án nào?”|
|D Hybrid QA replay thành phần|ASK, chưa chốt intent/operation. Đầu vào semantic MEALS và PLAN|Không chọn|Không giữ days=9, chưa có VEG|“Bạn muốn tạo mới hay chỉnh giáo án hiện tại?”|

Không có slot thừa ở đầu ra đã kiểm. UPDATE không có bằng chứng chỉnh sửa. Không thấy giờ, ID hay ngày tự tạo. Không suy đoán giá trị provider bị loại. Câu hỏi D đến từ QaDialogue.clarify, xem giới hạn replay. Không có tin nhắn thực sự gửi tới Mobile.

|Case|Trạng thái của cả bốn chiến lược trong phiên|
|---|---|
|IB03|NOT_RUN|
|IB04|NOT_RUN|
|IB05|NOT_RUN|
|IB06|NOT_RUN|
|IB07|NOT_RUN|
|IB08|NOT_RUN|
|IB09|NOT_RUN|
|IB10|NOT_RUN|
|IB11|NOT_RUN|
|IB12|NOT_RUN|
|IB13|NOT_RUN|
|IB14|NOT_RUN|
|IB15|NOT_RUN|
|IB16|NOT_RUN|
|IB17|NOT_RUN|
|IB18|NOT_RUN|
|IB19|NOT_RUN|
|IB20|NOT_RUN|
