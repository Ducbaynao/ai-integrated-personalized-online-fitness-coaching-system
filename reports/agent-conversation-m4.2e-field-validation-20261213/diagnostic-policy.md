# EVALUATION_ONLY · đề xuất chưa duyệt

audit và evaluate chỉ trả trạng thái cùng metadata. Không lưu evidence, tin nhắn, giá trị tự do, secret hoặc raw. Chỉ xuất enum cho phép và cờ bool. Dữ liệu trung gian dùng trong bộ nhớ để so sánh. Path, index, type, expectedType, source, rule, expected, rawEnum, canonical, normalized, evidenceMatched, evidenceSource, dependency và reason hỗ trợ điều tra. counts theo thứ tự valid, invalid, uncertain, derived. Nguồn model được giữ lại khi gắn trạng thái INFERRED. DERIVED tham chiếu đường dẫn concept.

EVIDENCE_MISSING khác TIME_NOT_IN_EVIDENCE, ALIAS, NORMALIZATION_FAIL, UNKNOWN_VALUE và TIME_CONTRADICTION. Mâu thuẫn, thiếu bằng chứng, sai đơn vị hoặc thiếu giá trị không được tính là trích xuất hợp lệ. SemanticValid là kiểm tra nhất quán, không phải đối chiếu gold.

STRICT và CONTROLLED không thay đổi. offline_batch dừng ngay nếu JSON không an toàn, dấu hiệu vượt quyền hoặc lỗi chưa phân loại. Ba mẫu liên tiếp không phân tích được, gồm schema sai, kích hoạt dừng. Phân loại schema và field chỉ cho QA. Không dùng mã này làm bộ lọc production. Nếu đưa vào phiên live riêng, dừng ngay khi sai kỹ thuật hoặc schema hệ thống, chỉ tiếp tục lỗi field đã phân loại sau khi được duyệt.
