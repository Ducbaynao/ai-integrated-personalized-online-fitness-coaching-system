# P2 Cohort 1 (`v2-reviewed`) — Protocol Dùng Chung Stage 1 & Dự Toán Đóng Băng Lại

> **Trạng thái:** `RE_FROZEN_AFTER_USER_REVIEW_NO_PAID_CALLS_MADE`  
> **Bản chất dữ liệu:** **Dev bổ sung** (`SUPPLEMENTAL_DEV_SET_NOT_UNSEEN_HOLDOUT` — `fitness.v1i.coco/train/`, **KHÔNG** phải holdout chưa xem; `valid/` & `test/` vẫn đóng; `IMAGE-001` CPU từng chạy trên `train/`).  
> **Tách bạch xác nhận:** Đã xác nhận `75/75` nhãn ảnh (`changed=0`, `excluded=0`); **KHÔNG** đồng nghĩa toàn bộ taxonomy `IMAGE-001-tax-v2-proposed` đã được chuyên gia phê duyệt.

## 1. Mode dùng chung P2 Stage 1 làm baseline A-v2

- **Protocol active:** `SHARED_STAGE1_AS_A_V2` (`reuse_stage1_as_a_v2=True`)
- **Thứ tự thực thi:** `Stage 1` gọi LLM Vision độc lập **một lần** trước khi xem `IMAGE-001` → lưu ra `p2_stage1_predictions.jsonl` → tái sử dụng chính output đó làm baseline `A-v2` → chỉ gọi `Stage 2 (Reconcile)` khi `Stage 1` bất đồng (`ABSTAIN_UNKNOWN`, `DEFER_AMBIGUOUS`, hoặc `stage1 != B.top1`).
- **Hạch toán chi phí (không tính trùng Stage 1):**
  - `Baseline (A-v2 = Stage 1)`: `N` calls
  - `Chi phí tăng thêm (Reconcile)`: `D` calls (`0..N` tùy số ca bất đồng)
  - `Tổng chi phí P2 (= tổng thực tế thí nghiệm)`: `N + D` calls (`Stage 1 + Stage 2`)

## 2. Dự toán & Request Cap đóng băng lại (`N = 75`, `gpt-4o-mini-2024-07-18`)

| Mode | Request (`min–max` / **Hard cap**) | `detail=high` Baseline / Tăng thêm / **Tổng kỳ vọng** / Trần / **Cap xin cấp** | `detail=low` Tổng kỳ vọng / Trần / **Cap xin cấp** |
|---|---:|---|---|
| **`SHARED_STAGE1_AS_A_V2` (Active)** | `75–150` / **`173`** | `~$0.2980` + `~$0.2225` = **`~$0.5205`** / `$0.7137` / **`$1.00`** | `~$0.0751` / `$0.1254` / **`$0.30`** |
| `INDEPENDENT_A_V2_AND_STAGE1` (Ref cũ) | `150–225` / **`259`** | `~$0.2980` + thêm `A-v2` + Reconcile = **`~$0.8186`** / `$1.0684` / **`$1.25`** | `~$0.1181` / `$0.1878` / **`$0.30`** |

## 3. Hash đóng băng (`v2-reviewed` — bản gốc giữ nguyên)

| Thành phần | SHA-256 |
|---|---|
| Manifest gốc (`unseen-train-holdaside-75-manifest.json`, giữ nguyên) | `951705f50d137840cc8a39fbaa8d3d34f8d99675cae84d0dc619025739bb22c5` |
| Manifest mới (`unseen-train-holdaside-75-manifest-v2-reviewed.json`) | `dcd7cbd9e1da48ad4d18335c8fd527644cd020f1599b284e43d1abfb79221156` |
| CSV review (`review-checklist-75-reviewed.csv`) | `1cff3c3b2968b76067b9ac3597ce302727097f9e4b83f2f48fddda8c1262f7fe` |
| `arm-b-replay-75-v2-reviewed.jsonl` | `d422867aa79904d5f5be9e121ee8905d758f74dbfd364d8cbc0f908aa8a761fa` |
| `taxonomy-v2.json` (`IMAGE-001-tax-v2-proposed`) | `ab79f973b10b52ff4de134e0a1569973f00d4e056445ec59cb6bdc5e63618b7f` |
| `prompt_a_v2` = `prompt_p2_stage1` | `baa771dec14af58940c4e6eb07657fd30dd711fa073fbf64742576ce02303036` |
| `prompt_p2_reconcile_template` | `96666d835372746e6dd6dbad8c5b52a2341d04e92bfd12d52a88212389009c82` |
| `response_schema_v2` | `aa0564998e3aea0f76f6bd103c6cd65a9617d411067ba4089c07dfe61ff4cca5` |
