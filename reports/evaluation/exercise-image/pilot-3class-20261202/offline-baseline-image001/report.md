# Baseline Offline `IMAGE-001` — Pilot 3 Bài (`plank`, `push-up`, `squat`)

> **Run ID:** `pilot-3class-offline-image001-20261202` (`2026-12-01T20:41:43.242374+00:00`)  
> **Manifest (`dev`, 67/67 giữ nguyên):** `pilot-3class-manifest-v1.json` (`SHA-256: b97c841860bada66b5e9d8162dda8db87bc8e42190b8c267bbc62a9bdddfd0d8`)  
> **Model:** `IMAGE-001` (`best_model.pt` SHA `d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507`), nạp `1` lần (`2534.888 ms`), device=`cpu`, threshold=`NONE`, 3-class softmax renorm=`FALSE`.  
> **Cảnh báo bắt buộc:** Đây là kết quả trên tập **`dev` (`Wave A`, Roboflow `train/`, 1 người review, `trainProvenanceStatus=UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`)**, **KHÔNG phải holdout độc lập** và **KHÔNG** suy rộng sang dữ liệu người dùng thực tế.

## 1. Tổng hợp kết quả theo Scope 3 Bài vs Raw 22 Lớp

- **Mẫu số toàn bộ (`N = 67`):** `SUPPORTED` Known = `45` (`plank=13, push-up=16, squat=16`), `OUT_OF_SCOPE` = `22`, `ASK` = `0`.
- **Operational:** OK = `67/67`, timeout = `0`, invalid = `0`, error = `0`. Warm latency (`predict_bytes`): `p50=20.23 ms`, `mean=27.518 ms`, `p95=49.615 ms`, `max=162.598 ms`.
- **Known Top-1 Accuracy (trên đủ `45` ca, tính ngoài-19 là SAI):** **`7 / 45 = 15.56%`**.
- **Macro F1 (3 lớp):** trong phạm vi Known = **`0.1373`**; tính cả FP từ `OOC` = **`0.1138`**.
- **Known Coverage / Selective Accuracy:** coverage = **`57.78%`** (`26/45` có raw top-1 trong 3 lớp); selective accuracy = **`26.92%`** (`7/26`).
- **Raw Top-3 Hit trên Known (`45` ca):** `25/45 (55.56%)`.
- **Ảnh Known bị `IMAGE-001` dự đoán sang 19 nhãn ngoài phạm vi (tính là SAI/FN):** **`19/45`** (`{'deadlift': 1, 'hammer curl': 2, 'incline bench press': 1, 'lat pulldown': 1, 'lateral raise': 2, 'leg raises': 2, 'pull up': 3, 'russian twist': 5, 't bar row': 1, 'tricep dips': 1}`).
- **OOC False Acceptance (`N=22`, đoán nhầm vào 3 lớp hỗ trợ):** **`10/22 = 45.45%`**; `12/22` rơi vào 19 nhãn nội bộ khác (xem chi tiết từng nhãn raw bên dưới).
- **`ASK` (`N=0`):** chưa có ảnh `ASK` trong Wave A (`askCorrectDeferRate = null`).

## 2. Kết quả chi tiết từng bài (`SUPPORTED`, `N = 45`)

| Lớp | Support | TP | Nhầm lớp 3-bài khác | Bị gán sang 19 nhãn ngoài (`FN`) | Precision (trong Known) | Precision (gồm `OOC` FP) | Recall | F1 (trong Known) | F1 (gồm `OOC` FP) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `plank` | 13 | **0** | 8 | 5 ({'leg raises': 2, 'hammer curl': 1, 'pull up': 2}) | 0.0000 | 0.0000 (3 OOC FP) | **0.0000** | 0.0000 | 0.0000 |
| `push-up` | 16 | **7** | 7 | 2 ({'tricep dips': 1, 'hammer curl': 1}) | 0.3889 | 0.2800 (7 OOC FP) | **0.4375** | 0.4118 | 0.3415 |
| `squat` | 16 | **0** | 4 | 12 ({'t bar row': 1, 'russian twist': 5, 'lat pulldown': 1, 'incline bench press': 1, 'pull up': 1, 'lateral raise': 2, 'deadlift': 1}) | 0.0000 | 0.0000 (0 OOC FP) | **0.0000** | 0.0000 | 0.0000 |

## 3. Confusion Matrix (hàng = Ground Truth, cột = Scope Output + Error)

| GT \ Pred | `plank` | `push-up` | `squat` | `OUTSIDE_19_AS_OOC` | `ASK` | `OP_ERROR` |
|---|---:|---:|---:|---:|---:|---:|
| `plank` | 0 | 8 | 0 | 5 | 0 | 0 |
| `push-up` | 7 | 7 | 0 | 2 | 0 | 0 |
| `squat` | 1 | 3 | 0 | 12 | 0 | 0 |
| `OUT_OF_SCOPE` | 3 | 7 | 0 | 12 | 0 | 0 |

## 4. Phân tích `OUT_OF_SCOPE` (`N = 22`) & Raw 22-Lớp

| Ground Truth `OUT_OF_SCOPE` | Tổng | False Accept vào 3 bài | Phân bổ `raw 22-class top-1` thực tế của `IMAGE-001` |
|---|---:|---:|---|
| `OUT_OF_SCOPE:crunches` | 6 | **4** ({'push-up': 4}) | `{'russian twist': 2, 'push-up': 4}` |
| `OUT_OF_SCOPE:jumping_jacks` | 6 | **1** ({'plank': 1}) | `{'leg raises': 1, 'lateral raise': 1, 'chest fly machine': 1, 'deadlift': 1, 'plank': 1, 'pull up': 1}` |
| `OUT_OF_SCOPE:lunge` | 8 | **4** ({'push-up': 3, 'plank': 1}) | `{'russian twist': 1, 'pull up': 1, 'hip thrust': 1, 'push-up': 3, 'incline bench press': 1, 'plank': 1}` |
| `OUT_OF_SCOPE:standing` | 1 | **0** ({}) | `{'hammer curl': 1}` |
| `OUT_OF_SCOPE:superman` | 1 | **1** ({'plank': 1}) | `{'plank': 1}` |
