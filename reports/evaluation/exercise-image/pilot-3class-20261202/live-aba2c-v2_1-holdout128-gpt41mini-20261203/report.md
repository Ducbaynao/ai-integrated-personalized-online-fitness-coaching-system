# Pilot 3 Bài — A / B / A2 / C Report (`live-aba2c-v2_1-holdout128-gpt41mini-20261203`)

> **Mode:** `LIVE_API` | **Paid API:** `True` | **Model:** `gpt-4.1-mini-2025-04-14` (`detail=high`)
> **Manifest:** `pilot-3class-manifest-holdout-r1-128.json` (`128` ảnh, SHA `e9ddb3bd48951ec0d0308ec812a288d996904cd05809084f1449f4f1302fcf81`) | **Taxonomy:** `IMAGE-001-3class-pilot-v2-owner-reviewed`
> **ASK caveat:** `askTotal = 0` (`INSUFFICIENT_SINGLE_ASK_SAMPLE_DEFERRED_COLLECTION`) — **chưa đủ mẫu đánh giá khả năng ASK**.

## 1. Bảng So Sánh 4 Nhánh (A / B / A2 / C)

| Nhánh | Known Acc | Macro F1 (Known) | Macro F1 (incl OOC FP) | Plank Rec / F1 | Push-up Rec / F1 | Squat Rec / F1 | OOC False Acc | Side Plank FA | Cost (USD) | P50 / Mean LLM Lat (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **A** | 84.72% (61/72) | 0.8608 | 0.8608 | 0.71/0.83 | 0.91/0.77 | 0.97/0.98 | 0.00% (0/56) | 0/15 | `$0.121652` | 2989.122 / 3249.39 |
| **B** | 22.22% (16/72) | 0.2350 | 0.1890 | 0.23/0.33 | 0.82/0.23 | 0.00/0.00 | 50.00% (28/56) | 14/15 | `$0.0` | 0 (offline ref only) |
| **A2** | 87.50% (63/72) | 0.8737 | 0.8737 | 0.74/0.85 | 0.91/0.77 | 1.00/1.00 | 0.00% (0/56) | 0/15 | `$0.236135` | 6040.188 / 6048.219 |
| **C** | 86.11% (62/72) | 0.8629 | 0.8629 | 0.74/0.84 | 0.91/0.77 | 0.97/0.98 | 0.00% (0/56) | 0/15 | `$0.244079` | 6027.192 / 6101.461 |

## 2. Routing, Chia Sẻ Stage 1 & So Sánh Cặp (`A2 vs A`, `C vs A`, `C vs A2`)

- **Stage 1 (Arm A) executed once:** `128` calls (`armBLlmCalls = 0`).
- **Shared routing:** consensus skipped = `16` | routed non-consensus = **`112`** (cả `A2` và `C` chạy đúng cùng tập `112` ca).
- **Tổng unique LLM calls:** `Stage1(128) + A2(112) + C(112) = 352` (ledger incl retries: `352`).
- **`A2 vs A` (tác dụng review lại ảnh + Stage 1, không thấy B):** Known delta `+2.78 pp`, Macro F1 delta `+0.0129`, OOC FA delta `+0.00 pp`, net flip = `+2`.
- **`C vs A` (net Stage 1 + Reconcile với B):** Known delta `+1.39 pp`, Macro F1 delta `+0.0021`, OOC FA delta `+0.00 pp`, net flip = `+1`.
- **`C vs A2` (TÁC DỤNG TÁCH RIÊNG CỦA B trên cùng `112` ca routed):** Known delta `-1.39 pp`, Macro F1 delta `-0.0108`, OOC FA delta `+0.00 pp`, trên tập routed: cải thiện = `0`, làm sai thêm = `1`, net = `-1`.

## 3. Cảnh báo bắt buộc

- askTotal = 0 (additional ASK collection deferred): ASK defer capability CANNOT be evaluated yet.
- c2cand-006 GT remains OUT_OF_SCOPE:handstand per v4 owner review (90-deg rotated forearm plank if aligned to Dreamstime watermark) and is reported separately.
- DEV_ONLY (128 3class-pilot-holdout-r1-128 images, SINGLE_OWNER_REVIEWED); NOT holdout; release gates G-IMG0..4 remain OPEN.

## 4. Cohort Hồi Quy Trọng Điểm (`Nhánh C` — 13 OOC FA / 12 TN side_plank / 74 TP / 3 C-fixed)

| Cohort | Kết quả (`Nhánh C`) | Ghi chú |
|---|---:|---|
| 7 `side_plank` FA cũ được sửa thành `OUT_OF_SCOPE` | **0/0** | c2cand-008, p3dev-sp-003/006/008/009/013/015 |
| 5 OOC FA khác (`050,055,062,063,064`) sửa thành `OUT_OF_SCOPE` | **0/0** | crunches/jumping_jacks/lunge |
| 12 `side_plank` TN cũ giữ nguyên `OUT_OF_SCOPE` | **0/0** | Không hồi quy các ca đã từ chối đúng |
| 74 `SUPPORTED` TP cũ giữ nguyên đúng | **0/0** | gồm `18/18` forearm plank (0/0) |
| 3 ca `C` sửa đúng so với `A` (`021, 028`, `p3ask-017`) | **0/0** | Push-up fixes retained |

### Báo cáo riêng `c2cand-006` (Xung đột quy ước xoay khung)

