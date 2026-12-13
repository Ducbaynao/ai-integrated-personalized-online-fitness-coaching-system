# Đề nghị M4.3D · Chưa được duyệt

Chỉ một lần thử độc lập sinh khối tập 7 ngày. Chưa mở phiên, chưa cấp key, chưa có kết quả thật. Không cấp quyền cho Mobile, các tác vụ khác hoặc cho lần thử thứ hai.

## Điều kiện

[Manifest workout-v1.json](workout-v1.json) khóa body, schema, prompt, model, URL, SHA256 code và JAR. SHA256 tệp là `b1d9d0aaf0a54f6fc8b037a809aaaf9a91a55486ae599dc969ab7713c87d9d9d`.

> Tạo lịch tập tăng cơ 7 ngày từ tuần sau, tập ở nhà 4 buổi mỗi tuần, mỗi buổi 45 phút, không có tạ.

Câu này dùng để tái hiện ở Spring. Dữ liệu gửi ra chỉ gồm ngày tương đối 0, 1, 2, 3 của tuần, 45 phút, kg 0, tăng cơ, khối trước rỗng và sáu tên bài tập E0–E5 trong manifest. Không gửi câu chat, token ứng dụng, mã DB, thiết bị, lịch sử hoặc hồ sơ.

Đối chiếu tài liệu OpenAI ngày 13/12/2026. [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) có cửa sổ 1.050.000 token, tối đa 128.000 token đầu ra. Phiên đề nghị đặt trần thấp hơn, 16.384 input và 2.400 output. POST [/v1/responses/input_tokens](https://developers.openai.com/api/docs/guides/token-counting) một lần và POST /v1/responses một lần với [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs), strict, store false, Standard. Tổng 2 outbound. Không semantic, bữa ăn, diễn đạt, tool, retry, holdout hoặc chạy tiếp. Provider chưa xác nhận chấp nhận schema bằng HTTP thật.

Theo [bảng giá](https://developers.openai.com/api/docs/pricing) tính USD trên triệu token, input chuẩn 0,10, output 0,50. Ví dụ lập dự toán 1.000 input và 1.200 output là 0,000700 USD. Đây chỉ là giả định. Trần dự phòng 0,003248 USD dùng 0,125 cho toàn bộ input theo mức ghi cache 30 phút, không khấu trừ. Nếu giá, tier, giới hạn hoặc phí đếm thay đổi, dừng và tính lại trước khi xin duyệt.

## Bằng chứng

Chạy từ gốc dự án bằng Python của AI Service

```powershell
services/ai-service/.venv/Scripts/python.exe -B -X utf8 services/backend/qa/blocks_preflight.py b1d9d0aaf0a54f6fc8b037a809aaaf9a91a55486ae599dc969ab7713c87d9d9d ia-run-b173d41a6f
```

Kiểm lớp thực trong JAR, SHA, request đã hoàn tất số 17 của plan-c.db, từ chối thiếu quyền, thiếu key và sai digest. Body generation 1.487 byte UTF-8, khác số token. Pilot.run dùng chung serializer và client cho preflight và D, chỉ đổi đích và xác thực transport. Audit hook khóa kết nối và DNS bên ngoài, fake bind loopback. ia-run-c2a2b4bc12/preflight.db có đúng 1 cặp count + generation, sealed=1, 512/80 token giả. Tổng outbound đến provider thật 0, chi phí thật 0 USD.

Ledger riêng dùng SQLite BEGIN IMMEDIATE, reserve trước dispatch, khóa payload/count, không hoàn dự phòng khi chưa rõ usage. Test hai worker, chạm quota, mở lại file, thay payload, thiếu usage, timeout, model lệch, thu hồi và khóa sau lỗi. Tích hợp C có 35 cặp giả trong plan-c.db gồm cả ca lỗi chủ động cuối, sealed=1. Không cộng số giả vào chi phí D.

## Sau phê duyệt riêng

Kiểm tra lại hash, giá và preflight. Chỉ operator cục bộ chạy app.qa.plan_pilot trong môi trường cô lập không nạp .env, không có biến key/provider kế thừa. Hộp thoại xác nhận yêu cầu APPROVE M43D kèm SHA256, sau đó ô ẩn • hỗ trợ Ctrl + V cho key của project QA mới. Không dùng key từng chia sẻ hoặc key production. Operator chịu trách nhiệm xác nhận project, không thể nhận biết project bằng tiền tố key. Không đưa key vào chat, CLI hoặc bundle.

Thư mục mới services/ai-service/target/m43d-workout-v1 phải chưa tồn tại. Cửa sổ phiên 300 giây, 11 giây cho cặp, hết hạn trước 00:00 UTC ngày 20/12/2026. Đặt STOP trong thư mục đó để chặn bước kế tiếp. Dừng ngay tại lỗi kỹ thuật, HTTP, model, usage, ngân sách, digest, thu hồi, schema hoặc ràng buộc bài tập. Giữ ledger, không chạy lại dù chưa rõ usage. Chỉ lưu output đã kiểm tra. Đối chiếu từng ngày, ứng viên, giới hạn thời gian và chi phí trước khi đề xuất mở rộng.
