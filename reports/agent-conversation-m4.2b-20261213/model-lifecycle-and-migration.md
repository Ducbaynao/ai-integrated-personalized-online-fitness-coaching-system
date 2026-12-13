# Vòng đời và chuyển đổi

[OpenAI deprecations](https://developers.openai.com/api/docs/deprecations) xác nhận hai snapshot cũ được thông báo ngày 14/10/2026, dừng ngày 14/01/2027, đề xuất gpt-6-luna. Kiểm lại trước khi chạy. Không chọn nano 5.4 làm phương án dài hạn.

|Tác vụ|Ứng viên đầu|Dự phòng thủ công|Điều kiện kiểm|
|---|---|---|---|
|READ và phân loại|Luna|5.4 mini|READ/UNKNOWN, evidence, deadline 2,5 giây|
|Slot tiếng Việt|Luna|5.4 mini|Đính chính, phủ định, giữ thời gian mơ hồ|
|Sinh tập|Luna|5.4 mini|7/14/28 ngày, source guard, schema và deadline|
|Thực đơn|Luna|5.4 mini|Dị ứng, khẩu phần, provenance, thiếu ngày|
|Kiến thức|Luna|5.4 mini|Nguồn, citation và từ chối|
|Vision|Luna|5.4 mini|Ảnh mờ, biến thể, quyền media, giá ảnh|
|InBody|Luna|5.4 mini|Đúng đơn vị, độ tin cậy và trường thiếu|

Thử theo thứ tự chi phí và vòng đời. Dùng profile QA riêng trong app/core/model_profiles.py. Sau duyệt kiểm snapshot được provider trả, schema từng adapter trong inventory, temperature=0 ở hai adapter ảnh, reasoning, thời hạn và giới hạn token. Đồng bộ cấu hình vision của Spring. Không bật fallback tự động. Chuyển canary từng tác vụ sau benchmark. Trước ngày đóng có thể trả về snapshot cũ còn hỗ trợ. Sau ngày đóng tắt đường gọi nếu chưa có ứng viên được duyệt.
