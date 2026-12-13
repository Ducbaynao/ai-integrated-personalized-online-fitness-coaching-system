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

## M4.2B · 13/12/2026

CV-01 và CV-03 DONE, CV-02 và CV-04 đến CV-12 IN_REVIEW, CV-13 và CV-14 TODO. Chuẩn bị CV-13 với shadow tách biệt, kiểm soát quota QA, đối chiếu parser và kiểm thử offline. Chưa đổi model, chưa chạy trả phí hoặc Device UAT. [Bàn giao M4.2C](../../reports/agent-conversation-m4.2b-20261213/m4.2c-implementation-handoff.md).


## M4.2C · 13/12/2026

Backend 189 PASS, 8 SKIP. AI Service 318 PASS, 1 SKIP. Baseline 47/49. Đã sửa cập nhật draft ngoài ý muốn khi báo bận. LIVE NOT RUN. [Bằng chứng](../../reports/agent-conversation-m4.2c-20261213/implementation.md)

## M4.2C · Responses QA · 13/12/2026

[READY FOR APPROVAL](../../reports/agent-conversation-m4.2c-live-20261213/approval-status.md). AI Service 337 PASS, 1 SKIP. LIVE NOT RUN. Chờ duyệt và key QA riêng. CV-13 chưa hoàn tất.

## M4.2D · 13/12/2026

CV-13 IN_REVIEW. Spring qua FastAPI với provider giả và PostgreSQL Testcontainers đã đọc lại draft, kiểm tra retry, hủy, thu hồi quyền và thay đổi target. AI Service 377 đạt, 1 bỏ qua. Chưa chạy live v3 hay thiết bị. [Bàn giao](../../reports/agent-conversation-m4.2d-20261213/implementation.md).

## M4.2E · 13/12/2026

CV-13 IN_REVIEW. Đã khóa 20 ca và kiểm thử offline runner cv13-v3. Hybrid không kích hoạt semantic trong 20 snapshot, bốn ca thiếu context. LIVE NOT RUN, chờ phê duyệt riêng. [Bàn giao](../../reports/agent-conversation-m4.2e-20261213/next-implementation-handoff.md).

### M4.2E · LIVE STOPPED · 13/12/2026

CV-13 IN_REVIEW. Đã khóa phiên sau QA02, 2 request và 1 lỗi validation v3. Không có phản hồi đủ điều kiện chấm. [Báo cáo](../../reports/agent-conversation-m4.2e-20261213/live-stop-report.md).


### 13/12/2026 · M4.2E · CV-13 IN_REVIEW

Recovery B v3 dừng sau 5 ca, 2 lỗi ngữ nghĩa và 3 lỗi contract liên tiếp. V4 và E2 chỉ QA offline. 74 test V4 đạt, chưa chạy live V4 hay Device UAT. Cần hoàn thiện adapter live, kiểm tra khóa và phê duyệt riêng. [Bàn giao V4](../../reports/agent-conversation-m4.2e-contract-v4-20261213/next-implementation-handoff.md).


### 13/12/2026 · M4.2E · CV-13 IN_REVIEW

V4.1 B dừng tại QA45 do HTTP 400. Có 15 phản hồi chấm từng trường, 12 ca đủ context. 32 outbound mới. Trên 12 ca chung, F1 slot Parser 29,6%, Luna 46,7%, E2.1 55,6%. Không có exact match. Không retry, ledger đã khóa. [Báo cáo](../../reports/agent-conversation-m4.2e-v41-live-20261213/live-evaluation-summary.md).

## M4.2F · CV-13 IN_REVIEW · 13/12/2026

12/12 chuỗi QA nội bộ đạt checkpoint. Replay 15 projection, 12 ca chung, 21/22 nhãn khớp bằng luật QA. Chưa nối Spring với bộ hiểu mới, chưa nghiệm thu thiết bị. [Bàn giao offline](../../reports\agent-conversation-m4.2f-20261213/next-implementation-handoff.md).

## M4.2G · CV-13 IN_REVIEW · 13/12/2026

Đã nối Spring test với FastAPI loopback qua HTTP, dùng fake và PostgreSQL Testcontainers. M0 có 47 đạt, X8 chưa đạt, X10 thiếu thiết lập. Chưa nghiệm thu thiết bị. [Chi tiết](../../reports\agent-conversation-m4.2g-20261213/implementation.md).


## M4.2H · 13/12/2026 · CV-13 IN_REVIEW

Testcontainers, hai JVM Spring, FastAPI fake và API chat đã chạy. X8 và X10 đối chứng tách khỏi baseline. [Bằng chứng](../../reports/agent-conversation-m4.2h-20261213/implementation.md).


## M4.2I-A · 13/12/2026 · CV-13 IN_REVIEW

Đã chạy JAR QA độc lập, 8 chuỗi HTTP, hai lần restart và barrier PostgreSQL. M0 còn X8 và X10 lịch sử. [Bằng chứng](../../reports/agent-conversation-m4.2ia-20261213/implementation.md).


## M4.2I-B · 13/12/2026 · CV-13 IN_REVIEW

JAR riêng và hai worker đã kiểm A–H, khóa theo phiên bản, adapter HTTP giả và SQLite liên process. Chưa live. [Bằng chứng](../../reports/agent-conversation-m4.2ib-20261213/implementation.md).


## M4.2I-C · 13/12/2026 · CV-13 IN_REVIEW

Fake HTTP đủ 40 POST, bốn arm cùng 20 ID. JAR 16253e1a3837 đã chạy A–H, hai replica và kiểm expiry, logout, cancel. Live và thiết bị NOT RUN. [Bàn giao](../../reports/agent-conversation-m4.2ic-20261213/implementation.md).

## cv13-m42ic · STOPPED · CV-13 IN_REVIEW

IB01 count 805, generation unknown_usage. Ledger sealed, giữ 0,003248 USD. IB02–20 NOT RUN. Replay A/C đủ 20, B/D không có mẫu. [Bằng chứng](../../reports/agent-conversation-m4.2ic-20261213/live/live-evaluation-summary.md).

## M4.2I-C Recovery · 13/12/2026 · CV-13 IN_REVIEW

41 kiểm thử Recovery đạt. Ledger cũ nguyên SHA256, generation IB01 vẫn UNKNOWN. Chưa gọi provider. [Bàn giao](../../reports/agent-conversation-m4.2ic-recovery-20261213/implementation.md).

## IB01 Recovery live · 13/12/2026 · CV-13 IN_REVIEW

IB01 Recovery đã seal sau hai HTTP 200. Usage 805 + 329, schema đạt, SEMANTIC_VALIDATION_FAILED. D không replay được. [Bằng chứng](../../reports/agent-conversation-m4.2ic-recovery-20261213/live/ib01-recovery-live-result.md).


## CV-13 • M4.2I-C Recovery 2 • 13/12/2026

IN_REVIEW. QA offline đã kiểm tra mapping, PARTIAL và cầu nối Spring riêng. IB01 A–V có 13 VALID, 5 PARTIAL và 4 REJECTED theo policy. Live chưa chạy, chờ duyệt riêng IB01. [Bàn giao](../../reports/agent-conversation-m4.2ic-recovery2-20261213/next-implementation-handoff.md).

## CV-13 • Recovery 2 live IB01 • 13/12/2026

IN_REVIEW. Phiên đã khóa sau 2 POST, STOP_PARTIAL. CREATE đúng, giữ GAIN, HOME và 3 buổi/tuần. Spring replay thiếu 35 ngày dù parser có. Chặn IB02–20, ưu tiên sửa merge offline. [Bàn giao live](../../reports/agent-conversation-m4.2ic-recovery2-20261213/live/next-implementation-handoff.md).

## M4.2I-D • Hybrid • 13/12/2026

CV-13 IN_REVIEW. Replay offline giữ PARTIAL và khôi phục 35 ngày từ PlanTime. Candidate f97fe42da96a qua chuỗi 7 lượt và A–H. IB02–IB20 chưa chạy, cần phê duyệt mới. [Bàn giao](../../reports/agent-conversation-m4.2id-20261213/next-implementation-handoff.md).

## CV-13 • M4.2I-D live • 13/12/2026

IN_REVIEW. Dừng IB02 PARTIAL, 1/19, ledger sealed. IB03–20 NOT_RUN. Ưu tiên kiểm tra offline days, diet và ASK. M4.3 fake có điều kiện. [Bàn giao](../../reports/agent-conversation-m4.2id-20261213/live/next-implementation-handoff.md).


## M4.3A · 13/12/2026 · CV-13 IN_REVIEW

JAR f97fe42da96a, FastAPI fake, Metro Android và smoke PASS. Jest 47/47, contracts 22/22. Device UAT NOT RUN, ADB chưa thấy điện thoại. [Bàn giao M4.3A](../../reports/agent-conversation-m4.3a-20261213/implementation.md)


## M4.3B · 13/12/2026 · CV-13 IN_REVIEW

Smoke API và Wi-Fi PASS. PostgreSQL QA xác nhận 35 ngày, 20 buổi, Save và Apply xuyên tháng. Device UAT NOT RUN. [Chi tiết](../../reports/agent-conversation-m4.3b-20261213/next-implementation-handoff.md)


## Cập nhật sau bàn giao M4.3B

Ngày 13/12/2026, chủ dự án xác nhận đã kiểm tra trên điện thoại và chạy tốt. Ghi nhận PASS cho phần đã thử trên M4.3B offline. Chưa có kết quả riêng từng ca A–R. CV-13 IN_REVIEW. Chưa phê duyệt chạy provider thật cho M4.3B.

## M4.3C · 13/12/2026

CV-13 IN_REVIEW. JAR 9cc25c6d6ada đã qua tích hợp offline, kiểm soát lỗi, Wi-Fi smoke và preflight. Mobile adapter đọc lại 07:30 và 08:15 sau sửa tay, sửa chat và Apply. C Device UAT và live NOT RUN. [Bàn giao](../../reports/agent-conversation-m4.3c-20261213/handoff.md)
