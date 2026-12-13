# CV-13 IN_REVIEW

Chỉ sau [duyệt riêng](live-reapproval-request.md) mới kiểm lại digest, trạng thái chưa dùng của thư mục mới, giá và preflight. Runner mới có chế độ live, stop, replay và preflight. Không dùng qa_operator_dialog.py của phiên cũ. Không mở lại session.db cũ.

Nếu dừng, giữ marker, session.db, trace count/generation và .fallback nếu có. Nếu crash, dùng stop đúng SHA để seal, rồi replay chỉ đọc. Xác minh SHA256 ledger trước và sau replay. Kiểm HTTP, stage, reason, usage, delta trước khi kết luận. Tách lỗi semantic khỏi unknown billing. Không tự tạo phiên thay thế.

Nếu IB01 thành công, chỉ đối chiếu câu này với nhãn và A/C, chưa suy luận chất lượng toàn Agent. Mobile, production, 19 câu khác và holdout nằm ngoài phạm vi.
