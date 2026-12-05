# Baseline Offline `IMAGE-001` — Pilot 3 Bài (`plank`, `push-up`, `squat`)

> **Run ID:** `pilot-3class-offline-image001-3class-pilot-v5-dev-20261202` (`2026-12-02T09:40:13.597475+00:00`)  
> **Manifest (`dev`, `134` ảnh):** `pilot-3class-manifest-v5-dev.json` (`SHA-256: 100a7d1f7665416d39e03c5fd6dca9d037641c1266c60f97b8930b514a62a06d`)  
> **Model:** `IMAGE-001` (`best_model.pt` SHA `d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507`), nạp `1` lần (`3590.138 ms`), device=`cpu`, threshold=`NONE`, 3-class softmax renorm=`FALSE`.  
> **Cảnh báo bắt buộc:** Đây là kết quả trên tập **`dev` (`train/`, 1 người review, `trainProvenanceStatus=UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`)**, **KHÔNG phải holdout độc lập** và **KHÔNG** suy rộng sang dữ liệu người dùng thực tế.

## 1. Tổng hợp kết quả theo Scope 3 Bài vs Raw 22 Lớp

- **Mẫu số toàn bộ (`N = 134`):** `SUPPORTED` Known = `84` (`plank=24, push-up=23, squat=37`), `OUT_OF_SCOPE` = `49`, `ASK` = `1`.
- **Operational:** OK = `134/134`, timeout = `0`, invalid = `0`, error = `0`. Warm latency (`predict_bytes`): `p50=22.516 ms`, `mean=25.096 ms`, `p95=39.454 ms`, `max=136.344 ms`.
- **Known Top-1 Accuracy (trên đủ `84` ca, tính ngoài-19 là SAI):** **`24 / 84 = 28.57%`**.
- **Macro F1 (3 lớp):** trong phạm vi Known = **`0.3323`**; tính cả FP từ `OOC` = **`0.2734`**.
- **Known Coverage / Selective Accuracy:** coverage = **`59.52%`** (`50/84` có raw top-1 trong 3 lớp); selective accuracy = **`48.00%`** (`24/50`).
- **Raw Top-3 Hit trên Known (`84` ca):** `43/84 (51.19%)`.
- **Ảnh Known bị `IMAGE-001` dự đoán sang 19 nhãn ngoài phạm vi (tính là SAI/FN):** **`34/84`** (`{'barbell biceps curl': 1, 'bench press': 1, 'deadlift': 1, 'hammer curl': 2, 'incline bench press': 1, 'lat pulldown': 1, 'lateral raise': 2, 'leg extension': 2, 'leg raises': 1, 'pull up': 1, 'russian twist': 13, 't bar row': 3, 'tricep dips': 5}`).
- **OOC False Acceptance (`N=49`, đoán nhầm vào 3 lớp hỗ trợ):** **`27/49 = 55.10%`**; `22/49` rơi vào 19 nhãn nội bộ khác (xem chi tiết từng nhãn raw bên dưới).
- **`ASK` (`N=1`):** chưa có ảnh `ASK` (`askCorrectDeferRate = null`; **không kết luận khả năng hỏi lại đã đạt**).

## 2. Kết quả chi tiết từng bài (`SUPPORTED`, `N = 84`)

| Lớp | Support | TP | Nhầm lớp 3-bài khác | Bị gán sang 19 nhãn ngoài (`FN`) | Precision (trong Known) | Precision (gồm `OOC` FP) | Recall | F1 (trong Known) | F1 (gồm `OOC` FP) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `plank` | 24 | **14** | 9 | 1 ({'hammer curl': 1}) | 0.5600 | 0.5000 (3 OOC FP) | **0.5833** | 0.5714 | 0.5385 |
| `push-up` | 23 | **10** | 9 | 4 ({'tricep dips': 2, 'hammer curl': 1, 'russian twist': 1}) | 0.4167 | 0.2083 (24 OOC FP) | **0.4348** | 0.4255 | 0.2817 |
| `squat` | 37 | **0** | 8 | 29 ({'t bar row': 3, 'russian twist': 12, 'lat pulldown': 1, 'incline bench press': 1, 'pull up': 1, 'lateral raise': 2, 'deadlift': 1, 'bench press': 1, 'tricep dips': 3, 'leg extension': 2, 'barbell biceps curl': 1, 'leg raises': 1}) | 0.0000 | 0.0000 (0 OOC FP) | **0.0000** | 0.0000 | 0.0000 |

## 3. Confusion Matrix (hàng = Ground Truth, cột = Scope Output + Error)

| GT \ Pred | `plank` | `push-up` | `squat` | `OUTSIDE_19_AS_OOC` | `ASK` | `OP_ERROR` |
|---|---:|---:|---:|---:|---:|---:|
| `plank` | 14 | 8 | 1 | 1 | 0 | 0 |
| `push-up` | 9 | 10 | 0 | 4 | 0 | 0 |
| `squat` | 2 | 6 | 0 | 29 | 0 | 0 |
| `OUT_OF_SCOPE` | 3 | 24 | 0 | 22 | 0 | 0 |

## 4. Phân tích `OUT_OF_SCOPE` (`N = 49`) & Raw 22-Lớp

| Ground Truth `OUT_OF_SCOPE` | Tổng | False Accept vào 3 bài | Phân bổ `raw 22-class top-1` thực tế của `IMAGE-001` |
|---|---:|---:|---|
| `OUT_OF_SCOPE:bird_dog` | 1 | **1** ({'push-up': 1}) | `{'push-up': 1}` |
| `OUT_OF_SCOPE:crunches` | 7 | **5** ({'push-up': 5}) | `{'russian twist': 2, 'push-up': 5}` |
| `OUT_OF_SCOPE:handstand` | 2 | **0** ({}) | `{'hammer curl': 1, 'pull up': 1}` |
| `OUT_OF_SCOPE:jumping_jacks` | 6 | **1** ({'plank': 1}) | `{'leg raises': 1, 'lateral raise': 1, 'chest fly machine': 1, 'deadlift': 1, 'plank': 1, 'pull up': 1}` |
| `OUT_OF_SCOPE:lunge` | 9 | **4** ({'push-up': 3, 'plank': 1}) | `{'russian twist': 1, 'pull up': 1, 'hip thrust': 1, 'push-up': 3, 'incline bench press': 1, 'plank': 1, 'hammer curl': 1}` |
| `OUT_OF_SCOPE:reverse_plank` | 1 | **1** ({'push-up': 1}) | `{'push-up': 1}` |
| `OUT_OF_SCOPE:side_plank` | 19 | **14** ({'push-up': 14}) | `{'push-up': 14, 'pull up': 1, 'russian twist': 3, 'tricep dips': 1}` |
| `OUT_OF_SCOPE:standing` | 1 | **0** ({}) | `{'hammer curl': 1}` |
| `OUT_OF_SCOPE:superman` | 1 | **1** ({'plank': 1}) | `{'plank': 1}` |
| `OUT_OF_SCOPE:yoga_pose` | 2 | **0** ({}) | `{'leg raises': 2}` |

## 5. Kiểm tra tính nhất quán theo `image_sha256` với baseline trước

- **Baseline đối chiếu:** `predictions.jsonl` (`105` ảnh giao nhau theo `image_sha256`).
- **Lệch `raw_22_top1_label`:** **`0/105`** · **Lệch `scope_decision`/`scope_predicted_label`:** **`0/105`** · **Lệch `top1_score` tối đa:** `0.0`.
- **Lưu ý phạm vi:** Chi dung de kiem tra tinh nhat quan deterministic tren 67 anh cu giao nhau; KHONG so sanh hai tap 67 vs 105 nhu cung benchmark.
