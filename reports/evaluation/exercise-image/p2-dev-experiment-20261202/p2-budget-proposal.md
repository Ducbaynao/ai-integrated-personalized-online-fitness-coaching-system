# Đề Xuất & Đóng Băng Thí Nghiệm Dev Tiếp Theo (`A-v2` vs `B` vs `P2` Hai Bước)

> **Trạng thái:** `FROZEN_P2_DEV_EXPERIMENT_AWAITING_APPROVAL_NO_PAID_CALLS_MADE`  
> **Chính sách ngân sách:** `NONE_SEPARATE_BUDGET_REQUIRED` (xin cấp ngân sách riêng, **không** kế thừa pilot trước).  
> **Lưu ý chi phí:** `P2` luôn chạy `Stage 1` (`1×N` call như `A-v2`) cộng `Stage 2 Reconcile` cho các ca bất đồng (`0..N` call); do đó **số lần bỏ qua Reconcile KHÔNG làm `P2` rẻ hơn `A-only`**, mà chỉ giảm so với chạy `Stage 2` cho 100% ảnh.

## 1. Thiết kế cân bằng `A-v2` vs `P2` (cùng Taxonomy v2, model, schema & ảnh)

- **Taxonomy dùng chung:** `IMAGE-001-tax-v2-proposed` (SHA-256 `ab79f973b10b52ff4de134e0a1569973f00d4e056445ec59cb6bdc5e63618b7f`), phân định rõ phần **đã xác nhận trên 70 ca `v2-reviewed`** (`plank` prone ≠ `side_plank`, `squat` gồm bodyweight, 4 OOC thảm) và phần **quy ước đề xuất dev** cho 20 lớp còn lại.
- **Nhánh `A-v2`:** LLM Vision độc lập dùng `arm-a-v2` + `PILOT_V2_RESPONSE_SCHEMA` (`PREDICT` / `ABSTAIN_UNKNOWN` / `DEFER_AMBIGUOUS`, `observed_exercise`).
- **Nhánh `B`:** `IMAGE-001` (`top1_argmax`, 0 LLM call).
- **Nhánh `P2` (2 bước thực sự — không giả lập bằng `D-v1`):**
  1. **Bước 1 (`p2-stage1-v2`):** Chạy và lưu dự đoán độc lập `stage1` **trước khi xem `IMAGE-001`** (cùng `arm-a-v2` prompt/schema).
  2. **Bước 2 (`p2-reconcile-v2`):** Nếu `stage1 == B.top1` → đồng thuận, bỏ qua Bước 2. Nếu bất đồng (`ABSTAIN_UNKNOWN`, `DEFER_AMBIGUOUS`, hoặc `stage1 != B.top1`) → gửi ảnh + `stage1` (`decision`, `predicted_label`, `observed_exercise`) + `B.top3` + cảnh báo closed-set, giữ toàn quyền `UNKNOWN`/`ASK` hoặc chọn ngoài Top-3.
  3. **Hạch toán chi phí/độ trễ:** cộng gộp `Stage 1 + Stage 2` (kể cả mọi retry) và đối chiếu trực tiếp với `A-v2`.

## 2. Hash đóng băng (`frozen-config.json`)

| Thành phần | SHA-256 |
|---|---|
| `taxonomy-v2.json` (`IMAGE-001-tax-v2-proposed`) | `ab79f973b10b52ff4de134e0a1569973f00d4e056445ec59cb6bdc5e63618b7f` |
| `unseen-train-holdaside-75-manifest.json` (`75` ca disjoint) | `951705f50d137840cc8a39fbaa8d3d34f8d99675cae84d0dc619025739bb22c5` |
| `arm-b-replay-75.jsonl` | `65b910fc6a3a86412c273197a076a75d25be3f0300dc8df7e8eeae4f795e8f32` |
| `prompt_a_v2` = `prompt_p2_stage1` | `baa771dec14af58940c4e6eb07657fd30dd711fa073fbf64742576ce02303036` |
| `prompt_p2_reconcile_template` | `96666d835372746e6dd6dbad8c5b52a2341d04e92bfd12d52a88212389009c82` |
| `response_schema_v2` | `aa0564998e3aea0f76f6bd103c6cd65a9617d411067ba4089c07dfe61ff4cca5` |
| `IMAGE-001` model weights | `d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507` |

## 3. Dự toán ngân sách riêng & Tập kiểm chứng đề xuất

| Phương án tập dev | Cỡ mẫu | Request (`min–max` / trần retry) | `detail=high` kỳ vọng / trần tối đa / **Cap xin cấp** | `detail=low` tối đa / **Cap xin cấp** |
|---|---:|---|---|---|
| **Cohort 1:** `fitness.v1i.coco/train` hold-aside chưa từng gửi LLM (`0` trùng `source_group`/`sha256` với 70+47+66 ca đã phân tích; `valid/test` chưa mở) | `75` (`15 plank, 15 squat, 15 side_plank, 30 OOC khác`) | `150–225` / **`259`** | `~$0.8186` / `$1.0684` / **`$1.25`** | `$0.1878` / **`$0.30`** |
| **Cohort 2:** Tập ảnh mới đa nguồn ngoài `fitness.v1i.coco` & `IMAGE-001` (đủ 22 lớp + gym OOC; chờ thu thập) | `280` (`220` Known + `60` OOC/Ambig) | `560–840` / **`966`** | `~$3.0597` / `$3.9849` / **`$4.25`** | `$0.7003` / **`$0.90`** |

> **Giới hạn bắt buộc:** Cohort 1 (`75` ảnh `train/` hold-aside) chưa thay thế Cohort 2 (`22` lớp đa nguồn), mới chỉ có 1 reviewer (`PROVISIONAL_SINGLE_REVIEWER`, cần review/confirm qua `review-checklist-75.csv` trước khi chạy live), và `IMAGE-001` trước đó đã chạy CPU trên toàn bộ `train/`. Kết quả mô phỏng P1/P2 trước đây giữ nguyên nhãn **exploratory**.
