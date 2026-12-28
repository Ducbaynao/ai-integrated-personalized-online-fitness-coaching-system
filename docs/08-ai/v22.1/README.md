# V22.1 · Thời lượng buổi tập

Ngày 24/12/2026. Đánh giá qua API Spring, OpenAI thật, 4 luồng trên tài khoản tổng hợp trong sandbox. Đầu vào gồm chat yêu cầu và mục tiêu, lựa chọn trong giao diện gửi qua API, khai báo dị ứng, tạo bản nháp tập và ăn, lưu mẫu, áp dụng và đọc lại lịch. Không tính ca chỉ tới ASK_WORKOUT. Mỗi ca thành công phải có COMPLETE, đủ ngày, thông số tập, thời gian, 21 bữa cùng thành phần và giờ theo quy tắc của lịch.

## 100 ca đối chứng

| Chỉ số | V22 lịch sử | V22.1 lượt chính |
|---|---:|---:|
| Áp dụng và xác minh | 97 | 100 |
| Trong đó giữ nguyên cả giờ ăn gợi ý | 41 | 40 |
| Nhóm 7 × 45 trên 20 ca | 19 | 20 |
| Trung vị mỗi ca | 25.67 giây | 30.16 giây |

ID chuyển từ lỗi sang đạt [18, 29, 43]. Chiều ngược lại []. Các dòng readback trong JSONL gốc bị assertion do so với giờ gợi ý ban đầu. Công cụ kiểm tra lịch sử đối chiếu lại giờ sau khi giải quyết trùng với giờ tập. Không thay điểm bằng kết quả chạy lại.

[100 đầu vào đầu tiên](inputs.json) giống hệt V22, chỉ có 30/40/45 phút nên chủ yếu đo hồi quy. Không thể gán chênh lệch cho bộ tối ưu mới. Lượt chính dùng JAR v21-benchmark và AI trước khi sửa số bài của schema. V22 là kết quả lưu lần trước, không phải A/B đồng thời.

[Dữ liệu gốc](main221.jsonl) · [Đối chiếu](main221-paired.json) · [Checkpoint](main221-memory.json) · [Trace](main221-trace.txt)

## Kiểm tra riêng 4 buổi tăng cơ trong 7 ngày

DB dùng tạ đơn và ghế, BW chỉ dùng trọng lượng cơ thể. Ngày thử tổng hợp khác phiên điện thoại. Thời lượng dưới đây tính lại theo giây từ các bài đã lưu, gồm 13 phút hoạt động bổ sung nếu có cả hai hướng dẫn khớp từ draft qua template đến lịch.

| ID cuối | Mục tiêu phút | Thiết bị | Thời lượng từng buổi (phút:giây) |
|---|---:|---|---|
| 110 | 60 | DB | 49:48, 50:30, 50:00, 50:09 |
| 111 | 60 | BW | 50:06, 49:42, 50:18, 49:51 |
| 112 | 50 | DB | 48:12, 47:24, 48:09, 48:06 |
| 113 | 55 | DB | 45:00, 45:00, 49:48, 48:06 |
| 114 | 60 | BW | 49:57, 49:51, 50:06, 50:03 |
| 115 | 65 | DB | 55:30, 59:15, 57:45, 57:00 |
| 116 | 75 | DB | 61:00, 63:00, 61:00, 61:00 |
| 117 | 90 | DB | WF_PROVIDER_INVALID_OUTPUT |
| 118 | 15 | DB | 12:45, 12:45, 12:45, 12:45 |
| 119 | 20 | DB | 16:30, 16:30, 16:30, 16:30 |

- [Lượt chính bổ sung](main221-extra.json) dùng ID 100–109, tách khỏi 100 ca đối chứng.
- [Chạy lại lần 1](retest221-extra.json) dùng DB khác và backend đã kiểm tra thời lượng. Mốc 90 bị chặn trước khi gọi model tập. Đã sửa giờ bài đầu để bao gồm phần khởi động và bổ sung liều cho buổi ngắn.
- [Chạy lại sau sửa schema](final221-extra.json) dùng ID 110–119 cùng cấu hình và đổi năm để tránh đụng lịch. [Dữ liệu](final221.jsonl) · [Checkpoint](final221-memory.json) · [Trace](final221-trace.txt). Không gộp ba lượt.

## Cách tính và giới hạn

- Với luồng compact đủ điều kiện an toàn và ít nhất 6 ứng viên, từ 50 phút, model chọn 6 bài chính kèm liều trần. Code thử các số hiệp từ 2 đến trần đã chọn, tối đa 20 hiệp hoặc 18 khi phục hồi. Không kéo dài nghỉ hoặc tăng reps. Nếu chưa đạt, giữ cơ chế sửa có giới hạn và kiểm lại của V22. Mốc 15–24 phút có mẫu 5 bài riêng. Chưa phải bộ giải cho mọi mục tiêu và mọi mốc.
- Khởi động 8 phút và thả lỏng 5 phút có hướng dẫn trong ghi chú bài đầu/cuối. Chuyển bài 60 giây đã bao gồm chuẩn bị. Không cộng thêm chuẩn bị riêng hay dự phòng. Không có đồng hồ riêng cho từng pha. Tốc độ 3 giây/reps là ước lượng. Không xác minh cường độ, hiệu quả chuyên môn hay thời gian người thật tập.
- Với 6 bài, 20 hiệp, tối đa 60 giây mỗi hiệp và nghỉ 120 giây, trần là 3960 giây kể cả hai pha, dưới 4320 giây tối thiểu cho 90 phút. Không tự bù thời gian. Không kết luận mọi chương trình 90 phút đều bất khả thi.
- Dữ liệu pha dùng ghi chú hiện có. Nếu thay đổi nội dung ghi chú, phải đồng bộ kiểm tra Java và mobile. Chưa kiểm thử toàn bộ luồng chỉnh sửa/đổi lịch, Android thật hoặc chạy lại cả 100 ca trên bản cuối. Thông báo giới hạn dung lượng và kiểm tra trần hiệp Java bổ sung cuối chỉ được kiểm tra cục bộ.
- [Python](pytest.txt) · [Java](java.txt) · [Mobile](mobile.txt). Bật preview bằng tools/langgraph_preview.py both --v221 --benchmark với backend đã build. Dùng tools/langgraph_v221.py --live trên sandbox sạch, thêm --retest cho server phụ và chỉ định riêng ID 100–109 hoặc 110–119. Có phí model. Sau đó chạy tools/langgraph_v221_report.py. Không tác động lịch cá nhân đang chạy trên điện thoại.
Kết quả nhóm mở rộng lần lượt đạt 8/10, 9/10 và 9/10. Lượt chính lỗi ở 75 và 90 phút. Lượt cuối chỉ còn 90 phút bị chặn. Phạm vi kiểm thử gồm 760 test Python, 15 test Java và 49 test Jest.
