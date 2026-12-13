# M4.2E CV-13 IN_REVIEW · B · 13/12/2026

Phiên 4.1 chưa duyệt. Live NOT RUN, 0 request provider, 0 USD, không có ledger mới. Không đánh giá thiết bị. [Manifest](manifest-v41.json) khóa 20 case, digest model input, prompt, schema, evaluator, quota, trigger, scoring và snapshot. [Routing offline](routing-offline.json).

- Manifest SHA256 9d9646c6bc78d6be73f572ac07014f03901913d035800611abeaf9bd672423f8
- Runner SHA256 b92805b8bb10620f4c02d8615e9c00e993014e78f68fea3ffc7d19e899740090
- Thứ tự QA02, QA10, QA01, QA04, QA18, QA17, QA21, QA20, QA26, QA28, QA31, QA32, QA40, QA39, QA38, QA45, QA47, QA52, QA53, QA55
- Nhóm V4 gồm ba ca đầu, 17 còn lại chưa gửi V4, Recovery B gồm năm ca đầu. QA28/31/32/45 thiếu context, chỉ quan sát. Đây không phải tập blind. Không đọc 40 ca còn lại để tinh chỉnh.

## Kết quả offline

Cùng runner41.py với MockTransport tại biên HTTP. 31 test đạt. Mỗi phiên 20 phản hồi hợp lệ kỹ thuật và 20 phản hồi có một trường sai đều hoàn thành 40 HTTP giả, dự phòng 56.780 micro-USD. Với mẫu lỗi, 16 PARTIAL và 4 CONTEXT_INSUFFICIENT, không nâng thành PASS. Ba mẫu không chấm được hoặc ba lỗi schema liên tiếp dừng sau 6 HTTP giả. Kiểm tra model, usage, quota, digest, 429, timeout, thu hồi, stop, reservation trước HTTP, không mở lại, chặn cặp 21. Không sử dụng expected để sinh câu trả lời giả. Tách weekday có bằng chứng khỏi suy luận về tăng ca.

- V4.1 offline 43 test đạt. Recovery, V4 và runner V4 giả 151 đạt. AI Service pytest 377 đạt, 1 skip, 2 cảnh báo. Ruff AI và runner đạt tại component. OpenAPI, 14 schema, 52 fixture hợp lệ và 22 contract test đạt. git diff --check đạt. Không build JAR.
- SHA256 ledger, manifest và runner V4 trước/sau trùng nhau. Marker stop còn nguyên.
* session.db 9e858faa8ff0a1ec5ac42bf9fc82f68419938a7b65ebf1ccbe82fdbc2d975b0f
* manifest-v4.json b6324dbeaf1186fed3d568f2659f8cc7909a6832a20d1c4d1d43176e3443761f
* live.py a7979c880ba3bc678de60b24d749b5a02a0b75cca1223ca3a095fe6a56c41e2e

## Chính sách

Chỉ chấp nhận phê duyệt mới B EVALUATION_ONLY cùng digest, key QA ẩn, không writer. Dữ liệu gửi chỉ có prompt, schema và query tổng hợp gồm version, message, pending và domain. Chạy tuần tự count rồi sinh, không retry. Chỉ mở services/ai-service/target/cv13-m42e-v41-b/session.db sau duyệt. Không khôi phục nếu đã claim. Global stop qua --stop. Kết thúc ghi marker và sealed.sha256. export41.replay kiểm tra digest trước khi đọc điểm. Không lưu văn bản tự do của model.

Đủ chấm nếu có ít nhất một trường con VALID/NORMALIZED hoặc intent/domain xác định hợp lệ. Ba phản hồi liên tiếp không đủ chấm, gồm lỗi schema có thể phân loại, sẽ dừng. Version sai, thừa trường, quá kích thước, JSON không an toàn, vượt quyền, lỗi nội bộ, transport, digest, usage, model, endpoint, quota, ledger, timeout hoặc thu hồi dừng ngay. Giữ lỗi trường dưới fieldCodes và diagnostic kể cả khi mức ca là PARTIAL. Không kết nối workflow.

[GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) Standard 0,10/0,50 USD mỗi triệu input/output. [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) kiểm tra tĩnh 38 thuộc tính, độ sâu 4, 133 enum, 1554 ký tự. Chưa kiểm chứng schema 4.1 và count thật. 16.384 input, 2.400 output, làm tròn 2.839 micro-USD/cặp theo quy ước count cũ. 20 cặp, 40 request mới, cộng dồn 58. 0,025551 + 0,056780 = 0,082331 USD. Trần đề xuất 0,09 USD. Tác vụ khác quota 0.
