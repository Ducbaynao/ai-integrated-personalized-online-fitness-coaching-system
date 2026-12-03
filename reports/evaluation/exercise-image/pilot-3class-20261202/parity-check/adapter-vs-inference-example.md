# Kiểm Chứng Đối Chiếu `ExerciseImageAdapter` vs `inference_example.py` Gốc (Mẫu Cố Định 12 Ảnh)

- **Bundle SHA-256 (`best_model.pt`):** `d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507` (`loadCount=1`)
- **Mẫu cố định (`N = 12`):** `4 plank`, `4 push-up`, `4 squat` từ `pilot-3class-manifest-v1.json`
- **Lệch tensor tối đa (`maxAbsTensorDiff`):** **`0.0`**
- **Lệch điểm top-3 tối đa (`maxAbsTop3ScoreDiff`):** **`0.0`**
- **Số ca lệch nhãn / thứ tự Top-3:** **`0/12`**
- **Kết luận:** Adapter, thứ tự 22 nhãn và preprocessing EXIF/RGB/pad-224/ImageNet **khớp tuyệt đối** với mã gốc trong bundle; kết quả baseline thấp (`7/45`) **không phải do lỗi runner, mapping hay preprocessing**.

| `case_id` | GT | Adapter Top-1 (score) | `inference_example.py` Top-1 (score) | Max Tensor Diff | Max Score Diff | Match |
|---|---|---|---|---:|---:|---|
| `c2cand-002` | `plank` | `push-up` (0.933682) | `push-up` (0.933682) | 0.0 | 0.0 | YES |
| `c2cand-005` | `plank` | `leg raises` (0.991756) | `leg raises` (0.991756) | 0.0 | 0.0 | YES |
| `c2cand-009` | `plank` | `push-up` (0.700186) | `push-up` (0.700186) | 0.0 | 0.0 | YES |
| `c2cand-014` | `plank` | `push-up` (0.997957) | `push-up` (0.997957) | 0.0 | 0.0 | YES |
| `c2cand-015` | `push-up` | `tricep dips` (0.818508) | `tricep dips` (0.818508) | 0.0 | 0.0 | YES |
| `c2cand-018` | `push-up` | `plank` (0.966789) | `plank` (0.966789) | 0.0 | 0.0 | YES |
| `c2cand-022` | `push-up` | `plank` (0.919234) | `plank` (0.919234) | 0.0 | 0.0 | YES |
| `c2cand-030` | `push-up` | `plank` (0.705976) | `plank` (0.705976) | 0.0 | 0.0 | YES |
| `c2cand-031` | `squat` | `t bar row` (0.765389) | `t bar row` (0.765389) | 0.0 | 0.0 | YES |
| `c2cand-034` | `squat` | `plank` (0.531944) | `plank` (0.531944) | 0.0 | 0.0 | YES |
| `c2cand-038` | `squat` | `lat pulldown` (0.833911) | `lat pulldown` (0.833911) | 0.0 | 0.0 | YES |
| `c2cand-067` | `squat` | `deadlift` (0.578217) | `deadlift` (0.578217) | 0.0 | 0.0 | YES |
