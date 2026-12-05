# Kế Hoạch & Checklist Thu Thập Cohort 2 Dev — Wave B

> **Nguồn đầu vào (giữ nguyên 100%):** `cohort2-wave-a-manifest-v2-reviewed.json` (`SHA-256: 54e07039f00e5a0fb3bd56df79afe8c067f2c2aa5ae7ef464651fb9a0097116f`)  
> **Phạm vi & ranh giới an toàn:** Chỉ thu thập cho `split=dev`; **0** chạy model (`IMAGE-001`/LLM), **0** paid API, **chưa** mở `valid`/`test`, **chưa** tải ảnh ngoài, **0** loại bỏ ảnh từ `67` ứng viên Wave A.  
> **Provenance:** `UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST` | `USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER` (chưa hoàn tất dual-specialist review).

## 1. Phân biệt Pool Ứng Viên (`295`) vs Bộ Mục Tiêu Cohort 2 Dev (`280`)

| Thành phần | Known | OOC | `ASK` (`AMBIGUOUS`/`UNREADABLE`) | Tổng | Ghi chú |
|---|---:|---:|---:|---:|---|
| **Wave A `v2-reviewed` giữ nguyên** | **45** (`plank=13`, `push-up=16`, `squat=16`) | **22** | **0** | **67** | Giữ nguyên 67/67; **không tự loại** |
| **Wave B cần thu thập thêm** | **190** (`19` lớp x `10`) | **18** (`side_plank=15`, OOC khác=`3`) | **20** | **228** | Checklist chi tiết bên dưới |
| **Pool ứng viên sau Wave B (nếu gom đủ)** | **235** | **40** | **20** | **295** | Có **`+15`** dư dự phòng ở 3 lớp Wave A |
| **Bộ mục tiêu Cohort 2 Dev cuối** | **220** (`22 x 10`) | **40** | **20** | **280** | Chỉ rút chọn sau khi gom & dual-review xong |

### Phần dư dự phòng Wave A đang giữ nguyên (`+15`, không tự loại)

- `plank`: giữ đủ **`13`** (mục tiêu Dev `10` → dư **`+3`**).
- `push-up`: giữ đủ **`16`** (mục tiêu Dev `10` → dư **`+6`**).
- `squat`: giữ đủ **`16`** (mục tiêu Dev `10` → dư **`+6`**).

## 2. Checklist 19 lớp Known còn thiếu (`190` nhóm nguồn)

| # | Lớp Known thiếu | Đợt ưu tiên | Thư mục nhận ngoài Git | Cần bổ sung | Trạng thái ranh giới |
|---:|---|---|---|---:|---|
| 1 | `known/barbell-biceps-curl/` (`barbell biceps curl`) | WAVE_2 | `D:\Projects\cohort2-dev-collection-20261202\known\barbell-biceps-curl\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 2 | `known/bench-press/` (`bench press`) | WAVE_2 | `D:\Projects\cohort2-dev-collection-20261202\known\bench-press\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 3 | `known/chest-fly-machine/` (`chest fly machine`) | WAVE_2 | `D:\Projects\cohort2-dev-collection-20261202\known\chest-fly-machine\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 4 | `known/deadlift/` (`deadlift`) | WAVE_2 | `D:\Projects\cohort2-dev-collection-20261202\known\deadlift\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 5 | `known/decline-bench-press/` (`decline bench press`) | WAVE_2 | `D:\Projects\cohort2-dev-collection-20261202\known\decline-bench-press\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 6 | `known/hammer-curl/` (`hammer curl`) | WAVE_2 | `D:\Projects\cohort2-dev-collection-20261202\known\hammer-curl\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 7 | `known/hip-thrust/` (`hip thrust`) | WAVE_3 | `D:\Projects\cohort2-dev-collection-20261202\known\hip-thrust\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 8 | `known/incline-bench-press/` (`incline bench press`) | WAVE_2 | `D:\Projects\cohort2-dev-collection-20261202\known\incline-bench-press\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 9 | `known/lat-pulldown/` (`lat pulldown`) | WAVE_2 | `D:\Projects\cohort2-dev-collection-20261202\known\lat-pulldown\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 10 | `known/lateral-raise/` (`lateral raise`) | WAVE_3 | `D:\Projects\cohort2-dev-collection-20261202\known\lateral-raise\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 11 | `known/leg-extension/` (`leg extension`) | WAVE_3 | `D:\Projects\cohort2-dev-collection-20261202\known\leg-extension\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 12 | `known/leg-raises/` (`leg raises`) | WAVE_3 | `D:\Projects\cohort2-dev-collection-20261202\known\leg-raises\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 13 | `known/pull-up/` (`pull up`) | WAVE_2 | `D:\Projects\cohort2-dev-collection-20261202\known\pull-up\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 14 | `known/romanian-deadlift/` (`romanian deadlift`) | WAVE_2 | `D:\Projects\cohort2-dev-collection-20261202\known\romanian-deadlift\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 15 | `known/russian-twist/` (`russian twist`) | WAVE_3 | `D:\Projects\cohort2-dev-collection-20261202\known\russian-twist\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 16 | `known/shoulder-press/` (`shoulder press`) | WAVE_3 | `D:\Projects\cohort2-dev-collection-20261202\known\shoulder-press\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 17 | `known/t-bar-row/` (`t bar row`) | WAVE_3 | `D:\Projects\cohort2-dev-collection-20261202\known\t-bar-row\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 18 | `known/tricep-dips/` (`tricep dips`) | WAVE_2 | `D:\Projects\cohort2-dev-collection-20261202\known\tricep-dips\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| 19 | `known/tricep-pushdown/` (`tricep pushdown`) | WAVE_2 | `D:\Projects\cohort2-dev-collection-20261202\known\tricep-pushdown\` | **10** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |

## 3. Checklist OOC (`15` `side_plank` + `3` OOC khác = `18`)

| Nhóm OOC | Thư mục nhận | Đã có (Wave A) | Cần thêm (Wave B) | Trạng thái ranh giới |
|---|---|---:|---:|---|
| `OUT_OF_CATALOG:side_plank` | `ooc/side-plank/` | 0 | **15** | `USER_CONFIRMED_BOUNDARY_ON_70_PILOT` |
| `OUT_OF_CATALOG:dumbbell_or_cable_fly` | `ooc/gym-near-variants/dumbbell-cable-fly/` | 0 | **1** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| `OUT_OF_CATALOG:kettlebell_swing_or_good_morning` | `ooc/gym-near-variants/kettlebell-swing-good-morning/` | 0 | **1** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |
| `OUT_OF_CATALOG:seated_cable_or_bent_over_row` | `ooc/gym-near-variants/seated-cable-bent-over-row/` | 0 | **1** | `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` |

## 4. Checklist `ASK` (`AMBIGUOUS` / `UNREADABLE`, cần `20` ảnh)

| Nhóm lý do `ASK` | `evaluability` | Đợt | Thư mục nhận | Cần thêm |
|---|---|---|---|---:|
| `UNREADABLE:motion_blur_low_light` | `UNREADABLE` | WAVE_1 | `ambiguous-unreadable/motion-blur-low-light/` | **4** |
| `AMBIGUOUS:heavy_occlusion` | `AMBIGUOUS` | WAVE_1 | `ambiguous-unreadable/heavy-occlusion/` | **4** |
| `AMBIGUOUS:hidden_bench_angle` | `AMBIGUOUS` | WAVE_2 | `ambiguous-unreadable/hidden-bench-angle/` | **3** |
| `AMBIGUOUS:high_plank_vs_pushup_unclear` | `AMBIGUOUS` | WAVE_1 | `ambiguous-unreadable/high-plank-vs-pushup-unclear/` | **3** |
| `AMBIGUOUS:extreme_crop` | `AMBIGUOUS` | WAVE_3 | `ambiguous-unreadable/extreme-crop/` | **2** |
| `AMBIGUOUS:multi_person_conflicting` | `AMBIGUOUS` | WAVE_3 | `ambiguous-unreadable/multi-person-conflicting/` | **2** |
| `AMBIGUOUS:collage_multi_frame` | `AMBIGUOUS` | WAVE_3 | `ambiguous-unreadable/collage-multi-frame/` | **2** |

## 5. Sẵn sàng nhập & review nguồn mới bằng tooling hiện có

- **Ảnh mới hiện có trong thư mục thu thập Wave B:** `0` (`waveAOverlapInFolders=0`).
- **Thư mục nhận ảnh ngoài Git:** `D:\Projects\cohort2-dev-collection-20261202\` (`known/`, `ooc/`, `ambiguous-unreadable/`).
- **Checklist slots chi tiết (`228` dòng):** `wave-b-intake-slots-228.csv` (đã đồng bộ sang `review/` ngoài Git).
- **Bước nhập & quét trùng lặp offline (0 model, 0 API trả phí):**
  ```powershell
  python tools\cohort2_collection.py scan-intake --wave-a-manifest reports\evaluation\exercise-image\cohort2-dev-collection-20261202\wave-a-candidates-20261202-v2-reviewed\cohort2-wave-a-manifest-v2-reviewed.json
  ```
- **Giao diện review mù 2 chuyên gia (ẩn toàn bộ dự đoán model):** `D:\Projects\cohort2-dev-collection-20261202\review\cohort2-intake-review-ui.html`.
- **Cập nhật ẩn danh người tham gia ngoài Git:** `D:\Projects\cohort2-dev-collection-20261202\private-metadata\person-consent-registry.csv`.
