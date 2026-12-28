# V22 · Bộ nhớ làm việc của Agent

Ngày 24/12/2026. [100 đầu vào](inputs.json) trùng với [V21](../v21/README.md). Dùng OpenAI thật qua API Spring trong sandbox riêng, 4 luồng, 100 hội thoại độc lập của một tài khoản thử nghiệm. Bộ ca lặp cấu hình với ngày khác nhau. Hai mục tiêu, 2 nhóm thiết bị, 2–7 buổi/tuần và 30/40/45 phút. Không khai báo hạn chế hay dị ứng.

| Chỉ số | V21 đã lưu | V22 lần đầu |
|---|---:|---:|
| Áp dụng và xác minh lịch 7 ngày, 21 bữa | 85 | 97 |
| Trong đó khớp giờ gợi ý ban đầu | 31 | 41 |
| Khớp sau điều chỉnh giờ theo quy tắc lịch | 54 | 56 |
| Đạt cả kiểm tra độc lập thời lượng, tải phục hồi và kháng lực | 85 | 97 |
| Nhóm 7 buổi × 45 phút trên 20 ca | 14 | 19 |
| Checker đạt sau lần chấm thứ hai | 13/26 | 39/42 |
| Trung vị toàn bộ (giây) | 25.80 | 25.67 |
| Trung vị ca hoàn tất (giây) | 26.19 | 25.97 |

Các ID chuyển từ lỗi sang đạt gồm [0, 3, 4, 24, 26, 40, 49, 63, 64, 68, 80, 83, 89, 98]. Chiều ngược lại gồm [18, 43]. ID chưa hoàn tất ở V22 gồm [18, 29, 43]. Không thay kết quả bằng lần thử tốt hơn.

Đọc [dữ liệu gốc](final22.jsonl), [đối chiếu lịch](final22-checks.json), [trace](final22-trace.txt) và [chuỗi hành động theo từng ca](final22-memory.json). Runner gửi yêu cầu và mục tiêu qua chat, gửi lựa chọn qua API, trả lời dị ứng, kiểm tra nháp, lưu và áp dụng với useSuggestedTimes. Cờ ok đòi hỏi khớp giờ gợi ý ban đầu. Các dòng readback được đối chiếu độc lập với bản ghi lịch sử, gồm biến thể bài, giờ, thông số tập, tên món, thành phần và giờ ăn thực tế. V22 có 255 bữa đổi giờ theo quy tắc. Chỉ tính thành công khi có lịch đúng và tiến trình COMPLETE. Không tính ASK_WORKOUT hay RETRY.

## Bản sửa và kiểm tra lại

- Lượt chính đã ghi vào checkpoint các bước của cùng phiên bản, trạng thái công việc, việc còn thiếu và quyết định tiếp. Lần sửa Workout nhận dữ liệu bài của ngày lỗi, lỗi còn lại, chiến lược và ngày đã khóa. Các ca 18, 29, 43 còn INVALID_SELECTION ở lần hai. Không có output thô để phân biệt chắc chắn trùng chỉ số hay trùng tên bài.
- Sau đó giữ lại liều hợp lệ từ lần đầu cho sửa trực tiếp trong cùng request nếu đủ điều kiện an toàn, kiểm lại toàn bộ ngày. Sửa tham chiếu tuần lặp, bổ sung tóm tắt theo vai trò cho Planner và lần sửa Meal. Chạy lại ID 0, 18, 19, 29.
- Vì phần lớn revision chỉ có 1–2 bước, bản cuối lưu thêm tối đa 6 hành động qua revision cùng phạm vi và cùng chu kỳ. Dữ kiện, quyền chạy và việc đã hoàn tất vẫn lấy từ snapshot hiện tại. Áp dụng từ nhóm chạy lại ID 43, 49, 63, 80 và các ca sau đó.
- [Chạy lại](retest22.jsonl) đạt 8/8 theo [đối chiếu](retest22-checks.json), ID chưa đạt []. [Kiểm tra checkpoint](retest22-memory.json) và [trace sửa](retest22-trace.txt). [Test hồi quy](pytest.txt).

## Giới hạn và tái lập

V21 dùng số liệu lịch sử. V22 dùng JAR v21-benchmark và đã bao gồm các sửa đổi Workout sau lượt 100 ca V21. Mức chênh không thể quy riêng cho memory. Chưa chạy lại toàn bộ 100 ca trên bản cuối. Không kiểm thử UI Android, chưa đo chi phí token từng bước hoặc độ chính xác dinh dưỡng. Bộ nhớ ngắn hạn không học qua người dùng. Giới hạn 6 bước áp dụng trên mỗi snapshot, không xóa lịch sử checkpoint cũ.

Dùng tools/langgraph_preview.py với both --v22 --benchmark và JAR phù hợp trên sandbox sạch. Runner tools/langgraph_v21_bench.py --live 22 final22 tốn phí model và ghi lịch thử nghiệm. Dùng --retest với nhãn retest22 để chạy nhóm phụ ở DB riêng. Chạy tools/langgraph_v21_report.py --v22 và tools/langgraph_v22_memory.py để đối chiếu DB và log. Bật AI_AGENT_V22_ENABLED cùng các cờ V21 cho AI service.
