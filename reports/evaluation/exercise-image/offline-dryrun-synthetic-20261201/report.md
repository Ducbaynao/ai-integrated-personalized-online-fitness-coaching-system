# Exercise Image Benchmark Report (offline-dryrun-synthetic-20261201)

- **Fixture / Dataset Kind:** `SYNTHETIC_FIXTURE_ONLY` (**SYNTHETIC FIXTURE ONLY — DO NOT USE FOR PRODUCTION QUALITY CONCLUSIONS**)
- **Split Executed:** `dev` (`cases=8`)
- **Agent Arm C Identity:** `C-text` (`recognize_exercise_image` outputs classifier JSON only; `C-vision` is `NOT_IMPLEMENTED` in current codebase)
- **Live Paid API Enabled:** `False`

## Per-Arm Metrics

| Arm | Known Top-1 | Known Top-3 | Macro-F1 (22) | OOC False Accept | Ambig Defer | Coverage | Selective Acc | Timeouts/Invalid/Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `A` | 0.0% | 16.7% | 0.0% | 0.0% | 100.0% | 100.0% | 0.0% | 0 (0/0/0) |
| `B` | 0.0% | 33.3% | 0.0% | 100.0% | 0.0% | 100.0% | 0.0% | 0 (0/0/0) |
| `C-text` | 0.0% | 33.3% | 0.0% | 100.0% | 0.0% | 100.0% | 0.0% | 0 (0/0/0) |
| `C-vision` | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | N/A | 0 (0/0/0) |

## Paired Comparisons vs Arm A

- **B_vs_A**: Delta=+0.00 pp, 95% Cluster Bootstrap CI=[+0.00, +0.00] pp (seed=20261201, iterations=2000, groups=3), RER=0.00%, paired_counts(both_right=0, only_a=0, only_x=0, both_wrong=6).
- **C-text_vs_A**: Delta=+0.00 pp, 95% Cluster Bootstrap CI=[+0.00, +0.00] pp (seed=20261201, iterations=2000, groups=3), RER=0.00%, paired_counts(both_right=0, only_a=0, only_x=0, both_wrong=6).

## Per-Slice Known Top-1 Accuracy

- `barbell_upper`: A: 0.0%, B: 0.0%, C-text: 0.0%, C-vision: 0.0%
- `bodyweight_pull`: A: 0.0%, B: 0.0%, C-text: 0.0%, C-vision: 0.0%
- `core_floor`: A: 0.0%, B: 0.0%, C-text: 0.0%, C-vision: 0.0%
- `hinge`: A: 0.0%, B: 0.0%, C-text: 0.0%, C-vision: 0.0%
- `lower_body`: A: 0.0%, B: 0.0%, C-text: 0.0%, C-vision: 0.0%
- `multi_equipment`: A: N/A, B: N/A, C-text: N/A, C-vision: N/A
- `out_of_catalog`: A: N/A, B: N/A, C-text: N/A, C-vision: N/A
- `synthetic_fixture`: A: 0.0%, B: 0.0%, C-text: 0.0%, C-vision: 0.0%
