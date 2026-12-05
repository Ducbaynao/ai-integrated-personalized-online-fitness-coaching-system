# Hướng dẫn Review Nhãn 75 Case P2 Cohort 1 (`unseen-train-holdaside-75-manifest.json`)

> **Manifest gốc (giữ nguyên):** [unseen-train-holdaside-75-manifest.json](unseen-train-holdaside-75-manifest.json) (`SHA-256: 951705f50d137840cc8a39fbaa8d3d34f8d99675cae84d0dc619025739bb22c5`)  
> **Trạng thái hiện tại:** `PROVISIONAL_SINGLE_REVIEWER` (**CHƯA** chọn sẵn; **CHƯA** ghi `user confirmed`).  
> **Bản chất tập dữ liệu:** Đây là **tập dev bổ sung** (lấy từ `fitness.v1i.coco/train/`, disjoint `source_group` + `image_sha256` khỏi 183 ca đã gửi LLM), **KHÔNG phải holdout chưa xem** (`IMAGE-001` CPU từng chạy trên `train/`; `valid/` và `test/` vẫn đóng).  
> **Tách bạch xác nhận:** Xác nhận nhãn cho 75 ảnh này **chỉ xác nhận nhãn ảnh Cohort 1** — **KHÔNG** đồng nghĩa toàn bộ taxonomy `IMAGE-001-tax-v2-proposed` (22 lớp) đã được phê duyệt sản phẩm.  
> **Chống thiên lệch:** Đã **ẩn toàn bộ** dự đoán, điểm số và kết quả đúng/sai của `IMAGE-001` trên HTML lẫn PNG.

## 1. Đường dẫn mở nhanh (ngoài `~/.gemini` và ngoài repo Git)

- **Giao diện review tương tác (mở bằng Edge/Chrome):** `D:\Projects\external-dev-label-review-20261202\p2-cohort1-75\review-ui.html`
- **Thư mục các trang Contact Sheet ảnh lớn (`360×360` px):** `D:\Projects\external-dev-label-review-20261202\p2-cohort1-75\pages`
- **Bảng CSV gốc trong repo (giữ nguyên):** [review-checklist-75.csv](review-checklist-75.csv)

## 2. Danh sách 9 trang Contact Sheet (chia theo lớp, tối đa 10 ảnh/trang)

| Trang | Nhóm lớp | Số ảnh | Phạm vi `#` | Đường dẫn tuyệt đối |
|---:|---|---:|---|---|
| 1 | Known: Plank (1/2) | 8 | `#01`–`#08` | `D:\Projects\external-dev-label-review-20261202\p2-cohort1-75\pages\page-01-plank-1.png` |
| 2 | Known: Plank (2/2) | 7 | `#09`–`#15` | `D:\Projects\external-dev-label-review-20261202\p2-cohort1-75\pages\page-02-plank-2.png` |
| 3 | Known: Squat (1/2) | 8 | `#16`–`#23` | `D:\Projects\external-dev-label-review-20261202\p2-cohort1-75\pages\page-03-squat-1.png` |
| 4 | Known: Squat (2/2) | 7 | `#24`–`#30` | `D:\Projects\external-dev-label-review-20261202\p2-cohort1-75\pages\page-04-squat-2.png` |
| 5 | Out-of-Catalog: Child's Pose (Baby) | 10 | `#31`–`#40` | `D:\Projects\external-dev-label-review-20261202\p2-cohort1-75\pages\page-05-ooc-child-pose.png` |
| 6 | Out-of-Catalog: Cobra Pose (Snake) | 10 | `#41`–`#50` | `D:\Projects\external-dev-label-review-20261202\p2-cohort1-75\pages\page-06-ooc-cobra-pose.png` |
| 7 | Out-of-Catalog: Side Plank (1/2) | 8 | `#51`–`#58` | `D:\Projects\external-dev-label-review-20261202\p2-cohort1-75\pages\page-07-side-plank-1.png` |
| 8 | Out-of-Catalog: Side Plank (2/2) | 7 | `#59`–`#65` | `D:\Projects\external-dev-label-review-20261202\p2-cohort1-75\pages\page-08-side-plank-2.png` |
| 9 | Out-of-Catalog: Superman | 10 | `#66`–`#75` | `D:\Projects\external-dev-label-review-20261202\p2-cohort1-75\pages\page-09-ooc-superman.png` |

## 3. Quy trình sau khi bạn review xong

1. Mở giao diện HTML, kiểm tra đủ 75 ảnh (click ảnh để phóng to), chọn **Đồng ý / Sửa nhãn / Không xác định** và bấm **Xuất CSV đã review** (`review-checklist-75-reviewed.csv`).
2. **Giữ nguyên manifest gốc** [unseen-train-holdaside-75-manifest.json](unseen-train-holdaside-75-manifest.json). Sau khi nhận CSV của bạn, chạy lệnh `apply-p2-cohort1-review` để **version lại manifest (`v2-reviewed`) và đóng băng lại SHA-256** trước mọi quyết định chạy live:

```powershell
D:\Projects\image-001-inference-env\Scripts\python.exe tools\exercise_image_benchmark.py apply-p2-cohort1-review `
  --pilot-manifest reports\evaluation\exercise-image\p2-dev-experiment-20261202\unseen-train-holdaside-75-manifest.json `
  --reviewed-csv <duong-dan-toi-review-checklist-75-reviewed.csv> `
  --dev-predictions reports\evaluation\exercise-image\fitness-coco-dev-20261201\provisional-cpu-predictions-264-reps.jsonl `
  --images-root "C:\Users\Admin\Downloads\fitness.v1i.coco\train" `
  --out-dir reports\evaluation\exercise-image\p2-dev-experiment-20261202-v2-reviewed
```
