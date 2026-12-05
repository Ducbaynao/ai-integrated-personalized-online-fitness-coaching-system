# H1 A-v2.1 only ? k?t qu? live ?? ki?m tra

Ng?y: 02/12/2026 (UTC+7). M?t v?ng theo ph? duy?t ri?ng: 75 ?nh Cohort 1 ?? review, `gpt-4o-mini-2024-07-18`, detail high, temperature 0, max_completion_tokens 300. Ch? thay quy t?c plank/che khu?t; kh?ng ch?y classifier m?i, Reconcile ho?c H2; kh?ng m? valid/test.

| Ch? s? | Baseline A-v2 ?? l?u | H1 A-v2.1 |
|---|---:|---:|
| Plank recall | 0/15 (0%) | 9/15 (60%) |
| Squat recall | 14/15 (93,33%) | 14/15 (93,33%) |
| Known top1 / coverage | 14/30 (46,67%) | 23/30 (76,67%) |
| Known k?t lu?n sai nh?n | 0 | 0 |
| Known UNKNOWN | 16/30 | 7/30 |
| Known ASK | 0 | 0 |
| Side plank OOC false acceptance | 0/15 | 0/15 |
| OOC kh?c false acceptance | 0/30 | 0/30 |
| T?ng OOC false acceptance | 0/45 | 0/45 |

## ??i chi?u gh?p c?p

- S?a ??ng 9 known, ??u l? plank: p2dev-003, 017, 030, 032, 038, 041, 062, 070, 073.
- L?m m?t 0 known ??ng; th?m 0 OOC false acceptance. Kh?ng c? UNKNOWN ? ASK ho?n ??i.
- Delta known accuracy +30 ?i?m ph?n tr?m; cluster bootstrap CI95% [+13,33; +46,67], 30 source groups, seed 20261202, 2000 iterations. Relative error reduction 56,25% so baseline tr?n 30 known.
- 6 plank c?n l?i v?n ABSTAIN_UNKNOWN: p2dev-008, p2dev-010, p2dev-036, p2dev-037, p2dev-054, p2dev-055. Squat c?n 1 UNKNOWN. Kh?ng g?i selective accuracy 23/23=100% l? accuracy to?n b? known.
- ??y l? quan s?t gi?a hai l?n g?i kh?c th?i ?i?m, kh?ng ph?i l?p l?i c? ??i ch?ng ng?u nhi?n. K?t qu? ph? h?p v?i gi? thuy?t H1 nh?ng kh?ng ch?ng minh to?n b? thay ??i do prompt; kh?ng suy di?n nguy?n nh?n n?i t?i LLM.

## Chi ph?, ?? tr? v? ki?m ch?ng

75/90 inference requests + m?t GET ki?m tra snapshot, t?ng HTTP c?ng d??i cap 90. T?t c? inference HTTP 200, ??ng response snapshot, 0 retry/timeout/invalid/error, 0 attempt thi?u usage. Usage cost **$0.296859 / cap ri?ng $0.50**, ch?a ??i so?t OpenAI Billing.

Preflight ki?m ?? hash 75 ?nh, manifest, prompt A-v2/A-v2.1/diff, system prompt, schema v? baseline saved Stage1; test runner 13 passed, 1 skipped (real Torch trong non-vision env). Model availability HTTP 200 tr??c inference; kh?ng ??i snapshot. D? ph?ng nominal $0.30938625, hard max 90 calls $0.37126350.

Gi? ch?nh th?c ki?m tra tr??c run: $0.15 input, $0.075 cached input, $0.60 output / tri?u token. Ngu?n: [model/pricing](https://developers.openai.com/api/docs/models/gpt-4o-mini), [vision tokens](https://developers.openai.com/api/docs/guides/images-vision). Gi?/usage l? ??c t?nh ph?, kh?ng ph?i Billing ?? ??i so?t.

Xem `verification.json` cho HTTP p50/p95 ?o th?t; kh?ng ph?i Mobile E2E. Receipt `../live-authorization-preflight.json` pin runner/script/config hashes. `summary.json`, `run-manifest.json`, `attempts.jsonl`, `predictions.jsonl` gi? nguy?n evidence live; kh?ng l?u ?nh ho?c key trong report.

## Gi?i h?n v? b??c ti?p

Cohort l? dev ?? ph?n t?ch, known ch? plank/squat, OOC ch? 4 lo?i; source/person independence ch?a ???c ch?ng minh. Image labels ???c ng??i d?ng x?c nh?n kh?ng ??ng ngh?a full taxonomy ???c chuy?n gia ph? duy?t. Kh?ng so tr?c ti?p v?i pilot 70 ?nh r?i quy thay ??i cho prompt.

H1 c?i thi?n tr?n dev nh?ng v?n t? ch?i 6/15 plank, n?n ch?a ?? ?? release. Kh?ng t? ch?y H2 ho?c th?m v?ng paid tuning. Ti?p theo: review offline 6 ca c?n l?i, ??nh ngh?a ti?u ch? ch?p nh?n tr??c, v? chu?n b? d? li?u ?a ngu?n ??c l?p ?? ??nh gi? c?u h?nh ?? freeze. Kh?ng d?ng l?i dev nh? holdout ho?c t? b?t policy s?n ph?m. G-IMG0..4 gi? OPEN.

HTTP latency H1: p50 **1712.330 ms**, p95 **2551.749 ms**.
