# Hướng dẫn Review Nhãn 70 Ảnh External-Dev Pilot (`external-dev-pilot-20261202`)

> **Manifest gốc:** [pilot-manifest.json](pilot-manifest.json) (`SHA-256: adfd93c0f665a0450ab3af022f01cd29319687148f060f4581a1a3f7dc48cf49`)  
> **Trạng thái hiện tại:** `PROVISIONAL_SINGLE_REVIEWER` (**CHƯA** có xác nhận của người dùng; chưa thay đổi bất kỳ nhãn nào).  
> **Chống thiên lệch:** Đã **ẩn toàn bộ** dự đoán, điểm số softmax và kết quả đúng/sai của `IMAGE-001` trên mọi trang ảnh và giao diện review.

## 1. Đường dẫn mở nhanh (ngoài `~/.gemini` và ngoài repo Git)

- **Giao diện review tương tác (mở bằng Edge/Chrome):** `D:\Projects\external-dev-label-review-20261202\review-ui.html`
- **Thư mục các trang Contact Sheet ảnh lớn (`360×360` px):** `D:\Projects\external-dev-label-review-20261202\pages`
- **Tài liệu bảng Markdown/CSV trong repo:** [label-confirmation-table.md](label-confirmation-table.md) · [label-confirmation-pilot-70.csv](label-confirmation-pilot-70.csv)

## 2. Danh sách 8 trang Contact Sheet (chia theo lớp, tối đa 10 ảnh/trang)

| Trang | Nhóm lớp | Số ảnh | Phạm vi `#` | Đường dẫn tuyệt đối |
|---:|---|---:|---|---|
| 1 | Known: Plank (1/2) | 8 | `#01`–`#08` | `D:\Projects\external-dev-label-review-20261202\pages\page-01-plank-1.png` |
| 2 | Known: Plank (2/2) | 7 | `#09`–`#15` | `D:\Projects\external-dev-label-review-20261202\pages\page-02-plank-2.png` |
| 3 | Known: Squat (1/2) | 8 | `#16`–`#23` | `D:\Projects\external-dev-label-review-20261202\pages\page-03-squat-1.png` |
| 4 | Known: Squat (2/2) | 7 | `#24`–`#30` | `D:\Projects\external-dev-label-review-20261202\pages\page-04-squat-2.png` |
| 5 | Out-of-Catalog: Child's Pose (Baby) | 10 | `#31`–`#40` | `D:\Projects\external-dev-label-review-20261202\pages\page-05-ooc-child-pose.png` |
| 6 | Out-of-Catalog: Cobra Pose (Snake) | 10 | `#41`–`#50` | `D:\Projects\external-dev-label-review-20261202\pages\page-06-ooc-cobra-pose.png` |
| 7 | Out-of-Catalog: Side Plank | 10 | `#51`–`#60` | `D:\Projects\external-dev-label-review-20261202\pages\page-07-ooc-side-plank.png` |
| 8 | Out-of-Catalog: Superman | 10 | `#61`–`#70` | `D:\Projects\external-dev-label-review-20261202\pages\page-08-ooc-superman.png` |

## 3. Quy trình sau khi bạn review xong

1. Nếu **đồng ý toàn bộ 70 nhãn** trên giao diện hoặc CSV: lưu file `label-confirmation-pilot-70-reviewed.csv` rồi chạy lệnh xác nhận giữ nguyên manifest `v1`.
2. Nếu có **sửa nhãn** hoặc chọn **Không xác định** cho bất kỳ ca nào: **không** chạy live run trên `v1`; chạy `apply-external-dev-review` để **version lại manifest (`v2`) và đóng băng lại toàn bộ SHA-256** trước khi xin chạy live.

```powershell
D:\Projects\image-001-inference-env\Scripts\python.exe tools\exercise_image_benchmark.py apply-external-dev-review `
  --pilot-manifest reports\evaluation\exercise-image\external-dev-pilot-20261202\pilot-manifest.json `
  --reviewed-csv <duong-dan-toi-label-confirmation-pilot-70-reviewed.csv> `
  --dev-predictions reports\evaluation\exercise-image\fitness-coco-dev-20261201\provisional-cpu-predictions-264-reps.jsonl `
  --images-root "C:\Users\Admin\Downloads\fitness.v1i.coco\train" `
  --out-dir reports\evaluation\exercise-image\external-dev-pilot-20261202-v2
```
