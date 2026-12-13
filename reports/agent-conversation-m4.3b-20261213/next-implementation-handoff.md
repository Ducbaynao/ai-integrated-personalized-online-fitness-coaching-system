# Bàn giao M4.3B

Ưu tiên [kiểm thử điện thoại](device-uat-checklist.md) với cửa sổ M4.3B đang hoạt động. Giữ launcher mở. Chi tiết [runtime](candidate-and-runtime.md), [test A–R](conversation-test-matrix.md), [giới hạn provider](provider-readiness.md).

CV-13 IN_REVIEW. Chưa nghiệm thu đầy đủ offline. Cần xử lý tiếp các điểm sau.

1. Chỉ một draft mỗi chat. Chọn mục tiêu bằng menu trước khi chỉnh. Cần resolver nhiều draft, CAS cho hai client sửa đồng thời và đồng bộ khi giáo án khác làm thay đổi dấu nguồn.
2. Bộ luật hội thoại chỉ hỗ trợ một phần câu tự nhiên. Chưa đảm bảo công tác theo tuần, thay bài bất kỳ, điều chỉnh chi tiết mọi món, mọi khung giờ và mọi hạn chế sức khỏe. Dùng dữ liệu giả. Chưa dùng cho quyết định tập ăn thật.
3. Bản nháp ở checkpoint QA, chưa qua toàn bộ workflow draft production. Tách lớp xử lý hội thoại khỏi controller QA trước khi cân nhắc tái sử dụng. Chưa có job sinh dài, polling, phục hồi từng ngày hoặc preflight live cho generator.
4. Kiểm thêm bảo toàn chỉnh sửa thủ công khi tính lại tần suất, cảnh báo dữ liệu thiếu, quay lại vị trí cuộn, hai màn lịch sau reload và kết nối Wi-Fi khi app ở nền.
5. Giữ mặc định offline, không sử dụng phê duyệt live cũ. Chưa mở holdout, chưa đổi routing production.