# Baseline Offline `IMAGE-001` — Pilot 3 Bài (`plank`, `push-up`, `squat`)

> **Run ID:** `pilot-3class-offline-image001-3class-pilot-holdout-r1-128-20261202` (`2026-12-02T18:30:13.821688+00:00`)  
> **Manifest (`dev`, `128` ảnh):** `pilot-3class-manifest-holdout-r1-128.json` (`SHA-256: e9ddb3bd48951ec0d0308ec812a288d996904cd05809084f1449f4f1302fcf81`)  
> **Model:** `IMAGE-001` (`best_model.pt` SHA `d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507`), nạp `1` lần (`2460.322 ms`), device=`cpu`, threshold=`NONE`, 3-class softmax renorm=`FALSE`.  
> **Cảnh báo bắt buộc:** Đây là kết quả trên tập **`dev` (`train/`, 1 người review, `trainProvenanceStatus=UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`)**, **KHÔNG phải holdout độc lập** và **KHÔNG** suy rộng sang dữ liệu người dùng thực tế.

## 1. Tổng hợp kết quả theo Scope 3 Bài vs Raw 22 Lớp

- **Mẫu số toàn bộ (`N = 128`):** `SUPPORTED` Known = `72` (`plank=31, push-up=11, squat=30`), `OUT_OF_SCOPE` = `56`, `ASK` = `0`.
- **Operational:** OK = `128/128`, timeout = `0`, invalid = `0`, error = `0`. Warm latency (`predict_bytes`): `p50=19.064 ms`, `mean=20.45 ms`, `p95=27.172 ms`, `max=61.027 ms`.
- **Known Top-1 Accuracy (trên đủ `72` ca, tính ngoài-19 là SAI):** **`16 / 72 = 22.22%`**.
- **Macro F1 (3 lớp):** trong phạm vi Known = **`0.2350`**; tính cả FP từ `OOC` = **`0.1890`**.
- **Known Coverage / Selective Accuracy:** coverage = **`68.06%`** (`49/72` có raw top-1 trong 3 lớp); selective accuracy = **`32.65%`** (`16/49`).
- **Raw Top-3 Hit trên Known (`72` ca):** `37/72 (51.39%)`.
- **Ảnh Known bị `IMAGE-001` dự đoán sang 19 nhãn ngoài phạm vi (tính là SAI/FN):** **`23/72`** (`{'bench press': 2, 'deadlift': 2, 'hammer curl': 1, 'hip thrust': 1, 'lat pulldown': 2, 'pull up': 1, 'russian twist': 4, 't bar row': 9, 'tricep pushdown': 1}`).
- **OOC False Acceptance (`N=56`, đoán nhầm vào 3 lớp hỗ trợ):** **`28/56 = 50.00%`**; `28/56` rơi vào 19 nhãn nội bộ khác (xem chi tiết từng nhãn raw bên dưới).
- **`ASK` (`N=0`):** chưa có ảnh `ASK` (`askCorrectDeferRate = null`; **không kết luận khả năng hỏi lại đã đạt**).

## 2. Kết quả chi tiết từng bài (`SUPPORTED`, `N = 72`)

| Lớp | Support | TP | Nhầm lớp 3-bài khác | Bị gán sang 19 nhãn ngoài (`FN`) | Precision (trong Known) | Precision (gồm `OOC` FP) | Recall | F1 (trong Known) | F1 (gồm `OOC` FP) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `plank` | 31 | **7** | 21 | 3 ({'t bar row': 3}) | 0.8750 | 0.6364 (3 OOC FP) | **0.2258** | 0.3590 | 0.3333 |
| `push-up` | 11 | **9** | 1 | 1 ({'bench press': 1}) | 0.2195 | 0.1364 (25 OOC FP) | **0.8182** | 0.3462 | 0.2338 |
| `squat` | 30 | **0** | 11 | 19 ({'bench press': 1, 't bar row': 6, 'russian twist': 4, 'hammer curl': 1, 'deadlift': 2, 'pull up': 1, 'lat pulldown': 2, 'hip thrust': 1, 'tricep pushdown': 1}) | 0.0000 | 0.0000 (0 OOC FP) | **0.0000** | 0.0000 | 0.0000 |

## 3. Confusion Matrix (hàng = Ground Truth, cột = Scope Output + Error)

| GT \ Pred | `plank` | `push-up` | `squat` | `OUTSIDE_19_AS_OOC` | `ASK` | `OP_ERROR` |
|---|---:|---:|---:|---:|---:|---:|
| `plank` | 7 | 21 | 0 | 3 | 0 | 0 |
| `push-up` | 1 | 9 | 0 | 1 | 0 | 0 |
| `squat` | 0 | 11 | 0 | 19 | 0 | 0 |
| `OUT_OF_SCOPE` | 3 | 25 | 0 | 28 | 0 | 0 |

## 4. Phân tích `OUT_OF_SCOPE` (`N = 56`) & Raw 22-Lớp

| Ground Truth `OUT_OF_SCOPE` | Tổng | False Accept vào 3 bài | Phân bổ `raw 22-class top-1` thực tế của `IMAGE-001` |
|---|---:|---:|---|
| `OUT_OF_SCOPE:at_pulldown` | 1 | **0** ({}) | `{'tricep pushdown': 1}` |
| `OUT_OF_SCOPE:bench_press` | 1 | **0** ({}) | `{'bench press': 1}` |
| `OUT_OF_SCOPE:crunches` | 6 | **1** ({'push-up': 1}) | `{'russian twist': 3, 'push-up': 1, 'incline bench press': 1, 'tricep pushdown': 1}` |
| `OUT_OF_SCOPE:dumbbell_shoulder_press` | 1 | **0** ({}) | `{'russian twist': 1}` |
| `OUT_OF_SCOPE:jumping_jacks` | 6 | **1** ({'push-up': 1}) | `{'pull up': 2, 't bar row': 1, 'russian twist': 1, 'hammer curl': 1, 'push-up': 1}` |
| `OUT_OF_SCOPE:lateral_raise` | 1 | **0** ({}) | `{'lateral raise': 1}` |
| `OUT_OF_SCOPE:lunge` | 12 | **4** ({'push-up': 3, 'plank': 1}) | `{'hammer curl': 1, 'push-up': 3, 'leg extension': 1, 'russian twist': 4, 'plank': 1, 't bar row': 1, 'tricep pushdown': 1}` |
| `OUT_OF_SCOPE:pull-up` | 1 | **0** ({}) | `{'pull up': 1}` |
| `OUT_OF_SCOPE:reverse_plank` | 4 | **4** ({'push-up': 4}) | `{'push-up': 4}` |
| `OUT_OF_SCOPE:seated_chest_press_machine` | 1 | **0** ({}) | `{'chest fly machine': 1}` |
| `OUT_OF_SCOPE:side_plank` | 15 | **14** ({'push-up': 13, 'plank': 1}) | `{'push-up': 13, 'plank': 1, 'lateral raise': 1}` |
| `OUT_OF_SCOPE:wave2_r1` | 7 | **4** ({'push-up': 3, 'plank': 1}) | `{'push-up': 3, 'pull up': 3, 'plank': 1}` |
