# Inventory & Tiến Độ Ứng Viên Cohort 2 Dev — Wave A (Chỉ `train/`)

> **Phạm vi:** Chỉ đọc `train/` của `fitness coach.v4i.folder` (`D1`) và `Common Fitness Workouts.v16i.coco` (`D2`); **không** mở `valid/` hoặc `test/`, **không** chạy model hoặc API trả phí.  
> **Trạng thái review:** `PROVISIONAL_UNREVIEWED_CANDIDATE_POOL` (**`0` nhãn đã review / `0` user confirmed**).  
> **Provenance:** `UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST` · `ROBOFLOW_UNIVERSE_CC_BY_4_0_ORIGINAL_CAPTURE_UNVERIFIED`. Khác tên dataset **không** đồng nghĩa độc lập người/nguồn.  
> **Giao diện review mù ngoài Git:** `D:\Projects\cohort2-dev-collection-20261202\wave-a-candidates-review\review-ui.html`

---

## 1. Inventory `train/` & ánh xạ nhãn đề xuất

| Nguồn (`train/` only) | Nhãn gốc | Ảnh thô | Ánh xạ đề xuất | Ghi chú kiểm tra |
|---|---|---:|---|---|
| `D1` | `lunge` | 1245 | `OUT_OF_CATALOG:lunge` (`OUT_OF_CATALOG`) | Needs reviewer confirmation: clear lunge OOC vs blurred/text-card ASK. |
| `D1` | `push up` | 1263 | `push-up` (`KNOWN_IN_CATALOG`) | Direct map (pushups -> push-up); reviewer checks knee/high-plank boundary. |
| `D1` | `squat` | 1266 | `squat` (`KNOWN_IN_CATALOG`) | Direct map (squats -> squat); includes bodyweight/DB/barbell. |
| `D2` | `NO_ANNOTATION` | 36 | Loại khỏi ứng viên | 36 ảnh COCO không có bbox |
| `D2` | `crunches` | 48 | `OUT_OF_CATALOG:crunches` (`OUT_OF_CATALOG`) | Needs reviewer confirmation: OOC crunches/bicycle crunch vs ASK. |
| `D2` | `jumping jacks` | 72 | `OUT_OF_CATALOG:jumping_jacks` (`OUT_OF_CATALOG`) | Needs reviewer confirmation: OOC jumping jacks vs cartoon/collage ASK. |
| `D2` | `lungees` | 120 | `OUT_OF_CATALOG:lunge` (`OUT_OF_CATALOG`) | Needs reviewer confirmation: clear lunge OOC vs blurred/text-card ASK. |
| `D2` | `plank` | 336 | `plank` (`KNOWN_IN_CATALOG`) | Direct map; reviewer must filter side_plank / reverse_plank / push-up / diagrams. |
| `D2` | `pushdown` | 90 | `push-up` (`KNOWN_IN_CATALOG`) | Visual audit of all 30/30 rf bases confirmed rooftop push-up lowering phase (0/30 tricep pushdown). |
| `D2` | `pushups` | 237 | `push-up` (`KNOWN_IN_CATALOG`) | Direct map (pushups -> push-up); reviewer checks knee/high-plank boundary. |
| `D2` | `squats` | 162 | `squat` (`KNOWN_IN_CATALOG`) | Direct map (squats -> squat); includes bodyweight/DB/barbell. |
| `D2` | `standing` | 6 | `OUT_OF_CATALOG:standing` (`OUT_OF_CATALOG`) | Needs reviewer confirmation: idle standing OOC vs 2-frame front-squat collage ASK. |

**Kết luận kiểm tra ảnh `D2/pushdown` (`90` ảnh thô / `30` `.rf.` bases):**
- Sau khi kiểm tra trực quan toàn bộ `30/30` base của `D2/pushdown`, **`30/30` là động tác hạ người `push-up` từ cùng một video YouTube trên sân thượng** (`0/30` là `tricep pushdown`). Đã gộp vào nhóm video `youtube` của `push-up` và **không** map vào `tricep pushdown` (`tricep pushdown` giữ `0`).

---

## 2. Gom nhóm augmentation/video & kiểm tra trùng chéo

- **Gom nhóm:** SHA-256 trùng khít + prefix Roboflow `.rf.<hash>` (gộp crop, xoay ±10°, xoay 90°, blur, noise, cutout, brightness) + prefix chuỗi video (`D2/youtube-*`, `D2/<id>-frame-at-*`, `D1/push-up_<id>_mp4-*`, `dHash <= 11` trong cùng chuỗi clip) + perceptual 8 hướng xoay/lật `dHash` (`upright <= 6` / `rot <= 3` nội lớp & vs `PREV`; `upright <= 2` / `rot <= 2` liên lớp).
- **Trùng chính xác `SHA-256`:** `D1 ↔ D2 = 1`, `D1 ↔ PREV = 0`, `D2 ↔ PREV = 0`.
- **Liên kết near-duplicate perceptual (`dHash`):** `D1 ↔ D2 = 1` cặp; liên kết với `PREV` (`fitness.v1i.coco/train/`): `5` cặp (tổng `281` cụm liên quan `PREV` đã bị loại khỏi pool ứng viên).
- **Giới hạn nguồn gốc:** Cả `D1` và `D2` đều là dataset cộng đồng Roboflow (`CC BY 4.0`, `640×640 Stretch`, chưa có manifest ảnh gốc `IMAGE-001` train), nên **không tuyên bố đã loại hết trùng nguồn** với `IMAGE-001` và giữ `trainProvenanceStatus = UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`.

---

## 3. Bảng tiến độ đủ 22 lớp Known + OOC / ASK (Cohort 2 Dev)

| # | Lớp chuẩn (`22` Known) | Mục tiêu Dev | Ảnh thô (`train`) | Nhóm nguồn sạch | Ứng viên chọn review | Đã review | Còn thiếu (tới mục tiêu 10) | Ghi chú |
|---:|---|---:|---:|---:|---:|---:|---:|---|
| 1 | `barbell biceps curl` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 2 | `bench press` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 3 | `chest fly machine` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 4 | `deadlift` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 5 | `decline bench press` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 6 | `hammer curl` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 7 | `hip thrust` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 8 | `incline bench press` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 9 | `lat pulldown` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 10 | `lateral raise` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 11 | `leg extension` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 12 | `leg raises` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 13 | `plank` | 10 | 336 | 112 | 15 | 0 | **10** | Available in D1/D2 train; pushdown verified 0/30 tricep pushdown (all rooftop push-up). |
| 14 | `pull up` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 15 | `push-up` | 10 | 1590 | 75 | 15 | 0 | **10** | Available in D1/D2 train; pushdown verified 0/30 tricep pushdown (all rooftop push-up). |
| 16 | `romanian deadlift` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 17 | `russian twist` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 18 | `shoulder press` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 19 | `squat` | 10 | 1428 | 416 | 15 | 0 | **10** | Available in D1/D2 train; pushdown verified 0/30 tricep pushdown (all rooftop push-up). |
| 20 | `t bar row` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 21 | `tricep dips` | 10 | 0 | 0 | 0 | 0 | **10** | Missing from both datasets (0 raw images). |
| 22 | `tricep pushdown` | 10 | 0 | 0 | 0 | 0 | **10** | 0/30 D2 pushdown were tricep pushdown (all rooftop push-up). |

- **Nhóm OOC & `ASK` (ngoài 22 lớp Known):** chọn `22` nhóm nguồn ứng viên đa dạng (`lunge=8`, `jumping_jacks=6`, `crunches=6`, `standing=2`) cần reviewer phân định `OUT_OF_CATALOG` vs `AMBIGUOUS` (`ASK`). Riêng `side_plank` (`0/15` trong `D1`/`D2` sạch) và `AMBIGUOUS` chủ động (`0/20`) tiếp tục cần bổ sung ngoài hai dataset này. **Tổng đã review: `0` / Tổng ứng viên: `67`.**
