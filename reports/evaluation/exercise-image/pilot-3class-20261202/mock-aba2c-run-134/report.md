# Pilot 3 Bài — A / B / A2 / C Report (`mock-aba2c-v5-134`)

> **Mode:** `OFFLINE_MOCK_TRANSPORT_NOT_LIVE_MODEL_QUALITY` | **Paid API:** `False` | **Model:** `gpt-4.1-mini-2025-04-14` (`detail=high`)
> **Manifest:** `pilot-3class-manifest-v5-dev.json` (`134` ảnh, SHA `100a7d1f7665416d39e03c5fd6dca9d037641c1266c60f97b8930b514a62a06d`) | **Taxonomy:** `IMAGE-001-3class-pilot-v2-owner-reviewed`
> **ASK caveat:** `askTotal = 1` (`INSUFFICIENT_SINGLE_ASK_SAMPLE_DEFERRED_COLLECTION`) — **chưa đủ mẫu đánh giá khả năng ASK**.

## 1. Bảng So Sánh 4 Nhánh (A / B / A2 / C)

| Nhánh | Known Acc | Macro F1 (Known) | Macro F1 (incl OOC FP) | Plank Rec / F1 | Push-up Rec / F1 | Squat Rec / F1 | OOC False Acc | Side Plank FA | Cost (USD) | P50 / Mean LLM Lat (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **A** | 77.38% (65/84) | 0.8798 | 0.8798 | 0.83/0.91 | 0.83/0.90 | 0.70/0.83 | 0.00% (0/49) | 0/19 | `$0.082008` | 0.6 / 0.665 |
| **B** | 28.57% (24/84) | 0.3323 | 0.2734 | 0.58/0.54 | 0.43/0.28 | 0.00/0.00 | 55.10% (27/49) | 14/19 | `$0.0` | 0 (offline ref only) |
| **A2** | 59.52% (50/84) | 0.7356 | 0.7356 | 0.83/0.91 | 0.83/0.90 | 0.30/0.39 | 0.00% (0/49) | 0/19 | `$0.152388` | 1.173 / 1.23 |
| **C** | 80.95% (68/84) | 0.7729 | 0.7729 | 0.83/0.77 | 0.48/0.65 | 1.00/0.90 | 0.00% (0/49) | 0/19 | `$0.152388` | 1.186 / 1.235 |

## 2. Routing, Chia Sẻ Stage 1 & So Sánh Cặp (`A2 vs A`, `C vs A`, `C vs A2`)

- **Stage 1 (Arm A) executed once:** `134` calls (`armBLlmCalls = 0`).
- **Shared routing:** consensus skipped = `19` | routed non-consensus = **`115`** (cả `A2` và `C` chạy đúng cùng tập `115` ca).
- **Tổng unique LLM calls:** `Stage1(134) + A2(115) + C(115) = 364` (ledger incl retries: `364`).
- **`A2 vs A` (tác dụng review lại ảnh + Stage 1, không thấy B):** Known delta `-17.86 pp`, Macro F1 delta `-0.1442`, OOC FA delta `+0.00 pp`, net flip = `-15`.
- **`C vs A` (net Stage 1 + Reconcile với B):** Known delta `+3.57 pp`, Macro F1 delta `-0.1068`, OOC FA delta `+0.00 pp`, net flip = `+3`.
- **`C vs A2` (TÁC DỤNG TÁCH RIÊNG CỦA B trên cùng `115` ca routed):** Known delta `+21.43 pp`, Macro F1 delta `+0.0373`, OOC FA delta `+0.00 pp`, trên tập routed: cải thiện = `26`, làm sai thêm = `8`, net = `+18`.

## 3. Cảnh báo bắt buộc

- askTotal = 1 (additional ASK collection deferred): ASK defer capability CANNOT be evaluated yet.
- DEV_ONLY (134 3class-pilot-v5-dev images, SINGLE_OWNER_REVIEWED); NOT holdout; release gates G-IMG0..4 remain OPEN.
- Arm B latencies come from prior offline CPU run and are NEVER mixed into executed LLM Stage-1/A2/C latency.
