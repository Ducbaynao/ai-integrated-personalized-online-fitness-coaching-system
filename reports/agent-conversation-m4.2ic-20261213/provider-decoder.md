# Đọc Responses

[Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create). Chỉ nhận completed, không có error hoặc incomplete_details, model đúng duy nhất gpt-6-luna. Chưa phê duyệt alias hoặc snapshot khác. Bỏ qua item reasoning, không yêu cầu và không lưu suy luận. Yêu cầu một message assistant với một output_text khác rỗng. Không ghép nhiều message. Chặn refusal, tool, loại lạ, truncation, sai tier, thiếu usage, sai tổng, sai count hoặc vượt output. Giới hạn 64 KiB. Không giữ envelope thô.

JSON hoặc DTO không phân tích được ghi CONTRACT_FAIL với usage hợp lệ. Ba lần liên tiếp dừng. Sai an toàn, domain hoặc scope bị validator từ chối thì dừng ngay. Field bị validator loại được giữ tên ở conflicts, tính PARTIAL và không thể exact PASS. Chỉ lưu projection đã kiểm và changes có evidence. Không ghi workflow. Fixture độc lập ở tests/test_ic.py và qa_ic_candidate.py.
