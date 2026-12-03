# Báo Cáo Kiểm Kê Nguồn Holdout Đợt 1 & Phần Còn Thiếu (Mục Tiêu `145` Ảnh — Hoãn `ASK`)

> **Trạng thái:** **`PROVISIONAL_UNREVIEWED_CANDIDATE_POOL`** (`0` nhãn đã xác nhận ground truth; chờ review mù `R1` / `R2` / `ADJUDICATOR`).  
> **Bất biến đã giữ:** `0` API calls · `0` truy cập `valid/`/`test/` · `0` tải ảnh ngoài · `0` sửa prompt/schema/model/routing `A2 v2.1` & `C v2.1` (`exec-v2` SHA `cb5fbe2c7d834643be8fd3cf0ac973ae4214c54fddaae51442ebacc7779dfaec`) · `0` sửa policy sản phẩm.

---

## 1. Phạm vi nguồn đã kiểm kê (chỉ `train/` được cấp phép & chưa dùng chỉnh prompt)

- **Chỉ mục loại trừ tập tuning ([tuning-exclusion-index.json](./tuning-exclusion-index.json)):** đã vá lỗi và lập lại từ **15** manifest dev/tuning + toàn bộ `PREV/train` (`fitness.v1i.coco/train`, 851 ảnh): **`1.209` SHA-256**, **`550` `source_group`**, **`390` `.rf.` base**, **`20` cụm video**, **`953` vector dHash 8 hướng** (`0` truy cập `valid/`/`test/`).
- **Nguồn đã quét:**
  - `D1` (`fitness coach.v4i.folder/train`, CC BY 4.0) — các cụm `push up`, `squat`, `lunge` chưa trùng `v5-dev` (và kiểm tra trực quan tránh trùng người/video với `v5-dev`).
  - `D2` (`Common Fitness Workouts.v16i.coco/train`, CC BY 4.0) — các cụm `plank` (chứa nhiều biến thể `plank`, `side_plank`, `reverse_plank`, và vài ca `push-up`), `squats`, `lungees`, `crunches`, `jumping jacks` chưa trùng tập dev cũ (riêng `D2/pushups` và `D2/pushdown` đã thuộc cụm video `youtube_rooftop_pushup_video` trong `v5-dev` nên loại 100%).
  - `AFT` (`Ai-Fitness Trainer.v13i.coco/train`, CC BY 4.0, 234 ảnh / 78 `.rf.` base) — đối chiếu thêm với toàn bộ `2.775` ảnh `IMAGE-001_test_set` (**`0` trùng SHA-256**), và toàn bộ `1.209` SHA-256 / `953` dHash tập tuning (**`0` trùng**).
- **Lưu ý provenance:** Vẫn giữ `trainProvenanceStatus = UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST` (chưa có manifest ảnh train gốc của `IMAGE-001` để loại trùng với tập train của `IMAGE-001`). Không tự coi nhãn nguồn của Roboflow là ground truth đã xác nhận.

---

## 2. Kết quả audit trùng & số ảnh hợp lệ / còn thiếu theo từng nhóm

Kết quả chạy `audit-intake` trên **116** ứng viên sạch được chọn (`auditSha256 = 80cdf7cc2aa0ffdc5fbd508e77c651c6f32670fd9c684f68ce4556f4471fb6a7`):
- **Tổng ảnh quét:** `116` · **Hợp lệ sạch (disjoint):** **`116`** · **Bị loại trùng/hỏng:** `0`
- **Khoảng cách dHash 8 hướng nhỏ nhất tới toàn bộ tập tuning:** **`7`** (`> 6`) · **Khoảng cách nội bộ nhỏ nhất:** **`7`** (`> 6`)
- **Phân bố theo nguồn dữ liệu (`origin_dataset`):** `D2 = 80`, `D1 = 25`, `AFT = 11`

| Nhóm mục tiêu | Mục tiêu | Ảnh ứng viên sạch tìm được | Còn thiếu | Ghi chú kiểm tra nguồn & chất lượng |
|---|---:|---:|---:|---|
| **`SUPPORTED: plank`** | **30** | **22** | **8** | `D2/plank` sau lọc trùng/cutout/crop-dup cho `22` ca (`3` ca có chữ nhãn/diagram trên ảnh `cand-0006/0011/0015`, `1` ca minh họa `cand-0003`); `D1` & `AFT` không có `plank`. |
| **`SUPPORTED: push-up`** | **30** | **15** | **15** | `D2/pushups` & `D2/pushdown` đã loại hết do trùng video `v5-dev`; `D1/push up` sau khi loại trùng người/video với `v5-dev` còn `11` người/cảnh phân biệt + `3` ca từ `D2/plank` + `1` ca từ `AFT`. Không nhồi nhiều frame cùng video/người. |
| **`SUPPORTED: squat`** | **30** | **30** | **0** | `17` `D2/squats` + `11` `D1/squat` (khác người `v5-dev`) + `2` `AFT`. Đủ 30 cụm độc lập sạch. |
| `OOC: side_plank` | 15 | **15** | 0 | `15` ca sạch từ `D2/plank` (đã loại ca trùng người và ca có chữ `"SIDE PLANK POSE"`). |
| `OOC: lunge / split_squat` | 12 | **12** | 0 | `8` `D2/lungees` + `3` `D1/lunge` + `1` `AFT`. |
| `OOC: jumping_jacks` | 6 | **6** | 0 | `6` ảnh thật từ `D2/jumping jacks`. |
| `OOC: crunches / sit_up` | 6 | **6** | 0 | `5` `D2/crunches` + `1` `AFT` (`cable crunch`). |
| `OOC: reverse_plank` | 4 | **4** | 0 | `4` ảnh sạch từ `D2/plank` (còn dư trong nguồn nếu cần thay thế). |
| `OOC: yoga (cobra/child/superman)` | 6 | **0** | **6** | `PREV/train` (`Baby`/`Snake`/`Superman`) đã dùng trong `fitness-coco-dev` nên loại 100%; `D1`/`D2`/`AFT` không có yoga mat nhóm này. |
| `OOC: other_gym / non_exercise` | 6 | **6** | 0 | `6` bài gym khác ngoài 3 lớp từ `AFT` (`bench press`, `lateral raise`, `chest press`, `shoulder press`, `lat pulldown`, `pull-up`; nguồn `AFT` còn dư >50 cụm sạch). |
| **`OUT_OF_SCOPE` (tổng)** | **55** | **49** | **6** | Đủ `49/55`; chỉ thiếu **6** ảnh `yoga cobra/child/superman`. |
| **`ASK` (đã hoãn)** | **0** *(hoãn 15)* | **0** | **0** *(hoãn)* | Tiếp tục hoãn theo quyết định chủ dự án; giữ `askEvaluationStatus = DEFERRED_NOT_REQUESTED`. |
| **TỔNG CỘNG** | **145** | **116** | **29** | **Thiếu `29` ảnh độc lập:** **`8 plank`**, **`15 push-up`**, **`6 yoga OOC`**. |

---

## 3. Giao diện review mù đã dựng ngoài Git (không lộ nhãn / dự đoán AI)

- **Thư mục review mù ngoài Git:** `D:\Projects\cohort2-dev-collection-20261202\holdout-v2_1-blind-review\`
  - **HTML tương tác (`R1` / `R2` / `ADJUDICATOR`):** `blind-holdout-review-ui.html` (filename ẩn `cand-0001..0116`, `proposed_label_blind = "UNLABELED"`, **0** khóa dự đoán AI/LLM, nạp trực tiếp ảnh từ `images/`).
  - **CSV mẫu điền sẵn ID/SHA:** `holdout-review-template.csv` (`116` dòng `UNREVIEWED`).
  - **Contact sheets kiểm tra nhanh:** `pages/page-01.png` .. `pages/page-08.png` (`8` trang).
  - **Audit receipt:** `holdout-intake-audit.json` (`auditSha256 = 80cdf7cc2aa0ffdc5fbd508e77c651c6f32670fd9c684f68ce4556f4471fb6a7`).

---

## 4. Nội dung trình chủ dự án chốt trước khi chạy đánh giá Holdout

### A. Tiêu chí đạt đề xuất (chốt trước khi khóa & chạy Holdout)
- **Known Top-1 Accuracy (`plank`, `push-up`, `squat`):** `>= 85.0%` (báo kèm CI 95% bootstrap theo `source_group`).
- **Macro F1 (tính cả OOC False Acceptance):** `>= 0.880`.
- **Recall từng bài (`plank`, `push-up`, `squat`):** mỗi lớp `>= 82.0%`.
- **F1 từng bài (incl. OOC FP):** mỗi lớp `>= 0.850`.
- **OOC False Acceptance Rate (toàn tập OOC):** `<= 5.0%` (tương ứng OOC rejection `>= 95.0%`).
- **`side_plank` False Acceptance:** `0` ca nhầm (`0 / 15`).
- **`lunge` OOC Watch:** báo riêng (`<= 2 / 12`, tức `<= 16.7%`).
- **Quy tắc chọn `C v2.1` vs `A2 v2.1`:** chỉ chọn `C` thay `A2` nếu `C` vượt `A2` rõ rệt về Known Accuracy mà không làm xấu OOC FA (CI 95% lower bound > 0 hoặc số ca sửa ròng xứng đáng thêm latency/tokens của `B`); ngược lại ưu tiên `A2 v2.1` (hoặc trả cả hai về dev nếu không đạt ngưỡng tổng).

### B. Quy ước hướng ảnh xoay ngang/ngược khung (rút từ ca `c2cand-006`)
- **Phương án 1 (Khuyến nghị — Nguyên trạng hiển thị sau EXIF):** Gán nhãn và đánh giá theo đúng hướng ảnh sau chuẩn hóa EXIF (giống ảnh thật user gửi từ Mobile). Ảnh xoay ngang/lộn ngược bất thường làm mất ngữ cảnh trọng lực (như `c2cand-006`) gắn `orientation_flag = ROTATED_90_OR_180_DISPUTED`; nếu xuất hiện trong holdout phải báo cả 2 bảng (`toàn tập` & `loại ca tranh chấp hướng`).
- **Phương án 2 (Loại ảnh xoay bất thường ở khâu intake):** Reviewer chọn `EXCLUDE` cho ảnh xoay 90°/180° phi tự nhiên ngay trong vòng review mù trước khi đóng băng holdout (không để lọt ảnh lỗi xoay vào phép đo chất lượng).

### C. Phương án xử lý `29` ảnh còn thiếu (`8 plank`, `15 push-up`, `6 yoga OOC`)
- **Phương án 1 (Khuyến nghị):** Bổ sung đủ **29** ảnh mới (`8 plank` ưu tiên `forearm plank`, `15 push-up` đa góc, `6 yoga cobra/child/superman`) vào `raw-inbox` từ nguồn ngoài hợp lệ mới rồi chạy lại `audit-intake` để đủ `145` ảnh trước khi chạy live API.
- **Phương án 2 (Chạy đợt 1 trước / bổ sung sau hoặc thay `6 yoga`):** Có thể đánh dấu `116` ảnh đã tìm được sau khi review mù thành Holdout đợt 1 (hoặc dùng thêm `6` ảnh gym khác từ `AFT` nếu chủ dự án chấp nhận thay thế `yoga`, dù vẫn cần bổ sung `8 plank + 15 push-up` mới đạt `30/30/30`).
