# Exercise Image Benchmark Report (dryrun-offline)

- **Fixture / Dataset Kind:** `INTERNAL_PILOT_NOT_NEW_HOLDOUT` (**INTERNAL PILOT ON ALREADY-ANALYZED TEST SET — NOT A NEW INDEPENDENT HOLDOUT**)
- **Split Executed:** `dev` (`cases=66`)
- **Agent Arm C Identity:** `C-text` (`recognize_exercise_image` outputs classifier JSON only; `C-vision` is `NOT_IMPLEMENTED` in current codebase)
- **Live Paid API Enabled:** `False` (**OFFLINE MOCK LLM ARMS ONLY — DO NOT USE MOCK NUMBERS FOR LLM QUALITY**)

## Per-Arm Metrics

| Arm (Model) | Known Top-1 | Known Top-3 | Macro-F1 (22) | OOC False Accept | Ambig Defer | Coverage | Selective Acc | Latency p50/p95 (ms) | Est Cost (USD) | Timeouts/Invalid/Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `B` (`IMAGE-001`) | 90.9% | 97.0% | 90.2% | N/A | N/A | 100.0% | 90.9% | 20.27/35.42 | `0.0` | 0 (0/0/0) |
| `A` (`mock-arm-a-vision-offline`) | 1.5% | 10.6% | 1.5% | N/A | N/A | 100.0% | 1.5% | 0.13/0.27 | `UNKNOWN` | 0 (0/0/0) |
| `D` (`mock-arm-d-vision-offline`) | 75.8% | 90.9% | 78.0% | N/A | N/A | 90.9% | 83.3% | 0.13/0.26 | `UNKNOWN` | 0 (0/0/0) |

## Paired Comparisons vs Arm A

- **B_vs_A**: Delta=+89.39 pp, 95% Cluster Bootstrap CI=[+81.82, +95.45] pp (seed=20261201, iterations=2000, groups=66), RER=90.77%, paired_counts(both_right=1, only_a=0, only_x=59, both_wrong=6).
- **D_vs_A**: Delta=+74.24 pp, 95% Cluster Bootstrap CI=[+63.64, +84.85] pp (seed=20261201, iterations=2000, groups=66), RER=75.38%, paired_counts(both_right=1, only_a=0, only_x=49, both_wrong=16).

## Pilot A vs B (IMAGE-001) vs D (LLM Vision + IMAGE-001 Top-3)

- **D vs B (IMAGE-001):** `both_right=50`, **`fixed_errors (B sai -> D đúng)=0`**, **`broken_correct (B đúng -> D sai)=10`**, `both_wrong=6`, `net_gain=-10 ca (-15.15 pp)`.
- **A vs B (IMAGE-001):** `only_a_right=0`, `only_b_right=59`, `delta=-89.39 pp`.
- **Hành vi nhánh D:** `abstain_or_ask=6`, `outside_B_top3=4` (đúng=0), `followed_B_top1=56`.

## Per-Slice Known Top-1 Accuracy

- `class_barbell_biceps_curl`: B: 100.0%, A: 0.0%, D: 100.0%
- `class_bench_press`: B: 100.0%, A: 0.0%, D: 66.7%
- `class_chest_fly_machine`: B: 66.7%, A: 0.0%, D: 66.7%
- `class_deadlift`: B: 100.0%, A: 0.0%, D: 100.0%
- `class_decline_bench_press`: B: 100.0%, A: 0.0%, D: 33.3%
- `class_hammer_curl`: B: 66.7%, A: 0.0%, D: 33.3%
- `class_hip_thrust`: B: 100.0%, A: 0.0%, D: 100.0%
- `class_incline_bench_press`: B: 66.7%, A: 0.0%, D: 66.7%
- `class_lat_pulldown`: B: 100.0%, A: 0.0%, D: 33.3%
- `class_lateral_raise`: B: 100.0%, A: 0.0%, D: 100.0%
- `class_leg_extension`: B: 100.0%, A: 0.0%, D: 66.7%
- `class_leg_raises`: B: 100.0%, A: 0.0%, D: 100.0%
- `class_plank`: B: 100.0%, A: 0.0%, D: 100.0%
- `class_pull_up`: B: 100.0%, A: 0.0%, D: 66.7%
- `class_push-up`: B: 100.0%, A: 0.0%, D: 100.0%
- `class_romanian_deadlift`: B: 100.0%, A: 0.0%, D: 100.0%
- `class_russian_twist`: B: 100.0%, A: 0.0%, D: 66.7%
- `class_shoulder_press`: B: 100.0%, A: 0.0%, D: 100.0%
- `class_squat`: B: 100.0%, A: 0.0%, D: 100.0%
- `class_t_bar_row`: B: 66.7%, A: 0.0%, D: 66.7%
- `class_tricep_dips`: B: 100.0%, A: 0.0%, D: 66.7%
- `class_tricep_pushdown`: B: 33.3%, A: 33.3%, D: 33.3%
- `internal_pilot_stratified`: B: 90.9%, A: 1.5%, D: 75.8%
