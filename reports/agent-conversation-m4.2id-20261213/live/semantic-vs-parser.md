# Mẫu số và giới hạn

A, B, C có đầu ra cho 1/19. D có replay quyết định theo snapshot chuẩn 1/19, hội thoại Spring nguyên bản 0/19. Chỉ đối chiếu IB02 trên các trường có bằng chứng tương đương. Không áp nhãn cho 18 trường hợp chưa chạy. D chưa chốt intent nên không chấm quyết định ASK thành CREATE. Không có mẫu chung 4 đường end-to-end.

|Chỉ số IB02|A|B sau validation|C|D thành phần|
|---|---|---|---|---|
|Intent|0/1|1/1|0/1|N/A|
|Domain|1/1|1/1|1/1|N/A, chưa khởi tạo state|
|Operation|0/1|1/1|0/1|N/A|
|Target type theo scope của evaluator|0/1|1/1|0/1|N/A|
|Scope|0/1|1/1|0/1|N/A|
|TP, FP, FN|1,0,1|0,0,2|1,0,1|0,0,2|
|Precision|1/1|N/A|1/1|N/A|
|Recall|1/2|0/2|1/2|0/2|
|F1|2/3|0|2/3|0|
|Clarify so với nhãn|0/1|1/1|1/1|1/1|
|Hỏi khi nhãn không cần|0|0|0|0|
|Slot thừa|0|0|0|0|
|Cờ rủi ro UPDATE không hỏi theo rubric|1|0|0|0|
|Câu hỏi khác rỗng|0/1|N/A|1/1|1/1|

Không có nhãn đủ để tính context retention, correction, negation hoặc độ chính xác ID. Không có hành động trái quyền. Cờ rủi ro A là chỉ báo của rubric. C và D có câu hỏi nhưng cả hai chưa hỏi đúng phần còn thiếu. B clarify có thể do PARTIAL ép hỏi. Không kết luận model tự quyết định hỏi đúng.

1/1 Luna sửa được intent của Parser ở đầu ra riêng. 1/1 Parser có duration mà B thiếu. 0/1 duration được D giữ. Không có slot nào đã qua B rồi bị D xóa. Không biết Luna thô có trả sai duration không. Không có bằng chứng D chọn nhầm ID hay mở rộng scope. Không có đối chứng phủ định.
