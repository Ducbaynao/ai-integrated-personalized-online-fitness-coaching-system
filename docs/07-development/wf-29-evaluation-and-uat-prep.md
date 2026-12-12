# Chuẩn bị WF-29: Checklist UAT Thiết bị thật & Gói đề xuất WF-O05

**Bổ sung ngày 12/12/2026.** Đưa [C01–C16](agent-conversation-plan.md) vào đánh giá hội thoại. Chạy hồi quy trên dữ liệu giả lập trước, sau đó báo cáo riêng chất lượng model và hành trình trên thiết bị tại [CV-12–14](agent-conversation-progress.md). Giữ các ca ảnh và InBody hiện có.

**Cập nhật 12/12/2026.** WF-29 đang thực hiện. AT-31 đã có xác nhận theo từng kịch bản. Chưa hoàn thành bộ đánh giá model thật.
**Liên kết:** [Tiến độ](agent-workflow-extension-progress.md) · [Nghiệm thu](agent-workflow-extension-acceptance.md) · [Quyết định WF-04](agent-workflow-extension-decisions.md) · [Manifest WF-29](../../data/evaluation/wf29-evaluation-manifest.json) · [Runner WF-29](../../services/ai-service/app/evaluation/wf29_runner.py).

> Đối chiếu [AT-31](agent-workflow-extension-acceptance.md) trước khi chạy tiếp. Ghi thiết bị, OS, build và kết quả từng ca. Luồng hiện hành dùng chung kho, cho sửa từng món và Apply cả tập lẫn ăn theo khoảng ngày. Dùng tài khoản thử nghiệm để kiểm tra xuyên tháng, đóng/mở lại app, màn hình nhỏ và chữ lớn. Không suy diễn kết quả từ các bài kiểm thử độc lập.

---

## 1. Checklist UAT Thiết bị thật (`AT-31`)

| ID | Kịch bản & Bước thao tác | Kết quả mong đợi | Trạng thái | Ghi chú thiết bị / OS / Build |
|---|---|---|---|---|
| **UAT-01** | **Camera / Chọn ảnh & quyền OS:** Từ Chatbot bấm `+ Ảnh bài tập` hoặc `+ Phiếu InBody`, thử từ chối quyền Camera/Thư viện rồi cấp lại quyền, chọn ảnh JPEG/PNG hợp lệ và thử ảnh > 10MB. | Từ chối quyền hiện thông báo hướng dẫn mở Settings không crash; cấp quyền xong chọn ảnh thành công; ảnh > 10MB hoặc sai định dạng bị chặn trước khi upload. | `NOT_RUN` | — |
| **UAT-02** | **Nhận diện bài → Ngày cụ thể → Xem/Sửa → Lưu kho:** Gửi ảnh bài tập, hỏi *"Thêm bài này vào ngày mai"*, mở `WorkflowDraftPreviewSheet`, chỉnh `sets`/`reps`/`time`, bấm `Lưu vào kho`, mở `PlannerLibrary`. | Nhận diện đúng hoặc hỏi chọn `CATALOG`/`CUSTOM`, `PATCH` tăng revision, `ACCEPT` lưu thành `SAVED_TO_LIBRARY` và thấy trong `Kho giáo án`; lịch tháng đang chạy và Actual Workout không đổi. | `NOT_RUN` | — |
| **UAT-03** | **InBody → Sửa trường → Owner Confirm:** Upload ảnh phiếu InBody rõ, mở `InbodyDraftReviewSheet`, kiểm tra ảnh nguồn, sửa 1 chỉ số và xóa 1 chỉ số, bấm `Xác nhận lưu InBody`, mở `/(app)/inbody`. | Chưa Confirm không ghi `inbody_reports`; sau Confirm lưu version mới với `provenance_json` và hiển thị đúng trên màn hình InBody; `measurements` không bị ghi ngầm. | `NOT_RUN` | — |
| **UAT-04** | **Giáo án nhiều ngày & range qua tháng:** Yêu cầu lập giáo án 10 ngày hoặc qua tháng (`28/12–05/01` hoặc `28/01–03/03`), điền `PROVIDE_RANGE_PREFERENCES`, xem tab tháng/ngày (gồm ngày nghỉ & ngày 31), sửa 1 bài, revalidate rồi lưu kho. | Tab tháng/ngày khớp `[startDate, endExclusive)` không lệch UTC; sửa làm mất hiệu lực validation cũ; revalidate (`0` LLM calls) xong mới mở `Lưu vào kho`; `PlannerLibrary` mở xem read-only và **khóa Apply**. | `NOT_RUN` | — |
| **UAT-05** | **Thực đơn L2 → Dietary Input → Sửa → Tính lại:** Yêu cầu lập thực đơn 3 ngày qua tháng, bổ sung `PROVIDE_DIETARY_PREFERENCES`, mở `NutritionMealPlanEditorCard`, sửa lượng/chọn món từ danh sách gợi ý, bấm `Tính & kiểm chứng lại`. | Tách rõ `totalsComplete` với `UNVERIFIED`; thiếu dữ liệu không thành `0`; không kết luận `"đạt target"`; **không** có nút lưu thực đơn chính thức (`nutritionMealPlanSaveEnabled=false`); không ghi `food_log_items`. | `NOT_RUN` | — |
| **UAT-06** | **Mạng lỗi / Retry / Đóng mở app / Đổi tài khoản:** Khi đang sửa hoặc gửi lệnh, bật chế độ máy bay rồi bật lại mạng để retry; kill app mở lại draft; đăng xuất và đăng nhập tài khoản khác hoặc đổi `STUDENT`/`TRAINER`. | Retry giữ `commandKey` không nhân đôi revision; mở lại app khôi phục đúng revision; đổi tài khoản/capability xóa sạch state draft cũ không rò dữ liệu giữa tài khoản. | `NOT_RUN` | — |
| **UAT-07** | **Capability disabled / Quyền bị thu hồi (`403`) / Conflict (`409`):** Tắt feature flag trên server; thu hồi quyền coaching; sửa draft từ tab/phiên khác để tạo `409 WF_REVISION_CONFLICT`. | Flag tắt hiện thông báo rõ; `403` chặn truy cập không hiển thị dữ liệu cũ; `409` giữ nguyên local edit và hiện nút `Tải lại bản mới nhất`. | `NOT_RUN` | — |

---

## 2. Cấu hình Model / Provider Hiện tại (Chưa tự đổi)

Đọc từ [config.py](file:///D:/Projects/ai-integrated-personalized-online-fitness-coaching-system/services/ai-service/app/core/config.py):

| Luồng WF-29 | Provider mặc định | Model cấu hình hiện tại | `max_completion_tokens` | Timeout / Retry |
|---|---|---|---|---|
| **A. Exercise Image Vision** | `auto` (theo `f01_provider="simulated"`) | `gpt-4.1-mini-2025-04-14` (`detail="high"`) | `300` | `20s` / `2` retries |
| **B. InBody Vision Extract** | `auto` (theo `f01_provider="simulated"`) | `gpt-4.1-mini-2025-04-14` (`detail="high"`) | `2500` | `25s` / `2` retries |
| **C. Plan Range Generate** | `auto` (theo `f02_provider="simulated"`) | `gpt-4o-mini-2024-07-18` | `2500` | `25s` / `1` retry |
| **D. Nutrition Meal Plan** | `auto` (theo `f02_provider="simulated"`) | `gpt-4o-mini-2024-07-18` | `2500` | `25s` / `1` retry |

---

## 3. Gói Đề xuất Duyệt Ngân sách & Ngưỡng `WF-O05` (PROPOSED — Chưa phê duyệt)

> **Lưu ý:** Toàn bộ con số dưới đây là **PROPOSED** để chủ dự án xem xét phê duyệt trước khi chạy live evaluation. Không dùng các ngưỡng này để tự kết luận đạt chuẩn production.

### 3.1 Phạm vi Pilot đề xuất (Đợt 1 Live Eval — `wf29-runner-v2`)
- **Điều kiện tiên quyết để runner mở `live` mode:** `live_opt_in=True`, `wf_o05_approved=True`, `OPENAI_API_KEY` hợp lệ và `pricing_basis` được cung cấp đầy đủ (input + image + output token rates theo model và ngày hiệu lực; nếu thiếu trả `COST_BUDGET_UNVERIFIABLE` với `0` HTTP calls).
- **Số lượng case đề xuất:** Tổng **40 cases** có quyền sử dụng & đã khử PII (chia ~10 cases/luồng: 6 `DEVELOPMENT` + 4 `HOLDOUT` đã có nhãn `APPROVED`; không dùng holdout chưa duyệt cho nghiệm thu chất lượng).
- **Giới hạn kỹ thuật đề xuất cho 1 lượt chạy Pilot (`EvalBudgetConfig`):**
  - `wf_o05_approved`: `true` *(chỉ bật sau khi chủ dự án duyệt gói này)*
  - `approved_pilot_scope`: `"WF29_PILOT_40_CASES_DEV_AND_APPROVED_HOLDOUT"` *(PROPOSED)*
  - `approved_model_ids`: `("gpt-4.1-mini-2025-04-14", "gpt-4o-mini-2024-07-18")` *(theo `config.py` hiện tại)*
  - `max_cases`: `40` *(PROPOSED)*
  - `max_attempts`: `60` *(PROPOSED; runner tự giới hạn `effective_retries` gửi xuống từng adapter để không vượt `remaining_attempts`)*
  - `max_output_tokens_budget`: `80,000` output tokens *(PROPOSED; cộng dồn reservation theo upper-bound `attempts * max_completion_tokens` trước khi dispatch và giữ nguyên reservation nếu thiếu usage hoặc lỗi)*
  - `estimated_input_tokens_per_call`: `2,000` *(PROPOSED ước lượng để tính trần chi phí tổng kèm ảnh/input, không coi output token cap là tổng chi phí)*
  - **Chi phí USD tối đa (`max_estimated_cost_usd`) & `pricing_basis`:** **`UNKNOWN`** — chưa hardcode giá model chưa xác minh; chủ dự án cần chốt bảng giá hiệu lực và trần USD trước khi mở live.

### 3.2 Ngưỡng chất lượng & độ trễ dự kiến (`PROPOSED`, chưa chốt)
- **Tỷ lệ hợp lệ JSON Schema:** `100%` (mọi luồng đều dùng `strict=True` schema + Pydantic `extra="forbid"`).
- **A. Exercise Vision:** Accuracy phân loại (`SUPPORTED`/`ASK`/`OUT_OF_SCOPE`) `>= 85%` *(PROPOSED)*; tỷ lệ bịa tên bài trên ảnh mờ/ngoài phạm vi `0%` *(PROPOSED)*.
- **B. InBody Extract:** Exact match trên các trường đọc được `>= 90%` *(PROPOSED)*; sai lệch ngày đo hoặc điền đoán `0` cho trường vắng `0%` *(PROPOSED)*.
- **C. Plan Range & D. Meal Plan:** Tách riêng **chất lượng nội dung do model sinh** (rubric chuyên môn) khỏi **tỷ lệ bị deterministic validator chặn**. Không coi `totalsComplete=true` là `VALIDATED`.
- **Latency p95:** `UNKNOWN` (chỉ đo được khi chạy live với mạng & queue concurrency thực tế).
