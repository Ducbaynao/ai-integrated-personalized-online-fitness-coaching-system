# Hybrid · chỉ IB01

C trả UPDATE_WITHOUT_TARGET, không kích hoạt semantic. Replay cho thấy có hỏi lại. Theo HybridPlan.decide, câu hỏi cho nhánh này là “Bạn muốn điều chỉnh giáo án nào?”. Đó là câu hỏi của nhánh đối chứng, không phải phản hồi đã render trong chat thật. Vì ý định đúng là tạo mới, nên ưu tiên hỏi ngày bắt đầu khi đã xác nhận CREATE.

D có route SEMANTIC_REQUIRED. Generation không có kết quả được validator chấp nhận. B và D NOT REPLAYABLE, không ghép dữ liệu, không có phép đo rơi slot hay thay đổi phạm vi sau merge. Không thể xác định câu hỏi tiếp theo của D. Không đưa output lỗi vào workflow, không có mutation.

Chưa đủ bằng chứng đổi kiến trúc. Cần bảo đảm UPDATE không có đích không bao giờ dẫn tới chỉnh sửa tự động.
