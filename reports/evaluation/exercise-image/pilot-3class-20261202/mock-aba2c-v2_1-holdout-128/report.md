# Pilot 3 Bài — A / B / A2 / C Report (`mock-aba2c-v2_1-134`)

> **Mode:** `OFFLINE_MOCK_TRANSPORT_NOT_LIVE_MODEL_QUALITY` | **Paid API:** `False` | **Model:** `gpt-4.1-mini-2025-04-14` (`detail=high`)
> **Manifest:** `pilot-3class-manifest-holdout-r1-128.json` (`128` ảnh, SHA `e9ddb3bd48951ec0d0308ec812a288d996904cd05809084f1449f4f1302fcf81`) | **Taxonomy:** `IMAGE-001-3class-pilot-v2-owner-reviewed`
> **ASK caveat:** `askTotal = 0` (`INSUFFICIENT_SINGLE_ASK_SAMPLE_DEFERRED_COLLECTION`) — **chưa đủ mẫu đánh giá khả năng ASK**.

## 1. Bảng So Sánh 4 Nhánh (A / B / A2 / C)

| Nhánh | Known Acc | Macro F1 (Known) | Macro F1 (incl OOC FP) | Plank Rec / F1 | Push-up Rec / F1 | Squat Rec / F1 | OOC False Acc | Side Plank FA | Cost (USD) | P50 / Mean LLM Lat (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **A** | 91.67% (66/72) | 0.9437 | 0.9437 | 0.87/0.93 | 0.82/0.90 | 1.00/1.00 | 0.00% (0/56) | 0/15 | `$0.078336` | 0.926 / 0.994 |
| **B** | 22.22% (16/72) | 0.2350 | 0.1890 | 0.23/0.33 | 0.82/0.23 | 0.00/0.00 | 50.00% (28/56) | 14/15 | `$0.0` | 0 (offline ref only) |
| **A2** | 50.00% (36/72) | 0.6103 | 0.6103 | 0.87/0.93 | 0.82/0.90 | 0.00/0.00 | 0.00% (0/56) | 0/15 | `$0.148104` | 1.772 / 1.981 |
| **C** | 90.28% (65/72) | 0.8888 | 0.8888 | 0.87/0.92 | 0.73/0.84 | 1.00/0.91 | 0.00% (0/56) | 0/15 | `$0.148104` | 1.705 / 1.901 |

## 2. Routing, Chia Sẻ Stage 1 & So Sánh Cặp (`A2 vs A`, `C vs A`, `C vs A2`)

- **Stage 1 (Arm A) executed once:** `128` calls (`armBLlmCalls = 0`).
- **Shared routing:** consensus skipped = `14` | routed non-consensus = **`114`** (cả `A2` và `C` chạy đúng cùng tập `114` ca).
- **Tổng unique LLM calls:** `Stage1(128) + A2(114) + C(114) = 356` (ledger incl retries: `356`).
- **`A2 vs A` (tác dụng review lại ảnh + Stage 1, không thấy B):** Known delta `-41.67 pp`, Macro F1 delta `-0.3333`, OOC FA delta `+0.00 pp`, net flip = `-30`.
- **`C vs A` (net Stage 1 + Reconcile với B):** Known delta `-1.39 pp`, Macro F1 delta `-0.0549`, OOC FA delta `+0.00 pp`, net flip = `-1`.
- **`C vs A2` (TÁC DỤNG TÁCH RIÊNG CỦA B trên cùng `114` ca routed):** Known delta `+40.28 pp`, Macro F1 delta `+0.2785`, OOC FA delta `+0.00 pp`, trên tập routed: cải thiện = `30`, làm sai thêm = `1`, net = `+29`.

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

