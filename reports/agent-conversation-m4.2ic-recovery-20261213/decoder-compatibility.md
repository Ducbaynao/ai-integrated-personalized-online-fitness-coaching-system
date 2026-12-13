# Đối chiếu giao thức OpenAI · 13/12/2026

|Điều kiện|Quyết định|
|---|---|
|[Model Luna](https://developers.openai.com/api/docs/models/gpt-6-luna)|Chỉ chấp nhận gpt-6-luna. Không có phê duyệt cho identifier snapshot khác. Đây là giới hạn phiên. Tên khác được lọc thành OTHER.|
|[Responses](https://developers.openai.com/api/reference/resources/responses/methods/create)|service_tier trả về có thể khác yêu cầu. Chỉ gửi default và yêu cầu xác nhận rõ default. Recovery chặt hơn I-C khi thiếu tier, không tự điền mặc định. Đây là kiểm soát chi phí, không kết luận mọi response thiếu tier đều sai giao thức.|
|[Token counting](https://developers.openai.com/api/docs/guides/token-counting)|Count dự tính và usage thực tế là hai phép quan sát. Chưa chứng minh mọi trường hợp luôn khớp. Giữ so khớp tuyệt đối vì hạn mức đã duyệt, ghi chênh lệch.|
|Usage|Kiểm kiểu, số dương, tổng và cap. Không cộng reasoning lần nữa vào output. Chưa xác nhận dữ liệu billing thật.|
|Output|Cho phép reasoning bên cạnh đúng một assistant message với một output_text. Không lưu reasoning. Nhiều message bị từ chối do cần một nguồn quyết định duy nhất. Refusal, incomplete, truncation và tool có mã riêng.|
|[Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)|Giữ strict, schema, prompt, context và serialization. Tách lỗi HTTP schema, JSON transport, DTO structured và semantic. Không sửa validator để hợp thức hóa kết quả.|

PROVIDER_ACCEPTANCE_NOT_VERIFIED. Chưa có mẫu generation thật của IB01 để xác nhận alias, tier hay cách tính token thực tế.
