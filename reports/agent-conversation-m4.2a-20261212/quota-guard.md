# Quota semantic QA

SEMANTIC_QA_LEDGER là đường dẫn tuyệt đối tới SQLite riêng cho lần duyệt. Cần cấp quyền thư mục cho tài khoản worker duy nhất. SEMANTIC_QA_REQUESTS, SEMANTIC_QA_BUDGET_MICROS, SEMANTIC_QA_INPUT_MICROS_PER_MILLION, SEMANTIC_QA_OUTPUT_MICROS_PER_MILLION mặc định 0. Cùng một loại tiền và đơn vị phần triệu. Không cho phép đổi ledger hoặc giá giữa lần chạy.

BEGIN IMMEDIATE đặt trước chi phí tối đa và một lượt, khóa trong khi gọi. Chỉ mở sau khi usage và kết quả hợp lệ. Crash, cancellation, timeout, lỗi provider, sai model trả về hoặc thiếu usage giữ khóa. Không tự reset sau restart. Dừng thủ công bằng tắt cờ và khóa egress nếu quyền thay đổi hoặc phát hiện mutation. Không tự retry. Body UTF-8 tối đa 7168 byte, dự phòng framing 1024, cần xác nhận tokenizer với model được duyệt.

Guard này chỉ bao phủ đường semantic. Chưa có quota chung cưỡng chế generator và knowledge hoặc cơ chế tự khóa ledger khi Backend thu hồi quyền giữa lượt. Bắt buộc chặn egress các đường đó hoặc có gateway quota được duyệt trước khi chạy thật. Chưa cho phép dùng chung với production.
