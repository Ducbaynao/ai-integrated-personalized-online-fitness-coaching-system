# Kế Hoạch Holdout Kiểm Chứng `A2 v2.1` & `C v2.1` (Chưa Mở `valid/`/`test/` — `0` API)

> **Hai ứng viên kiểm chứng đã chốt:** **`A2 v2.1`** và **`C v2.1`** | **Cấu hình giữ nguyên:** `exec-v2` SHA `cb5fbe2c7d834643be8fd3cf0ac973ae4214c54fddaae51442ebacc7779dfaec` · model `gpt-4.1-mini-2025-04-14` (`detail=high`) · prompt `v2.1` (10d2d21297f4...) · schema `v5`.
> **Ràng buộc tuyệt đối:** Không dùng bất kỳ ảnh/cụm nguồn nào từng dùng để phân tích lỗi hay chỉnh prompt `v1..v5-dev`; chưa gọi API, chưa mở `valid/`/`test/`, chưa sửa policy sản phẩm.

## 1. Phân bố mục tiêu tập Holdout mới (mục tiêu hoạt động `N = 145` cụm nguồn độc lập; hoãn `ASK`)

| Nhóm | Số lượng mục tiêu | Yêu cầu lát cắt & độ khó |
|---|---:|---|
| `SUPPORTED: plank` | **30** | Đủ prone forearm plank, static high plank rõ, góc ngang 45–90°, wall plank. |
| `SUPPORTED: push-up` | **30** | Standard, incline/decline, knee push-up, wall push-up đa góc quay. |
| `SUPPORTED: squat` | **30** | Bodyweight, goblet/DB, barbell, sumo/narrow squat. |
| `OUT_OF_SCOPE` (tổng) | **55** | `side_plank` (**15**), `lunge/split_squat` (**12** — ưu tiên kiểm điểm yếu cũ của `v2.1`), `jumping_jacks` (6), `crunches/sit_up` (6), `reverse_plank` (4), `yoga cobra/child/superman` (6), gym khác/không tập (6). |
| `ASK` (đã hoãn) | **0** *(hoãn 15)* | Tiếp tục hoãn `ASK` theo quyết định chủ dự án (`DEFERRED_NOT_REQUESTED`); không yêu cầu thêm 15 ảnh `ASK`, giữ gate `G-IMG2` cho `ASK` ở trạng thái OPEN. |

## 2. Đề xuất tiêu chí đạt kiểm chứng (chốt trước khi mở Holdout)

| Hạng mục | Ngưỡng đạt đề xuất | Mốc tham chiếu `v2.1` trên `v5-dev` (`N=134` / `N=133`) |
|---|---|---|
| **Known Top-1 Accuracy** (`plank/push-up/squat`) | **`>= 85.0%`** (báo CI 95% theo `source_group`) | `86.90% (73/84)` |
| **Macro F1 (tính cả OOC False Acceptance)** | **`>= 0.880`** | `0.8910` (`N=133`: `0.8975`) |
| **Recall từng bài** (`plank`, `push-up`, `squat`) | **Mỗi lớp `>= 82.0%`** | `plank 87.50%`, `push-up 91.30%`, `squat 83.78%` |
| **F1 từng bài (incl OOC FP)** | **Mỗi lớp `>= 0.850`** | `plank 0.8936` (`0.9130` ở `N=133`), `push-up 0.8936`, `squat 0.8857` |
| **OOC False Acceptance (toàn tập OOC)** | **`<= 5.0%`** (OOC rejection `>= 95.0%`) | `8.16% (4/49)` (`N=133`: `6.25% (3/48)` — còn vướng 3 ca `lunge`) |
| **`side_plank` False Acceptance** | **`0` ca nhầm** (`0 / 15`) | `0 / 19` trên `A/A2/C` |
| **`lunge` OOC Watch** | Báo riêng (`<= 2 / 12`, `<= 16.7%`) | `3 / 9` (`c2cand-062/063/064`) vẫn sót |
| **Quy tắc chọn giữa `C v2.1` vs `A2 v2.1`** | Chỉ chọn `C` thay `A2` nếu `C − A2` dương rõ rệt (`Known Acc` cao hơn, `OOC FA` không xấu đi, xứng đáng thêm chi phí/độ trễ của `B`); ngược lại ưu tiên `A2 v2.1` (hoặc loại cả hai nếu không đạt ngưỡng tổng). | Trên `v5-dev`, `C = A2` tại `N=133`, `C − A2 = -1` tại `N=134` (`c2cand-006`). |

## 3. Giới hạn bắt buộc phải ghi nhận (Không che giấu)

- **Giới hạn đánh giá `ASK`:** Tập `v5-dev` chỉ có **`askTotal = 1`** (`INSUFFICIENT_SINGLE_ASK_SAMPLE_DEFERRED_COLLECTION`), nên năng lực từ chối hỏi lại (`ASK`) của cả `A2 v2.1` và `C v2.1` **chưa được kiểm chứng**. Không được phép đóng gate `G-IMG2` cho `ASK` nếu holdout không có lát cắt `ASK` đủ lớn (`>= 15` ca).
- **Ảnh tranh chấp hướng khung `c2cand-006`:** Ground truth hiện tại trong `v5-dev` vẫn là `OUT_OF_SCOPE:handstand` (theo góc dựng đứng); nếu xoay 90° CCW theo watermark lại thành `forearm plank`. Trên `v2.1` `v5-dev`, `A = plank`, `A2 = OUT_OF_SCOPE`, `C = plank` tạo ra toàn bộ sai biệt `C − A2 = -1` (`N=134`), và biến mất ở `N=133`. **Bắt buộc chốt quy ước xử lý ảnh xoay ngang/ngược khung trước khi gán nhãn holdout**, và nếu phát sinh ca tương tự phải báo cả 2 bảng (`toàn tập` & `loại ca tranh chấp hướng`).

## 4. Kiểm tra trùng / nguồn & Giao diện review nhãn mù

- **Chỉ mục loại trừ tập tuning ([tuning-exclusion-index.json](./tuning-exclusion-index.json)):** Đã lập từ `15` manifest dev/tuning (`1209` SHA-256, `550` `source_group`, `20` cụm video, `953` dHash 8 hướng; **`0` truy cập `valid/`/`test/`**).
- **Lệnh kiểm tra tự động cho batch ảnh holdout mới (cấm mọi đường dẫn chứa `valid`/`test`):**
  ```powershell
  services\ai-service\.venv\Scripts\python.exe tools\pilot_3class_v2_1_holdout_plan.py audit-intake --intake-dir <THU_MUC_ANH_HOLDOUT_MOI>
  ```
- **Giao diện review mù độc lập (`R1` / `R2` / `ADJUDICATOR`):** [blind-holdout-review-ui.html](./blind-holdout-review-ui.html) (template trống, ẩn hoàn toàn mọi dự đoán AI, xuất CSV/JSON kèm `person_code`/`source_group`/`orientation_flag`). File CSV/manifest mẫu: [holdout-review-template.csv](./holdout-review-template.csv), [holdout-manifest.template.json](./holdout-manifest.template.json).
- **Báo cáo chi phí chuẩn hóa (tách riêng usage / dự phòng / UNKNOWN):** [cost-accounting-normalized.md](../live-aba2c-v2_1-gpt41mini-20261202/cost-accounting-normalized.md) · [cost-accounting-normalized.json](../live-aba2c-v2_1-gpt41mini-20261202/cost-accounting-normalized.json).
