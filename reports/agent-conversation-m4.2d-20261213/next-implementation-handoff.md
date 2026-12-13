# Bàn giao CV-13

1. Review adapter và [quyền Backend](backend-authority.md). Giữ OFF trong môi trường dùng thật. Khi chuẩn bị QA riêng, dùng cùng snapshot hai service và dữ liệu tổng hợp, kiểm tra health, OpenAPI, chống replay và smoke HTTP fake trước.
2. Bổ sung runner đánh giá độc lập cv13-v3 với quota, digest context, count, usage và ledger riêng trước bất kỳ live nào. Không kết nối writer. Chốt chi phí và xin phê duyệt riêng cho [kế hoạch](expanded-live-evaluation-plan.md).
3. Chạy 20 ca nếu được duyệt. Đánh giá sai domain, correction, thời gian, target, lời hỏi lại, unintended mutation, token và latency theo phân nhóm. Nếu có bằng chứng phù hợp mới đề nghị 60 hoặc 75 lượt. Đánh giá lại X8, X10 và cách tính revision cho chuỗi ngắn, giữ lịch sử gốc.
4. Trước khi lên điện thoại QA, chuẩn bị runtime QA tách biệt với dữ liệu tổng hợp, chỉ định API base URL của bản QA và xác minh từ request thực tế. Chạy OFF → SHADOW → ASSIST với fake. Kiểm tra reload, hỏi lại, sửa form cũ, cancel, retry, save riêng với apply. Chủ dự án nghiệm thu thiết bị. Chưa làm những bước này.
5. CV-13 giữ IN_REVIEW đến khi có đánh giá mở rộng và Device UAT. Không tạo CV mới.
