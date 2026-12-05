# Báo Cáo Thực Nghiệm A / B / C — Pilot 3 Bài (`OFFLINE_MOCK_TRANSPORT_NOT_LIVE_MODEL_QUALITY`)

> **Run ID:** `pilot-3class-mock-eval-105-20261202` (`2026-12-01T21:23:43.565966+00:00`)  
> **Manifest:** `pilot-3class-manifest-v3-dev.json` (`N = 105`, `SHA-256: 78f5e36b5c764603faf3d165797a74ec9e3a976147c3889db2b15133a4e7ba53`)  
> **Model / Detail:** `gpt-4.1-mini`, `detail=high`, `max_retries=1`  
> **Cảnh báo `ASK` & `DEV`:** **`askTotal = 0` — chưa đánh giá được khả năng hỏi lại (`ASK`) vì tập không có mẫu ASK.** Đây là `dev` (`SINGLE_REVIEWER`), không phải `Verification Holdout`; `G-IMG0..4` giữ **OPEN**.

## 1. Bảng so sánh tổng hợp A / B (tái sử dụng CPU v3) / C (`C-vision` 2 bước)

| Chỉ số (`N = 105`: `66` Known / `39` OOC / `0` ASK) | Arm A (`LLM Vision` Stage-1) | Arm B (`IMAGE-001` CPU v3) | Arm C (`C-vision` Reconcile) |
|---|---:|---:|---:|
| Known Top-1 Accuracy | 21/66 (31.82%) | 10/66 (15.15%) | 19/66 (28.79%) |
| Macro F1 (trong Known / gồm OOC FP) | 0.3616 / 0.2908 | 0.1418 / 0.1010 | 0.3050 / 0.2462 |
| Coverage / Selective Accuracy | 68.18% / 46.67% | 51.52% / 29.41% | 74.24% / 38.78% |
| OOC False Acceptance | 28/39 (71.79%) | 22/39 (56.41%) | 28/39 (71.79%) |
| `side_plank` False Acceptance | 11/15 (73.33%) | 11/15 (73.33%) | 10/15 (66.67%) |
| Lỗi vận hành / Timeout / Invalid | 0 | 0 | 0 |
| `ASK` Correct Defer | N/A (`askTotal=0`) | N/A (`askTotal=0`) | N/A (`askTotal=0`) |

## 2. Chi tiết từng bài (`plank=14`, `push-up=23`, `squat=29`) trên Arm A / B / C

| Arm | Lớp (`Support`) | Precision (Known / gồm OOC) | Recall | F1 (Known / gồm OOC) |
|---|---|---:|---:|---:|
| `A` | `plank` (14) | 0.2143 / 0.1250 | **0.2143** | 0.2143 / 0.1579 |
| `A` | `push-up` (23) | 0.5625 / 0.3600 | **0.3913** | 0.4615 / 0.3750 |
| `A` | `squat` (29) | 0.6000 / 0.3750 | **0.3103** | 0.4091 / 0.3396 |
| `B` | `plank` (14) | 0.0000 / 0.0000 | **0.0000** | 0.0000 / 0.0000 |
| `B` | `push-up` (23) | 0.4167 / 0.2326 | **0.4348** | 0.4255 / 0.3030 |
| `B` | `squat` (29) | 0.0000 / 0.0000 | **0.0000** | 0.0000 / 0.0000 |
| `C` | `plank` (14) | 0.1818 / 0.1111 | **0.1429** | 0.1600 / 0.1250 |
| `C` | `push-up` (23) | 0.3913 / 0.2432 | **0.3913** | 0.3913 / 0.3000 |
| `C` | `squat` (29) | 0.5333 / 0.3636 | **0.2759** | 0.3636 / 0.3137 |

## 3. So sánh ghép cặp `C` vs `A` & Hạch toán Call / Chi Phí / Latency Thực Chạy

- **Known Delta (`C - A`):** **`-3.03 pp`** (`bothRight=4`, **`C sửa đúng lỗi A=15`**, **`C làm sai ca A đúng=17`**, `bothWrong=30`).
- **OOC Paired (`C` vs `A`):** `C sửa false-accept của A=6` (riêng `side_plank`: `3`), `C làm sai ca OOC đúng của A=7` (riêng `side_plank`: `3`).
- **Routing & Chống đếm trùng Stage 1:** `Stage-1 shared as A = 105` (`deduplicated = 105`), `Consensus skip = 14`, `Stage-2 Reconcile called = 91`, **`Tổng LLM calls (A+B+C) = 196`** (B = `0` LLM calls; tránh `+105` call trùng).
- **Chi phí (`USD`):** `Arm A (Stage-1)` = `0.06132`, **chi phí tăng thêm Stage-2** = `0.053144`, **tổng `Arm C`** = `0.114464` (ledger total requests = `196`).
- **Latency bước thực chạy (`ms`, KHÔNG cộng replay B giả):** `Arm A p50/mean/p95 = 0.677 / 0.743 / 1.087`; `Arm C executed (Stage1+Stage2) p50/mean/p95 = 1.268 / 1.309 / 1.933`; tăng thêm Stage-2 `p50/mean/p95 = 0.604 / 0.566 / 0.911`.
