# Biên gửi

app/qa/runner_ic.py là CLI riêng. Không đăng ký route production hoặc chat. Chế độ preflight chỉ đọc. MockTransport và port nguyên loopback tách khỏi LiveGrant. Khi đã có phê duyệt mới, người vận hành nhập xác nhận đúng tên phiên và SHA256 trên terminal riêng. Phiên tối đa 1.200 giây từ xác nhận. Chỉ nhập khóa dự án QA mới qua getpass ẩn, không truyền qua dòng lệnh, biến môi trường hoặc ứng dụng. Quyền sở hữu project phải được người vận hành xác nhận ngoài hệ thống. Xác nhận tại terminal không phải chữ ký số.

HTTPTransport retries=0, trust_env=False, không redirect. Chỉ HTTPS api.openai.com/v1/responses/input_tokens rồi responses. Body từ snapshot đã khóa. Không nhận URL, model, tool hoặc nội dung tự nhập. Kiểm manifest mỗi case và trước gửi, đối chiếu digest với journal và tiêu thụ quyền một lần. Kiểm thử MockTransport với quyền giả trên thư mục tạm, 3 contract fail liên tiếp dừng sau 6 POST. Biên loopback kiểm byte và thứ tự 40 POST. Không mở ledger thật.
