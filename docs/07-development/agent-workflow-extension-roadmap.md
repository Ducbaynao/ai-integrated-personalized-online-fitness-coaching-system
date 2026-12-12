# Roadmap mở rộng agent theo workflow

**12/12/2026 · 28/32 công việc hoàn tất kỹ thuật.** WF-04 đang rà soát, WF-29–31 đang thực hiện. Ưu tiên tiếp theo là [hội thoại đa lượt](agent-conversation-roadmap.md) · [kế hoạch triển khai](agent-conversation-plan.md) · [tiến độ riêng](agent-conversation-progress.md).
**Yêu cầu:** [Đặc tả](../08-ai/agent-workflow-extension-spec.md) · **Theo dõi:** [Tiến độ](agent-workflow-extension-progress.md) · **Kiểm chứng:** [Nghiệm thu](agent-workflow-extension-acceptance.md).

Roadmap dành cho chủ dự án và người thực hiện nâng cấp. Mỗi milestone bàn giao một khả năng kiểm chứng được; phần đã có trong source là đầu vào tái sử dụng, không tính thành tiến độ của chức năng mới. Các chức năng này mở rộng ngoài roadmap Phase 2–4 ban đầu, không đổi coaching authority.

## 1. Thứ tự triển khai

| Mốc | Kết quả bàn giao | Phụ thuộc | Gate chuyển bước |
|---|---|---|---|
| WF-M0 Khảo sát và hợp đồng | Inventory hiện tại, quyết định còn mở, contract và thiết kế dữ liệu tương thích | Không | G0: đủ contract cho phần sắp làm, không xung đột source/domain |
| WF-M1 Workflow nền | Thời gian tin cậy, draft có version, resume, xác nhận rõ, đo calls/tokens | M0 | G1: ngày rõ, quyền, revision, retry/cancel và persistence qua test |
| WF-M2 Ảnh và bổ sung bài | Nhận diện → chọn CATALOG/CUSTOM → patch một ngày → lưu kho | M1 | G2: không trùng, không mất ngày khác, không sửa lịch hoạt động |
| WF-M3 Nhập phiếu InBody | Đọc ảnh → sửa nháp → xác nhận lưu report; mapping dữ liệu có kiểm tra | M1 | G3: đúng schema, quyền, version, nguồn và không trộn phiếu |
| WF-M4 Giáo án nhiều ngày | Cá nhân hóa theo context; lưu được ngày 31 và nhiều tháng | M2, dữ liệu hợp lệ từ M3 hoặc nguồn measurement hiện có | G4: khoảng ngày đúng, luật domain, kho tương thích, giữ quyền Apply |
| WF-M5 Dinh dưỡng | Gợi ý hoặc thực đơn theo phạm vi WF-O02; tính toán và decision riêng nếu có target mới | M4, quyết định WF-O02 | G5: target/plan/actual tách biệt, phép tính và quyền đúng |
| WF-M6 Nghiệm thu và vận hành | Regression, model evaluation, UAT, báo cáo credit, flag và rollback | Các mốc trong scope phát hành | G6: đủ evidence cho scope được công bố |

Thứ tự khuyến nghị cho một người thực hiện: M0 → M1 → M2 → M3 → M4 → M5 → M6. M2 và M3 chỉ làm song song khi có người phụ trách riêng và contract nền đã ổn định. Không yêu cầu dùng nhiều agent.

Chưa ấn định ngày hoàn thành vì chưa có owner, năng lực thực hiện và phạm vi dinh dưỡng cuối cùng. Sau M0, người thực hiện ước lượng từng task, ghi ngày dự kiến/thực tế vào tracker. Không chuyển các ngày trống thành deadline mặc định.

## 2. Gói công việc và tiêu chí bàn giao

### WF-M0 Khảo sát và hợp đồng

- WF-01: rà source, Git status, hợp đồng, migration và chức năng cũ; chỉ ra phần dùng lại/phần thiếu.
- WF-02: thiết kế intent/workflow/draft/decision, error codes, ownership và API; tách workflow state với AI Run.
- WF-03: chốt dữ liệu giáo án có mốc ngày và tương thích mẫu 30 ngày; mapping Apply, ngày 31, nhiều tháng.
- WF-04: ghi quyết định WF-O01–O05, chia phần có thể làm độc lập và phần phải chờ.

Đầu ra: contract reviewable, sơ đồ dữ liệu/luồng, danh sách forward migrations dự kiến và inventory source references. Chưa chạy migration trên DB đang dùng.

### WF-M1 Workflow nền

- WF-05: TimeContext do Spring cấp, clock có thể inject khi test; freeze thời gian của request cho retry.
- WF-06: parser ngày/khoảng thời gian; xử lý mơ hồ bằng clarification; calendar semantics theo quyết định.
- WF-07: lưu draft/context/revision và reference tới ảnh; resume sau restart, kiểm owner và erasure.
- WF-08: deterministic Accept/Edit/Reject/Cancel, idempotency receipts và stale revision conflict.
- WF-09: router code-first, fallback hiểu intent có kiểm schema; metrics và budget từng step.

Đầu ra: một workflow giả lập chạy xuyên UI/API/data có thể tạo, sửa và xác nhận nháp mà không gọi LLM để lưu. Lưu draft không được làm thay đổi domain đích.

### WF-M2 Ảnh và bổ sung bài

- WF-10: nối vision open-vocabulary hiện có vào structured conversation context; reuse có kiểm quyền.
- WF-11: khớp CATALOG/alias/biến thể; CUSTOM không có ID thư viện; ảnh mơ hồ phải hỏi.
- WF-12: chọn nguồn, patch ngày và dedup bằng code; giữ nguyên phần ngoài yêu cầu.
- WF-13: UI preview/diff/edit và thông báo no-op; hỏi giờ/thông số còn thiếu.
- WF-14: xác nhận tạo template trong kho qua backend, receipts, flags; không gọi save/apply lịch.

Đầu ra: demo “ảnh → bài này vào ngày mai → xem nháp → chấp nhận → thấy trong kho”; so sánh DB trước/sau chứng minh lịch hoạt động và thư viện không bị sửa.

### WF-M3 Nhập InBody

- WF-15: hợp đồng trích xuất theo schema InBody chung, trường chưa đọc được và provenance.
- WF-16: vision adapter, validate/normalize đơn vị, ngày đo, field và ảnh không đúng loại.
- WF-17: UI sửa từng trường, xem ảnh nguồn và diff; phân biệt phiếu mới với cập nhật phiếu.
- WF-18: xác nhận qua InBody domain command; kiểm version/retry, không xóa trường do OCR thiếu.
- WF-19: cổng đọc chỉ số hợp lệ cho context; mapping report/measurement, không tạo trùng hay bỏ quality state.

Đầu ra: ảnh phiếu → bản nháp sửa được → xác nhận lưu → tải lại đúng bản đã xác nhận. Chưa xác nhận thì InBody thật không đổi.

### WF-M4 Giáo án nhiều ngày

- WF-20: Context Builder lấy mục tiêu, measurement, continuity, thiết bị, availability và quyền theo scope.
- WF-21: generator theo khoảng ngày, có/không có bài từ ảnh; hỏi thiếu input bắt buộc.
- WF-22: validator cho từng ngày/bài/thiết bị/hồi phục, reference và budget; không chỉ tăng giới hạn F02.
- WF-23: kho và Mobile hỗ trợ range, nhiều tháng, ngày 31; compatibility/migration test cho mẫu cũ.
- WF-24: vòng sửa nháp theo yêu cầu; accept lưu kho, regression cho Apply riêng và HUMAN_COACH.

Đầu ra: giáo án 7/10/15 ngày và một tháng có range cụ thể; ảnh có thể là ràng buộc đầu vào. Phạm vi “nửa tháng” theo quyết định WF-O03. Không tuyên bố giá trị y khoa từ test schema.

### WF-M5 Dinh dưỡng

- WF-25: context target/preferences/allergy/scope; thống nhất output đúng lựa chọn WF-O02.
- WF-26: gợi ý/thực đơn theo ngày, Food DB matching và tính toán bằng code; uncertainty rõ.
- WF-27: UI preview dinh dưỡng và tests target/actual; nếu chọn target mới, thêm proposal/confirmation riêng.

Đầu ra: phần dinh dưỡng đi cùng giáo án được kiểm tra, không tự tạo Food Log hoặc kích hoạt target. Không tự mặc định toàn bộ nhánh sinh target mới nằm trong scope.

### WF-M6 Nghiệm thu và vận hành

- WF-28: hoàn thiện unit/integration/contract/regression và DB migration/compatibility evidence.
- WF-29: evaluation ảnh/giáo án, UAT thiết bị thật, mẫu thử đã loại thông tin nhạy cảm.
- WF-30: đo credit/latency/cache, so với baseline tương đương; chốt budget/flags/rollback.
- WF-31: rà quyền/erasure/concurrency và bàn giao runbook, open issues, version và quyết định phát hành.

Đầu ra: acceptance matrix có evidence, báo cáo giới hạn còn lại và hướng dẫn bật/tắt. Tách kết quả offline/mock, live model và UAT; không dùng một loại thay cho loại khác.

## 3. Mẫu thực hiện một task

1. Đọc đặc tả, task và acceptance IDs liên quan; kiểm trạng thái Git và hướng dẫn component.
2. Ghi owner, reviewer, trạng thái IN_PROGRESS, ngày bắt đầu và source baseline; không sửa thay đổi không liên quan.
3. Chốt contract trước phần code phụ thuộc; migration mới theo thứ tự thực tế, không sửa applied migration.
4. Làm lát cắt UI → API → domain/data → response; không chỉ tạo tool stub rồi báo xong.
5. Chạy kiểm thử đúng phạm vi, ghi lệnh, kết quả và evidence đã loại dữ liệu riêng tư.
6. Chuyển IN_REVIEW; reviewer kiểm acceptance. Chỉ DONE khi đủ đầu ra và evidence.
7. Cập nhật tracker, nhật ký phiên, blocker và bước tiếp. Git write/deploy vẫn cần yêu cầu riêng đúng thao tác.

## 4. Gợi ý bắt đầu phiên triển khai

> Đọc AGENTS.md và các hướng dẫn component, sau đó đọc agent-workflow-extension-spec.md, roadmap, progress và acceptance. Thực hiện task WF-xx theo tracker, giữ nguyên các thay đổi đang có. Agent chỉ tạo đề xuất; Accept giáo án chỉ lưu kho, Accept InBody mới ghi report. Cập nhật tracker và evidence sau khi làm. Không tự commit/push, triển khai hoặc chạy đánh giá trả phí ngoài ngân sách đã cho phép.

Thay WF-xx bằng task thực tế. Bắt đầu bằng WF-01; chưa bắt đầu M2/M3 trước khi contract nền cần dùng đã đủ rõ.
