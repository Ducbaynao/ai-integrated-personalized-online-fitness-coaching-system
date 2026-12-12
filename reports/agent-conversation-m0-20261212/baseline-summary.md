# Baseline CV-01 · 12/12/2026

49 ca độc lập gồm 41 ca một lượt sau setup và 8 chuỗi. Đối chiếu thủ công theo expected trong [dataset](../../services/backend/src/test/resources/conversation-m0.json) với [quan sát](baseline-results.json). **10/49 PASS (20,4%), 36/49 FAIL (73,5%), 3/49 BLOCKED (6,1%), 0 NOT_RUN.** Tỷ lệ của bộ ca chủ đích tìm lỗi, không đại diện lưu lượng thật. Không đánh đồng PASS JUnit với PASS hội thoại.

| Phép đo | Quan sát |
|---|---|
| Ý định tạo chung qua draft PLAN_RANGE_CREATE có combinedRequested | 3/8 P1–P8 (37,5%). Không chấm việc nhận diện nội bộ khi chưa tạo draft. |
| Kỳ 14 ngày đúng trong draft mới | 3/8 (37,5%). P1, P4 chưa chứng minh lưu ý định giảm cân khi goal nền khác. P7 không nêu mục tiêu. |
| Hỏi lại kỳ đã có | 4/8 (50%) UNSUPPORTED_COMPOUND_PERIOD. Hỏi thiết bị không tính. |
| Giữ một draft và cập nhật đúng trong T1–14 | 2/14 (14,3%). T12 cập nhật 2→3 buổi, bảo toàn 14 ngày có sẵn. Không chứng minh đã parse mới số tuần. T13 50→45 phút. |
| Follow-up X1–12 | 3/12 (25%) gồm X2 dụng cụ, X3 tần suất, X10 hỏi chọn trong hai draft. |
| Hoàn thành A–D | 0/4. Context cuối đầy đủ cũng 0/4. |
| Từ chối sai | Hai lượt bổ sung được chủ dự án xác định hợp lệ trong B, lịch sử 2/2 bị từ chối, simulated 0/2 nhưng cả hai lạc route. Không suy ra tỷ lệ thật. |
| Chi phí quan sát | 95 turn kể cả setup có modelCalls=0, 5 lệnh form. 6 yêu cầu HTTP đến generator giả lập kể cả X2. Không sử dụng model trả phí. |

Đồng hồ Spring 05:00Z ngày 12/12/2026, Asia/Ho_Chi_Minh, thứ Hai đầu tuần, Java 21 UTC, PostgreSQL pg18 Testcontainers. Mỗi ca seed một student và conversation mới, hồ sơ có goal active tăng cơ, 3 buổi, 45 phút, chưa xác nhận equipment, limitations và dị ứng. pending dựng P1. pending_2x50 đổi hồ sơ trước khi dựng P1. failed thêm CLARIFY lỗi. multiple thêm “Thêm thực đơn vào giáo án này.” để có hai draft trong bản này. @CLARIFY_INVALID dùng lựa chọn đại diện ghi ở incident. @CLARIFY_READY cung cấp tạ đơn và xác nhận không hạn chế. F14/F28 đủ điều kiện phần tập, DRAFT_READY rev 2, đúng 14/28 ngày. Không kiểm định giáo án thật hoặc độ đủ của cap model. Mock nutrition tắt trong baseline, test context dinh dưỡng riêng. X16 BLOCKED. P1/P4 BLOCKED ở kiểm tra goal, không phải bị guard từ chối. Trạng thái FAIL nếu đã thấy sai hành vi cần thiết. Từng bước kiểm không phát sinh receipt ACCEPT, không đo toàn bộ bảng nghiệp vụ.

| Ca | Câu | Route hoặc xử lý sớm | Lý do cuối | Đánh giá |
|---|---|---|---|---|
| P1 | Tạo giáo án giảm cân cho tôi trong 2 tuần. | PLAN_RANGE_CREATE | WF_CONTEXT_NEEDS_INPUT | BLOCKED |
| P2 | Tạo giáo án giảm cân trong 2 tuần cho tôi. | NEEDS_CLARIFICATION | UNSUPPORTED_COMPOUND_PERIOD | FAIL |
| P3 | Tôi muốn giảm cân, lên giáo án 2 tuần giúp tôi. | NEEDS_CLARIFICATION | UNSUPPORTED_COMPOUND_PERIOD | FAIL |
| P4 | Lên cho tôi giáo án giảm cân trong vòng 14 ngày. | PLAN_RANGE_CREATE | WF_CONTEXT_NEEDS_INPUT | BLOCKED |
| P5 | Cho tôi xin một giáo án giảm cân kéo dài hai tuần. | KNOWLEDGE_QUERY | NO_RELEVANT_EVIDENCE | FAIL |
| P6 | Tôi muốn có lịch tập và ăn uống trong 2 tuần. | NEEDS_CLARIFICATION | UNSUPPORTED_COMPOUND_PERIOD | FAIL |
| P7 | Lập giáo án giúp tôi, thời gian khoảng 2 tuần. | PLAN_RANGE_CREATE | WF_CONTEXT_NEEDS_INPUT | PASS |
| P8 | Tạo cho mình giáo án giảm cân 2 tuần nhé. | NEEDS_CLARIFICATION | UNSUPPORTED_COMPOUND_PERIOD | FAIL |
| T1 | 2 tuần. | KNOWLEDGE_QUERY | NO_RELEVANT_EVIDENCE | FAIL |
| T2 | Hai tuần. | KNOWLEDGE_QUERY | NO_RELEVANT_EVIDENCE | FAIL |
| T3 | Trong vòng 2 tuần. | KNOWLEDGE_QUERY | NO_RELEVANT_EVIDENCE | FAIL |
| T4 | 2 tuần cho tôi. | KNOWLEDGE_QUERY | NO_RELEVANT_EVIDENCE | FAIL |
| T5 | 14 ngày kể từ ngày mai. | KNOWLEDGE_QUERY | NO_RELEVANT_EVIDENCE | FAIL |
| T6 | Bắt đầu từ tuần sau. | KNOWLEDGE_QUERY | NO_RELEVANT_EVIDENCE | FAIL |
| T7 | Thứ hai tuần tới. | KNOWLEDGE_QUERY | NO_RELEVANT_EVIDENCE | FAIL |
| T8 | Đầu tuần sau. | KNOWLEDGE_QUERY | NO_RELEVANT_EVIDENCE | FAIL |
| T9 | Cuối tuần này. | KNOWLEDGE_QUERY | NO_RELEVANT_EVIDENCE | FAIL |
| T10 | Từ mai. | KNOWLEDGE_QUERY | NO_RELEVANT_EVIDENCE | FAIL |
| T11 | Từ hôm nay. | KNOWLEDGE_QUERY | NO_RELEVANT_EVIDENCE | FAIL |
| T12 | Tập 3 buổi mỗi tuần trong 2 tuần. | resume | WF_PLAN_DAY_PATCH_INPUT_REQUIRED | PASS |
| T13 | Mỗi buổi 45 phút. | resume | WF_PLAN_DAY_PATCH_INPUT_REQUIRED | PASS |
| T14 | Tập lúc 6 giờ tối. | KNOWLEDGE_QUERY | NO_RELEVANT_EVIDENCE | FAIL |

T5, T7, T10, T11 resolver riêng có ngày nhưng lượt chat không cập nhật. T6, T8, T9 không nhận mốc. T9 nên hỏi rõ cuối tuần. X18 biến thời lượng thành tần suất. Chi tiết C03–05 đều FAIL. X13–14 không dấu và viết tắt rơi vào chat. Dữ liệu chi tiết bao gồm bước setup để so trước/sau.

## Kiểm thử kỹ thuật

Spring 33 PASS ở 7 lớp, 1 ca opt-in không bật trong suite và đã chạy riêng 1/1 PASS. FastAPI 44 PASS, 2 cảnh báo deprecation. Xem diagnostics.md để chạy lại. Chưa chạy provider thật, UI, Device UAT hay CI.
