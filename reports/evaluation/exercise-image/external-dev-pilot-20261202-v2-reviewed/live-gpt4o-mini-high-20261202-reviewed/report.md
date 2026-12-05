# Exercise Image Benchmark Report (live-gpt4o-mini-high-20261202-reviewed)

- **Fixture / Dataset Kind:** `EXTERNAL_DEV_PILOT_PROVISIONAL` (**EXTERNAL DEV PILOT ON fitness.v1i.coco/train — PROVISIONAL SINGLE-REVIEWER LABELS; 2/22 KNOWN + 4 OOC; NOT FINAL HOLDOUT**)
- **Split Executed:** `dev` (`cases=70`)
- **Agent Arm C Identity:** `C-text` (`recognize_exercise_image` outputs classifier JSON only; `C-vision` is `NOT_IMPLEMENTED` in current codebase)
- **Live Paid API Enabled:** `True`

## Per-Arm Metrics

| Arm (Model) | Known Top-1 | Known Top-3 | Macro-F1 (22) | OOC False Accept | Ambig Defer | Coverage | Selective Acc | Latency p50/p95 (ms) | Est Cost (USD) | Timeouts/Invalid/Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `B` (`IMAGE-001`) | 36.7% | 46.7% | 3.8% | 100.0% | N/A | 100.0% | 36.7% | 21.92/21.92 | `0.0` | 0 (0/0/0) |
| `A` (`gpt-4o-mini-2024-07-18`) | 93.3% | 93.3% | 8.8% | 0.0% | N/A | 93.3% | 100.0% | 1742.22/2801.49 | `0.272558` | 0 (0/0/0) |
| `D` (`gpt-4o-mini-2024-07-18`) | 96.7% | 96.7% | 8.9% | 12.5% | N/A | 96.7% | 100.0% | 1794.46/2414.04 | `0.273767` | 0 (0/0/0) |

## Paired Comparisons vs Arm A

- **B_vs_A**: Delta=-56.67 pp, 95% Cluster Bootstrap CI=[-73.33, -40.00] pp (seed=20261201, iterations=2000, groups=30), RER=-850.00%, paired_counts(both_right=11, only_a=17, only_x=0, both_wrong=2).
- **D_vs_A**: Delta=+3.33 pp, 95% Cluster Bootstrap CI=[+0.00, +10.00] pp (seed=20261201, iterations=2000, groups=30), RER=50.00%, paired_counts(both_right=28, only_a=0, only_x=1, both_wrong=1).

## Pilot A vs B (IMAGE-001) vs D (LLM Vision + IMAGE-001 Top-3)

- **D vs B (IMAGE-001):** `both_right=11`, **`fixed_errors (B sai -> D đúng)=18`**, **`broken_correct (B đúng -> D sai)=0`**, `both_wrong=1`, `net_gain=+18 ca (+60.00 pp)`.
- **A vs B (IMAGE-001):** `only_a_right=17`, `only_b_right=0`, `delta=+56.67 pp`.
- **Hành vi nhánh D:** `abstain_or_ask=36`, `outside_B_top3=15` (đúng=15), `followed_B_top1=14`.
- **Ngoài danh mục (`OUT_OF_CATALOG`, n=40):** FAR `B=100.0%`, `A=0.0%`, `D=12.5%`; `D sửa B false-accept (từ chối đúng)=35`; `D hùa theo top1 sai của B=3`.

## Per-Slice Known Top-1 Accuracy

- `class_child_pose`: B: N/A, A: N/A, D: N/A
- `class_cobra_pose`: B: N/A, A: N/A, D: N/A
- `class_plank`: B: 73.3%, A: 100.0%, D: 100.0%
- `class_side_plank`: B: N/A, A: N/A, D: N/A
- `class_squat`: B: 0.0%, A: 86.7%, D: 93.3%
- `class_superman`: B: N/A, A: N/A, D: N/A
- `external_dev_pilot_reviewed`: B: 36.7%, A: 93.3%, D: 96.7%
- `known_in_catalog`: B: 36.7%, A: 93.3%, D: 96.7%
- `out_of_catalog`: B: N/A, A: N/A, D: N/A

## Chi phí thực đo từ API Usage vs Đối soát Billing

- **Số request thực hiện (gồm retry):** `140 / 161`
- **Chi phí tính từ `usage` API (`$0.15/1M` input, `$0.075/1M` cached, `$0.60/1M` output):** **`$0.546325` USD**
- **Mức trừ dự phòng bền vững (gồm call lỗi/chưa rõ usage):** **`$0.546325` / `$1.00` USD**
- **Số tiền đã đối soát Billing OpenAI Dashboard:** `CHƯA ĐỐI SOÁT` (cần người dùng đối chiếu hóa đơn/Usage dashboard sau khi kết thúc).
