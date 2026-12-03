# Kế Hoạch Thu Thập Cohort 2 Dev Theo Từng Đợt (`280` Ảnh Mục Tiêu)

> **Hiện trạng thực nhận:** `0` ảnh thực nhận (`0/280`), `0` nhãn đã review.  
> **Phạm vi:** Chỉ thu thập cho `split = "dev"`. **Chưa** thu thập hoặc mở **Verification Holdout**; giữ `H1` và `IMAGE-001` nguyên trạng.

## Tổng quan 3 đợt thu thập

| Đợt | Trọng tâm | Known (22 lớp) | OOC | Ambiguous / Unreadable (`ASK`) | Tổng mục tiêu |
|---|---|---:|---:|---:|---:|
| **WAVE_1** (P0 (bắt đầu trước)) | Đợt 1 — Core sàn (`plank`/`side_plank`/`push-up`), `squat` (có & không tạ) + `ASK` nền | 30 (3 lớp) | 22 | 11 | **63** |
| **WAVE_2** (P1) | Đợt 2 — Các cặp tạ/máy dễ nhầm (Bench 3 góc, Hinge, Curl, Vertical Pull, Fly/Tricep) | 120 (12 lớp) | 13 | 3 | **136** |
| **WAVE_3** (P2) | Đợt 3 — Phủ đủ 7 lớp Known còn lại + OOC/ASK bù khuyết đạt 280 ảnh Dev | 70 (7 lớp) | 5 | 6 | **81** |
| **Tổng Cohort 2 Dev** | Đủ 22 lớp + OOC gần + `ASK` | **220** | **40** | **20** | **280** |

## Đợt 1 — Core sàn (`plank`/`side_plank`/`push-up`), `squat` (có & không tạ) + `ASK` nền
- **Ưu tiên:** P0 (bắt đầu trước) · **Mục tiêu:** `63` ảnh (`Known=30`, `OOC=22`, `Ambiguous/Unreadable=11`).
- **Lớp Known trong đợt:** `plank, push-up, squat`.
- **OOC trong đợt:** side-plank (15), lunges-split-squat (4), leg-press-wall-sit (3).
- **ASK trong đợt:** high-plank-vs-pushup-unclear (3), heavy-occlusion (4), motion-blur-low-light (4).
- **Yêu cầu chi tiết:**
  - Plank phủ đủ góc chính diện/45°/ngang trái-phải (kể cả ngang che 1 phần tay xa) + forearm & static high plank.
  - Side plank đa góc trái/phải, cẳng tay & bàn tay thẳng, tay trên chống hông hoặc giơ cao.
  - Squat tách tối thiểu 3 bodyweight + 3 goblet/DB + 4 barbell back/front squat.
  - Thu thập 11 ảnh mờ/che khuất/high-plank vs push-up cần ASK ngay từ đợt 1.

## Đợt 2 — Các cặp tạ/máy dễ nhầm (Bench 3 góc, Hinge, Curl, Vertical Pull, Fly/Tricep)
- **Ưu tiên:** P1 · **Mục tiêu:** `136` ảnh (`Known=120`, `OOC=13`, `Ambiguous/Unreadable=3`).
- **Lớp Known trong đợt:** `bench press, incline bench press, decline bench press, deadlift, romanian deadlift, barbell biceps curl, hammer curl, lat pulldown, pull up, chest fly machine, tricep dips, tricep pushdown`.
- **OOC trong đợt:** dumbbell-cable-fly (3), floor-machine-chest-press (3), kettlebell-swing-good-morning (3), dumbbell-cable-preacher-curl (2), chin-up-inverted-row (2).
- **ASK trong đợt:** hidden-bench-angle (3).
- **Yêu cầu chi tiết:**
  - Mỗi cặp dễ nhầm chốt trước câu hỏi ranh giới với 2 chuyên gia thể hình.
  - Bench 3 góc phải thấy rõ độ nghiêng lưng ghế cho KNOWN; ảnh trực diện che lưng ghế đưa vào hidden-bench-angle (ASK).
  - Deadlift vs RDL bảo đảm nhìn rõ vị trí tạ (sàn/ống chân dưới vs giữa đùi-cẳng) và góc gối.

## Đợt 3 — Phủ đủ 7 lớp Known còn lại + OOC/ASK bù khuyết đạt 280 ảnh Dev
- **Ưu tiên:** P2 · **Mục tiêu:** `81` ảnh (`Known=70`, `OOC=5`, `Ambiguous/Unreadable=6`).
- **Lớp Known trong đợt:** `hip thrust, lateral raise, leg extension, leg raises, russian twist, shoulder press, t bar row`.
- **OOC trong đợt:** glute-bridge-back-extension (2), seated-cable-bent-over-row (2), bicycle-crunch-mountain-climber (1).
- **ASK trong đợt:** extreme-crop (2), multi-person-conflicting (2), collage-multi-frame (2).
- **Yêu cầu chi tiết:**
  - Hoàn tất đủ 22 lớp Known (10 ảnh/lớp = 220), 40 OOC, 20 Ambiguous/Unreadable = 280 ảnh Cohort 2 Dev.
  - Kiểm tra độ phủ tối thiểu >= 5 person_code/source_group độc lập mỗi lớp, tỷ lệ khung hình tự nhiên (không 640x640 Stretch).
  - CHƯA thu thập/mở verification holdout trong bước này; hoàn tất và khóa Dev trước.

## Quy tắc chia nhóm nguồn & kiểm tra trùng lặp sau mỗi đợt

1. Mỗi người tập (`person_code`) và mỗi video/buổi (`source_group`) được ghi nhận ngay khi nhập ảnh; khi kiểm tra/chia tập sau này, **toàn bộ ảnh cùng `person_code`, `source_group`, hoặc cụm `dHash <= 6` phải đi cùng nhau**.
2. Chạy `cohort2_collection.py scan-intake` (hoàn toàn offline, 0 model, 0 API trả phí) để kiểm tra exact SHA-256 + `dHash` với `fitness.v1i.coco/train/` và các manifest dev cũ.
3. Nếu không có dữ liệu train gốc của `IMAGE-001`, luôn giữ `train_provenance_status = "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST"` và **không** tuyên bố đã loại hết trùng nguồn.
