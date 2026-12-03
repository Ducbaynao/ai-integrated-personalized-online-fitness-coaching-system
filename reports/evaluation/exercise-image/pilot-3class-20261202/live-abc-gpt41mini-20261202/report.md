# Báo Cáo Thực Nghiệm A / B / C — Pilot 3 Bài (`LIVE_API`)

> **Run ID:** `live-abc-gpt41mini-20261202` (`2026-12-02T07:33:42.005938+00:00`)  
> **Manifest:** `pilot-3class-manifest-v3-dev.json` (`N = 105`, `SHA-256: 78f5e36b5c764603faf3d165797a74ec9e3a976147c3889db2b15133a4e7ba53`)  
> **Model / Detail:** `gpt-4.1-mini-2025-04-14`, `detail=high`, `max_retries=1`  
> **Cảnh báo `ASK` & `DEV`:** **`askTotal = 0` — chưa đánh giá được khả năng hỏi lại (`ASK`) vì tập không có mẫu ASK.** Đây là `dev` (`SINGLE_REVIEWER`), không phải `Verification Holdout`; `G-IMG0..4` giữ **OPEN**.

## 1. Bảng so sánh tổng hợp A / B (tái sử dụng CPU v3) / C (`C-vision` 2 bước)

| Chỉ số (`N = 105`: `66` Known / `39` OOC / `0` ASK) | Arm A (`LLM Vision` Stage-1) | Arm B (`IMAGE-001` CPU v3) | Arm C (`C-vision` Reconcile) |
|---|---:|---:|---:|
| Known Top-1 Accuracy | 33/66 (50.00%) | 10/66 (15.15%) | 36/66 (54.55%) |
| Macro F1 (trong Known / gồm OOC FP) | 0.5026 / 0.5026 | 0.1418 / 0.1010 | 0.5291 / 0.5291 |
| Coverage / Selective Accuracy | 53.03% / 94.29% | 51.52% / 29.41% | 57.58% / 94.74% |
| OOC False Acceptance | 0/39 (0.00%) | 22/39 (56.41%) | 0/39 (0.00%) |
| `side_plank` False Acceptance | 0/15 (0.00%) | 11/15 (73.33%) | 0/15 (0.00%) |
| Lỗi vận hành / Timeout / Invalid | 0 | 0 | 0 |
| `ASK` Correct Defer | N/A (`askTotal=0`) | N/A (`askTotal=0`) | N/A (`askTotal=0`) |

## 2. Chi tiết từng bài (`plank=14`, `push-up=23`, `squat=29`) trên Arm A / B / C

| Arm | Lớp (`Support`) | Precision (Known / gồm OOC) | Recall | F1 (Known / gồm OOC) |
|---|---|---:|---:|---:|
| `A` | `plank` (14) | 0.0000 / 0.0000 | **0.0000** | 0.0000 / 0.0000 |
| `A` | `push-up` (23) | 0.9091 / 0.9091 | **0.8696** | 0.8889 / 0.8889 |
| `A` | `squat` (29) | 1.0000 / 1.0000 | **0.4483** | 0.6190 / 0.6190 |
| `B` | `plank` (14) | 0.0000 / 0.0000 | **0.0000** | 0.0000 / 0.0000 |
| `B` | `push-up` (23) | 0.4167 / 0.2326 | **0.4348** | 0.4255 / 0.3030 |
| `B` | `squat` (29) | 0.0000 / 0.0000 | **0.0000** | 0.0000 / 0.0000 |
| `C` | `plank` (14) | 0.0000 / 0.0000 | **0.0000** | 0.0000 / 0.0000 |
| `C` | `push-up` (23) | 0.9167 / 0.9167 | **0.9565** | 0.9362 / 0.9362 |
| `C` | `squat` (29) | 1.0000 / 1.0000 | **0.4828** | 0.6512 / 0.6512 |

## 3. So sánh ghép cặp `C` vs `A` & Hạch toán Call / Chi Phí / Latency Thực Chạy

- **Known Delta (`C - A`):** **`+4.55 pp`** (`bothRight=32`, **`C sửa đúng lỗi A=4`**, **`C làm sai ca A đúng=1`**, `bothWrong=29`).
- **OOC Paired (`C` vs `A`):** `C sửa false-accept của A=0` (riêng `side_plank`: `0`), `C làm sai ca OOC đúng của A=0` (riêng `side_plank`: `0`).
- **Routing & Chống đếm trùng Stage 1:** `Stage-1 shared as A = 105` (`deduplicated = 105`), `Consensus skip = 11`, `Stage-2 Reconcile called = 94`, **`Tổng LLM calls (A+B+C) = 199`** (B = `0` LLM calls; tránh `+105` call trùng).
- **Chi phí (`USD`):** `Arm A (Stage-1)` = `0.068555`, **chi phí tăng thêm Stage-2** = `0.059883`, **tổng `Arm C`** = `0.128438` (ledger total requests = `199`).
- **Latency bước thực chạy (`ms`, KHÔNG cộng replay B giả):** `Arm A p50/mean/p95 = 1997.207 / 2136.462 / 2966.926`; `Arm C executed (Stage1+Stage2) p50/mean/p95 = 4010.116 / 3983.298 / 5558.313`; tăng thêm Stage-2 `p50/mean/p95 = 1967.255 / 1846.835 / 2706.892`.
