# M4.2E · CV-13 IN_REVIEW · LIVE NOT RUN

Chờ chủ dự án duyệt đúng [ngân sách](budget-and-approval.md) và [manifest](evaluation-selection.md). Không dùng lại phê duyệt M4.2C. Không chạy thêm 40 case hoặc chuỗi dài.

1. Tại thư mục này, dùng Python venv AI Service với -I runner.py --check trước khi mở hộp thoại. Nếu hash, model hoặc chi phí đổi, dừng. Chỉ sau duyệt mới dùng -I runner.py --approved kèm đúng policy digest. Nhập key QA ẩn, không truyền bằng tham số hoặc chat.
2. Khi có thu hồi hoặc nghi ngờ bất thường, dùng -I runner.py --stop ngay. Không retry. Nếu tiến trình chết, giữ nguyên ledger và claim để kiểm tra thủ công.
3. Sau khi khóa, chạy score.py bằng venv. Đối chiếu usage và từng case, bảo toàn file LIVE NOT RUN ban đầu. Không chạy lại model để bù thiếu. Chỉ ghi báo cáo live mới. Xem thêm các ca sai cụ thể và giới hạn của ánh xạ trước khi quyết định bước tiếp.
4. Chưa đủ bằng chứng cho mở rộng ASSIST, 40 case tiếp theo, điện thoại QA hoặc phát hành.
