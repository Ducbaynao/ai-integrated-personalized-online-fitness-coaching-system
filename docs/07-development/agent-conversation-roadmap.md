# Nâng cấp hội thoại đa lượt của Fitness Agent

Ngày 12/12/2026 · Chủ dự án đồng ý hướng nâng cấp trong hội thoại. Phạm vi đầu tiên là tạo và sửa giáo án cá nhân bằng tiếng Việt. [Kế hoạch triển khai](agent-conversation-plan.md) · [Tiến độ và bằng chứng](agent-conversation-progress.md) · [Roadmap workflow trước đó](agent-workflow-extension-roadmap.md)

## Kết quả người dùng cần thấy

Học viên nói “Tạo giáo án giảm cân trong 2 tuần cho tôi”, tiếp “Bắt đầu từ tuần sau”, rồi “Tôi chỉ có thể tập ở nhà”. Agent giữ mục đích giảm cân, thời lượng 14 ngày và cả tập lẫn ăn. Agent cập nhật mốc bắt đầu và địa điểm trên cùng yêu cầu, chỉ hỏi thông tin thực sự thiếu. Nếu chưa biết dụng cụ, có thể hỏi “Ở nhà bạn có dụng cụ gì?”. Nếu đã biết có tạ, không hỏi lại. Người dùng có thể gõ hoặc bấm lựa chọn.

Mốc kiểm thử dùng ngày địa phương 12/12/2026, tuần bắt đầu thứ Hai. Khoảng mong đợi là 14–27/12, lưu dạng [14/12, 28/12). Đây là dữ liệu mẫu. Khi chạy thật lấy múi giờ, ngày và đầu tuần từ TimeContext. Nếu thiếu mốc, giữ thời lượng và áp dụng chính sách đã cấu hình hoặc hỏi riêng ngày bắt đầu. Không tự đổi Fitness Goal khi người dùng nêu mục đích của giáo án.

## Bằng chứng khiến phạm vi thay đổi

Đối chiếu ảnh người dùng và trạng thái đọc từ dev ngày 12/12, UTC+7. Không lưu ID, nội dung hồ sơ hay ảnh cá nhân ở đây.

| Giờ | Quan sát trước nâng cấp | Điều phải kiểm chứng |
|---|---|---|
| 17:54:24 | Cụm “cho tôi trong 2 tuần” vào PLAN_RANGE_CREATE, NEEDS_INPUT, revision 1 | Cách nói tương đương cho cùng ý định và thời lượng |
| 17:54:35 | CLARIFY thất bại với WF_GENERATOR_OUTPUT_INVALID | Xác định nhánh validation cụ thể. Mã chung chưa cho biết lỗi trường nào |
| 17:55:02 | Trả lời tập ở nhà nhận RULE_BLOCKED, lượt không gắn draft | Phân biệt trả lời câu hỏi với yêu cầu mới, giữ trạng thái sau lỗi |
| 17:55:26 | Đổi vị trí “cho tôi” nhận UNSUPPORTED_COMPOUND_PERIOD | Nhận thời lượng ở mọi vị trí mà không nuốt mốc thời gian khác |
| 17:55:42 | “Bắt đầu từ tuần sau” nhận RULE_BLOCKED, không gắn draft | Nối tiếp được cả lúc đang hỏi ngày mà chưa có draft |

Các lượt từ chối chưa chứng minh lỗi nằm ở model hay một quy tắc an toàn cụ thể. Cần ghi nhận nhánh định tuyến và quyết định kiểm tra trước khi thay model hoặc sửa rào chắn.

## Lộ trình theo kết quả

| Mốc | Hạng mục | Điều kiện chuyển mốc |
|---|---|---|
| M0 · Tái hiện | CV-01–02 | Có kiểm thử thất bại trên bản cũ và truy vết phân biệt lỗi định tuyến, sinh kế hoạch, xác thực, hiển thị |
| M1 · Hiểu ngày và giữ ngữ cảnh | CV-03–05 | Hai cách nói đều là 14 ngày. Trả lời ngày, địa điểm và dụng cụ nối tiếp đúng trong cùng cuộc trò chuyện dù chưa có draft |
| M2 · Hiểu câu tự nhiên | CV-06–08 | Trích xuất nhiều thông tin, sửa ý, đổi chủ đề, hỏi lại khi mơ hồ. Câu rõ không phát sinh thêm lượt model để phân loại |
| M3 · Tạo, sửa và phục hồi | CV-09–11 | Sửa đúng phần được yêu cầu, lỗi sinh có thể thử lại, Mobile giữ câu trả lời và hiển thị đúng nguyên nhân |
| M4 · Nghiệm thu | CV-12–14 | Có kết quả hồi quy, đánh giá model và thiết bị, số đo chi phí cùng phương án quay lui |

Thứ tự ưu tiên là M0 → M1 → M2 → M3 → M4. Sau M0 có thể xử lý lỗi generator và thông báo song song với M1. Phải thử lại toàn bộ chuỗi sau khi tích hợp.

## Ranh giới và quyết định

- Mở rộng workflow hiện tại. Giữ một giáo án, một kho và quyền xác nhận của người dùng. Tạo giáo án chung gồm tập và ăn, yêu cầu riêng chỉ sinh phần được hỏi. Lưu và Apply tách biệt. [Hợp đồng hiện hành](../08-ai/agent-workflow-extension-contracts.md) tiếp tục điều khiển REPLACE_ALL và bảo vệ lịch sử.
- Spring xác định quyền, thời gian, trạng thái và dữ liệu được ghi. Model đề xuất cách hiểu. Không cho câu tự nhiên, kể cả “đồng ý”, tự kích hoạt thao tác ghi khi chưa xác định duy nhất đối tượng và xác nhận hợp lệ. Không mở rộng quyền Trainer, đổi mục tiêu, tự đặt lịch hay tạo bộ nhớ xuyên tài khoản.
- Chưa chốt đổi model, ngân sách, ngưỡng phát hành hoặc schema mới. WF-O01/03/04/06b dùng nhánh hỏi lại khi cần. WF-O05 điều khiển đánh giá trả phí. Không để các mục này chặn tái hiện offline.
- Đợt này có bảng riêng. 28/32 là số việc kỹ thuật của đợt trước. WF-29 nhận kết quả hội thoại và UAT, WF-30 nhận số đo và thử tắt tính năng, WF-31 quyết định phát hành dựa trên bằng chứng.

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

CV-13 TODO. Chờ xác minh trần token và quyền QA trước smoke. CV-14 TODO. [Bằng chứng](../../reports/agent-conversation-m4.2c-20261213/implementation.md)

## M4.2D · 13/12/2026

CV-13 IN_REVIEW. Tách ba chế độ OFF, SHADOW, ASSIST trong QA. Đánh giá mở rộng và Device UAT còn chờ. [Bàn giao](../../reports/agent-conversation-m4.2d-20261213/implementation.md).

## M4.2E · 13/12/2026

CV-13 IN_REVIEW. Đã khóa 20 ca và kiểm thử offline runner cv13-v3. Hybrid không kích hoạt semantic trong 20 snapshot, bốn ca thiếu context. LIVE NOT RUN, chờ phê duyệt riêng. [Bàn giao](../../reports/agent-conversation-m4.2e-20261213/next-implementation-handoff.md).

### M4.2E · LIVE STOPPED · 13/12/2026

CV-13 IN_REVIEW. Đã khóa phiên sau QA02, 2 request và 1 lỗi validation v3. Không có phản hồi đủ điều kiện chấm. [Báo cáo](../../reports/agent-conversation-m4.2e-20261213/live-stop-report.md).


### 13/12/2026 · M4.2E · CV-13 IN_REVIEW

Recovery B v3 dừng sau 5 ca, 2 lỗi ngữ nghĩa và 3 lỗi contract liên tiếp. V4 và E2 chỉ QA offline. 74 test V4 đạt, chưa chạy live V4 hay Device UAT. Cần hoàn thiện adapter live, kiểm tra khóa và phê duyệt riêng. [Bàn giao V4](../../reports/agent-conversation-m4.2e-contract-v4-20261213/next-implementation-handoff.md).


### 13/12/2026 · M4.2E · CV-13 IN_REVIEW

V4.1 B dừng tại QA45 do HTTP 400. Có 15 phản hồi chấm từng trường, 12 ca đủ context. Chưa mở 40 ca, Backend ASSIST, Device UAT hoặc production. Chỉ đề xuất kiểm thử nhiều lượt bằng dữ liệu giả sau khi củng cố kiểm tra đích và phủ định. [Báo cáo](../../reports/agent-conversation-m4.2e-v41-live-20261213/live-evaluation-summary.md).

## M4.2F · CV-13 IN_REVIEW · 13/12/2026

M4.2G chỉ đề xuất tích hợp trong môi trường QA tách biệt. Cần kiểm tra quyền, revision và phạm vi trước khi thử trên thiết bị. [Bàn giao offline](../../reports\agent-conversation-m4.2f-20261213/next-implementation-handoff.md).

## M4.2G · CV-13 IN_REVIEW · 13/12/2026

Giai đoạn tiếp theo cần kiểm tra quyền và trạng thái qua restart toàn hệ thống, chốt ngữ nghĩa nhiều thao tác trước đánh giá độc lập. [Chi tiết](../../reports\agent-conversation-m4.2g-20261213/implementation.md).


## M4.2H · 13/12/2026 · CV-13 IN_REVIEW

M4.2I cần khóa contract và budget mới trước live. Tách module QA độc lập trước Mobile. [Bằng chứng](../../reports/agent-conversation-m4.2h-20261213/implementation.md).


## M4.2I-A · 13/12/2026 · CV-13 IN_REVIEW

M4.2I-B chuẩn bị offline. Đóng khoảng trống resolver, quyền và ledger trước live hoặc Mobile. [Bằng chứng](../../reports/agent-conversation-m4.2ia-20261213/implementation.md).


## M4.2I-B · 13/12/2026 · CV-13 IN_REVIEW

Giữ live và Mobile NO-GO đến khi xác minh chi phí, dispatch, reviewer và phiên thiết bị. [Bằng chứng](../../reports/agent-conversation-m4.2ib-20261213/implementation.md).


## M4.2I-C · 13/12/2026 · CV-13 IN_REVIEW

Cổng live chờ phê duyệt mới cho 20 tình huống. Backend QA đã kiểm phiên và hủy. Thiết bị cần kênh giới hạn và cơ chế nhận phiên. [Bàn giao](../../reports/agent-conversation-m4.2ic-20261213/implementation.md).

## cv13-m42ic · STOPPED · CV-13 IN_REVIEW

Dừng live. Chưa đưa model vào Interactive QA hoặc Mobile. Giữ nguyên holdout. [Bằng chứng](../../reports/agent-conversation-m4.2ic-20261213/live/live-evaluation-summary.md).

## M4.2I-C Recovery · 13/12/2026 · CV-13 IN_REVIEW

Đã tách bằng chứng usage khỏi kiểm semantic. Chưa đủ căn cứ mở rộng hoặc tích hợp model vào Mobile. [Bàn giao](../../reports/agent-conversation-m4.2ic-recovery-20261213/implementation.md).

## IB01 Recovery live · 13/12/2026 · CV-13 IN_REVIEW

Tạm dừng IB02–IB20. Không đổi kiến trúc theo một lỗi validation. Mobile QA fake cần phạm vi riêng. [Bằng chứng](../../reports/agent-conversation-m4.2ic-recovery-20261213/live/ib01-recovery-live-result.md).


## CV-13 • M4.2I-C Recovery 2 • 13/12/2026

IN_REVIEW. QA offline đã kiểm tra mapping, PARTIAL và cầu nối Spring riêng. IB01 A–V có 13 VALID, 5 PARTIAL và 4 REJECTED theo policy. Live chưa chạy, chờ duyệt riêng IB01. [Bàn giao](../../reports/agent-conversation-m4.2ic-recovery2-20261213/next-implementation-handoff.md).

## CV-13 • Recovery 2 live IB01 • 13/12/2026

IN_REVIEW. Phiên đã khóa sau 2 POST, STOP_PARTIAL. CREATE đúng, giữ GAIN, HOME và 3 buổi/tuần. Spring replay thiếu 35 ngày dù parser có. Chặn IB02–20, ưu tiên sửa merge offline. [Bàn giao live](../../reports/agent-conversation-m4.2ic-recovery2-20261213/live/next-implementation-handoff.md).

## M4.2I-D • Hybrid • 13/12/2026

CV-13 IN_REVIEW. Replay offline giữ PARTIAL và khôi phục 35 ngày từ PlanTime. Candidate f97fe42da96a qua chuỗi 7 lượt và A–H. IB02–IB20 chưa chạy, cần phê duyệt mới. [Bàn giao](../../reports/agent-conversation-m4.2id-20261213/next-implementation-handoff.md).

## CV-13 • M4.2I-D live • 13/12/2026

IN_REVIEW. Dừng IB02 PARTIAL, 1/19, ledger sealed. IB03–20 NOT_RUN. Ưu tiên kiểm tra offline days, diet và ASK. M4.3 fake có điều kiện. [Bàn giao](../../reports/agent-conversation-m4.2id-20261213/live/next-implementation-handoff.md).


## M4.3A · 13/12/2026 · CV-13 IN_REVIEW

Đã triển khai Mobile QA riêng qua USB với màn ChatGiHiHi hiện có. Chờ Device UAT trước khi xem xét live. [Bàn giao M4.3A](../../reports/agent-conversation-m4.3a-20261213/implementation.md)


## M4.3B · 13/12/2026 · CV-13 IN_REVIEW

Có bản tương tác offline với generator QA, kho và lịch. Chưa nghiệm thu đủ, chưa bật live. [Chi tiết](../../reports/agent-conversation-m4.3b-20261213/next-implementation-handoff.md)

## M4.3C · 13/12/2026

CV-13 IN_REVIEW. C đã có job QA và generation HTTP giả lập. M4.3D đề nghị thử một khối tập sau phê duyệt riêng. Chưa bật live hoặc ASSIST. [Bàn giao](../../reports/agent-conversation-m4.3c-20261213/handoff.md)
