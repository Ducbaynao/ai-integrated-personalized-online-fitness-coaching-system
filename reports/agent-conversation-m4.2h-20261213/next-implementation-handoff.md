# Việc tiếp theo · CV-13 IN_REVIEW

1. Kiểm đích theo session thật, tên, món, quyền trên từng subject. Bổ sung provenance theo trường, kiểm thay đổi dị ứng, thiết bị, mục tiêu và ngày qua API thật, kiểm xác nhận chọn giữa nhiều draft.
2. Bọc kiểm và ghi preview bằng hàng rào transaction cho mọi nguồn liên quan. Tách riêng revoke-only, kiểm race chọn draft qua API và restart khi có revision nghiệp vụ.
3. Tách host khỏi test fixture thành module QA cô lập. Kiểm fail closed, artifact và rollback trước Mobile.
4. Chuẩn bị M4.2I theo [điều kiện live](live-evaluation-readiness.md). Chưa dùng quota trước. Chưa mở rollout.
