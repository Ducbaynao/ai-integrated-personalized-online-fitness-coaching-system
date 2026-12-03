# Bảng Xác Nhận Nhãn — External-Dev Pilot (`fitness.v1i.coco/train`)

> **Phạm vi dữ liệu:** Chỉ đọc **`fitness.v1i.coco/train/`** (`valid/` và `test/` **CHƯA MỞ**).  
> **Trạng thái nhãn:** **`PROVISIONAL_SINGLE_REVIEWER`** (`reviewerCount=1`, `independentDualReviewCompleted=false`). Mọi nhãn trong tập đánh giá chính dưới đây mới qua **1 reviewer** rà soát trực quan, **KHÔNG** hiển thị dự đoán của `IMAGE-001` để phục vụ review độc lập.  
> **Tách nhóm tranh cãi:** Toàn bộ **`47` `source_group`** gắn `NEEDS_USER_CONFIRMATION` đã được **tách hoàn toàn khỏi tập đánh giá chính** (lưu riêng tại `excluded-controversial-47-manifest.json` & `excluded-controversial-47.csv`).  
> **Giới hạn domain:** Chỉ có **`2/22` bài thuộc danh mục (`plank`, `squat`)** + **`4` nhóm ngoài danh mục (`side_plank`, `child_pose`, `cobra_pose`, `superman`)**; toàn bộ ảnh đã qua Roboflow `640×640 Stretch` + box brightness.

## 1. Tóm tắt tách nhóm tranh cãi & quy tắc chọn mẫu cố định

- **Quy tắc chọn mẫu:** Lấy `1` ảnh đại diện cho mỗi `source_group` sạch (`PROVISIONAL_SINGLE_REVIEWER`), sắp thứ tự bằng `sha256('extdev-pilot-20261202-v1:' + normalized_label + ':' + source_group)` (hoàn toàn **mù** với đúng/sai của `IMAGE-001`), sau đó xáo trộn ID thành `extdev-001` .. `extdev-070`.

| Nhãn chuẩn hóa (`provisional`) | Phân loại (`evaluability`) | Tổng `source_group` sạch (provisional) | Nhóm tranh cãi đã tách (`NEEDS_USER_CONFIRMATION`) | Số mẫu chọn vào Pilot |
|---|---|---:|---:|---:|
| `plank` | `KNOWN_IN_CATALOG` | 30 | 17 | **15** |
| `squat` | `KNOWN_IN_CATALOG` | 40 | 0 | **15** |
| `OUT_OF_CATALOG:side_plank` | `OUT_OF_CATALOG` | 46 | 3 | **10** |
| `OUT_OF_CATALOG:child_pose` | `OUT_OF_CATALOG` | 39 | 9 | **10** |
| `OUT_OF_CATALOG:cobra_pose` | `OUT_OF_CATALOG` | 31 | 7 | **10** |
| `OUT_OF_CATALOG:superman` | `OUT_OF_CATALOG` | 31 | 8 | **10** |
| `AMBIGUOUS:squat_special_frame` | `AMBIGUOUS` (tách riêng) | 0 | 3 | **0 (đã tách)** |
| **Tổng cộng** | — | **217** | **47** | **70** |

## 2. Contact Sheets trực quan (lưu ngoài repo để tránh copy ảnh bên thứ ba)

- **Tập Pilot chính (`70` ảnh, đánh số `[#01]`..`[#70]` khớp cột `#` bên dưới):** `contact-sheet-extdev-pilot-70.png` (trong thư mục scratch ngoài repo).
- **Tập tách riêng còn tranh cãi (`47` ảnh, đánh số `[#01]`..`[#47]`):** `contact-sheet-extdev-excluded-47.png` (trong thư mục scratch ngoài repo).

## 3. Bảng xác nhận nhãn Pilot chính (`70` ca — `PROVISIONAL_SINGLE_REVIEWER`, mù với `IMAGE-001`)

Đề nghị Reviewer 2 / chủ dự án đối chiếu cột `#` với `contact-sheet-extdev-pilot-70.png` (hoặc `label-confirmation-pilot-70.csv`). Nếu đồng ý toàn bộ từng lớp có thể xác nhận theo lô; nếu nghi ngờ ca nào ghi rõ mã `extdev-XXX`.

| `#` | `case_id` | `source_group` | `base_prefix` | `source_label` | Nhãn provisional | `evaluability` | Trạng thái | Xác nhận (`OK` / sửa) |
|---:|---|---|---|---|---|---|---|---|
| 1 | `extdev-006` | `fitcoco_src_0049` | `plank002_jpg` | `Plank` | `plank` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 2 | `extdev-028` | `fitcoco_src_0050` | `plank004_jpg` | `Plank` | `plank` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 3 | `extdev-040` | `fitcoco_src_0053` | `plank011_png` | `Plank` | `plank` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 4 | `extdev-014` | `fitcoco_src_0059` | `plank019_jpg` | `Plank` | `plank` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 5 | `extdev-062` | `fitcoco_src_0061` | `plank023_jpg` | `Plank` | `plank` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 6 | `extdev-056` | `fitcoco_src_0062` | `plank024_jpg` | `Plank` | `plank` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 7 | `extdev-012` | `fitcoco_src_0063` | `plank026_png` | `Plank` | `plank` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 8 | `extdev-032` | `fitcoco_src_0064` | `plank027_png` | `Plank` | `plank` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 9 | `extdev-005` | `fitcoco_src_0066` | `plank030_jpg` | `Plank` | `plank` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 10 | `extdev-035` | `fitcoco_src_0070` | `plank035_jpg` | `Plank` | `plank` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 11 | `extdev-070` | `fitcoco_src_0071` | `plank050_jpg` | `Plank` | `plank` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 12 | `extdev-023` | `fitcoco_src_0073` | `plank052_png` | `Plank` | `plank` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 13 | `extdev-034` | `fitcoco_src_0075` | `plank054_jpg` | `Plank` | `plank` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 14 | `extdev-047` | `fitcoco_src_0076` | `plank055_jpg` | `Plank` | `plank` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 15 | `extdev-051` | `fitcoco_src_0077` | `plank056_jpg` | `Plank` | `plank` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 16 | `extdev-029` | `fitcoco_src_0164` | `squat13_png` | `Squat` | `squat` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 17 | `extdev-045` | `fitcoco_src_0167` | `squat16_jpeg` | `Squat` | `squat` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 18 | `extdev-010` | `fitcoco_src_0168` | `squat1_jpg` | `Squat` | `squat` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 19 | `extdev-068` | `fitcoco_src_0172` | `squat27_png` | `Squat` | `squat` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 20 | `extdev-066` | `fitcoco_src_0173` | `squat2_jpg` | `Squat` | `squat` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 21 | `extdev-043` | `fitcoco_src_0175` | `squat32_png` | `Squat` | `squat` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 22 | `extdev-003` | `fitcoco_src_0176` | `squat33_png` | `Squat` | `squat` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 23 | `extdev-033` | `fitcoco_src_0178` | `squat35_png` | `Squat` | `squat` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 24 | `extdev-050` | `fitcoco_src_0182` | `squat3_jpg` | `Squat` | `squat` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 25 | `extdev-024` | `fitcoco_src_0183` | `squat41_jpeg` | `Squat` | `squat` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 26 | `extdev-054` | `fitcoco_src_0187` | `squat45_jpeg` | `Squat` | `squat` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 27 | `extdev-027` | `fitcoco_src_0190` | `squat49_jpg` | `Squat` | `squat` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 28 | `extdev-049` | `fitcoco_src_0194` | `squat52_png` | `Squat` | `squat` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 29 | `extdev-019` | `fitcoco_src_0198` | `squat57_jpg` | `Squat` | `squat` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 30 | `extdev-069` | `fitcoco_src_0204` | `squat8_png` | `Squat` | `squat` | `KNOWN_IN_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 31 | `extdev-011` | `fitcoco_src_0005` | `Baby_07_png` | `Baby` | `OUT_OF_CATALOG:child_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 32 | `extdev-058` | `fitcoco_src_0008` | `Baby_11_png` | `Baby` | `OUT_OF_CATALOG:child_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 33 | `extdev-059` | `fitcoco_src_0012` | `Baby_15_png` | `Baby` | `OUT_OF_CATALOG:child_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 34 | `extdev-052` | `fitcoco_src_0014` | `Baby_17_png` | `Baby` | `OUT_OF_CATALOG:child_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 35 | `extdev-048` | `fitcoco_src_0021` | `Baby_27_png` | `Baby` | `OUT_OF_CATALOG:child_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 36 | `extdev-013` | `fitcoco_src_0028` | `Baby_34_png` | `Baby` | `OUT_OF_CATALOG:child_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 37 | `extdev-053` | `fitcoco_src_0034` | `Baby_40_png` | `Baby` | `OUT_OF_CATALOG:child_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 38 | `extdev-065` | `fitcoco_src_0036` | `Baby_42_jpg` | `Baby` | `OUT_OF_CATALOG:child_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 39 | `extdev-055` | `fitcoco_src_0037` | `Baby_44_jpg` | `Baby` | `OUT_OF_CATALOG:child_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 40 | `extdev-017` | `fitcoco_src_0048` | `Baby_60_jpg` | `Baby` | `OUT_OF_CATALOG:child_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 41 | `extdev-015` | `fitcoco_src_0129` | `----2-_jpg` | `Snake` | `OUT_OF_CATALOG:cobra_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 42 | `extdev-036` | `fitcoco_src_0133` | `15-0_png` | `Snake` | `OUT_OF_CATALOG:cobra_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 43 | `extdev-039` | `fitcoco_src_0145` | `53-0_png` | `Snake` | `OUT_OF_CATALOG:cobra_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 44 | `extdev-042` | `fitcoco_src_0148` | `62-0_png` | `Snake` | `OUT_OF_CATALOG:cobra_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 45 | `extdev-063` | `fitcoco_src_0149` | `68-0_png` | `Snake` | `OUT_OF_CATALOG:cobra_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 46 | `extdev-026` | `fitcoco_src_0152` | `88-0_png` | `Snake` | `OUT_OF_CATALOG:cobra_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 47 | `extdev-041` | `fitcoco_src_0154` | `90-0_png` | `Snake` | `OUT_OF_CATALOG:cobra_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 48 | `extdev-061` | `fitcoco_src_0156` | `97-0_png` | `Snake` | `OUT_OF_CATALOG:cobra_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 49 | `extdev-004` | `fitcoco_src_0159` | `images--5-_jpg` | `Snake` | `OUT_OF_CATALOG:cobra_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 50 | `extdev-044` | `fitcoco_src_0160` | `images--6-_jpg` | `Snake` | `OUT_OF_CATALOG:cobra_pose` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 51 | `extdev-064` | `fitcoco_src_0080` | `Sideplank_002_jpg` | `Sideplank` | `OUT_OF_CATALOG:side_plank` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 52 | `extdev-067` | `fitcoco_src_0082` | `Sideplank_004_jpg` | `Sideplank` | `OUT_OF_CATALOG:side_plank` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 53 | `extdev-037` | `fitcoco_src_0088` | `Sideplank_013_jpg` | `Sideplank` | `OUT_OF_CATALOG:side_plank` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 54 | `extdev-021` | `fitcoco_src_0094` | `Sideplank_021_jpg` | `Sideplank` | `OUT_OF_CATALOG:side_plank` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 55 | `extdev-022` | `fitcoco_src_0095` | `Sideplank_022_jpg` | `Sideplank` | `OUT_OF_CATALOG:side_plank` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 56 | `extdev-038` | `fitcoco_src_0101` | `Sideplank_028_jpg` | `Sideplank` | `OUT_OF_CATALOG:side_plank` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 57 | `extdev-020` | `fitcoco_src_0104` | `Sideplank_034_jpg` | `Sideplank` | `OUT_OF_CATALOG:side_plank` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 58 | `extdev-007` | `fitcoco_src_0120` | `Sideplank_051_jpg` | `Sideplank` | `OUT_OF_CATALOG:side_plank` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 59 | `extdev-002` | `fitcoco_src_0123` | `Sideplank_054_jpg` | `Sideplank` | `OUT_OF_CATALOG:side_plank` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 60 | `extdev-030` | `fitcoco_src_0128` | `Sideplank_060_jpg` | `Sideplank` | `OUT_OF_CATALOG:side_plank` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 61 | `extdev-060` | `fitcoco_src_0210` | `Superman_005_jpg` | `Superman` | `OUT_OF_CATALOG:superman` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 62 | `extdev-008` | `fitcoco_src_0222` | `Superman_024_jpg` | `Superman` | `OUT_OF_CATALOG:superman` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 63 | `extdev-031` | `fitcoco_src_0223` | `Superman_027_jpg` | `Superman` | `OUT_OF_CATALOG:superman` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 64 | `extdev-057` | `fitcoco_src_0228` | `Superman_036_jpg` | `Superman` | `OUT_OF_CATALOG:superman` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 65 | `extdev-016` | `fitcoco_src_0230` | `Superman_038_png` | `Superman` | `OUT_OF_CATALOG:superman` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 66 | `extdev-018` | `fitcoco_src_0235` | `Superman_046_jpg` | `Superman` | `OUT_OF_CATALOG:superman` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 67 | `extdev-046` | `fitcoco_src_0237` | `Superman_048_jpg` | `Superman` | `OUT_OF_CATALOG:superman` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 68 | `extdev-001` | `fitcoco_src_0239` | `Superman_053_jpg` | `Superman` | `OUT_OF_CATALOG:superman` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 69 | `extdev-009` | `fitcoco_src_0240` | `Superman_054_jpg` | `Superman` | `OUT_OF_CATALOG:superman` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |
| 70 | `extdev-025` | `fitcoco_src_0243` | `Superman_058_jpg` | `Superman` | `OUT_OF_CATALOG:superman` | `OUT_OF_CATALOG` | `PROVISIONAL_SINGLE_REVIEWER` | `[ ]` |

## 4. Các nhóm còn tranh cãi đã tách khỏi tập đánh giá chính (`47` `source_group` — `NEEDS_USER_CONFIRMATION`)

Các nhóm dưới đây **KHÔNG** có mặt trong `pilot-manifest.json` và **KHÔNG** đưa vào điểm đánh giá chính cho tới khi được user / reviewer 2 xác nhận chính thức.

### 1) Nhóm `object` nhìn giống `plank` (gán nhầm `object` trong COCO export) (`16` nhóm)

| `#` | `audit_case_id` | `source_group` | `base_prefix` | `source_label` | Đề xuất (`provisional`) | Lý do tách riêng | Xác nhận |
|---:|---|---|---|---|---|---|---|
| 1 | `fitdev-0590` | `fitcoco_src_0249` | `plank006_jpg` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |
| 2 | `fitdev-0596` | `fitcoco_src_0250` | `plank008_jpg` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |
| 3 | `fitdev-0608` | `fitcoco_src_0251` | `plank013_png` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |
| 4 | `fitdev-0611` | `fitcoco_src_0252` | `plank014_jpg` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |
| 5 | `fitdev-0665` | `fitcoco_src_0253` | `plank036_jpg` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |
| 6 | `fitdev-0668` | `fitcoco_src_0254` | `plank037_jpg` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |
| 7 | `fitdev-0671` | `fitcoco_src_0255` | `plank039_jpg` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |
| 8 | `fitdev-0674` | `fitcoco_src_0256` | `plank040_jpg` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |
| 9 | `fitdev-0677` | `fitcoco_src_0257` | `plank041_jpg` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |
| 10 | `fitdev-0680` | `fitcoco_src_0258` | `plank042_jpg` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |
| 11 | `fitdev-0683` | `fitcoco_src_0259` | `plank043_jpg` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |
| 12 | `fitdev-0686` | `fitcoco_src_0260` | `plank044_jpg` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |
| 13 | `fitdev-0689` | `fitcoco_src_0261` | `plank045_png` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |
| 14 | `fitdev-0692` | `fitcoco_src_0262` | `plank046_jpg` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |
| 15 | `fitdev-0695` | `fitcoco_src_0263` | `plank047_jpg` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |
| 16 | `fitdev-0698` | `fitcoco_src_0264` | `plank048_jpg` | `object` | `plank` (`KNOWN_IN_CATALOG`) | source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export). | `[ ]` |

### 2) Nhóm `object` / `Snake` trùng chéo nhãn → đề xuất `OUT_OF_CATALOG:cobra_pose` (`5` nhóm)

| `#` | `audit_case_id` | `source_group` | `base_prefix` | `source_label` | Đề xuất (`provisional`) | Lý do tách riêng | Xác nhận |
|---:|---|---|---|---|---|---|---|
| 17 | `fitdev-0034` | `fitcoco_src_0139` | `34-0_png` | `Snake` | `OUT_OF_CATALOG:cobra_pose` (`OUT_OF_CATALOG`) | visually Yoga Cobra Pose / Bhujangasana (out of 22-class catalog); cross_label_near_duplicate_with_object | `[ ]` |
| 18 | `fitdev-0010` | `fitcoco_src_0245` | `10-0_png` | `object` | `OUT_OF_CATALOG:cobra_pose` (`OUT_OF_CATALOG`) | source_label='object'; visual inspection shows Yoga Cobra Pose (near Snake category). | `[ ]` |
| 19 | `fitdev-0040` | `fitcoco_src_0246` | `4-0_png` | `object` | `OUT_OF_CATALOG:cobra_pose` (`OUT_OF_CATALOG`) | source_label='object'; visual inspection shows Yoga Cobra Pose (near Snake category). | `[ ]` |
| 20 | `fitdev-0093` | `fitcoco_src_0247` | `82-0_png` | `object` | `OUT_OF_CATALOG:cobra_pose` (`OUT_OF_CATALOG`) | source_label='object'; visual inspection shows Yoga Cobra Pose (near Snake category). | `[ ]` |
| 21 | `fitdev-0575` | `fitcoco_src_0248` | `images--7-_jpg` | `object` | `OUT_OF_CATALOG:cobra_pose` (`OUT_OF_CATALOG`) | source_label='object'; visual inspection shows Yoga Cobra Pose (near Snake category). | `[ ]` |

### 3) Nhóm `Squat` khung hình đặc biệt → `AMBIGUOUS` (2 người / infographic / collage) (`3` nhóm)

| `#` | `audit_case_id` | `source_group` | `base_prefix` | `source_label` | Đề xuất (`provisional`) | Lý do tách riêng | Xác nhận |
|---:|---|---|---|---|---|---|---|
| 22 | `fitdev-0794` | `fitcoco_src_0186` | `squat44_png` | `Squat` | `AMBIGUOUS:squat_special_frame` (`AMBIGUOUS`) | two_people_in_frame | `[ ]` |
| 23 | `fitdev-0812` | `fitcoco_src_0192` | `squat50_png` | `Squat` | `AMBIGUOUS:squat_special_frame` (`AMBIGUOUS`) | infographic_diagram_overlay | `[ ]` |
| 24 | `fitdev-0820` | `fitcoco_src_0195` | `squat53_jpg` | `Squat` | `AMBIGUOUS:squat_special_frame` (`AMBIGUOUS`) | split_two_angle_collage | `[ ]` |

### 4) Nhóm `Plank` có sơ đồ & chữ hướng dẫn phủ lên ảnh (`1` nhóm)

| `#` | `audit_case_id` | `source_group` | `base_prefix` | `source_label` | Đề xuất (`provisional`) | Lý do tách riêng | Xác nhận |
|---:|---|---|---|---|---|---|---|
| 25 | `fitdev-0653` | `fitcoco_src_0067` | `plank031_jpg` | `Plank` | `plank` (`KNOWN_IN_CATALOG`) | diagram_and_chinese_text_overlay | `[ ]` |

### 5) Nhóm ngoài danh mục (`Baby`/`Snake`/`Sideplank`/`Superman`) dạng tranh vẽ / chữ phủ (`22` nhóm)

| `#` | `audit_case_id` | `source_group` | `base_prefix` | `source_label` | Đề xuất (`provisional`) | Lý do tách riêng | Xác nhận |
|---:|---|---|---|---|---|---|---|
| 26 | `fitdev-0119` | `fitcoco_src_0001` | `Baby_01_png` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); vector_illustration_child_pose | `[ ]` |
| 27 | `fitdev-0127` | `fitcoco_src_0004` | `Baby_06_png` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); annotated_text_arrows_child_pose | `[ ]` |
| 28 | `fitdev-0145` | `fitcoco_src_0010` | `Baby_13_png` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); vector_illustration_child_pose | `[ ]` |
| 29 | `fitdev-0148` | `fitcoco_src_0011` | `Baby_14_png` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); vector_illustration_child_pose | `[ ]` |
| 30 | `fitdev-0160` | `fitcoco_src_0015` | `Baby_18_png` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); vector_illustration_child_pose | `[ ]` |
| 31 | `fitdev-0166` | `fitcoco_src_0017` | `Baby_20_png` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); text_banner_child_pose | `[ ]` |
| 32 | `fitdev-0175` | `fitcoco_src_0020` | `Baby_25_png` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); vector_illustration_child_pose | `[ ]` |
| 33 | `fitdev-0190` | `fitcoco_src_0024` | `Baby_30_png` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); annotated_text_arrows_child_pose | `[ ]` |
| 34 | `fitdev-0199` | `fitcoco_src_0027` | `Baby_33_png` | `Baby` | `OUT_OF_CATALOG:child_pose` (`OUT_OF_CATALOG`) | visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog); vector_illustration_child_pose | `[ ]` |
| 35 | `fitdev-0322` | `fitcoco_src_0099` | `Sideplank_026_jpg` | `Sideplank` | `OUT_OF_CATALOG:side_plank` (`OUT_OF_CATALOG`) | side plank (distinct from 22-class forearm plank); vector_diagram | `[ ]` |
| 36 | `fitdev-0346` | `fitcoco_src_0106` | `Sideplank_036_png` | `Sideplank` | `OUT_OF_CATALOG:side_plank` (`OUT_OF_CATALOG`) | side plank (distinct from 22-class forearm plank); infographic_text_overlay | `[ ]` |
| 37 | `fitdev-0367` | `fitcoco_src_0113` | `Sideplank_043_jpg` | `Sideplank` | `OUT_OF_CATALOG:side_plank` (`OUT_OF_CATALOG`) | side plank (distinct from 22-class forearm plank); vector_diagram | `[ ]` |
| 38 | `fitdev-0028` | `fitcoco_src_0137` | `3-0_png` | `Snake` | `OUT_OF_CATALOG:cobra_pose` (`OUT_OF_CATALOG`) | visually Yoga Cobra Pose / Bhujangasana (out of 22-class catalog); text_banner_cobra_pose | `[ ]` |
| 39 | `fitdev-0108` | `fitcoco_src_0155` | `91-0_png` | `Snake` | `OUT_OF_CATALOG:cobra_pose` (`OUT_OF_CATALOG`) | visually Yoga Cobra Pose / Bhujangasana (out of 22-class catalog); text_label_cobra_pose | `[ ]` |
| 40 | `fitdev-0444` | `fitcoco_src_0214` | `Superman_010_jpg` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); text_overlay | `[ ]` |
| 41 | `fitdev-0459` | `fitcoco_src_0218` | `Superman_017_jpg` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); sketch_illustration | `[ ]` |
| 42 | `fitdev-0462` | `fitcoco_src_0219` | `Superman_018_png` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); mirrored_text_overlay | `[ ]` |
| 43 | `fitdev-0465` | `fitcoco_src_0220` | `Superman_021_jpg` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); mirrored_text_overlay | `[ ]` |
| 44 | `fitdev-0492` | `fitcoco_src_0225` | `Superman_032_jpg` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); text_overlay | `[ ]` |
| 45 | `fitdev-0498` | `fitcoco_src_0227` | `Superman_034_jpg` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); text_overlay | `[ ]` |
| 46 | `fitdev-0549` | `fitcoco_src_0241` | `Superman_055_jpg` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); diagram_text_overlay | `[ ]` |
| 47 | `fitdev-0557` | `fitcoco_src_0244` | `Superman_059_jpg` | `Superman` | `OUT_OF_CATALOG:superman` (`OUT_OF_CATALOG`) | prone superman / back extension (not in 22-class catalog); cartoon_illustration_text | `[ ]` |
