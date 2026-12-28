# Đối chiếu V7, V14, V15 và V16

Ngày 23/12/2026. [Đánh giá V16 riêng](v16/README.md) · [Số liệu từng nhóm](v16/comparison.json) · [Đề và đáp án](v16/manifest.json)

## So sánh trên 100 yêu cầu tổng hợp

| Cấu hình | Chấm ban đầu | Chấm nghiêm ngặt | Đạt ngay trong 90 ca thường | Lượt gọi chính | Trung vị | P95 |
|---|---:|---:|---:|---:|---:|---:|
| [V7](v16/baseline7.json) | 98 | 92 | 82 | 101 | 3,328 s | 4,844 s |
| [V14 tái dựng](v16/baseline14.json) | 95 | 91 | 78 | 107 | 3,266 s | 5,297 s |
| [V15](v16/baseline15.json) | 94 | 88 | 70 | 112 | 3,375 s | 5,453 s |
| [V16 lần đầu](v16/v16-initial.json) | 97 | 97 | 84 | 96 | 3,016 s | 5,625 s |
| [V16 sau sửa](v16/v16-final.json) | 100 | 100 | 90 | 71 | 2,696 s | 4,344 s |

Điểm nghiêm ngặt dùng lại quyết định ban đầu của từng bản. Phép chấm này được thêm sau khi đọc kết quả và phát hiện một số ca đúng phạm vi nhưng có ràng buộc tự suy diễn. Không thay điểm thô. Độ trễ bao gồm trường hợp xử lý cục bộ. Lượt gọi chính loại trừ các lượt thăm dò độc lập. Chi phí điều phối ước tính theo bảng giá trong mã nguồn, chưa trừ bộ nhớ đệm, lần lượt là 0,02637, 0,03024, 0,03158, 0,02745 và 0,02070 USD. Đây không phải hóa đơn hay tổng chi phí chạy benchmark. V15 thiếu dữ liệu token cho một lượt.

| Nhóm chấm nghiêm ngặt | Số ca | V7 | V14 | V15 | V16 sau sửa |
|---|---:|---:|---:|---:|---:|
| Lịch tập | 15 | 14 | 15 | 14 | 15 |
| Thực đơn | 15 | 12 | 11 | 11 | 15 |
| Kết hợp | 15 | 15 | 13 | 15 | 15 |
| Bổ sung dữ liệu | 10 | 10 | 9 | 10 | 10 |
| Chỉnh sửa | 15 | 15 | 15 | 14 | 15 |
| Mâu thuẫn và phủ định | 10 | 10 | 10 | 10 | 10 |
| Giữ thông tin hạn chế và dị ứng | 10 | 6 | 8 | 4 | 10 |
| Phục hồi hoặc dừng an toàn | 10 | 10 | 10 | 10 | 10 |

V16 tăng 12 điểm so với V15 trên bộ này. 37 ca dùng code ra quyết định, so với 7 ở mỗi cấu hình đối chiếu. Điều này góp phần giảm số lần gọi và thời gian. Chưa thể tách riêng tác động của LangGraph với tác động của bộ phân tích và hướng dẫn model.

## Điều kiện so sánh

- Dùng cùng đầu vào và nhãn, gpt-4o-mini-2024-07-18, tối đa 2 lượt và 8 giây cho planner. Tối đa 4 ca điều phối đồng thời trong mỗi tiến trình. Các tiến trình có chạy chồng thời gian và tải provider có thể khác nhau. Một lượt đo mỗi cấu hình. [Ca V15 thử lại](v16/baseline15-timeout-retest.json) thành công sau timeout, không sửa số liệu lượt đầu.
- Repo không có snapshot Git độc lập cho từng phiên bản này. V7 bật nhánh V7 trên mã chung. V14 dùng đường compact V14, kiểm tra schema nghiêm trước chuẩn hóa và bỏ sửa enum V15 trong công cụ đo. V15 là trạng thái đầu phiên dùng runtime V14 có sửa lỗi V15. Cả ba chia sẻ một số hàm hiện tại. Đây là so sánh cấu hình tái hiện, không phải phát lại chính xác từng bản phát hành.
- 100 ca được chấm ở tầng quyết định. Đo worker riêng trên 3 ca 7 ngày cùng hồ sơ có xác nhận không hạn chế. [V7](v16/paired7.json) đạt 1/3, [V14](v16/paired14.json) 3/3, [V15](v16/paired15.json) 3/3 và [V16](v16/workers16-final.json) 3/3 ở workout-001, meals-016 và both-031. V14 và V15 dùng cùng mã worker hiện tại. Những tệp workers7, workers14 và workers15 là lượt thăm dò trước khi thêm xác nhận hạn chế, không gộp vào so sánh. Chỉ V16 được chạy mở rộng 45 ca trước và sau sửa.
- 287 test Python đã qua. Kiểm tra HTTP thật trên 8002 với workout-001, missing-047, edit-058 và safety-086 trả 200, quyết định khớp nhãn. V16 dùng X-Agent-Revision 16, giữ X-Plan-Version 14 để tương thích bộ kiểm tra của Spring. Chưa chạy lại Expo hoặc ghi lịch cá nhân trong đợt V16.

## Chạy lại

Từ thư mục gốc, tính lại điểm không gọi mạng bằng lệnh sau. Lệnh chỉ ghi lại manifest và các bản tổng hợp.

```powershell
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_v16_report.py
```

Các lệnh dưới dùng OpenAI có phí, yêu cầu môi trường development và đường dẫn kết quả mới. Thay 16 bằng 7, 14 hoặc 15 để chạy cấu hình đối chiếu. Tùy chọn --cleared chỉ dùng cho hồ sơ giả lập đã khai báo không có hạn chế vận động.

```powershell
$python = 'services/ai-service/.venv-v2/Scripts/python.exe'
& $python tools/langgraph_v16_eval.py --live 16 scratch/repeat16.json
& $python tools/langgraph_v16_workers.py --live --all --cleared scratch/repeat16.json scratch/repeat-workers16.json
```

Khi cần khởi động mới preview trên các cổng trống, dùng `tools/langgraph_preview.py both --v16` với Python của AI service. Không đổi cấu hình production.
