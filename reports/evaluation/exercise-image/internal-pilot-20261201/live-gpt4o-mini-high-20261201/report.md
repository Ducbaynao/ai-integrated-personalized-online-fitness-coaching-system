# Exercise Image Benchmark Report (live-gpt4o-mini-high-20261201)

- **Fixture / Dataset Kind:** `INTERNAL_PILOT_NOT_NEW_HOLDOUT` (**INTERNAL PILOT ON ALREADY-ANALYZED TEST SET — NOT A NEW INDEPENDENT HOLDOUT**)
- **Split Executed:** `dev` (`cases=66`)
- **Agent Arm C Identity:** `C-text` (`recognize_exercise_image` outputs classifier JSON only; `C-vision` is `NOT_IMPLEMENTED` in current codebase)
- **Live Paid API Enabled:** `True`

## Per-Arm Metrics

| Arm (Model) | Known Top-1 | Known Top-3 | Macro-F1 (22) | OOC False Accept | Ambig Defer | Coverage | Selective Acc | Latency p50/p95 (ms) | Est Cost (USD) | Timeouts/Invalid/Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `B` (`IMAGE-001`) | 90.9% | 97.0% | 90.2% | N/A | N/A | 100.0% | 90.9% | 20.27/35.42 | `0.0` | 0 (0/0/0) |
| `A` (`gpt-4o-mini-2024-07-18`) | 60.6% | 75.8% | 62.0% | N/A | N/A | 78.8% | 76.9% | 2075.93/2996.14 | `0.116464` | 0 (0/0/0) |
| `D` (`gpt-4o-mini-2024-07-18`) | 86.4% | 92.4% | 88.7% | N/A | N/A | 92.4% | 93.4% | 2116.71/2755.64 | `0.117809` | 0 (0/0/0) |

## Paired Comparisons vs Arm A

- **B_vs_A**: Delta=+30.30 pp, 95% Cluster Bootstrap CI=[+18.14, +43.94] pp (seed=20261201, iterations=2000, groups=66), RER=76.92%, paired_counts(both_right=37, only_a=3, only_x=23, both_wrong=3).
- **D_vs_A**: Delta=+25.76 pp, 95% Cluster Bootstrap CI=[+15.15, +36.36] pp (seed=20261201, iterations=2000, groups=66), RER=65.38%, paired_counts(both_right=40, only_a=0, only_x=17, both_wrong=9).

## Pilot A vs B (IMAGE-001) vs D (LLM Vision + IMAGE-001 Top-3)

- **D vs B (IMAGE-001):** `both_right=54`, **`fixed_errors (B sai -> D đúng)=3`**, **`broken_correct (B đúng -> D sai)=6`**, `both_wrong=3`, `net_gain=-3 ca (-4.55 pp)`.
- **A vs B (IMAGE-001):** `only_a_right=3`, `only_b_right=23`, `delta=-30.30 pp`.
- **Hành vi nhánh D:** `abstain_or_ask=5`, `outside_B_top3=1` (đúng=1), `followed_B_top1=55`.

## Per-Slice Known Top-1 Accuracy

- `class_barbell_biceps_curl`: B: 100.0%, A: 66.7%, D: 100.0%
- `class_bench_press`: B: 100.0%, A: 100.0%, D: 100.0%
- `class_chest_fly_machine`: B: 66.7%, A: 100.0%, D: 100.0%
- `class_deadlift`: B: 100.0%, A: 100.0%, D: 100.0%
- `class_decline_bench_press`: B: 100.0%, A: 66.7%, D: 66.7%
- `class_hammer_curl`: B: 66.7%, A: 66.7%, D: 66.7%
- `class_hip_thrust`: B: 100.0%, A: 66.7%, D: 100.0%
- `class_incline_bench_press`: B: 66.7%, A: 0.0%, D: 33.3%
- `class_lat_pulldown`: B: 100.0%, A: 33.3%, D: 100.0%
- `class_lateral_raise`: B: 100.0%, A: 33.3%, D: 100.0%
- `class_leg_extension`: B: 100.0%, A: 100.0%, D: 100.0%
- `class_leg_raises`: B: 100.0%, A: 0.0%, D: 66.7%
- `class_plank`: B: 100.0%, A: 33.3%, D: 66.7%
- `class_pull_up`: B: 100.0%, A: 100.0%, D: 100.0%
- `class_push-up`: B: 100.0%, A: 66.7%, D: 100.0%
- `class_romanian_deadlift`: B: 100.0%, A: 33.3%, D: 66.7%
- `class_russian_twist`: B: 100.0%, A: 0.0%, D: 100.0%
- `class_shoulder_press`: B: 100.0%, A: 100.0%, D: 100.0%
- `class_squat`: B: 100.0%, A: 100.0%, D: 100.0%
- `class_t_bar_row`: B: 66.7%, A: 33.3%, D: 100.0%
- `class_tricep_dips`: B: 100.0%, A: 100.0%, D: 100.0%
- `class_tricep_pushdown`: B: 33.3%, A: 33.3%, D: 33.3%
- `internal_pilot_stratified`: B: 90.9%, A: 60.6%, D: 86.4%

## Chi phí thực đo từ API Usage vs Đối soát Billing

- **Số request thực hiện (gồm retry):** `132 / 151`
- **Chi phí tính từ `usage` API (`$0.15/1M` input, `$0.075/1M` cached, `$0.60/1M` output):** **`$0.234272` USD**
- **Mức trừ dự phòng bền vững (gồm call lỗi/chưa rõ usage):** **`$0.234272` / `$1.00` USD**
- **Số tiền đã đối soát Billing OpenAI Dashboard:** `CHƯA ĐỐI SOÁT` (cần người dùng đối chiếu hóa đơn/Usage dashboard sau khi kết thúc).
