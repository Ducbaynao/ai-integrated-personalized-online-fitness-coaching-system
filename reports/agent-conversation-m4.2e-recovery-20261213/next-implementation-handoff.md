# M4.2E · CV-13 IN_REVIEW

Không có quyền live mới. Giữ nguyên phiên cũ. Đã kiểm tra manifest 5b8e31cb4686d7ec7bb90afe85c244efa46e61cf8ea3cc9d42a8d2df7d0c9a50 và ledger d805d5f85e6294ca4862e5a988ac26e8916b449a52a2946c4e5e1b0443bb15d2.

Policy recovery-v1 SHA256 49e208be7620d9133c128ed4f2582824152f4704a33fb8fac7d06fa14d7d84d4. Adaptive v1 SHA256 a0372edca2a035838eed46abb06c07513432e6ea243a0713342ee061ffda0cc5. Diagnostics SHA256 5141e8914d68ae8d4c0ecdfe76aac2dd0bd6883620516dfdda6ccb0bb782b9cf.

Chạy Python AI venv -I recovery.py --check. Chỉ sau duyệt dùng --approved kèm policy digest, phương án và mode. Hộp thoại nhập ẩn. Ledger mới services/ai-service/target/cv13-m42e-recovery-v1/session.db chỉ tạo sau xác nhận. --stop đánh dấu dừng. Sau khóa dùng evaluate.py tạo sealed-report.json đúng một lần. Đối chiếu diagnostics theo case_id, không dùng vị trí danh sách sau case bị loại. Tổng hợp riêng các ca SCHEMA_FAIL, CONTRACT_FAIL, SEMANTIC_FAIL, CONTEXT_INSUFFICIENT và PASS. Không ghi đè file gốc. Không retry hay tiếp tục trên ledger cũ.
