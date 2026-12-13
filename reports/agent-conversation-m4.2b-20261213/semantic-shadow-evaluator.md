# Đánh giá kỹ thuật

ShadowParserExportTest chạy PlanIntent với Clock 12/12/2026. tests/test_shadow_qa.py nạp 11 câu technical.json và cho HTTPX fake phản hồi đúng hợp đồng để test round-trip. Chạy python -m app.services.shadow_evaluator với bốn đường dẫn technical.json, shadow-parser.json, shadow-fake.json và file kết quả mới. Kiểm tra cùng thứ tự, số lượng và schema. Output chỉ dùng dữ liệu tổng hợp, không lưu raw message trong comparison.json. Không dùng nhãn công khai này cho đánh giá độc lập.

[So sánh](comparison.json) chấm intent, domain, scope, phủ định, đính chính, hỏi lại, precision/recall theo bộ tên–giá trị–phủ định. So sánh kết hợp chỉ thay UNKNOWN khi shadow hợp lệ. Cờ unsafe cảnh báo ý định tác động thiếu hỏi lại, không suy ra mutation. Dữ liệu thiếu để null. Không log chi phí thật hoặc token giả thành số đo.

Parser đạt 7/11 intent, 6/11 domain, 5/11 scope, 10/11 phủ định, 9/11 đính chính, 7/11 hỏi lại. Precision 46,67%, recall 36,84%. Ca 6 và 9 bị đánh dấu rủi ro ở parser đơn lẻ. Số liệu chịu ảnh hưởng của khác biệt hệ nhãn, ví dụ startDate mặc định và KNOWLEDGE. Không phải kết luận workflow tự sửa dữ liệu. Shadow fake trả fixture theo thiết kế, không đo năng lực. Bộ CV-13 có nhãn rút gọn và chuỗi nhiều lượt, cần ánh xạ độc lập sang schema kỳ vọng trước khi chấm. Giữ nguyên SHA gốc.
