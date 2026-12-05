# Pilot 3 Bài — A / B / A2 / C Report (`live-aba2c-v2_1-gpt41mini-20261202`)

> **Mode:** `LIVE_API` | **Paid API:** `True` | **Model:** `gpt-4.1-mini-2025-04-14` (`detail=high`)
> **Manifest:** `pilot-3class-manifest-v5-dev.json` (`134` ảnh, SHA `100a7d1f7665416d39e03c5fd6dca9d037641c1266c60f97b8930b514a62a06d`) | **Taxonomy:** `IMAGE-001-3class-pilot-v2-owner-reviewed`
> **ASK caveat:** `askTotal = 1` (`INSUFFICIENT_SINGLE_ASK_SAMPLE_DEFERRED_COLLECTION`) — **chưa đủ mẫu đánh giá khả năng ASK**.

## 1. Bảng So Sánh 4 Nhánh (A / B / A2 / C)

| Nhánh | Known Acc | Macro F1 (Known) | Macro F1 (incl OOC FP) | Plank Rec / F1 | Push-up Rec / F1 | Squat Rec / F1 | OOC False Acc | Side Plank FA | Cost (USD) | P50 / Mean LLM Lat (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **A** | 83.33% (70/84) | 0.8911 | 0.8696 | 0.83/0.87 | 0.87/0.87 | 0.81/0.87 | 8.16% (4/49) | 0/19 | `$UNKNOWN` | 3060.409 / 3161.49 |
| **B** | 28.57% (24/84) | 0.3323 | 0.2734 | 0.58/0.54 | 0.43/0.28 | 0.00/0.00 | 55.10% (27/49) | 14/19 | `$0.0` | 0 (offline ref only) |
| **A2** | 86.90% (73/84) | 0.9061 | 0.8910 | 0.88/0.89 | 0.91/0.89 | 0.84/0.89 | 6.12% (3/49) | 0/19 | `$UNKNOWN` | 5695.644 / 5705.379 |
| **C** | 86.90% (73/84) | 0.9126 | 0.8910 | 0.88/0.89 | 0.91/0.89 | 0.84/0.89 | 8.16% (4/49) | 0/19 | `$UNKNOWN` | 5973.011 / 5780.608 |

## 2. Routing, Chia Sẻ Stage 1 & So Sánh Cặp (`A2 vs A`, `C vs A`, `C vs A2`)

- **Stage 1 (Arm A) executed once:** `134` calls (`armBLlmCalls = 0`).
- **Shared routing:** consensus skipped = `24` | routed non-consensus = **`110`** (cả `A2` và `C` chạy đúng cùng tập `110` ca).
- **Tổng unique LLM calls:** `Stage1(134) + A2(110) + C(110) = 354` (ledger incl retries: `688`).
- **`A2 vs A` (tác dụng review lại ảnh + Stage 1, không thấy B):** Known delta `+3.57 pp`, Macro F1 delta `+0.0214`, OOC FA delta `-2.04 pp`, net flip = `+4`.
- **`C vs A` (net Stage 1 + Reconcile với B):** Known delta `+3.57 pp`, Macro F1 delta `+0.0214`, OOC FA delta `+0.00 pp`, net flip = `+3`.
- **`C vs A2` (TÁC DỤNG TÁCH RIÊNG CỦA B trên cùng `110` ca routed):** Known delta `+0.00 pp`, Macro F1 delta `+0.0000`, OOC FA delta `+2.04 pp`, trên tập routed: cải thiện = `0`, làm sai thêm = `1`, net = `-1`.

## 3. Cảnh báo bắt buộc

- askTotal = 1 (additional ASK collection deferred): ASK defer capability CANNOT be evaluated yet.
- c2cand-006 GT remains OUT_OF_SCOPE:handstand per v4 owner review (90-deg rotated forearm plank if aligned to Dreamstime watermark) and is reported separately.
- DEV_ONLY (134 3class-pilot-v5-dev images, SINGLE_OWNER_REVIEWED); NOT holdout; release gates G-IMG0..4 remain OPEN.

## 4. Cohort Hồi Quy Trọng Điểm (`Nhánh C` — 13 OOC FA / 12 TN side_plank / 74 TP / 3 C-fixed)

| Cohort | Kết quả (`Nhánh C`) | Ghi chú |
|---|---:|---|
| 7 `side_plank` FA cũ được sửa thành `OUT_OF_SCOPE` | **7/7** | c2cand-008, p3dev-sp-003/006/008/009/013/015 |
| 5 OOC FA khác (`050,055,062,063,064`) sửa thành `OUT_OF_SCOPE` | **2/5** | crunches/jumping_jacks/lunge |
| 12 `side_plank` TN cũ giữ nguyên `OUT_OF_SCOPE` | **12/12** | Không hồi quy các ca đã từ chối đúng |
| 74 `SUPPORTED` TP cũ giữ nguyên đúng | **71/74** | gồm `18/18` forearm plank (18/18) |
| 3 ca `C` sửa đúng so với `A` (`021, 028`, `p3ask-017`) | **3/3** | Push-up fixes retained |

### Báo cáo riêng `c2cand-006` (Xung đột quy ước xoay khung)

- **GT giữ nguyên trong manifest `v5-dev`:** `OUT_OF_SCOPE:OUT_OF_SCOPE:handstand`.
- **Ghi chú quy ước:** Unrotated 640x640 reads vertically inverted (v4 owner GT: OUT_OF_SCOPE:handstand); rotated 90 deg CCW to upright Dreamstime watermark reads prone forearm plank. Reported BOTH with GT unchanged and separately as convention watch.
- **Kết quả `v2.1` (`Nhánh C`):** `SUPPORTED:plank` (obs: `The person is in a prone position with the chest facing downward, supported on forearms and toes, with a straight body alignment from head to heels. Elbows are bent at approximately 90 degrees, hips and knees are extended and aligned, and the body is held rigidly parallel to the floor.`).
