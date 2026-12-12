# Kết quả cuối

- Backend 286 lớp, 2584 PASS, 14 SKIPPED, không còn FAIL hoặc ERROR. Chi tiết [theo lớp](backend-full-regression.md). Không suy GitHub CI từ kết quả local.
- M0 47/49, X8 FAIL thiếu session gốc, X10 BLOCKED một draft. Đối chứng hai draft hỏi lại, không mutation. M2 60/60, M3 30/30. M3.1 ngắn 39/40 do scorer tính lần đổi giờ hợp lệ ở lượt trước, lượt cuối hỏi lại và không ghi. Chuỗi dài 40/40 trên DB chung.
- Replay M4.1 A và B đều 30/30 intent, 30/30 scope, 5/5 chuỗi, không ghi ngoài mục tiêu. Không gọi đây là blind mới. [Kết quả](replay.json). Dataset 60 câu và ba chuỗi M4.2A chưa gửi provider.
- Flow A–E qua HTTP PASS. C03, C05, C13, C14 PASS trong phạm vi [ma trận](acceptance-matrix-c01-c16.md). C13 biên lịch kết hợp unit và HTTP. C14 kiểm trạng thái và sở thích, chưa chứng minh tương đương mọi câu hỏi và profile không có bản ghi.
- Spring → FastAPI → HTTPX fake PASS gồm thu hồi giữa lượt. Test cancellation của adapter tại Python, không phải client thật. AI pytest 281 PASS, 1 skipped, 2 warnings. Một lần InBody test deadline 10ms không đến mock kịp, các lần chạy đầy đủ sau PASS, không tăng timeout. Ruff check . PASS.
- Mobile Jest 211 suites, 2014 PASS. TypeScript PASS, ESLint 0 lỗi 31 cảnh báo. npm run validate:contracts PASS gồm 14 schemas và 52 fixtures. git diff --check PASS.
- Model thật, billing, thiết bị, GitHub Actions NOT RUN.
