# Báo Cáo Kiểm Kê Nguồn Holdout Wave 2 & Phần Còn Thiếu (`4 plank`, `19 push-up`, `6 yoga OOC`)

> **Trạng thái:** **`PROVISIONAL_WAVE2_BLIND_REVIEW_STAGED`** (`0` nhãn ground truth Wave 2; chờ review mù `R1` / `R2` / `ADJUDICATOR`).  
> **Bất biến đã giữ:** Wave 1 (`116` ảnh & `holdout-r1-owner-confirmed-20261203`), `A2 v2.1`, `C v2.1`, prompt/schema/model/routing `exec-v2` (`cb5fbe2c7d834643be8fd3cf0ac973ae4214c54fddaae51442ebacc7779dfaec`) và policy sản phẩm **giữ nguyên 100%**. `0` API calls · `0` truy cập `valid/`/`test/` · `0` tải ảnh ngoài.

---

## 1. Phạm vi kiểm kê & loại trừ Wave 2 (dev + toàn bộ `116` ảnh Wave 1)

- **Chỉ mục loại trừ gộp Wave 2 (ngoài Git, không sửa [tuning-exclusion-index.json](./tuning-exclusion-index.json)):** `D:\Projects\cohort2-dev-collection-20261202\holdout-wave2-scan-sheets\wave2-exclusion-index.json` = toàn bộ **15** manifest dev/tuning + `PREV/train` (`851` ảnh) + toàn bộ **`116`** ảnh Wave 1 (`holdout-v2_1-blind-review/holdout-intake-audit.json` & `holdout-v2_1-intake/intake-metadata.json`):
  - **`1.325`** SHA-256 · **`666`** `source_group` · **`506`** `.rf.` base · **`28`** cụm video · **`1.069`** vector dHash 8 hướng (`0` truy cập `valid/`/`test/`).
- **Kiểm tra nguồn mới / nguồn không được phép (đã loại 100%):**
  - `D:\Projects\cohort2-dev-collection-20261202\raw-inbox\`, `known\`, `ooc\`: chưa có ảnh mới.
  - `C:\Users\Admin\Downloads\archive.zip` (`13.853` entries qua 22 thư mục bài tập): xác minh qua `IMAGE_03_ExportTestSet.ipynb` là dataset gốc `hasyimabdillah/workoutexercises-images/versions/15` dùng tạo/train/test `IMAGE-001` → **loại 100%**.
  - `PREV/train` (`fitness.v1i.coco/train`), `IMAGE-001_test_set`, và toàn bộ `valid/`/`test/` của `D1`/`D2`/`AFT`/`PREV` → **không dùng / không mở**.
- **Nguồn `train/` được cấp phép đã quét phần dư (`dHash8 > 6` so với chỉ mục Wave 2):**
  - `D2` (`Common Fitness Workouts.v16i.coco/train`, CC BY 4.0): dư `48` base ở `plank`, `27` ở `lungees`, `11` ở `squats`, `9` ở `jumping jacks`, `4` ở `crunches`, **`0`** ở `pushups`, `pushdown`, `standing`, `NO_ANNOTATION`.
  - `D1` (`fitness coach.v4i.folder/train`, CC BY 4.0): dư ở `push up` (`107` cụm chưa trùng SHA/dHash), `lunge` (`303` cụm), `squat` (`336` cụm).
  - `AFT` (`Ai-Fitness Trainer.v13i.coco/train`, CC BY 4.0): `78` `.rf.` base đã kiểm tra trực quan 100% — **`0`** `plank`, **`0`** `yoga`, **`0`** `push-up` dư (`[64]` duy nhất đã đưa vào Wave 1 `holdout-cand-0037`).

---

## 2. Kết quả sàng lọc trung thực theo từng nhóm mục tiêu Wave 2

| Nhóm Wave 2 cần bổ sung | Cần | Ứng viên sạch đưa vào review mù Wave 2 | Thiếu còn lại | Phân tích cụ thể từng nguồn (không bù bằng frame/người lặp) |
|---|---:|---:|---:|---|
| **`plank`** | **4** | **3** *(2 rõ + 1 ranh giới)* | **1–2** *(tối thiểu 1)* | Trong `48` base dư của `D2/plank`: loại `00000138`/`00000179`/`00000327` (`dHash <= 6` với tuning: `dist=4,5,4` & black cutout), loại toàn bộ sibling `00000200` (cả 3 sibling đều có black cutout squares), loại `00000185` (`crop-dup` `"PLANK POSE"` của Wave 1 `cand-0007`), loại `Basic-Pushup_jpg` (ảnh ghép collage 2 khung), và không nhồi `side_plank` (`00000223`/`00000325`) hoặc `reverse_plank` (`00000184`/`00000261`/`00000328`) do Wave 1 R1 đã chốt hai nhóm này là `OUT_OF_SCOPE`. Chỉ còn **`2` prone plank sạch** (`00000190_jpg` nâng 1 chân, `00000256_jpg` high plank) + **`1` ca ranh giới** (`00000213_jpg` knee-to-elbow plank / mountain climber để reviewer tự chốt). |
| **`push-up`** | **19** | **0** | **19** | `D2/pushups=0`, `D2/pushdown=0`, `AFT=0`. Toàn bộ `107` cụm dư trong `D1/train/push up` đều là frame lặp từ đúng các người/video đã dùng trong `v5-dev` (`c2cand-016..029`, `p3ask-015..018`) hoặc Wave 1 (`holdout-cand-0023..0033`), kể cả `[84]/[86]/[88]/[90] frame_0168..0211` đã đối chiếu cạnh `v5-dev:c2cand-027` cho thấy **cùng một người đàn ông trọc đầu dùng dây kháng lực tím**. Tuân thủ nguyên tắc không bù frame lặp → **0/19** (thiếu nguyên **19**). |
| **`yoga OUT_OF_SCOPE`** | **6** | **9** *(chờ R1/R2 phân loại)* | **0–6** *(tùy quyết định R1)* | Không có thư mục `yoga` mat thuần (`cobra`/`child`/`downward dog`) ở `D1`/`D2`/`AFT`. Hiện đưa vào review mù **`9` ca yoga / cận yoga sạch** khác nhau: `2` từ `D2/lungees` (`SEQUENCING-ASANA_Chandra-Namaskar-B` ảnh sạch + `zxz_jpg` diagram `Anjaneyasana`), `3` yoga crescent lunge backbend từ `D1/lunge` (`chelsea-gates`, `pexels-anete-lusina`, `side-view-female-athlete`), và `4` tư thế yoga giữ thăng bằng/gập sâu từ `D2/plank` (`00000228`, `00000265`, `00000283`, `00000356`). Lưu ý trung thực: reviewer mù có thể xếp các ca `lunge`-dạng crescent vào `OOC:lunge` hoặc các ca `Vasisthasana` bind vào `OOC:side_plank` thay vì `OOC:yoga`; nếu trừ các ca đó, số `yoga OOC` thuần chỉ còn `1–5` ca. |
| **Tổng Wave 2** | **29** | **12** | **20–27** | Bắt buộc bổ sung từ **nguồn ngoài mới hợp lệ** tối thiểu **`19 push-up` + `1–2 plank`** (và thêm `yoga mat` nếu cần thay các ca ranh giới). |

---

## 3. Giao diện review mù riêng cho Wave 2 (ngoài Git)

- **Thư mục intake Wave 2:** `D:\Projects\cohort2-dev-collection-20261202\holdout-v2_1-wave2-intake\` (`12` ảnh tên mù `w2-cand-0001.jpg`..`w2-cand-0012.jpg`, `target_bucket = "WAVE2_UNLABELED"`).
- **Thư mục review mù Wave 2:** `D:\Projects\cohort2-dev-collection-20261202\holdout-v2_1-wave2-blind-review\`
  - **Audit receipt (`audit-intake`):** `holdout-intake-audit.json` (`auditSha256 = 24a8e2dafc3403838196319768064644fd05dd7829640fb8f60206e32396154f`)
    - `totalScannedImages = 12` · `cleanAcceptedCandidatesCount = 12` · `rejectedOverlapOrInvalidCount = 0`
    - `min_dhash_to_tuning = 9` (`> 6` so với toàn bộ tuning + 116 ảnh Wave 1) · `min_dhash_internal = 14` (`> 6`)
  - **HTML review mù (`R1` / `R2` / `ADJUDICATOR`):** `blind-holdout-review-ui.html` (`0` khóa dự đoán AI/model, `0` gợi ý nhóm Wave 2)
  - **CSV mẫu & contact sheet:** `holdout-review-template.csv` (`12` dòng `UNREVIEWED`) · `pages/page-01.png` (`1` trang, tất cả `12` ảnh thẳng hướng, `0` ô black cutout).
