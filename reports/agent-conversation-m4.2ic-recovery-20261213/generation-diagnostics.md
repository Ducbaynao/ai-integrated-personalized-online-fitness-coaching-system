# Chẩn đoán Recovery

recovery_diagnostics.Trace tách transport, billing và semantic. session.count.json và session.generation.json ở cùng thư mục ledger mới. Ghi tệp tạm, flush, fsync rồi replace. Có stage, case, session, request, digest, trạng thái dispatch, HTTP, ms, số byte nhận, status provider, loại lỗi, code, parameter, model, tier, count, token báo cáo, delta, usage, upperNano, decoder, schema, semantic, quyết định và lý do.

Chỉ lưu literal đã cho phép, số nguyên giới hạn và mã lỗi cố định. Chuỗi lạ thành OTHER. Không lưu key, header, exception text, raw output, raw error, lý do riêng tư của model hoặc body request. SQLite chỉ nhận kết quả đã validate. Canary trong body, error, reasoning, header giả không được xuất hiện trong file.

Trace là ảnh trạng thái gần nhất, không phải nhật ký từng byte. Exception được ghi trước seal. Nếu ghi lỗi, dùng .fallback riêng và vẫn trả mã ban đầu. Hai biên bắt lỗi rộng có giải thích cục bộ nhằm tránh in dữ liệu provider. Không sửa rule chung. Trường hợp toàn bộ đĩa không ghi được hoặc crash giữa hai lần ghi chỉ có thể dựa vào checkpoint cuối. INTERRUPTED không khẳng định nguyên nhân hệ điều hành. Nếu seal gặp lỗi khi xử lý lỗi ban đầu, giữ marker và kiểm .seal_failed. Không tự resume.

[Ma trận lỗi](fault-injection-matrix.md) · [HTTP giả](offline-http.json).
