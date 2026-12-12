# Phát lại sự cố ngày 12/12/2026

Đối chiếu chỉ đọc PostgreSQL digital_fitness, schema fitness, 17:54:20–17:55:55 UTC+7. Có đúng 1 conversation, 4 turn và chỉ 1 turn có workflow_draft_id. JOIN receipt bằng draft xác nhận CLARIFY trên revision 1. Không sao chép nội dung DB, tài khoản hay định danh thật. Câu thử theo mô tả chủ dự án, dấu chấm cuối theo bộ P. Không dùng tài khoản dev cho replay.

| Giờ | Bước B | Lịch sử | Chạy lại Spring |
|---|---|---|---|
|17:54:24|1 tạo, thời lượng cuối|PLAN_RANGE_CREATE / WF_CONTEXT_NEEDS_INPUT, 0 call, 165 ms|Cùng route, draft 1, rev 1, 14 ngày, combined, thiếu equipment|
|17:54:35|2 form|FAILED / WF_GENERATOR_OUTPUT_INVALID|Cùng mã, receipt FAILED, còn NEEDS_INPUT rev 1. Giả định DUMBBELL, cho phép bodyweight, không hạn chế. Cố ý trả days rỗng.|
|17:55:02|3 ở nhà|KNOWLEDGE_QUERY / RULE_BLOCKED, 3722/109 token, 2553 ms|Cùng route, NO_RELEVANT_EVIDENCE, không gắn draft|
|17:55:26|4 tạo, thời lượng giữa|NEEDS_CLARIFICATION / UNSUPPORTED_COMPOUND_PERIOD, 0 call, 6 ms|Cùng lý do, không gắn draft|
|17:55:42|5 tuần sau|KNOWLEDGE_QUERY / RULE_BLOCKED, 3929/83 token, 3335 ms|Cùng route, NO_RELEVANT_EVIDENCE, không gắn draft|

Hai lần bị chặn đều CODE, 1 model call, 1 attempt, 0 retry, 0 tool. Môi trường simulated không tái hiện quyết định từ chối của model thật. Không ép mock trả RULE_BLOCKED để làm cho giống.

## Các chuỗi khác

- A1 chưa có draft. A2–4 vào chat. A5 tạo PLAN_DAY_PATCH thiếu targetDate. Không tạo được kỳ 14–27/12 (exclusive 28), địa điểm, 2 tạ 5kg, 4 buổi/tuần.
- B draft không bị xóa khi CLARIFY thất bại, nhưng không nhận thêm vị trí hoặc mốc bắt đầu.
- C1 tạo draft tập 7 ngày. C2 thêm thực đơn tạo draft 2 PLAN_DAY_PATCH. C3 và C5 vào chat, C4 hỏi chọn vì hai draft. Không chứng minh được bảo toàn menu.
- D1 có draft 14 ngày. D2 hỏi squat chuyển chủ đề. D3–4 vẫn vào chat. Ngày trong draft vẫn là 12/12.

Xem baseline-results.json cho từng bước. caseId là bí danh conversation độc lập. step ≤ 0 là dựng trạng thái, index là thứ tự turn chat. linked là số thứ tự trong drafts (từ 1). Không có linked ở lượt chat nghĩa là không trả summary. route none ở command hoặc nhánh xử lý sớm. resolver là phép đo riêng trên cùng câu và đồng hồ, không chứng minh router đã sử dụng kết quả. Giá trị không có trong preferences không được coi là đã cập nhật.
