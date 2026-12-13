# Semantic Shadow QA • cv13-v2

SHA256 prompt UTF-8 trước ac4e098120178a5cf4efa74754d9f8c2b6ce00cd476a43c29ea154623bed03fd. Sau f74a306fb6388e8743ca14515e942a6378948b3b2151aefaca06a8b3a20ca99b. Các lượt live lịch sử dùng v1. V2 chỉ chạy mock. Không đưa đáp án vào prompt, không sửa expected hay dùng blind để tinh chỉnh.

- A. slots chứa thông tin lượt này có evidence nguyên văn. confidence từ 0 đến 1 chỉ là tự đánh giá. negated đánh dấu phủ định, correction đánh dấu đính chính. Không coi giá trị bị rút lại là giá trị hiện hành. Thiếu thiết bị không phải sở hữu thiết bị.
- B. missingInformation chỉ gồm dữ kiện bắt buộc để hiểu yêu cầu hiện tại, ví dụ đích chưa rõ. requiresClarification phải true nếu có mục thiếu, intent hoặc domain UNKNOWN, hay slot cần hỏi. Có thể hỏi lại mà không có trường thiếu.
- C. Không tự thêm mục tiêu, ngày, địa điểm hay dữ liệu tùy chọn vắng mặt. Backend xác định điều kiện thực thi từ draft và quyền thật. Runner không truy vấn context ngoài.
- intent mô tả hành động hiện tại. domain phản ánh phần đang yêu cầu, scope xác định phạm vi chi tiết. WORKOUT cho tập và dụng cụ, MEALS cho bữa và món, BOTH cho yêu cầu kết hợp hoặc tạo giáo án chung không giới hạn, KNOWLEDGE cho giải thích, UNKNOWN nếu chưa rõ. Giảm cân không mặc định cần thực đơn. Chỉnh một phần có domain riêng dù giáo án lưu kết hợp.
- Không suy giờ từ buổi, không dời lịch chỉ vì thông báo rảnh, không tạo ID. Khối lượng kg tương đương chỉ được chuẩn hóa khi bằng chứng khớp, ghi normalization riêng. Evaluator không đổi đầu ra để chấm đạt.

## Phân xử đề xuất, chưa tích hợp

|Tình huống|Xử lý|
|---|---|
|UPDATE không draft|Kiểm câu hỏi chờ và đích, không tự tạo mới|
|Parser thiếu slot rõ|Đối chiếu từng trích dẫn trước khi bổ sung|
|Khác domain|Ưu tiên phần được yêu cầu rõ, không tự mở rộng|
|Khác scope|Xác định ngày, buổi, món hoặc hỏi lại|
|Câu hỏi bị hiểu như ghi|Giữ READ, không gọi writer|
|Model tự suy hành động|Đòi bằng chứng yêu cầu và xác nhận|
|Parser giữ phủ định tốt hơn|Không lấy slot khẳng định ngược bằng chứng, xét đính chính cuối|
|Model nhận tham chiếu tốt hơn|Backend giải đích trong context, kiểm quyền và revision, hỏi khi không duy nhất|

Chỉ fallback khi UNKNOWN bỏ sót các UPDATE sai và thiếu slot. Confidence không thay thế bằng chứng. Cơ chế kết hợp cũ vẫn chỉ là mô phỏng QA.
