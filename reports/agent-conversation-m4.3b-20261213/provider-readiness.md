# Provider · live NOT RUN

Không có request trả phí. FastAPI fake và luật cục bộ đảm nhiệm semantic, Java QA tạo lịch tập, thực đơn và câu trả lời. Spring kiểm nghiệp vụ. Chưa có adapter Luna tạo toàn bộ nội dung đã được kiểm chứng. Không sử dụng ledger cũ.

Kịch bản dự toán cho generator kết hợp, chia từng tuần, mỗi tuần một lượt sinh với giả định 4.000 input và 8.000 output. [Bảng giá OpenAI Standard](https://developers.openai.com/api/docs/pricing) cho gpt-6-luna ghi 0,10 USD input và 0,50 USD output mỗi triệu token tại lúc tra cứu.

|Ngày|Sinh|Đếm nếu preflight mỗi lượt|Input|Output|USD sinh dự kiến|
|---|---:|---:|---:|---:|---:|
|14|2|2|8.000|16.000|0,0088|
|35|5|5|20.000|40.000|0,0220|

Chưa tính semantic, đếm token hay chi phí khác. Không phải usage thực đo. Trước live cần schema, kiểm chứng dung lượng từng tuần, manifest, khóa QA riêng, quota và phê duyệt mới. Giữ retry 0, dừng khi sai model, usage, schema, thiếu ngày hoặc vượt ngân sách. Mobile hiện giới hạn 15 giây. Cần worker bất đồng bộ, polling, deadline, hủy và kiểm tra revision trước publish cho live dài. Không tự bật live.