# Exercise Image Benchmark Report (dryrun-offline)

- **Fixture / Dataset Kind:** `EXTERNAL_DEV_PILOT_PROVISIONAL` (**EXTERNAL DEV PILOT ON fitness.v1i.coco/train — PROVISIONAL SINGLE-REVIEWER LABELS; 2/22 KNOWN + 4 OOC; NOT FINAL HOLDOUT**)
- **Split Executed:** `dev` (`cases=70`)
- **Agent Arm C Identity:** `C-text` (`recognize_exercise_image` outputs classifier JSON only; `C-vision` is `NOT_IMPLEMENTED` in current codebase)
- **Live Paid API Enabled:** `False` (**OFFLINE MOCK LLM ARMS ONLY — DO NOT USE MOCK NUMBERS FOR LLM QUALITY**)

## Per-Arm Metrics

| Arm (Model) | Known Top-1 | Known Top-3 | Macro-F1 (22) | OOC False Accept | Ambig Defer | Coverage | Selective Acc | Latency p50/p95 (ms) | Est Cost (USD) | Timeouts/Invalid/Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `B` (`IMAGE-001`) | 36.7% | 46.7% | 3.8% | 100.0% | N/A | 100.0% | 36.7% | 21.92/21.92 | `0.0` | 0 (0/0/0) |
| `A` (`mock-arm-a-vision-offline`) | 3.3% | 13.3% | 0.5% | 0.0% | N/A | 100.0% | 3.3% | 0.07/0.14 | `UNKNOWN` | 0 (0/0/0) |
| `D` (`mock-arm-d-vision-offline`) | 26.7% | 36.7% | 3.2% | 90.0% | N/A | 90.0% | 29.6% | 0.07/0.12 | `UNKNOWN` | 0 (0/0/0) |

## Paired Comparisons vs Arm A

- **B_vs_A**: Delta=+33.33 pp, 95% Cluster Bootstrap CI=[+13.33, +53.33] pp (seed=20261201, iterations=2000, groups=30), RER=34.48%, paired_counts(both_right=0, only_a=1, only_x=11, both_wrong=18).
- **D_vs_A**: Delta=+23.33 pp, 95% Cluster Bootstrap CI=[+6.67, +40.00] pp (seed=20261201, iterations=2000, groups=30), RER=24.14%, paired_counts(both_right=0, only_a=1, only_x=8, both_wrong=21).

## Pilot A vs B (IMAGE-001) vs D (LLM Vision + IMAGE-001 Top-3)

- **D vs B (IMAGE-001):** `both_right=8`, **`fixed_errors (B sai -> D đúng)=0`**, **`broken_correct (B đúng -> D sai)=3`**, `both_wrong=19`, `net_gain=-3 ca (-10.00 pp)`.
- **A vs B (IMAGE-001):** `only_a_right=1`, `only_b_right=11`, `delta=-33.33 pp`.
- **Hành vi nhánh D:** `abstain_or_ask=7`, `outside_B_top3=4` (đúng=0), `followed_B_top1=55`.
- **Ngoài danh mục (`OUT_OF_CATALOG`, n=40):** FAR `B=100.0%`, `A=0.0%`, `D=90.0%`; `D sửa B false-accept (từ chối đúng)=4`; `D hùa theo top1 sai của B=33`.

## Per-Slice Known Top-1 Accuracy

- `class_child_pose`: B: N/A, A: N/A, D: N/A
- `class_cobra_pose`: B: N/A, A: N/A, D: N/A
- `class_plank`: B: 73.3%, A: 0.0%, D: 53.3%
- `class_side_plank`: B: N/A, A: N/A, D: N/A
- `class_squat`: B: 0.0%, A: 6.7%, D: 0.0%
- `class_superman`: B: N/A, A: N/A, D: N/A
- `external_dev_pilot_provisional`: B: 36.7%, A: 3.3%, D: 26.7%
- `known_in_catalog`: B: 36.7%, A: 3.3%, D: 26.7%
- `out_of_catalog`: B: N/A, A: N/A, D: N/A
- `source_baby`: B: N/A, A: N/A, D: N/A
- `source_plank`: B: 73.3%, A: 0.0%, D: 53.3%
- `source_sideplank`: B: N/A, A: N/A, D: N/A
- `source_snake`: B: N/A, A: N/A, D: N/A
- `source_squat`: B: 0.0%, A: 6.7%, D: 0.0%
- `source_superman`: B: N/A, A: N/A, D: N/A
