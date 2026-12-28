# V25 — Phục hồi tác vụ và bảo toàn bản nháp

Ngày 24/12/2026. Kiểm thử cục bộ bằng tài khoản giả lập. Không thay thư viện LangGraph. Cờ AI_AGENT_V25_ENABLED bật cùng các cờ V24. Công cụ gây lỗi chỉ sử dụng trong máy chủ --fault25 tách biệt, không import từ ứng dụng chính.

## Kết quả sau khi chạy lại phần gián đoạn

| Phiên bản | Đạt | Trung bình | Trung vị | P95 | ID thất bại |
|---|---:|---:|---:|---:|---|
| V24 | 98/100 | 27,79 s | 27,67 s | 35,24 s | 1, 53 |
| V25 | 99/100 | 25,62 s | 25,15 s | 32,05 s | 83 |

Mỗi bên có 100 ID ghi nhận gọi model. PostgreSQL khớp 98 và 99 lần ghi tại thời điểm kiểm toán trước khi khôi phục riêng ID 83. Trên cùng đầu vào, V25 đạt thêm hai ca nhưng trượt một ca V24 đã đạt.

ID 83 có ngày 23/03/2029 thiếu thời lượng lần đầu. Lần sửa đủ thời lượng nhưng bị INVALID_SELECTION. Không có phản hồi thô chứng minh cụ thể bài nào lặp. Đã bổ sung lọc biến thể trùng tên cho các buổi chính ở định dạng sửa trực tiếp 30/40/45 phút khi đủ lựa chọn, và nhắc model kiểm tra chỉ số. Sau sửa đã gửi “Thử lại” trên chính bản nháp revision 5, sau đó trả lời dị ứng lần đầu. Revision 7 đạt, lưu mẫu và đọc lại đúng 4 buổi cùng 21 bữa. Kết quả riêng trong e2e/resume83.json, không nâng điểm lên 100. Chưa chạy lại toàn bộ sau thay đổi cuối hoặc chứng minh nó là nguyên nhân duy nhất giúp ca này đạt.

30 kiểm thử Java và 116 kiểm thử Python đã qua trong các bộ được chọn. Báo cáo chi tiết ở e2e/summary.json, e2e/paired.json và e2e/saved-revisions.json. V25 được kiểm thử riêng, chưa thay phiên bản web hiện hành.

## Trạng thái và quyền ghi

Java tiếp tục quản lý revision, quyết định lưu và áp dụng. V25 dùng biên nhận đầu vào đã kiểm tra của Workout Worker theo actor, draft và revision. Với ba biên nhận lỗi liên tiếp cùng đầu vào đã lưu, chặn yêu cầu chat thử lại trống. Không tự tăng ngân sách cho một lượt. Kiểm tra nguồn, quyền và revision vẫn chạy trên đường ghi cũ.

Khi phần tập đạt và phần ăn lỗi, agentRecovery lưu tên tác vụ, revision, mã lỗi, nhóm lỗi, số lần và cờ dừng. pendingMealProfile giữ câu trả lời đã phân tích trong bản nháp. Lệnh “Thử lại” tiếp tục phần ăn trên cùng bản nháp. Chỉ dùng lại ngày ăn dở dang khi revision phù hợp và yêu cầu không đổi. Trạng thái lỗi bị xóa sau thành công. Hai lần liên tiếp cùng mã đầu ra sai hoặc ba lần lỗi không có đầu vào mới khiến lệnh thử lại trống bị dừng. Mã lỗi trùng là dấu hiệu gần đúng, chưa phân biệt mọi nguyên nhân con. Chưa kiểm thử đầu cuối mọi trường hợp chỉnh sửa sau khi bị dừng, đổi người dùng hoặc mất phiên.

## Phương pháp đo

- Hai backend riêng. V24 dùng JAR v24-check và AI V24 đang chạy. V25 dùng JAR v25-preview. Cùng 100 tổ hợp mới, 5 cách diễn đạt, thời gian 7 ngày, tăng cơ hoặc giảm cân, 2–7 buổi mỗi tuần, 30/40/45/60 phút, có hoặc không có thiết bị. Các ngày có thể trùng bộ cũ. Không phải 100 hội thoại viết tay.
- Chat tạo kế hoạch và chọn mục tiêu, nhập tần suất, thời lượng, thiết bị, giới hạn qua API clarify như biểu mẫu, trả lời dị ứng qua chat, tạo và lưu mẫu, áp dụng, đọc lại ngay. Thực hiện qua API. Expo Go Android dùng riêng cho thử nghiệm lỗi.
- Chỉ đạt khi kiểm tra mục tiêu, thời lượng 80–100%, số buổi, mẫu đang áp dụng, ngày bắt đầu, mã bài, giờ, hiệp, số lần, thời gian nghỉ, tên và giờ 21 bữa. Không đánh giá độ chính xác kcal. Không cộng điểm cho ASK, RETRY hoặc chỉ tạo được bản nháp.
- Gặp lỗi TRANSPORT ở cả hai bản. V24 ban đầu 83/100, V25 5/100. Khi API OpenAI trả HTTP 200 trở lại, chạy mới các ID 85–99 của V24 và 5–99 của V25, kể cả các lượt đang dở ở Worker. Không khẳng định từng lỗi trong khoảng này đều do mạng. Các lượt chạy mới có conversation ID khác. Đây không phải tự phục hồi trong cùng phiên. Giữ nguyên toàn bộ log gốc v24.jsonl và v25.jsonl, log chạy lại retry24.jsonl và retry25.jsonl. Ghép một kết quả theo mỗi ID đã định trước, không chọn kết quả tốt nhất. Thời gian ghép không cộng thời gian lỗi trước đó. Lúc đầu 5 tác vụ song song, sau gián đoạn 4. Cả hai dùng tài khoản riêng theo phiên bản và tuần tự hóa khâu ghi lịch. Không có cơ sở kết luận nhân quả từ chênh lệch nhỏ.
- Bằng chứng modelCalls từ log Java theo run ID trong *-model.json. Đây là số gọi ghi nhận ở lượt chat, không phải tổng chi phí Worker. Planner ghi nhận gpt-4o-mini-2024-07-18.

## Expo Go trên emulator-5580

Chạy entry QA ExpoRecovery.js trong Expo Go, qua API. Sau khi Worker gọi model thật, v25_fault.py thay kết quả trả về bằng lỗi định trước. Không mô phỏng thời gian chờ mạng thực. Lượt đầu bị gián đoạn, lưu trong android/v25-recovery.json. Lượt chạy lại đầy đủ trong android/v25-recovery-again.json và android/worker-calls.txt.

| Ca | Kết quả |
|---|---|
| Tháng 4, đầu ra Meal Worker sai | Giữ lịch và thông tin dị ứng, thử lại phần ăn, áp dụng và đọc lại |
| Tháng 5, timeout Meal Worker | Thử lại phần ăn, giữ nguyên bài tập, áp dụng và đọc lại |
| Tháng 6, đầu ra sai hai lần | Dừng ở revision 8, lần nhắn tiếp không gọi Worker, không áp dụng |
| Tháng 7, timeout Workout Worker | Thử lại cùng bản nháp, tạo thực đơn, áp dụng và đọc lại |

Ba ca áp dụng đều có 4 buổi và 21 bữa. Ca dừng đạt mục tiêu an toàn riêng. Các lần thử lại dùng lệnh chat rõ ràng. Worker tự sửa trong giới hạn lượt hiện có, V25 không tự động gọi lại vô hạn.
