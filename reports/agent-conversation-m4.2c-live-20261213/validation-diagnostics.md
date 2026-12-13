# Chẩn đoán QA • SQLite

Không sửa bảng hoặc marker cũ. Chỉ phiên mới tạo calls có run_id ngẫu nhiên, case_id gốc kể cả khi cắt tập, prompt_version, prompt_hash, model yêu cầu, hash và response_hash SHA256, status HTTP, ms, reserved, reported_input/output/total, stage, diagnostic. Mỗi hàng ứng với một lần gửi. Count lưu số token riêng. Trường không có bằng chứng để trống.

diagnostic lưu JSON giới hạn ở mã lỗi hằng, tầng kiểm, provider_status theo allowlist, model_matches, usage_usd_nanos nếu đã xác nhận model, tier, usage và phép cộng. Sau khi qua schema ghi intent, domain, scope, negated, correction, requiresClarification, số slot cần hỏi, số slot và mục thiếu, tối đa 32 tên slot và 24 tên trường thiếu theo enum. Không lưu evidence, giá trị slot, key, header, lỗi dạng văn bản hoặc raw provider trong diagnostic. Khi sai schema không sao chép metadata chưa được kiểm tra.

Lỗi phát hiện được commit trước marker stop. done=0, result và cost quyết toán để trống, reserved giữ nguyên. Phí từ usage được ghi riêng, không mở quota. Chỉ output hợp lệ của ba câu cố định được lưu riêng cho evaluator nếu giá trị thuộc tập kiểm soát hoặc có trong câu. Ngoài danh sách giữ metadata và result_retained=false. Không ghi vào workflow. HTTP boundary hiện hành vẫn trả lỗi chung.

Tầng http gồm HTTP status, timeout, hủy và lỗi kết nối. provider gồm model, tier, trạng thái, loại output. json gồm JSON lỗi và khóa lặp. schema gồm trường sai hoặc lạ. contract kiểm logic chéo và evidence. usage kiểm count, tổng và cap. semantic_errors thuộc evaluator, không dùng để mở khóa kết quả đã bị loại. Test dùng reader độc lập xác minh lỗi đã commit ngay khi marker chưa có.
