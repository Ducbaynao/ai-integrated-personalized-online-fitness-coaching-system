# M4.2I-C Recovery 2 • 13/12/2026

CV-13 IN_REVIEW. Chỉ QA offline. Xem [kiểm toán](provider-internal-contract-audit.md), [ma trận](ib01-reproduction-matrix.md), [hồi quy](regression-results.md), [đề nghị duyệt](live-reapproval-request.md).

Trong services/ai-service/app/qa/r2, session.py giữ checkpoint usage trước decoder. diagnostics.py tách envelope và schema. normalize.py đối chiếu giá trị với evidence. contract.py phân loại độc lập, kiểm mâu thuẫn rồi tạo Fact2 và Result2 cho preview. runner.py dùng đúng bodies cũ. fake.py và server.py phục vụ QA loopback. tests/test_r2.py kiểm tra bằng fixture độc lập. qa_r2_candidate.py kiểm byte digest hai lượt HTTP và replay.

Trong services/backend/qa, build_r2.py dùng stage_r2.py kiểm tra điểm chèn duy nhất trong bản sao tạm của ContextInterpreter và QaPreview. Chỉ JAR standalone có bridge R2. runtime_r2.py kiểm tra qua HTTP và PostgreSQL dùng một lần. Không thay source production, Mobile, 8080 hay schema dev.

Đã so SHA256 trực tiếp trên byte, không mở SQLite lịch sử.

- IB01 a2e9e368fb782c6cdf8b809bae9406b6362fb13814e1f231d1881321c06557fd
- Recovery 424d4872d4970dfde6f7aa448307a2668b6f877f349ec8e5e674c6b44376d3ce

Field gây lỗi live cũ vẫn UNKNOWN. Không tái tạo output Luna. Không thay nhãn hay mở rộng benchmark.
