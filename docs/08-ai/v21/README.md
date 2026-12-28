# V21 · Kiểm tra và sửa Workout Worker

Đánh giá ngày 23–24/12/2026 trên sandbox cục bộ, dùng model OpenAI thật và API Spring. [100 đầu vào](inputs.json) chạy trên mỗi phiên bản, 4 luồng song song, các tuần khác nhau, 2 mục tiêu, 2 nhóm thiết bị, 2–7 buổi, 30/40/45 phút, không khai báo hạn chế hay dị ứng. Nhiều ca cùng cấu hình và khác ngày. Bộ V20 cũ chỉ đo hội thoại đến bước thu thập thông tin, nên ở đây dùng V20 chạy lại. Không thao tác Expo Go.

| Tiêu chí | V20 | V21 lượt 100 ca |
|---|---:|---:|
| Đã lưu, áp dụng, đối chiếu đủ giáo án và 21 bữa theo quy tắc lịch | 23 | 85 |
| Trong đó giữ nguyên cả giờ gợi ý từ nháp theo kiểm tra API ban đầu | 13 | 31 |
| Có điều chỉnh giờ bữa gợi ý theo lịch | 10 | 54 |
| Áp dụng và đạt thêm các ngưỡng V21 trong kiểm tra độc lập | 11 | 85 |
| Áp dụng được trong nhóm 7 × 45 (20 ca) | 0 | 14 |
| Trung vị thời gian mỗi ca, gồm cả ca lỗi | 19.12 s | 25.80 s |

**Cách đọc điểm.** Luồng gồm chat yêu cầu, chat mục tiêu, gửi lựa chọn tần suất, thời lượng, thiết bị và hạn chế, trả lời dị ứng, kiểm tra nháp kết hợp, lưu mẫu, áp dụng với `useSuggestedTimes=true`, đọc lại. Không tính bước ASK_WORKOUT, NEEDS_INPUT, thất bại tạo, lưu hoặc áp dụng. Điểm nghiêm ngặt giữ nguyên cờ `ok` trong JSONL. Điểm đối chiếu bổ sung dùng bản ghi lịch sử từng lần áp dụng vì các ca sau thay đổi lịch đang chọn. Đối chiếu ID bản nháp, phiên bản mẫu nguồn, ngày, biến thể bài tập, giờ, số hiệp, số lần hoặc giây, nghỉ, món, thành phần và thời gian sau xử lý trùng giờ theo MealTimeSuggestions. Có 225 bữa thay đổi giờ so với gợi ý ban đầu trên V21. Thời gian bao gồm chờ ghi lịch tuần tự. Nhiều ca V20 dừng sớm.

- [V20 gốc](baseline20.jsonl) và [đối chiếu](baseline20-checks.json). Các trạng thái {'WF_PROVIDER_INVALID_OUTPUT': 76, 'readback': 10, 'verified': 13, 'WF_SOURCE_VERSION_DRIFT': 1}.
- [V21 gốc](final21.jsonl) và [đối chiếu](final21-checks.json). Các trạng thái {'WF_PROVIDER_INVALID_OUTPUT': 15, 'verified': 31, 'readback': 54}. Các ID chưa đạt [0, 3, 4, 24, 26, 29, 40, 49, 63, 64, 68, 80, 83, 89, 98].
- [Trace V21](final21-trace.txt) có 141 lần sửa ngày bằng code đạt kiểm tra, 26 lần checker chạy lần hai, 13 lần đạt sau vòng hai. Đây là số lần kiểm tra, không phải số lịch áp dụng.

## Các vòng sửa sau khi khởi chạy benchmark

Lượt 100 ca dùng cùng JAR Spring cũ cho hai phiên bản. V21 đã có checker và sửa ngày nhưng chưa có các thay đổi sau. Không dùng ca chạy lại thay kết quả thất bại.

1. Ưu tiên bài phục hồi trong 18 ứng viên, gắn liều với chỉ số khi sửa, xử lý ngày trống, báo lỗi theo nhóm qua Java. [8 ca](retest21.jsonl) đạt 6/8 theo [bản ghi](retest21-checks.json). [Trace](retest21-trace.txt) d562e1b0aa8247d499ddb527fbde4990 của ca 0 tăng cơ 7 × 45 có 5 buổi chính và 2 phục hồi. Ngày 02/03/2027 đủ 2170 giây nhưng thiếu 1 bài kháng lực. Sau sửa, checker đạt và bản lưu có 3 bài kháng lực ngày đó. Cả tuần đạt 2160–2186 giây/buổi.
2. Xử lý chỉ số lặp trong phản hồi sửa bằng cách kiểm tra lại và chỉ thay bằng liều phù hợp đã có. [Lượt kiểm tra tiếp](repair21.jsonl) đạt 13/15 theo [bản ghi](repair21-checks.json), [trace](repair21-trace.txt). ID chưa đạt [0, 80]. Ca 0 trùng lịch đã áp dụng trước đó, dừng để hỏi thêm. Ca 80 vẫn bị chặn do lựa chọn bài không hợp lệ ngày phục hồi 03/11/2028. Nhãn riêng cho INVALID_SELECTION được bổ sung sau lượt này, chỉ kiểm tra Java. Chưa đo lại 100 ca với toàn bộ sửa đổi cuối.

## Phạm vi và tái lập

- Bật preview bằng `tools/langgraph_preview.py both --v21 --benchmark` với JAR đã build. Bản đối chứng dùng `--v20 --benchmark`. Mỗi lần đánh giá mới cần dữ liệu tổng hợp sạch. Runner `tools/langgraph_v21_bench.py --live 21 final21` có phí model và ghi vào lịch tài khoản thử nghiệm. Bỏ qua ID đã ghi trong tệp. Công cụ `tools/langgraph_v21_report.py` đọc cơ sở dữ liệu và các log tương ứng. Các tệp pilot, unlabelled và first21 chỉ dùng thử.
- V21 áp dụng cho luồng compact 3–31 ngày đủ ứng viên, không ràng buộc ảnh, bật V4/V5/V14 và V21. Giữ LangGraph, tối đa 2 lần gọi Workout Worker theo hạn mức. Mốc 80–100% tính theo 3 giây/lần, thời gian giữ, nghỉ giữa hiệp và 60 giây chuyển bài. Mỗi buổi thứ ba liên tiếp trong tuần mẫu là phục hồi, ít nhất nửa số bài thuộc nhóm nhẹ, tối đa 3 hiệp/bài và 18 hiệp/buổi. Buổi chính tối đa 20 hiệp, tăng cơ từ 45 phút cần ít nhất 2 bài kháng lực. Đây là quy tắc kỹ thuật, không đo cường độ thực tế hoặc hiệu quả y khoa.
- [Test Python](pytest.txt) và [Java](java-tests.txt). Chưa kiểm tra thiết bị Android, dữ liệu người thật, độ chính xác dinh dưỡng hoặc mức tải thực tế. Các lần chạy dùng cùng tài khoản thử nghiệm trong mỗi DB. Không triển khai lên máy chủ chính.
