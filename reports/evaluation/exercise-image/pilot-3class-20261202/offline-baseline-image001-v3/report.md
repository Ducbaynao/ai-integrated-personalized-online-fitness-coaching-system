# Baseline Offline `IMAGE-001` — Pilot 3 Bài (`plank`, `push-up`, `squat`)

> **Run ID:** `pilot-3class-offline-image001-3class-pilot-v3-dev-20261202` (`2026-12-01T21:11:57.873925+00:00`)  
> **Manifest (`dev`, `105` ảnh):** `pilot-3class-manifest-v3-dev.json` (`SHA-256: 78f5e36b5c764603faf3d165797a74ec9e3a976147c3889db2b15133a4e7ba53`)  
> **Model:** `IMAGE-001` (`best_model.pt` SHA `d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507`), nạp `1` lần (`2961.984 ms`), device=`cpu`, threshold=`NONE`, 3-class softmax renorm=`FALSE`.  
> **Cảnh báo bắt buộc:** Đây là kết quả trên tập **`dev` (`train/`, 1 người review, `trainProvenanceStatus=UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`)**, **KHÔNG phải holdout độc lập** và **KHÔNG** suy rộng sang dữ liệu người dùng thực tế.

## 1. Tổng hợp kết quả theo Scope 3 Bài vs Raw 22 Lớp

- **Mẫu số toàn bộ (`N = 105`):** `SUPPORTED` Known = `66` (`plank=14, push-up=23, squat=29`), `OUT_OF_SCOPE` = `39`, `ASK` = `0`.
- **Operational:** OK = `105/105`, timeout = `0`, invalid = `0`, error = `0`. Warm latency (`predict_bytes`): `p50=19.715 ms`, `mean=20.009 ms`, `p95=25.035 ms`, `max=45.059 ms`.
- **Known Top-1 Accuracy (trên đủ `66` ca, tính ngoài-19 là SAI):** **`10 / 66 = 15.15%`**.
- **Macro F1 (3 lớp):** trong phạm vi Known = **`0.1418`**; tính cả FP từ `OOC` = **`0.1010`**.
- **Known Coverage / Selective Accuracy:** coverage = **`51.52%`** (`34/66` có raw top-1 trong 3 lớp); selective accuracy = **`29.41%`** (`10/34`).
- **Raw Top-3 Hit trên Known (`66` ca):** `32/66 (48.48%)`.
- **Ảnh Known bị `IMAGE-001` dự đoán sang 19 nhãn ngoài phạm vi (tính là SAI/FN):** **`32/66`** (`{'bench press': 1, 'deadlift': 1, 'hammer curl': 2, 'incline bench press': 1, 'lat pulldown': 1, 'lateral raise': 2, 'leg extension': 2, 'leg raises': 2, 'pull up': 3, 'russian twist': 10, 't bar row': 3, 'tricep dips': 4}`).
- **OOC False Acceptance (`N=39`, đoán nhầm vào 3 lớp hỗ trợ):** **`22/39 = 56.41%`**; `17/39` rơi vào 19 nhãn nội bộ khác (xem chi tiết từng nhãn raw bên dưới).
- **`ASK` (`N=0`):** chưa có ảnh `ASK` (`askCorrectDeferRate = null`; **không kết luận khả năng hỏi lại đã đạt**).

## 2. Kết quả chi tiết từng bài (`SUPPORTED`, `N = 66`)

| Lớp | Support | TP | Nhầm lớp 3-bài khác | Bị gán sang 19 nhãn ngoài (`FN`) | Precision (trong Known) | Precision (gồm `OOC` FP) | Recall | F1 (trong Known) | F1 (gồm `OOC` FP) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `plank` | 14 | **0** | 9 | 5 ({'leg raises': 2, 'hammer curl': 1, 'pull up': 2}) | 0.0000 | 0.0000 (3 OOC FP) | **0.0000** | 0.0000 | 0.0000 |
| `push-up` | 23 | **10** | 9 | 4 ({'tricep dips': 2, 'hammer curl': 1, 'russian twist': 1}) | 0.4167 | 0.2326 (19 OOC FP) | **0.4348** | 0.4255 | 0.3030 |
| `squat` | 29 | **0** | 6 | 23 ({'t bar row': 3, 'russian twist': 9, 'lat pulldown': 1, 'incline bench press': 1, 'pull up': 1, 'lateral raise': 2, 'deadlift': 1, 'bench press': 1, 'tricep dips': 2, 'leg extension': 2}) | 0.0000 | 0.0000 (0 OOC FP) | **0.0000** | 0.0000 | 0.0000 |

## 3. Confusion Matrix (hàng = Ground Truth, cột = Scope Output + Error)

| GT \ Pred | `plank` | `push-up` | `squat` | `OUTSIDE_19_AS_OOC` | `ASK` | `OP_ERROR` |
|---|---:|---:|---:|---:|---:|---:|
| `plank` | 0 | 9 | 0 | 5 | 0 | 0 |
| `push-up` | 9 | 10 | 0 | 4 | 0 | 0 |
| `squat` | 1 | 5 | 0 | 23 | 0 | 0 |
| `OUT_OF_SCOPE` | 3 | 19 | 0 | 17 | 0 | 0 |

## 4. Phân tích `OUT_OF_SCOPE` (`N = 39`) & Raw 22-Lớp

| Ground Truth `OUT_OF_SCOPE` | Tổng | False Accept vào 3 bài | Phân bổ `raw 22-class top-1` thực tế của `IMAGE-001` |
|---|---:|---:|---|
| `OUT_OF_SCOPE:crunches` | 7 | **5** ({'push-up': 5}) | `{'russian twist': 2, 'push-up': 5}` |
| `OUT_OF_SCOPE:jumping_jacks` | 6 | **1** ({'plank': 1}) | `{'leg raises': 1, 'lateral raise': 1, 'chest fly machine': 1, 'deadlift': 1, 'plank': 1, 'pull up': 1}` |
| `OUT_OF_SCOPE:lunge` | 9 | **4** ({'push-up': 3, 'plank': 1}) | `{'russian twist': 1, 'pull up': 1, 'hip thrust': 1, 'push-up': 3, 'incline bench press': 1, 'plank': 1, 'hammer curl': 1}` |
| `OUT_OF_SCOPE:side_plank` | 15 | **11** ({'push-up': 11}) | `{'push-up': 11, 'russian twist': 3, 'tricep dips': 1}` |
| `OUT_OF_SCOPE:standing` | 1 | **0** ({}) | `{'hammer curl': 1}` |
| `OUT_OF_SCOPE:superman` | 1 | **1** ({'plank': 1}) | `{'plank': 1}` |

## 5. Kiểm tra tính nhất quán theo `image_sha256` với baseline trước

- **Baseline đối chiếu:** `predictions.jsonl` (`67` ảnh giao nhau theo `image_sha256`).
- **Lệch `raw_22_top1_label`:** **`0/67`** · **Lệch `scope_decision`/`scope_predicted_label`:** **`0/67`** · **Lệch `top1_score` tối đa:** `0.0`.
- **Lưu ý phạm vi:** Chi dung de kiem tra tinh nhat quan deterministic tren 67 anh cu giao nhau; KHONG so sanh hai tap 67 vs 105 nhu cung benchmark.
