# Chuẩn Bị Thu Thập Cohort 2 Dev (`cohort2-dev-collection-20261202`)

> **Hiện trạng thực nhận:** `0` ảnh thực nhận (`0/280`), `0` nhãn đã review.  
> **Trạng thái cấu hình:** Giữ `H1` (`arm-a-v2.1-h1`) và `IMAGE-001` nguyên trạng; **chưa** thu thập hoặc mở Verification Holdout; **chưa** chạy model hoặc gọi API trả phí.

## Thành phần đã chuẩn bị

1. **Cấu trúc thư mục ngoài Git (`D:\Projects\cohort2-dev-collection-20261202\`):**
   - `known/` (`22` thư mục con tương ứng đủ 22 nhãn chuẩn, mỗi lớp mục tiêu 10 ảnh)
   - `ooc/` (`side-plank`, `gym-near-variants/*`, `yoga-mat-non-catalog/*`, `non-exercise-idle`)
   - `ambiguous-unreadable/` (`7` nhóm lỗi mờ/che khuất/ẩn góc ghế/high-plank vs push-up/crop/đa người/collage)
   - `private-metadata/person-consent-registry.template.csv` (lưu mapping `person_code` ↔ `consent_reference` **ngoài Git**, không đưa danh tính vào report công khai)
   - `review/cohort2-intake-review-ui.html` (giao diện nhập ảnh local + review mù 2 chuyên gia + xuất CSV/Manifest offline)
2. **Tài liệu hướng dẫn & kế hoạch trong repo (metadata-only, không chứa ảnh/PII):**
   - [CAPTURE-AND-LABELING-GUIDE.md](CAPTURE-AND-LABELING-GUIDE.md)
   - [WAVE-COLLECTION-PLAN.md](WAVE-COLLECTION-PLAN.md)
   - [cohort2-dev-manifest.template.json](cohort2-dev-manifest.template.json)
   - [cohort2-intake.template.csv](cohort2-intake.template.csv)
   - [intake-status.json](intake-status.json)

## Giới hạn & kiểm soát bắt buộc

- `trainProvenanceStatus`: `UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST` — không có tập train `IMAGE-001` để kiểm tra nên **không tuyên bố đã loại hết trùng nguồn**.
- Cấm dùng dự đoán `IMAGE-001` hoặc LLM làm ground truth; toàn bộ ảnh cùng `person_code` / `source_group` / cụm `dHash <= 6` phải đi cùng nhau khi chia tập.
