# Đề xuất chưa phê duyệt

Dùng đúng tập CV-13 đã đóng băng. Chọn trước 20 ca phân tầng theo loại tình huống, hoặc 60 ca độc lập, hoặc toàn bộ 60 ca và 3 chuỗi × 5 lượt. Đóng băng code, prompt, schema và context trước khi chạy. Không xem expected để tinh chỉnh. Không cộng ba phương án với nhau.

V3 đo offline JSON UTF-8 rút gọn của envelope lần lượt 5725, 5727, 5713 byte. 600 ký tự ắ cho 7410 byte. Đây không phải số token hay cận trên mọi input. Giữ trần input 16384, đề xuất output 2400 thay 1600 cho nhóm availability và evidence. Từ chối vượt trần hoặc response không đầy đủ. Vẫn phải đếm chính thức trước khi sinh sau phê duyệt.

Giả định theo [đơn giá lịch sử M4.2C](../agent-conversation-m4.2c-live-20261213/budget-and-request-limits.md), chưa kiểm giá mới. Mỗi lượt ceil(16384 × 0,1 + 2400 × 0,5) = 2839 micro-USD. Count giả định miễn phí nhưng tính HTTP. Không retry.

|Lượt|Count|Sinh|HTTP|Dự phòng USD|
|---:|---:|---:|---:|---:|
|20|20|20|40|0,056780|
|60|60|60|120|0,170340|
|75|75|75|150|0,212925|

Đây là ngân sách mới, không trừ ledger cũ. Tái sử dụng response cho B/C/D chỉ khi phiên bản, model, prompt, input và snapshot có cùng digest. Khi các chuỗi phân nhánh khác context, so với snapshot chuẩn hoặc dừng để xin phạm vi mới. A chạy offline. Với D phân biệt lượt lẽ ra kích hoạt và request dùng chung. Chấm target, mutation, revision, latency p50/p95 và usage riêng. Không tái dùng phê duyệt smoke.

M4.2C trung bình count 1,187 s, sinh 1,922 s, tổng 3,109 s. Timeout READ 2,5 s ngắn hơn trung bình này. QA dùng tối đa 5,5 s ở Java và 5 s ở FastAPI, còn phụ thuộc deadline lượt, dành lại 100 ms. Chưa đủ mẫu suy ra p95. Phiên này không count, không sinh thật, không thay quota.
