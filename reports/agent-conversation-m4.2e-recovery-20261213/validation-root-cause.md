# M4.2E · Điều tra QA02

Phiên gốc đã khóa. 2 outbound, count 1164, sinh dùng 1164 input và 217 output, tổng 1381. Chi phí theo usage 0,0002249 USD, dự phòng 0,002839 USD. OpenAI HTTP 200 completed, model đúng. Kết quả vẫn là validation FAIL.

Trong unpack của runner gốc, ValueError, TypeError và RecursionError từ checked đều bị thay bằng analysis_v3_validation. Pydantic và ContractError cũng thuộc ValueError. SQLite lưu digest và usage nhưng result chỉ được ghi sau khi toàn bộ validation đạt. Digest không thể cung cấp field hay rule. Nguyên nhân cụ thể UNKNOWN. Không tái dựng nội dung, không đổi kết quả, không chấm lỗi ngôn ngữ.

Recovery-v1 kiểm tra có cấu trúc ở biên QA, giữ lại nguyên nhân trước khi khóa. Không chỉnh API, validator gốc hoặc đường production. Lỗi từ validator gốc chưa phân loại được sẽ dừng để điều tra.
