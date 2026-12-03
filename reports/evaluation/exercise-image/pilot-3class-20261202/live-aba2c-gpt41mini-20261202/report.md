# Pilot 3 Bài — A / B / A2 / C Report (`live-aba2c-v5-gpt41mini-20261202`)

> **Mode:** `LIVE_API` | **Paid API:** `True` | **Model:** `gpt-4.1-mini-2025-04-14` (`detail=high`)
> **Manifest:** `pilot-3class-manifest-v5-dev.json` (`134` ảnh, SHA `100a7d1f7665416d39e03c5fd6dca9d037641c1266c60f97b8930b514a62a06d`) | **Taxonomy:** `IMAGE-001-3class-pilot-v2-owner-reviewed`
> **ASK caveat:** `askTotal = 1` (`INSUFFICIENT_SINGLE_ASK_SAMPLE_DEFERRED_COLLECTION`) — **chưa đủ mẫu đánh giá khả năng ASK**.

## 1. Bảng So Sánh 4 Nhánh (A / B / A2 / C)

| Nhánh | Known Acc | Macro F1 (Known) | Macro F1 (incl OOC FP) | Plank Rec / F1 | Push-up Rec / F1 | Squat Rec / F1 | OOC False Acc | Side Plank FA | Cost (USD) | P50 / Mean LLM Lat (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **A** | 84.52% (71/84) | 0.8685 | 0.8060 | 0.92/0.73 | 0.70/0.78 | 0.89/0.90 | 26.53% (13/49) | 7/19 | `$0.115102` | 2917.27 / 3042.52 |
| **B** | 28.57% (24/84) | 0.3323 | 0.2734 | 0.58/0.54 | 0.43/0.28 | 0.00/0.00 | 55.10% (27/49) | 14/19 | `$0.0` | 0 (offline ref only) |
| **A2** | 84.52% (71/84) | 0.8577 | 0.7981 | 0.92/0.71 | 0.70/0.78 | 0.89/0.90 | 26.53% (13/49) | 7/19 | `$0.216563` | 5613.655 / 5659.03 |
| **C** | 88.10% (74/84) | 0.8955 | 0.8314 | 0.92/0.75 | 0.83/0.84 | 0.89/0.90 | 26.53% (13/49) | 7/19 | `$0.223665` | 5622.135 / 5526.393 |

## 2. Routing, Chia Sẻ Stage 1 & So Sánh Cặp (`A2 vs A`, `C vs A`, `C vs A2`)

- **Stage 1 (Arm A) executed once:** `134` calls (`armBLlmCalls = 0`).
- **Shared routing:** consensus skipped = `23` | routed non-consensus = **`111`** (cả `A2` và `C` chạy đúng cùng tập `111` ca).
- **Tổng unique LLM calls:** `Stage1(134) + A2(111) + C(111) = 356` (ledger incl retries: `356`).
- **`A2 vs A` (tác dụng review lại ảnh + Stage 1, không thấy B):** Known delta `+0.00 pp`, Macro F1 delta `-0.0079`, OOC FA delta `+0.00 pp`, net flip = `+0`.
- **`C vs A` (net Stage 1 + Reconcile với B):** Known delta `+3.57 pp`, Macro F1 delta `+0.0255`, OOC FA delta `+0.00 pp`, net flip = `+3`.
- **`C vs A2` (TÁC DỤNG TÁCH RIÊNG CỦA B trên cùng `111` ca routed):** Known delta `+3.57 pp`, Macro F1 delta `+0.0333`, OOC FA delta `+0.00 pp`, trên tập routed: cải thiện = `3`, làm sai thêm = `0`, net = `+3`.

## 3. Cảnh báo bắt buộc

- askTotal = 1 (additional ASK collection deferred): ASK defer capability CANNOT be evaluated yet.
- DEV_ONLY (134 3class-pilot-v5-dev images, SINGLE_OWNER_REVIEWED); NOT holdout; release gates G-IMG0..4 remain OPEN.
- Arm B latencies come from prior offline CPU run and are NEVER mixed into executed LLM Stage-1/A2/C latency.
