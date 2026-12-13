# M4.2E recovery · 13/12/2026

- 66 pytest offline đạt, gồm test_recovery.py và các test preflight cũ. test_twenty cũ yêu cầu đường LIVE chưa tồn tại, nay ledger đã khóa nên chạy nguyên test qua wrapper tạm trỏ biến LIVE sang đường mock chưa dùng, không thay assertion hoặc ledger. Kiểm tra 19 và 20 cặp giả, giới hạn, thay quyền trước generation, restart, giữ diagnostic, mã lỗi và probe Java bốn ca. Mock semantic PASS/FAIL chỉ kiểm tra tiến trình.
- AI Service toàn bộ 377 đạt, 1 skipped và 2 cảnh báo deprecation. Trước đó WinError 10053 nhiều lần tại request đối chứng proxy InBody, chạy riêng đạt. Sửa riêng handler giả trong test_inbody_vision.py đọc request body trước trả 400, giữ assertion, timeout và code ứng dụng. Log recovery-verified-python.log.
- Ruff AI và recovery đạt. OpenAPI, 14 schema AI, 52 fixture contract đạt. git diff --check đạt. Không có thay đổi Backend hay component production dùng chung nên không chạy lại Maven. Probe dùng classes M4.2D.
- Hash ledger, manifest và dataset gốc sau test trùng trước test. Bốn ledger và marker M4.2C giữ nguyên. Không có outbound OpenAI, không dùng key thật. Live recovery và Device UAT NOT RUN.
