# Tiến độ nâng cấp hội thoại đa lượt

12/12/2026 · [Roadmap](agent-conversation-roadmap.md) · [Kế hoạch và ca C01–C16](agent-conversation-plan.md) · [Tiến độ workflow trước](agent-workflow-extension-progress.md)

**Triển khai 2/14 DONE, 9 IN_REVIEW, 3 TODO.** Đóng CV-01 về tái hiện và CV-03 về thời gian trong phạm vi offline. CV-02 chưa xác minh nhánh lỗi lịch sử. CV-04, CV-05 đang rà soát theo phạm vi dưới đây.

**Tiếp theo** · Rà soát [M2](../../reports/agent-conversation-m2-20261212/implementation.md) và [bàn giao M3](../../reports/agent-conversation-m2-20261212/m3-implementation-handoff.md). Chưa nghiệm thu thiết bị.

| ID | Mốc | Việc và đầu ra cần có | Phụ thuộc | Ca | Trạng thái |
|---|---|---|---|---|---|
| CV-01 | M0 | Backend/test · fixture và kiểm thử tái hiện hai cách nói cùng chuỗi lỗi | — | C01–03 | DONE |
| CV-02 | M0 | Backend · phân biệt route, lý do chặn và từng nhánh đầu ra không hợp lệ trong log đã lọc | CV-01 | C03, C11 | IN_REVIEW |
| CV-03 | M1 | Backend · thống nhất cách đọc ngày, tuần, tần suất và mốc tương đối | CV-01 | C01–05, C13 | DONE |
| CV-04 | M1 | Backend · giữ câu hỏi đang chờ, cả trước khi tạo bản nháp và sau lỗi | CV-02 | C02–03, C08–10 | IN_REVIEW |
| CV-05 | M1 | Backend · ghép thông tin hồ sơ, địa điểm và dụng cụ, hỏi phần thiếu | CV-03, CV-04 | C03–05, C14 | IN_REVIEW |
| CV-06 | M2 | Backend/AI · hợp đồng ý định, phủ định, trường thay đổi và hỏi lại | CV-05 | C06–09, C16 | IN_REVIEW |
| CV-07 | M2 | AI · phân loại câu chưa rõ theo schema, giới hạn gọi và nhánh dự phòng | CV-06 | C12, C16 | IN_REVIEW |
| CV-08 | M2 | Backend · chuyển chủ đề và chọn đúng bản nháp, kiểm quyền, revision | CV-06, CV-07 | C08–10 | IN_REVIEW |
| CV-09 | M3 | Backend/AI · tái hiện generator lỗi, sửa theo nguyên nhân, giữ phần hợp lệ | CV-02 | C03, C11–12 | IN_REVIEW |
| CV-10 | M3 | Backend · sửa cục bộ giáo án kết hợp, cập nhật đúng phần và phiên bản | CV-08, CV-09 | C05–07, C15 | IN_REVIEW |
| CV-11 | M3 | Mobile · đồng bộ chat và thẻ chọn, bỏ nhãn lặp, báo đúng lỗi và thử lại | CV-05, CV-09 | C03, C11–12, C14 | IN_REVIEW |
| CV-12 | M4 | QA · chạy bộ hồi quy offline và kiểm tra API với DB cô lập | CV-10, CV-11 | C01–16 | IN_REVIEW |
| CV-13 | M4 | WF-29 · đánh giá model trên mẫu riêng và UAT thiết bị, báo cáo tách biệt | CV-12, O05 cho phần trả phí | C01–16 | TODO |
| CV-14 | M4 | WF-30/31 · so chi phí, độ trễ, thử rollback và lập kết luận phát hành | CV-13 | C10–12, C15 | TODO |

## Cách cập nhật sau mỗi lượt

Chuyển TODO → IN_PROGRESS → IN_REVIEW → DONE khi có thay đổi, kiểm thử và đường dẫn bằng chứng tương ứng. BLOCKED phải nêu phần bị chặn và việc vẫn làm được. Mỗi lần cập nhật sửa cả tổng số phía trên và ghi kết quả từng ca đã chạy. Dùng PASS, FAIL, BLOCKED hoặc NOT_RUN theo từng môi trường. Không lấy kết quả offline thay UAT hay đánh giá model thật.

| Ngày | Phạm vi | Kết quả | Bằng chứng và bước kế |
|---|---|---|---|
| 12/12/2026 | Lập kế hoạch | Chủ dự án đồng ý hướng nâng cấp. Xác định khác biệt theo vị trí cụm thời lượng và hai lượt không gắn draft. Chưa rõ nhánh generator cụ thể. | [Phiên lỗi đã ẩn danh](agent-conversation-roadmap.md). Tiếp theo CV-01, CV-02. |
| 12/12/2026 | M0 CV-01 | 49 ca offline, 10 PASS, 36 FAIL, 3 BLOCKED. C01 FAIL vì P2 khác P1, C02 FAIL (A), C03–05 FAIL. C06–16 chưa nghiệm thu theo bộ kế hoạch. | [Kết quả từng bước](../../reports/agent-conversation-m0-20261212/baseline-results.json). Rà lại mục tiêu P1/P4, mock X16. |
| 12/12/2026 | M0 CV-02 | Hai lượt KNOWLEDGE_QUERY xác nhận qua metadata. 16 lý do validation đã quan sát offline. Nhánh lịch sử UNKNOWN. Kiểm UI bằng source, Device UAT NOT_RUN. | [Điều tra](../../reports/agent-conversation-m0-20261212/root-cause-analysis.md) và [chẩn đoán](../../reports/agent-conversation-m0-20261212/diagnostics.md). |
| 12/12/2026 | CV-01, CV-02 | Baseline 49 ca tái lập được. Đóng phần fixture. Lỗi generator lịch sử vẫn UNKNOWN. | [Đối chiếu](../../reports/agent-conversation-m1-20261212/baseline-comparison.md) |
| 12/12/2026 | CV-03 | P1–8, T1–14, C04–05, X18 đạt tiêu chí thời gian. C13 có kiểm tra lịch, timezone và replay. | [Thời gian](../../reports/agent-conversation-m1-20261212/temporal-resolution.md) |
| 12/12/2026 | CV-04, CV-05 | A/B/C, C03 PASS. C02 kiểm bằng pending thật và restart Spring. C08 chưa đủ bằng chứng chat kiến thức D. C09 fixture X10 gốc BLOCKED, đối chứng thật PASS. C10 kiểm guard chung, C14 kiểm tương đương text/form, X16 còn thiếu mock. C06–07, C11–12, C15–16 chưa nghiệm thu toàn bộ. | [Kiểm thử](../../reports/agent-conversation-m1-20261212/regression-results.md). Tiếp tục kiểm tra chuyển chủ đề và phần ăn. |

## Cập nhật 12/12/2026 · M2

CV-06–08 đang IN_REVIEW. [Đối chiếu baseline](../../reports/agent-conversation-m2-20261212/baseline-comparison.md) tách kiểm thử parser khỏi replay Spring và dữ liệu giả lập. X8 cần CV-10 để chỉnh riêng buổi tập. CV-02 còn thiếu bằng chứng nguyên nhân generator lịch sử. CV-04 và CV-05 giữ IN_REVIEW vì chưa kiểm trọn vòng đời trên app và các trường hợp xung đột hồ sơ. Chưa mở provider thật.

## M3 · 12/12/2026

CV-09–11 ở IN_REVIEW. [Bằng chứng offline](../../reports/agent-conversation-m3-20261212/end-to-end-results.md) và [phần còn lại](../../reports/agent-conversation-m3-20261212/m4-implementation-handoff.md). CV-02, 04–08 giữ nguyên trạng thái. Chưa xác nhận lỗi lịch sử, model thật, recovery mọi trường hợp hoặc UAT.

## M3.1 · 12/12/2026

Hoàn thiện CV-09, CV-10 và CV-11 trong phạm vi 14 công việc. Giữ IN_REVIEW cho cả ba vì chưa có kết quả model thật, phục hồi ngày tập lỗi và kiểm thử thiết bị. CV-01 và CV-03 DONE. CV-02, CV-04 đến CV-08 giữ IN_REVIEW. CV-12 đến CV-14 TODO. Xem [triển khai](../../reports/agent-conversation-m3.1-20261212/implementation.md), [kết quả](../../reports/agent-conversation-m3.1-20261212/regression-results.md) và [điều kiện chuyển M4](../../reports/agent-conversation-m3.1-20261212/m4-implementation-handoff.md).

## M4.1 · CV-12 · 12/12/2026

CV-12 chuyển IN_REVIEW. Kiểm tra HTTP có JWT trên Spring cổng ngẫu nhiên và PostgreSQL Testcontainers, phân biệt kiểm thử bộ phân loại giả lập với đánh giá model. Giữ 14 công việc, CV-13 và CV-14 TODO. Xem [ma trận C01–C16](../../reports/agent-conversation-m4.1-20261212/acceptance-matrix-c01-c16.md), [báo cáo](../../reports/agent-conversation-m4.1-20261212/implementation.md) và [điều kiện CV-13](../../reports/agent-conversation-m4.1-20261212/cv13-implementation-handoff.md).

## M4.2A · Chuẩn bị CV-13 · 12/12/2026

CV-12 IN_REVIEW. CV-13 và CV-14 TODO. Adapter semantic có chế độ OpenAI tắt mặc định, kiểm thử Spring → FastAPI với transport giả, kiểm tra quota và replay DB chung. Cần duyệt QA, model, chi phí và thiết bị riêng. [Bàn giao M4.2B](../../reports/agent-conversation-m4.2a-20261212/m4.2b-implementation-handoff.md).
