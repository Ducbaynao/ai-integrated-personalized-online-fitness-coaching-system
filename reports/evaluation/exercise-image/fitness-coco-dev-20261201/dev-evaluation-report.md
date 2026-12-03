# Fitness v1i COCO Dev Known/Unknown Preparation & Exploratory CPU Report

> **Phạm vi dữ liệu:** Chỉ đọc **`train/`** của `fitness.v1i.coco` (`851` ảnh). Không đọc `valid/` hay `test/`.  
> **Trạng thái review nhãn:** **Mới chỉ có 1 reviewer kiểm đọc trực quan (`independentDualReviewCompleted=False`)**. Có **`47` `source_group`** gắn `NEEDS_USER_CONFIRMATION` (gồm toàn bộ nhóm `object`, ảnh ghép, nhiều người, và tranh minh họa/diagram) chờ người dùng và reviewer thứ 2 xác nhận.  
> **Giới hạn 2/22 lớp:** Tập này **CHỈ** có 2 bài thuộc danh mục là **`plank`** và **`squat`**, thiếu hoàn toàn **20/22** bài còn lại, và bị Roboflow biến đổi `640x640 (Stretch)` + box brightness. **Không đủ để chốt ngưỡng production chung cho cả 22 bài.**

## 1. Thống kê nhóm nguồn & chống trùng lặp (`train/` = 851 ảnh)

- Tổng số ảnh `train/`: **`851`** (`unique_sha256=851`, exact SHA-256 dup=`0`).
- Số tiền tố gốc Roboflow (`.rf.` trước augmentation): **`288`**.
- Số liên kết near-duplicate khác tiền tố phát hiện qua dHash/flip-dHash (`<=6` bit): **`85`** (gộp thành **`12`** cụm).
- **Tổng số `source_group` hợp nhất sau gom augmentation + near-duplicate:** **`264`**.
- Phát hiện **`1`** cặp near-dup khác nhãn nguồn: `Snake/34-0_png` ↔ `object/images--4-_jpg` (`dHash=6`).
- **Xác minh nguồn gốc gốc:** Không xác minh được danh tính người chụp/video gốc từ export Roboflow (`origin_unverified`); chỉ đảm bảo mọi bản augment `.rf.` và near-duplicate dHash không bị tách thành mẫu độc lập.

## 2. Kết quả kiểm đọc trực quan các nhãn `Baby`, `Snake`, `object` & `Sideplank`/`Superman`

| Nhãn nguồn COCO | Ảnh | `source_group` | Nhãn chuẩn hóa đề xuất | Phân loại | Ghi chú trực quan |
|---|---:|---:|---|---|---|
| `Plank` | 93 | 31 | `plank` | `KNOWN_IN_CATALOG` | Forearm plank rõ; `plank031_jpg` có chữ hướng dẫn → chờ confirm |
| `Squat` | 124 | 43 | `squat` | `KNOWN_IN_CATALOG` | Squat rõ; `squat44` (2 người), `squat50` (infographic), `squat53` (collage) → chờ confirm |
| `Sideplank` | 150 | 49 | `OUT_OF_CATALOG:side_plank` | `OUT_OF_CATALOG` | Tuyệt đối không gộp thành `plank`; 3 diagram → chờ confirm |
| `Superman` | 143 | 39 | `OUT_OF_CATALOG:superman` | `OUT_OF_CATALOG` | Back extension/superman ngoài danh mục; 8 diagram/overlay → chờ confirm |
| `Baby` | 148 | 48 | `OUT_OF_CATALOG:child_pose` | `OUT_OF_CATALOG` | **Xem ảnh thật:** tư thế Yoga **Child's Pose (Balasana)** (gồm vector/ảnh), không phải em bé; ngoài 22 bài |
| `Snake` | 127 | 34 | `OUT_OF_CATALOG:cobra_pose` | `OUT_OF_CATALOG` | **Xem ảnh thật:** tư thế Yoga **Cobra / Upward-Facing Dog**; ngoài 22 bài |
| `object` | 66 | 21 | Hỗn hợp (`plank` / `cobra_pose`) | `NEEDS_USER_CONFIRMATION` | **16** nhóm (`plank006..048`) thực chất là `plank` bị gán nhầm `object`; **5** nhóm (`10-0`, `4-0`, `82-0`, `images--4-`, `images--7-`) là Cobra Pose |

## 3. Danh sách `source_group` cần người dùng xác nhận (`NEEDS_USER_CONFIRMATION` = 47 nhóm)

| `case_id` | `source_group` | Nhãn nguồn | Đề xuất | Lý do cần xác nhận |
|---|---|---|---|---|
| `fitdev-0010` | `fitcoco_src_0245` | `object` | `OUT_OF_CATALOG:cobra_pose` (`OUT_OF_CATALOG`) | source_label='object'; visual inspection shows Yoga Cobra Pose (near Snake category). |
| `fitdev-0028` | `fitcoco_src_0137` | `Snake` | `OUT_OF_CATALOG:cobra_pose` (`OUT_OF_CATALOG`) | visually Yoga Cobra Pose / Bhujangasana (out of 22-class catalog); text_banner_cobra_pose |
| `fitdev-0034` | `fitcoco_src_0139` | `Snake` | `OUT_OF_CATALOG:cobra_pose` (`OUT_OF_CATALOG`) | visually Yoga Cobra Pose / Bhujangasana (out of 22-class catalog); cross_label_near_duplicate_with_object |
| `fitdev-0040` | `fitcoco_src_0246` | `object` | `OUT_OF_CATALOG:cobra_pose` (`OUT_OF_CATALOG`) | source_label='object'; visual inspection shows Yoga Cobra Pose (near Snake category). |
| `fitdev-0093` | `fitcoco_src_0247` | `object` | `OUT_OF_CATALOG:cobra_pose` (`OUT_OF_CATALOG`) | source_label='object'; visual inspection shows Yoga Cobra Pose (near Snake category). |
| `fitdev-0108` | `fitcoco_src_0155` | `Snake` | `OUT_OF_CATALOG:cobra_pose` (`OUT_OF_CATALOG`) | visually Yoga Cobra Pose / Bhujangasana (out of 22-class catalog); text_label_cobra_pose |
| `fitdev-0119` | `fitcoco_src_0001` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); vector_illustration_child_pose |
| `fitdev-0127` | `fitcoco_src_0004` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); annotated_text_arrows_child_pose |
| `fitdev-0145` | `fitcoco_src_0010` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); vector_illustration_child_pose |
| `fitdev-0148` | `fitcoco_src_0011` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); vector_illustration_child_pose |
| `fitdev-0160` | `fitcoco_src_0015` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); vector_illustration_child_pose |
| `fitdev-0166` | `fitcoco_src_0017` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); text_banner_child_pose |
| `fitdev-0175` | `fitcoco_src_0020` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); vector_illustration_child_pose |
| `fitdev-0190` | `fitcoco_src_0024` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); annotated_text_arrows_child_pose |
| `fitdev-0199` | `fitcoco_src_0027` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); vector_illustration_child_pose |
| `fitdev-0322` | `fitcoco_src_0099` | `Sideplank` | `OUT_OF_CATALOG:side_plank` (`OUT_OF_CATALOG`) | side plank (distinct from 22-class forearm plank); vector_diagram |
| `fitdev-0346` | `fitcoco_src_0106` | `Sideplank` | `OUT_OF_CATALOG:side_plank` (`OUT_OF_CATALOG`) | side plank (distinct from 22-class forearm plank); infographic_text_overlay |
| `fitdev-0367` | `fitcoco_src_0113` | `Sideplank` | `OUT_OF_CATALOG:side_plank` (`OUT_OF_CATALOG`) | side plank (distinct from 22-class forearm plank); vector_diagram |
| `fitdev-0444` | `fitcoco_src_0214` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); text_overlay |
| `fitdev-0459` | `fitcoco_src_0218` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); sketch_illustration |
| `fitdev-0462` | `fitcoco_src_0219` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); mirrored_text_overlay |
| `fitdev-0465` | `fitcoco_src_0220` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); mirrored_text_overlay |
| `fitdev-0492` | `fitcoco_src_0225` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); text_overlay |
| `fitdev-0498` | `fitcoco_src_0227` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); text_overlay |
| `fitdev-0549` | `fitcoco_src_0241` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); diagram_text_overlay |
| `fitdev-0557` | `fitcoco_src_0244` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); cartoon_illustration_text |
| `fitdev-0575` | `fitcoco_src_0248` | `object` | `OUT_OF_CATALOG:cobra_pose` (`OUT_OF_CATALOG`) | source_label='object'; visual inspection shows Yoga Cobra Pose (near Snake category). |
| `fitdev-0590` | `fitcoco_src_0249` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0596` | `fitcoco_src_0250` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0608` | `fitcoco_src_0251` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0611` | `fitcoco_src_0252` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0653` | `fitcoco_src_0067` | `Plank` | `plank` (`KNOWN_IN_CATALOG`) | diagram_and_chinese_text_overlay |
| `fitdev-0665` | `fitcoco_src_0253` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0668` | `fitcoco_src_0254` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0671` | `fitcoco_src_0255` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0674` | `fitcoco_src_0256` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0677` | `fitcoco_src_0257` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0680` | `fitcoco_src_0258` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0683` | `fitcoco_src_0259` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0686` | `fitcoco_src_0260` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0689` | `fitcoco_src_0261` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0692` | `fitcoco_src_0262` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0695` | `fitcoco_src_0263` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0698` | `fitcoco_src_0264` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). |
| `fitdev-0794` | `fitcoco_src_0186` | `Squat` | `AMBIGUOUS:squat_special_frame` (`AMBIGUOUS`) | two_people_in_frame |
| `fitdev-0812` | `fitcoco_src_0192` | `Squat` | `AMBIGUOUS:squat_special_frame` (`AMBIGUOUS`) | infographic_diagram_overlay |
| `fitdev-0820` | `fitcoco_src_0195` | `Squat` | `AMBIGUOUS:squat_special_frame` (`AMBIGUOUS`) | split_two_angle_collage |

## 4. Kết quả CPU `IMAGE-001` trên tập con tạm sạch (`PROVISIONAL_SINGLE_REVIEWER`, 1 đại diện/`source_group`)

- **Known (`plank` + `squat`):** **`19/30`** Plank + **`0/40`** Squat = **19 / 70 (`27.14%`)**.
- **Out-of-catalog (`Sideplank`, `Superman`, `Baby/child_pose`, `Snake/cobra_pose`):** `147` nhóm (không có ngưỡng: mọi ảnh đều bị gán nhãn trong 22 lớp → false acceptance `100,0%`).

### Phân bố `top1_score` và `margin (top1 - top2)`

| Nhóm | Count | `top1_score` (min / p25 / p50 / p75 / max) | `margin` (min / p25 / p50 / p75 / max) |
|---|---:|---|---|
| `known_correct` | 19 | 0.480531 / 0.734373 / 0.848665 / 0.89868 / 0.999679 | 0.028173 / 0.482131 / 0.698783 / 0.803944 / 0.999377 |
| `known_wrong` | 51 | 0.278899 / 0.467699 / 0.718371 / 0.867334 / 0.997428 | 0.000919 / 0.189263 / 0.54458 / 0.773506 / 0.995228 |
| `unknown (OOC)` | 147 | 0.351934 / 0.658479 / 0.831869 / 0.956538 / 0.999685 | 0.017024 / 0.403702 / 0.703669 / 0.925255 / 0.99941 |

### Khả năng tách từng lớp Out-of-Catalog (không ngưỡng)

- **`OUT_OF_CATALOG:child_pose`** (`n=39`): `top1_score` median `0.900698` (max `0.999209`); hay bị nhận nhầm thành: push-up (24), plank (9), russian twist (4), bench press (1), hip thrust (1).
- **`OUT_OF_CATALOG:cobra_pose`** (`n=31`): `top1_score` median `0.825661` (max `0.997644`); hay bị nhận nhầm thành: push-up (16), russian twist (7), plank (6), bench press (1), tricep pushdown (1).
- **`OUT_OF_CATALOG:side_plank`** (`n=46`): `top1_score` median `0.824267` (max `0.997043`); hay bị nhận nhầm thành: push-up (31), plank (7), russian twist (5), lateral raise (1), tricep dips (1).
- **`OUT_OF_CATALOG:superman`** (`n=31`): `top1_score` median `0.76521` (max `0.999685`); hay bị nhận nhầm thành: russian twist (12), push-up (8), plank (7), leg raises (1), hip thrust (1).

### Bảng thử nghiệm ngưỡng (`dev` Plank/Squat vs 4 OOC — KHÔNG áp dụng trực tiếp cho 22 lớp)

| `top1_min` | `margin_min` | Known Coverage | Selective Acc | Known Accept Acc | OOC False Accept (FAR) | OOC Correct Reject | Escalate/Ask (Known / OOC) |
|---:|---:|---:|---:|---:|---:|---:|---|
| 0.00 | 0.00 | 100.0% | 27.1% | 27.1% | 100.0% | 0.0% | 0/70 / 0/147 |
| 0.00 | 0.20 | 75.7% | 32.1% | 24.3% | 87.8% | 12.2% | 17/70 / 18/147 |
| 0.00 | 0.40 | 62.9% | 36.4% | 22.9% | 74.8% | 25.2% | 26/70 / 37/147 |
| 0.50 | 0.00 | 77.1% | 33.3% | 25.7% | 91.8% | 8.2% | 16/70 / 12/147 |
| 0.50 | 0.20 | 74.3% | 32.7% | 24.3% | 85.7% | 14.3% | 18/70 / 21/147 |
| 0.50 | 0.40 | 62.9% | 36.4% | 22.9% | 74.8% | 25.2% | 26/70 / 37/147 |
| 0.65 | 0.00 | 62.9% | 36.4% | 22.9% | 78.2% | 21.8% | 26/70 / 32/147 |
| 0.65 | 0.20 | 62.9% | 36.4% | 22.9% | 78.2% | 21.8% | 26/70 / 32/147 |
| 0.65 | 0.40 | 62.9% | 36.4% | 22.9% | 74.2% | 25.9% | 26/70 / 38/147 |
| 0.75 | 0.00 | 50.0% | 34.3% | 17.1% | 63.3% | 36.7% | 35/70 / 54/147 |
| 0.75 | 0.20 | 50.0% | 34.3% | 17.1% | 63.3% | 36.7% | 35/70 / 54/147 |
| 0.75 | 0.40 | 50.0% | 34.3% | 17.1% | 63.3% | 36.7% | 35/70 / 54/147 |
| 0.80 | 0.00 | 42.9% | 33.3% | 14.3% | 56.5% | 43.5% | 40/70 / 64/147 |
| 0.80 | 0.20 | 42.9% | 33.3% | 14.3% | 56.5% | 43.5% | 40/70 / 64/147 |
| 0.80 | 0.40 | 42.9% | 33.3% | 14.3% | 56.5% | 43.5% | 40/70 / 64/147 |
| 0.85 | 0.00 | 34.3% | 37.5% | 12.9% | 44.2% | 55.8% | 46/70 / 82/147 |
| 0.85 | 0.20 | 34.3% | 37.5% | 12.9% | 44.2% | 55.8% | 46/70 / 82/147 |
| 0.85 | 0.40 | 34.3% | 37.5% | 12.9% | 44.2% | 55.8% | 46/70 / 82/147 |
| 0.90 | 0.00 | 21.4% | 33.3% | 7.1% | 38.1% | 61.9% | 55/70 / 91/147 |
| 0.90 | 0.20 | 21.4% | 33.3% | 7.1% | 38.1% | 61.9% | 55/70 / 91/147 |
| 0.90 | 0.40 | 21.4% | 33.3% | 7.1% | 38.1% | 61.9% | 55/70 / 91/147 |

## 5. Hạn chế bắt buộc & Dữ liệu cần bổ sung thêm

- **Chỉ phủ 2 / 22 lớp known (`plank`, `squat`):** 20 lớp còn lại chưa hề có mẫu nào trong tập dev này.
- **Artifact Roboflow `640x640 (Stretch)` + box brightness:** Ảnh bị kéo méo tỷ lệ gốc và có vùng sáng chữ nhật quanh người; không phản ánh ảnh chụp dọc/ngang tự nhiên từ camera điện thoại của học viên.
- **Thiếu review độc lập 2 người:** Mới chỉ có 1 reviewer rà contact sheet; các nhóm `NEEDS_USER_CONFIRMATION` (đặc biệt 21 nhóm `object`) chưa được user xác nhận cuối.
- **Cần bổ sung trước khi chốt ngưỡng sản phẩm:** (1) mẫu đại diện đủ 20 lớp known còn lại (đặc biệt `bench` variants, `deadlift`/`RDL`, curls, shoulder press, rows); (2) ảnh thật chưa stretch từ nhiều góc/ánh sáng khác nhau; (3) nhiều ca out-of-catalog gần hơn với tạ/máy (dumbbell fly, kettlebell swing, lunges, leg press) và ảnh non-exercise/nhiều người.
