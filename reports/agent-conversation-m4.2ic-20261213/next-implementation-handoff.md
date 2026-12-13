# Tiếp tục CV-13 IN_REVIEW

1. Giữ [artifact](artifact-verification.md). Kiểm lại preflight trước khi nhận khóa. Chỉ sau [phê duyệt mới](live-approval-request.md) mới dùng CLI live và SHA đã duyệt. Không nhập khóa khi chưa xác nhận project riêng.
2. Nếu cần dừng dùng python -m app.qa.runner_ic stop với SHA từ services/ai-service. Khi sealed dùng replay với SHA, không gửi lại. Giữ journal và marker. Không mở lại nếu lỗi. Phân tích riêng dữ liệu thiếu, câu mơ hồ, target và hành động không có căn cứ. Nhờ reviewer độc lập đối chiếu nhãn trước khi suy luận chất lượng.
3. [Kết nối thiết bị](mobile-session-readiness.md) cần ủy quyền riêng cho kênh giới hạn và client QA. Không nối trực tiếp model vào chat. Không bật ASSIST hoặc ghi nghiệp vụ.
