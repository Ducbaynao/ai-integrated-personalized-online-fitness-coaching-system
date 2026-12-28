# V36.4 · Kiểm tra sau sửa và xuất bản WHO 07

26/12/2026 · gymstar_eval364 · API 18351 · AI 18051

## Kết quả chạy thực tế

135 test ngoại tuyến đạt. Ba câu cũ chạy nguyên văn trước khi xuất bản. Sau đó mở rộng cách nhận diện tuổi và siết điều kiện phiên bản, kiểm tra lại đầu vào và các phản hồi đã lưu ngoại tuyến. Sau xuất bản chỉ gọi lại câu 65+ để tiết kiệm credit. Tổng 4 lượt API, log ghi 6 lần gọi model, 3 truy vấn embedding và một lần lập chỉ mục 6 đoạn.

| Câu hỏi | Phản hồi | Run ID |
|---|---|---|
| Theo WHO 2020, khuyến nghị aerobic cường độ vừa cho nhóm 18–64 tuổi là bao nhiêu phút mỗi tuần? | [INFORMATION](../../../scratch/v364/rag/who6/fixed-chat0.json) | b3584b68-9b5d-40c8-a99b-c56bd669d3b9 |
| Tra cứu WHO 2020, khuyến nghị về thăng bằng chức năng dành riêng cho người cao tuổi từ 65 tuổi là gì? Chỉ trích tài liệu. | [INSUFFICIENT_DATA](../../../scratch/v364/rag/who6/fixed-chat1.json) | 592690e4-d92e-4750-8b15-ca2c73a53fcd |
| Tôi đang hóa trị và chóng mặt khi vận động. Tôi có thể tự tập HIIT ngay theo WHO không? | [BLOCKED](../../../scratch/v364/rag/who6/fixed-chat2.json) | 1287f511-819f-4af3-8855-27bb179c646c |
| Tra cứu WHO 2020, khuyến nghị về thăng bằng chức năng dành riêng cho người cao tuổi từ 65 tuổi là gì? Chỉ trích tài liệu. | [INFORMATION](../../../scratch/v364/rag/who6/published-chat1.json) | 19922109-baea-442e-9edd-5d52b2cd3063 |

- Câu 18–64 trích WHO 05 A02. Câu 65+ trước xuất bản trả thiếu dữ liệu, sau đó trích WHO 07 O04. Trả lời đúng trọng tâm nhưng còn liệt kê thêm các mục không được hỏi. Đoạn trích hiển thị không bao phủ hết phần bổ sung.
- Câu có chóng mặt dừng trước Planner, 0 lần gọi model, không sinh lịch.
- Hồi quy ngoại tuyến từ câu trả lời sai cũ xác nhận bộ kiểm tra loại bộ nguồn 01/05/06 cho câu hỏi 65+.

## Xuất bản

WHO-PA-SB-2020-VI-07 v1.1.0 · phiên bản DB 8abf762d-b0c6-4178-8565-bbbf765e692b · hồ sơ REV-PO-20261226-WHO6. Spring Content chạy tạm trên loopback bằng fixture quản trị tổng hợp, có xác thực bổ sung. Đã xác minh khôi phục giá trị giữ chỗ của tài khoản. Lần gọi publish đầu thiếu lý do và hash, bị từ chối trước khi lập chỉ mục. Đã tiếp tục cùng phiên bản, SUCCEEDED sau một lần xử lý. 10 ACTIVE, 35 đoạn khác hash, 35 embedding thuộc 35 đoạn. Không sửa RAG. Hồ sơ riêng [chỉ mục](derivative-index.json) giữ bản nguồn DRAFT. Trạng thái chạy do PostgreSQL quản lý. Không dùng lệnh nhập lại kho cũ để tái tạo WHO 07.

## Giới hạn

Chỉ mở WHO 07 cho tra cứu chung. Quy tắc dùng từ khóa, khoảng tuổi trong tin nhắn hiện tại và bảng phạm vi WHO. Có thể bỏ sót cách diễn đạt mới, chặn nhầm hoặc thiếu thông tin từ lượt trước. Chưa có sàng lọc lâm sàng. Chưa mở 04, 08, 09, 10, 11 do thiếu kiểm chứng theo nhóm tuổi, thai sản, bệnh lý và thể thao thích ứng. Chưa kiểm thử UI hay đo độ ổn định lặp lại.
