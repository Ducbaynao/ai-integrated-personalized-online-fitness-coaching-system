# Adapter offline và M4.2I-B

app/evaluation/preview_adapter.py tách Wire khỏi Result nội bộ, dùng strict JSON, lọc input nhạy cảm, chỉ gửi message, domain, language, pending, drafts và scope. Không gửi ID, dữ liệu hồ sơ hay toàn bộ history. Kiểm checked độc lập, ví dụ phòng khách → HOME. Dùng lại unique, bảng giá model_profiles, diagnostic allowlist. Chỉ nhận httpx.MockTransport, không có API key và không dùng ledger live.

11 test kiểm kết quả hợp lệ, sai model, late, stop, giới hạn, HTTP 400, schema, usage, ngân sách, dữ liệu riêng và tool. Reservation và seal là một lần trong bộ nhớ có lock, không phải ledger bền vững hoặc global stop liên tiến trình. HTTP mock không chứng minh timeout mạng thật, schema vendor, parity giữa count và generation hoặc usage tính phí. Wire vẫn bọc Result. Cần kiểm tương thích structured output, tách mapping, kết nối atomic ledger liên worker, kiểm crash, redaction và global stop trước live.

M4.2I-B chỉ GO chuẩn bị offline. Đề xuất 20 câu tổng hợp mới, chốt nhãn và digest độc lập. Nếu được phê duyệt riêng, tối đa 20 count và 20 generation, không retry, 16.384 input và 2.400 output. Theo bảng giá giả định trong repo 0,10/0,50 USD mỗi triệu token, tối đa 0,0028384 USD mỗi generation, 0,056768 USD cho 20 generation. Cần xác minh lại giá, phí count và trần trước xin duyệt. Không sử dụng phê duyệt trước.
