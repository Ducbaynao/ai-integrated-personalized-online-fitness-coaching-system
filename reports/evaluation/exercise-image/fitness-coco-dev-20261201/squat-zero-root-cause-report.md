# Kiểm chứng nguyên nhân `IMAGE-001` đạt `0 / 40` trên `Squat` của `fitness.v1i.coco/train`

> **Phạm vi:** Kiểm tra toàn bộ `40` `source_group` đại diện `squat` tạm sạch (`PROVISIONAL_SINGLE_REVIEWER`) và đối chiếu với `47` nhóm `NEEDS_USER_CONFIRMATION`. Không sửa model, không chỉnh ngưỡng, không mở `fitness.v1i.coco/valid` hoặc `test`, không gọi API trả phí.

---

## 1. Xác minh toàn vẹn dữ liệu, nhãn COCO & đối chiếu pipeline gốc (`inference_example.py`)

| Hạng mục kiểm tra | Kết quả thực đo | Bằng chứng |
|---|---|---|
| Số nhóm `squat` sạch (`PROVISIONAL_SINGLE_REVIEWER`) | `40` nhóm độc nhất (`uniqueSourceGroups=40`) | `squat-zero-audit.json` |
| Kiểm tra SHA-256 ảnh trên đĩa vs manifest vs `predict_bytes` | **`0` sai khác (`40/40` khớp byte)** | `diskShaMismatches=0` |
| Kiểm tra COCO `_annotations.coco.json` (`category_id=5` `Squat`) | **`0` sai khác (`40/40` là `Squat`)** | `cocoAnnotationMismatches=0` |
| Kiểm tra thứ tự `labels.json` & trọng số bundle | **`squat` ở index `18/21`**, `modelSha256=d03ac652...3507` | `bundleLabelOrderValid=true` |
| Đối chiếu `ExerciseImageAdapter` vs `inference_example.py` (`6` ảnh đa dạng nhãn đoán) | **`maxAbsTensorDiff = 0.0`**, **`maxAbsTop3ScoreDiff = 0.0`**, Top-3 giống hệt `6/6` | `squat-zero-audit.json` (`parityCases`) |
| Phân bố xác suất `probs[18]` (`squat`) trên `40` ảnh | `min=0.0`, **`p50 = 1e-6`**, `p90 = 0.000127`, `max = 0.007567` | `squatSoftmaxProbStats` |
| Thứ hạng của `squat` trong 22 lớp | `min rank = 4` (0/40 vào Top-3), **`p50 rank = 18/22`**, `max rank = 22` | `squatRankOf22Stats` |

---

## 2. Phân tích 4 giả thuyết nguyên nhân (chỉ kết luận theo bằng chứng)

1. **Lỗi annotation hoặc mapping trong `fitness.v1i.coco` → LOẠI TRỪ LÀ NGUYÊN NHÂN CHÍNH:**
   - Cả `40/40` đại diện đều mang đúng COCO `category_id=5` (`Squat`), hash khớp byte trên đĩa, và khi xem trực quan toàn bộ 40 ảnh đều mô tả động tác squat hợp lệ (`38` bodyweight squat, `[21]` `fitdev-0785` goblet/dumbbell squat, `[40]` `fitdev-0849` squat với mini-band). Không đổi ground truth khỏi `squat`.
2. **Lỗi preprocessing, adapter hoặc lệch thứ tự nhãn → LOẠI TRỪ HOÀN TOÀN (`diff = 0.0`):**
   - `ExerciseImageAdapter` cho tensor đầu vào và xác suất `top3` **trùng khớp tuyệt đối 0.0** với `inference_example.py` + `image_pipeline.py` gốc trên cả 6 ca kiểm chứng.
3. **Khác quy ước/độ rộng nhãn `squat` giữa dữ liệu nguồn `IMAGE-001` và `fitness.v1i.coco` → NGUYÊN NHÂN CÓ BẰNG CHỨNG TRỰC TIẾP:**
   - Kiểm tra **toàn bộ `14` video nguồn (`148` ảnh)** thuộc lớp `squat` trong `IMAGE-001_test_set` (tập nội bộ cùng nguồn Kaggle `hasyimabdillah/workoutexercises-images/versions/15`, nơi `IMAGE-001` đạt **`129/148 = 87,16%`**):
     - **`13/14` video nguồn (`147/148` ảnh)** là **barbell back squat trong khung power rack / phòng gym có bánh tạ** (`vid=1,2,4,5,6,7,8,9,12,20,25,28,29`); `1` ảnh còn lại (`squat_1000001.jpg`) là khung hình người hướng dẫn nói chuyện.
     - **`0/14` video nguồn (`0/148` ảnh)** mô tả bodyweight squat không tạ trên nền sáng/phòng khách.
   - Ngược lại, `40` ảnh `squat` trong `fitness.v1i.coco/train` chủ yếu là **bodyweight squat không tạ**, hoàn toàn không có barbell hoặc khung rack. Kết quả là model gần như gán xác suất `0` cho nhãn `squat` (`p50 = 1e-6`), thay vào đó dự đoán các lớp bài tập không tạ/sàn (`push-up` `17`, `russian twist` `13`, v.v.).
4. **Khả năng tổng quát sang domain mới & các yếu tố đồng biến chưa tách rời:**
   - Ngoài sự thiếu vắng `bodyweight squat` trong dữ liệu nguồn `IMAGE-001`, tập `fitness.v1i.coco` còn đồng thời khác về bối cảnh nền trắng/studio, xử lý **`640×640 Stretch`**, và hộp **brightness `-25..+25%`** quanh người (`README.roboflow.txt`).
   - Vì không có ảnh gốc chưa qua `Stretch`/box brightness của `fitness.v1i.coco`, **chưa có bằng chứng thực nghiệm tách riêng** để quy kết `Stretch` hay background là nguyên nhân chính; chúng được ghi nhận là yếu tố nhiễu đồng thời cùng với domain shift `barbell squat` → `bodyweight squat`.

---

## 3. Tài liệu review cho người dùng & reviewer thứ 2 (`40` squat sạch + `47` nhóm chờ xác nhận)

- **Bảng CSV tổng hợp (`87` dòng, không chứa đường dẫn cá nhân):** [squat-40-and-47-review-table.csv](file:///D:/Projects/ai-integrated-personalized-online-fitness-coaching-system/reports/evaluation/exercise-image/fitness-coco-dev-20261201/squat-40-and-47-review-table.csv)
- **Contact sheets trực quan (lưu ngoài repo tại artifact dir):**
  - 40 nhóm `squat` sạch: `contact-sheet-squat-40-clear-review.png`
  - 47 nhóm chờ xác nhận (`object`, collage, nhiều người, minh họa/overlay): `contact-sheet-needs-review.png`
  - Đối chiếu 14 video `squat` của `IMAGE-001`: `contact-sheet-image001-all-squat-videos.png`
- **Giới hạn & bước tiếp:** Ngưỡng và policy kết hợp LLM (`policy-recommendation.md`) giữ nguyên trạng thái **đề xuất chưa xác nhận**; chưa sửa `ground_truth`, chưa đổi threshold hay retrain.
