# Gói quyết định, Phạm vi bản đầu và Readiness (WF-04)

**Ngày:** 08/12/2026 (UTC+7) · **Task:** WF-04 (Milestone WF-M0)  
**Rà soát ngày 12/12/2026 · IN_REVIEW.** [Nhật ký quyết định hiện hành](agent-workflow-extension-progress.md) thay thế trạng thái lịch sử ngày 08/12 bên dưới. WF-O02 đã chốt L2. WF-O06a đã chốt chọn ngày bắt đầu, hỗ trợ tháng tương lai. Chủ dự án chọn giáo án chung mặc định gồm tập và ăn, bổ sung trên cùng bản nháp, Apply thay cả hai phần kế hoạch cá nhân trong phạm vi xác nhận, kể cả ngày trống. [Hợp đồng](../08-ai/agent-workflow-extension-contracts.md) áp dụng cả với giáo án cũ.

Còn O01, O03, O04, O05 và O06b về giờ tập. Mục 6 dưới đây là bộ câu hỏi ban đầu.
**Tài liệu liên quan:** [Đặc tả](../08-ai/agent-workflow-extension-spec.md) · [Hợp đồng WF-02](../08-ai/agent-workflow-extension-contracts.md) · [Thiết kế kho WF-03](../08-ai/agent-workflow-extension-planner-design.md) · [Inventory WF-01](agent-workflow-extension-inventory.md) · [Roadmap](agent-workflow-extension-roadmap.md) · [Tiến độ](agent-workflow-extension-progress.md) · [Nghiệm thu](agent-workflow-extension-acceptance.md)

---

## 1. Tóm tắt Phạm vi Bản đầu (Đợt 1 — Đề xuất)

Để bàn giao giá trị sớm và kiểm soát rủi ro/chi phí, đề xuất bản đầu tập trung vào **lát cắt dọc hoàn chỉnh**:

> **Ảnh bài tập → Nhận diện (trong/ngoài thư viện) → Tham chiếu "bài này" → Ngày cụ thể → Bản nháp không trùng, giữ nguyên phần khác → Người dùng chỉnh sửa/xác nhận → Lưu kho.**

### Phần bắt buộc có trong Đợt 1 (xuyên UI → API → Domain → DB)
- **Nền tảng (`WF-M1`: `WF-05`–`WF-09`):** `TimeContext` đóng băng theo request/retry, parser ngày rõ (không phụ thuộc `WF-O01`/`O03`/`O04`), `WorkflowDraft` + `revision` persistent trong PostgreSQL, `PATCH`/`clarify`/`decision` idempotent, cancel/late-completion guard, router code-first & step metrics.
- **Ảnh & Bổ sung 1 ngày (`WF-M2`: `WF-10`–`WF-14`):** Lưu `RecognitionContextItem` để hiểu `"bài này"`, đối chiếu `CATALOG`/`CUSTOM` (không thêm bài vào thư viện), patch 1 ngày & dedup bằng code, UI preview/diff/edit, `ACCEPT` chỉ gọi `saveTemplate` lưu vào kho.
- **Kho giáo án (`WF-03` phần lõi):** Lưu/đọc được `DATED_RANGE` (`schemaVersion=2`) cho ngày cụ thể (gồm ngày 31) và giữ nguyên tương thích `LEGACY_30_DAY`.

### Phần phân sang các đợt tiếp theo (không bỏ yêu cầu, chỉ chia đợt)
- **Đợt 1 (hoãn khỏi lát cắt đầu):** `REPLACE_RANGE`, `SHIFT_START_DATE` (dời mốc Apply), và các cụm ngày mơ hồ nếu chưa chốt `WF-O01`/`O03`/`O04` (hiển thị câu hỏi chọn rõ).
- **Đợt 2 (`WF-M3`: `WF-15`–`WF-19`):** Trích xuất ảnh phiếu InBody → UI sửa từng trường/diff → Confirm mới ghi `inbody_reports` → cổng mapping sang `Measurement`.
- **Đợt 3 (`WF-M4`: `WF-20`–`WF-24`):** Context Builder đa nguồn → sinh giáo án nhiều ngày (7/10/15 ngày, 1 tháng) → validator từng ngày → Apply đa tháng (`KEEP_DATES` + `MERGE`, tùy chọn `REPLACE_RANGE`/`SHIFT_START_DATE`).
- **Đợt 4 (`WF-M5`: `WF-25`–`WF-27`):** Gợi ý dinh dưỡng/thực đơn theo `WF-O02`.
- **Đóng gói (`WF-M6`: `WF-28`–`WF-31`):** Regression tổng, model eval, UAT thiết bị thật, chốt cap/flags/rollback.

---

## 2. Bảng Quyết định (`WF-O01` – `WF-O06b`)

| ID | Nhóm & Câu hỏi (ngôn ngữ người dùng) | Các lựa chọn | Khuyến nghị & Lý do | Ví dụ hành vi cụ thể | Task ảnh hưởng | Chặn Đợt 1 / Nền? | Trạng thái / Trả lời / Ngày / Người quyết định |
|---|---|---|---|---|---|---|---|
| **WF-O01** | **A. Thời gian:** Khi người dùng nói *"lập giáo án 10 ngày"* hoặc *"1 tháng"* mà không nói bắt đầu từ tháng nào, mặc định bắt đầu từ mùng 1 tháng hiện tại hay mùng 1 tháng sau? | **L1:** Hỏi lại người dùng chọn tháng (không đoán).<br>**L2:** Mặc định mùng 1 tháng hiện tại.<br>**L3:** Mặc định mùng 1 tháng kế tiếp. | **Khuyến nghị L1** (hoặc L3 nếu muốn có mặc định). Tháng hiện tại có thể chứa ngày đã qua (không Apply được lịch quá khứ, chỉ lưu tham khảo); hỏi rõ tránh tạo nhầm 1 tháng. | Tại `2026-12-07`, nói *"1 tháng"*: L1 hiện 2 nút `01/12–31/12/2026` (lưu ý có ngày đã qua) và `01/01–31/01/2027`. | `WF-06`, `WF-21` | **Không** chặn nền hoặc ngày rõ (`"ngày mai"`, `"10/12"`). Chặn mặc định không nêu mốc. | `OPEN` / — / — / — |
| **WF-O03** | **A. Thời gian:** Cụm *"nửa tháng"* nghĩa là 15 ngày liên tiếp kể từ mốc bắt đầu, hay nửa đầu/nửa sau của tháng lịch (1–15 / 16–hết tháng)? | **L1:** 15 ngày liên tiếp từ `startDate` (`endExclusive = startDate + 15d`).<br>**L2:** Nửa tháng lịch (ngày 1–15 hoặc 16–cuối tháng).<br>**L3:** Hỏi lại mỗi lần gặp *"nửa tháng"*. | **Khuyến nghị L1.** Nhất quán với biểu diễn `[startDate, endExclusive)` và không phụ thuộc tháng 28/30/31 ngày. | Từ `2026-12-10`, *"nửa tháng"* theo L1 là `10/12–24/12/2026` (`endExclusive = 2026-12-25`, 15 ngày). | `WF-06`, `WF-21` | **Không** chặn Đợt 1 (`WF-M1`/`M2`). Chặn nhánh parser *"nửa tháng"*. | `OPEN` / — / — / — |
| **WF-O04** | **A. Thời gian:** Khi người dùng yêu cầu *"1 tháng từ ngày 31"* (ví dụ 31/01) mà tháng sau không có ngày 31, ngày kết thúc tính thế nào? | **L1:** Cộng 1 tháng và clamp ngày cuối tháng sau: hết `28/02` (năm không nhuận) tức `endExclusive = 01/03`, hoặc hết `29/02` (năm nhuận) tức `endExclusive = 01/03`.<br>**L2:** Dùng `endExclusive = 28/02` (tức chỉ bao gồm hết `27/02`, giữ đúng 28 ngày từ 31/01).<br>**L3:** Luôn cố định 30 ngày (`startDate + 30d`). | **Khuyến nghị L1.** Dùng `LocalDate.plusMonths(1)` rồi lấy hết ngày cuối tháng sau (`28/02` → `endExclusive = 2027-03-01`; `29/02` → `endExclusive = 2028-03-01`), hiển thị rõ `inclusiveEndDate` trên UI. Phân biệt rõ `endExclusive = 28/02` (hết `27/02`) với *"bao gồm hết 28/02"* cần `endExclusive = 01/03`. | `2027-01-31` + 1 tháng: L1 gồm `2027-01-31..2027-02-28` (`endExclusive = 2027-03-01`, 29 ngày); L2 gồm `2027-01-31..2027-02-27` (`endExclusive = 2027-02-28`, 28 ngày). UI hiển thị rõ trước khi sinh. | `WF-06`, `WF-23` | **Không** chặn Đợt 1. Cần chốt trước `WF-06` hoàn tất nhánh tháng tương đối. | `OPEN` / — / — / — |
| **WF-O06a** | **B. Kho & Apply:** Có cho phép Apply giáo án `DATED_RANGE` vào tháng tương lai (trong khi giữ mẫu cũ 30 ngày chỉ Apply tháng hiện tại) không? | **L1:** Có — cho `DATED_RANGE` Apply đúng các tháng trong `[startDate, endExclusive)` (gồm tháng tương lai).<br>**L2:** Không — giữ cứng chỉ Apply tháng hiện tại cho mọi loại template. | **Khuyến nghị L1.** Nếu giữ L2, giáo án `01/01–31/01/2027` tạo vào `25/12/2026` sẽ không thể Apply cho tới tận `01/01`. Giữ nguyên hành vi legacy cho mẫu 30 ngày. | Ngày `25/12/2026` Apply giáo án `25/12/2026–03/01/2027`: L1 ghi được cả `2026-12` và `2027-01` trong 1 transaction. | `WF-03`, `WF-14`, `WF-23`, `WF-24` | Đã phê duyệt cho `DATED_RANGE` trực tiếp (thay thế phạm vi `[startDate, endExclusive)`, không mở `SHIFT_START_DATE`). | `DECIDED` / **L1** (Mở Apply `DATED_RANGE` thay thế phạm vi `[startDate, endExclusive)` trên tối đa 1 giáo án đang sử dụng/học viên qua `V91`; giữ nguyên `SHIFT_START_DATE` ngoài phạm vi) / `10/12/2026` / Chủ dự án xác nhận |
| **WF-O06b** | **B. Kho & Apply:** Có cho phép lưu giáo án `DATED_RANGE` vào kho khi chưa gán giờ tập (`time = ""`), và chỉ bắt buộc điền giờ khi Apply lên lịch không? | **L1:** Có — template `DATED_RANGE` cho phép thiếu giờ; Apply Preview yêu cầu bổ sung giờ nếu thiếu.<br>**L2:** Không — bắt buộc có giờ ngay từ lúc lưu template (như mẫu cũ). | **Khuyến nghị L1.** Phù hợp luồng AI đề xuất giáo án nhanh để người dùng lưu kho tham khảo rồi sắp giờ sau; không làm thay đổi validation mẫu 30 ngày cũ. | AI đề xuất *"Squat 4x8 vào ngày mai"* chưa có giờ: L1 cho phép `ACCEPT` lưu kho; khi bấm Apply, UI yêu cầu chọn giờ. | `WF-03`, `WF-12`, `WF-14`, `WF-23` | **Có ảnh hưởng Đợt 1** nếu Đợt 1 lưu `DATED_RANGE` thiếu giờ (nếu chưa chốt thì Đợt 1 bắt buộc hỏi giờ trước khi `ACCEPT`). | `OPEN` / — / — / — |
| **WF-O02** | **C. Dinh dưỡng:** Phần dinh dưỡng đi kèm giáo án ở bản đầu chỉ gợi ý theo Nutrition Target hiện có, hay cho phép AI đề xuất target calories/macros mới + thực đơn chi tiết từng ngày? | **L1:** Chỉ gợi ý bữa ăn/lưu ý theo Target hiện có (hoặc nêu thiếu target).<br>**L2:** Gợi ý theo Target hiện có + thực đơn chi tiết tính từ Food DB.<br>**L3:** Bao gồm cả đề xuất Target mới (có luồng Student confirm riêng). | **Khuyến nghị L1 (hoặc L2) trước**, tách L3 thành nhánh riêng. Giúp giữ đúng bất biến tách biệt target/plan/actual và không làm phình phạm vi. | Người dùng chưa có target: L1 báo thiếu target và gợi ý tạo target trước, không tự bịa số kcal. | `WF-25`, `WF-26`, `WF-27` | **Không** chặn Đợt 1, Đợt 2, Đợt 3. Chỉ chặn `WF-M5`. | `DECIDED` / **L2** (gợi ý theo Target hiện có + thực đơn từng ngày đối chiếu Food DB tính bằng code; **không** cho AI sinh/sửa strategic Target) / `09/12/2026` / Chủ dự án xác nhận trong hội thoại |
| **WF-O05** | **D. Giới hạn & Budget:** Giới hạn kỹ thuật (thời lượng giáo án tối đa, số lượt LLM, tokens, retry, kích thước ảnh) và ngân sách thử nghiệm model thật là bao nhiêu? | **L1:** Dùng cap tạm cho dev/test (xem Bảng 3) với `simulated` provider; chốt cap production & ngân sách live eval trước `WF-29`/`WF-30`. | **Khuyến nghị L1.** Tách rõ hằng số kỹ thuật do dev cấu hình với quyết định ngân sách/ngưỡng chất lượng cần chủ dự án phê duyệt. | Test tự động dùng `simulated` (0 chi phí); live eval chỉ chạy khi có ngân sách được duyệt. | `WF-09`, `WF-21`, `WF-29`, `WF-30` | **Không** chặn code Đợt 1 dùng `simulated`. **Chặn** mọi live evaluation trả phí. | `OPEN` / — / — / — |

> **Ghi chú về lựa chọn chế độ Apply (Nhóm B — cập nhật 10/12/2026):** Chủ dự án đã phê duyệt triển khai Apply cho `DATED_RANGE` theo phạm vi `[startDate, endExclusive)` dùng ngày ISO thật và timezone giáo án, thay thế nội dung trong phạm vi (bao gồm xóa bài/bữa cũ ở ngày nghỉ/ngày trống, không merge ngầm với giáo án cũ) và giữ nguyên ngày ngoài phạm vi, với tối đa một lựa chọn đang sử dụng (`fitness.monthly_planner_selections`, `V91`) mỗi học viên. `SHIFT_START_DATE` và các chế độ dời mốc/merge khác tiếp tục giữ ngoài phạm vi.
>
> **Quyết định `WF-27b` (Lưu thực đơn tham khảo độc lập — Chủ dự án xác nhận ngày 09/12/2026):** (1) Cho lưu bản thực đơn tham khảo còn `UNVERIFIED`, giữ nguyên nhãn, `findings` và cảnh báo; (2) Cho lưu nhiều bản tham khảo độc lập, kể cả chồng ngày; (3) Chưa triển khai `ACTIVE`, chọn thực đơn đang sử dụng hoặc tự áp dụng; (4) PT/agent chỉ đề xuất, học viên quyết định cuối cùng việc lưu; (5) Không tạo Food Log, không sửa Nutrition Target hoặc lịch tập. Chi tiết contract tại [contracts.md mục 12.2](../08-ai/agent-workflow-extension-contracts.md#122-contract-lưu-thực-đơn-tham-khảo-độc-lập-wf-27b--đã-chốt-phạm-vi-09122026).

---

## 3. Hiện trạng Defaults/Caps, Đề xuất Dev và Phần `UNKNOWN` (`WF-O05`)

> **Phân biệt rõ:** Cột "Cấu hình mặc định hiện có" được đọc từ `services/ai-service/app/core/config.py` và `services/backend/src/main/resources/application.yml` (không chứa secrets). **Không suy ra giá trị runtime thực tế** từ các default này.

| Tham số | Cấu hình mặc định hiện có (Config Default) | Giá trị runtime đã xác minh | Đề xuất cho Dev/Test (không phải quyền chạy live trả phí) | Ghi chú |
|---|---|---|---|---|
| **Thời lượng giáo án** | F02: `1` tuần (`durationWeeks=1`); Planner template: `30` ngày | Chỉ đọc từ source (`f02_schemas.py`, `MonthlyPlannerService`); chưa kiểm chứng runtime đầy đủ | Kho `DATED_RANGE`: cap đề xuất `31`–`90` ngày (cần chốt `WF-O05` nếu mở > 1 tháng) | Không tự nâng giới hạn F02 cũ. |
| **Kích thước ảnh tối đa** | `10 MB` (`exercise_image_max_bytes`, Spring `max-file-size: 10MB`) | Chỉ đọc từ config (`config.py`, `application.yml`); chưa kiểm chứng runtime | Giữ nguyên `10 MB` cho cả ảnh tập & ảnh InBody | Tái sử dụng pipeline upload hiện có. |
| **Model turns / Tool calls** | `maxModelTurns=5` (max `8`), `maxToolCalls=8` (max `12`), `maxSearchCalls=2` | Chỉ đọc từ schema (`schemas.py`); chưa kiểm chứng runtime | Giữ `maxModelTurns <= 5` cho workflow đơn giản | Router code-first giúp `0` turns cho edit/save. |
| **Max completion tokens** | Agent/F01: `800`; Exercise Vision: `300` | Chỉ đọc từ config (`config.py`); chưa kiểm chứng runtime | Giữ `300` cho Exercise Vision; InBody extract (94 fields) cần đo thực tế (`UNKNOWN`) | Chưa có baseline tokens cho InBody 94 fields. |
| **Timeout & Retries** | FastAPI `deadlineSeconds=45.0`; OpenAI `read_timeout=12s`, `max_retries=1`; Vision `timeout=20s`, `max_retries=2`; Spring `read-timeout-ms=25000` | Chỉ đọc từ config default; **chưa kiểm chứng runtime** | Cần đồng bộ Spring `read-timeout-ms` >= FastAPI `deadlineSeconds + 5s` tại `WF-09` | Tránh Spring cắt timeout sớm khi FastAPI còn chạy. |
| **Vision Queue / Concurrency** | `max_concurrency=2`, `max_queue_size=8`, `queue_timeout=5s` | Chỉ đọc từ config (`config.py`); chưa kiểm chứng runtime | Giữ nguyên cho dev | Chia sẻ limiter giữa Exercise Vision và InBody Vision. |
| **Chi phí / Ngân sách Live Eval** | `UNKNOWN` (chưa có bảng giá & ngân sách được duyệt) | **`UNKNOWN`** | `0 USD` trong dev/CI (dùng `simulated` provider & mock HTTP) | Cấm tự chạy live model trả phí khi chưa được cấp ngân sách. |

---

## 4. Ma trận Readiness của các Task (`WF-05` – `WF-31`)

| Trạng thái Readiness | Task IDs | Không chờ quyết định sản phẩm? | Đã đủ dependency để làm? & Lý do |
|---|---|---|---|
| **`READY` (khi duyệt mở triển khai từ `WF-02`)** | `WF-05` (TimeContext), `WF-07` (Draft/context persistence), `WF-09` (Router code-first + metrics) | Có (`WF-O01`–`WF-O06b` không chặn) | **Có** (chỉ phụ thuộc `WF-02`). **`WF-05` là task code đầu tiên khuyến nghị thực hiện.** |
| **`READY` phần lõi, `WAITING_DECISION` nhánh mơ hồ** | `WF-06` (Date parser) | Ngày rõ: Có · Cụm mơ hồ: Chờ `WF-O01`/`O03`/`O04` | **Chờ `WF-05`** cho `TimeContext`; sau `WF-05` làm ngay được ngày rõ. |
| **`WAITING_DEPENDENCY`** | `WF-08` (Accept/Edit/Reject/Cancel + receipts) | Có (`WF-O01`–`WF-O06b` không chặn) | **Chưa** — phụ thuộc `WF-07` (phải có draft/revision persistence trước). |
| **`WAITING_DEPENDENCY`** | `WF-10`, `WF-11`, `WF-12`, `WF-13`, `WF-14` (Đợt 1 — `WF-M2`) | `WF-14` lưu `DATED_RANGE` thiếu giờ cần `WF-O06b` | **Chưa** — phụ thuộc `WF-05`–`WF-09` và phần kho `WF-03`. |
| **`WAITING_DEPENDENCY`** | `WF-15`–`WF-19` (Đợt 2 — `WF-M3` InBody) | Có (`WF-O01`–`O06b` không chặn) | **Chưa** — phụ thuộc `WF-07`, `WF-08`, `WF-09`. |
| **`WAITING_DEPENDENCY` + `WAITING_DECISION`** | `WF-20`–`WF-24` (Đợt 3 — `WF-M4` Giáo án dài ngày) | Chờ `WF-O01`/`O03`/`O04`/`O06a`/`O06b` | **Chưa** — phụ thuộc `WF-M2`, `WF-19` (hoặc port measurement), `WF-03`. |
| **`WAITING_DECISION` (`WF-O02`)** | `WF-25`, `WF-26`, `WF-27` (Đợt 4 — `WF-M5` Dinh dưỡng) | Chờ `WF-O02` | **Chưa** — phụ thuộc `WF-20`/`WF-21`. |
| **`WAITING_DEPENDENCY` + `WAITING_DECISION` (`WF-O05`)** | `WF-28`–`WF-31` (`WF-M6` Nghiệm thu & Vận hành) | Chờ `WF-O05` (ngân sách/ngưỡng) | **Chưa** — phụ thuộc các mốc trong scope. |

### Tình trạng Gate G0
- **Gate `G0` vẫn `OPEN`:** Chưa đóng toàn bộ `G0` vì `WF-03` và `WF-04` đang `IN_REVIEW`, và các quyết định `WF-O01`–`WF-O06b` còn `OPEN`.
- **Readiness theo lát cắt (Slice Readiness):** Việc còn câu hỏi mở về *"nửa tháng"* (`WF-O03`) hay *dinh dưỡng* (`WF-O02`) **không** chặn việc duyệt contract nền (`WF-02`/`WF-03` phần lõi) để triển khai lát cắt Đợt 1 (`WF-05` → `WF-07` → `WF-08` → `WF-09` → `WF-M2`).

---

## 5. Checklist Điều kiện Bắt đầu Triển khai (Trước khi viết code `WF-05`)

- [ ] Chủ dự án / Reviewer duyệt `WF-02` ([Hợp đồng](../08-ai/agent-workflow-extension-contracts.md)) và `WF-03` ([Thiết kế kho](../08-ai/agent-workflow-extension-planner-design.md)).
- [ ] Phân công Owner & Reviewer cụ thể trong `agent-workflow-extension-progress.md`.
- [ ] Xác nhận phạm vi Đợt 1 (lát cắt *Ảnh → "bài này" → ngày cụ thể → sửa nháp → lưu kho*) và trả lời các câu hỏi tối thiểu ảnh hưởng Đợt 1 (đặc biệt `WF-O06b`).
- [ ] Xác nhận môi trường dev dùng `simulated` provider (0 chi phí model).

---

## 6. Danh sách Câu hỏi ngắn gửi Chủ dự án

1. **`WF-O01`:** Khi người dùng nói *"10 ngày"* hoặc *"1 tháng"* mà không nêu tháng bắt đầu, hệ thống nên **hỏi lại để người dùng chọn** (khuyến nghị), hay mặc định tháng hiện tại / tháng sau?
2. **`WF-O03`:** *"Nửa tháng"* được tính là **15 ngày liên tiếp** (khuyến nghị) hay nửa đầu/nửa sau tháng lịch?
3. **`WF-O04`:** *"1 tháng từ ngày 31"* ở tháng thiếu ngày sẽ **kết thúc vào ngày cuối tháng sau** (khuyến nghị) hay cố định 30 ngày?
4. **`WF-O06a` đã chốt.** Cho phép chọn ngày bắt đầu trong tương lai.
5. **`WF-O06b`:** Có đồng ý cho **lưu giáo án `DATED_RANGE` vào kho khi chưa gán giờ tập**, và chỉ yêu cầu bổ sung giờ khi bấm Apply không?
6. **`WF-O02` đã chốt L2.** Dùng mục tiêu hiện có và đề xuất thực đơn theo ngày.
7. **`WF-O05`:** Xác nhận ngân sách thử nghiệm model thật (Live Eval) và ngưỡng chấp nhận trước khi bước vào `WF-29`/`WF-30`.
