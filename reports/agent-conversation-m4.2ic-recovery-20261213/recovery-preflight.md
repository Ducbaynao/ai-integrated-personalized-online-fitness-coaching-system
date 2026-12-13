# Preflight offline · PASS

Đã xác minh lại chuỗi hash từ manifest I-C, gồm cả JAR và manifest I-B. Không thay prompt, schema, label hoặc context. Preflight xác minh digest toàn bộ cấu hình cũ ở local, chỉ lấy IB01 để dispatch. Chỉ có hai digest trong [manifest mới](recovery-manifest.json). Không có vòng lặp tiếp ca.

Tại services/ai-service với môi trường simulated và venv chạy

```powershell
.\.venv\Scripts\python.exe -m app.qa.recovery_runner preflight 1926140b0bbf4fca03bfc077ec9d87abebb154d8a03ac50db307102b72f26d28
.\.venv\Scripts\python.exe qa_recovery_candidate.py
```

[HTTP loopback](offline-http.json) dùng HTTPServer độc lập, không kèm Authorization, trả 805 input và 100 output tổng hợp. Hai đường dẫn và digest theo thứ tự khớp. Nhận dữ kiện 35 ngày từ 5 tuần. Ledger tạm sealed và replay hai lần cùng nội dung, hash không đổi. Không dùng OpenAI hay khóa thật. Hộp thoại thật và nhà cung cấp thực tế NOT RUN.

Manifest SHA256 `1926140b0bbf4fca03bfc077ec9d87abebb154d8a03ac50db307102b72f26d28`

Runner SHA256 `514fb35e9b9d8d66061ab2dd59207be9884123745facdf0e214f37ba04588ee8`
