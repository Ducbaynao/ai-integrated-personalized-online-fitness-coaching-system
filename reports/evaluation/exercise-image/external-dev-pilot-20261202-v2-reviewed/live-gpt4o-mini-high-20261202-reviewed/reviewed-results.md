# External-dev pilot A/B/D ? k?t qu? ?? ki?m tra

Ng?y: 02/12/2026 (UTC+7). M?t v?ng theo ph? duy?t ri?ng: model `gpt-4o-mini-2024-07-18`, `detail=high`, cap $1.00, t?i ?a 161 request g?m retry. Kh?ng ??i prompt/model/ng??ng, kh?ng m? valid/test, kh?ng deploy.

## K?t qu? ch?nh

| Nh?nh | Known ??ng / 30 | Accuracy known | Plank / 15 | Squat / 15 | OOC nh?n nh?m / 40 |
|---|---:|---:|---:|---:|---:|
| A: LLM vision ??c l?p | 28/30 | 93,33% | 15/15 | 13/15 | 0/40 (0%) |
| B: IMAGE-001 replay | 11/30 | 36,67% | 11/15 | 0/15 | 40/40 (100%) |
| D: LLM vision + top3 | 29/30 | 96,67% | 15/15 | 14/15 | 5/40 (12,5%) |

- D?B known: +60 ?i?m ph?n tr?m, paired cluster bootstrap CI 95% [+43,33; +76,67], 18 l?i ???c s?a, 0 known ??ng b? ??i th?nh kh?ng ??ng.
- D?A known: +3,33 ?i?m ph?n tr?m (1 ?nh), CI 95% [0; +10]; ch?a ?? b?ng ch?ng cho c?i thi?n ?n ??nh tr?n known.
- A ngo?i danh m?c: 35 ABSTAIN_UNKNOWN + 5 DEFER_AMBIGUOUS; D: 29 ABSTAIN_UNKNOWN + 6 DEFER_AMBIGUOUS + 5 PREDICT sai. Kh?ng g?i m?i defer l? nh?n di?n ??ng unknown.
- C? 5 false acceptance c?a D l? side_plank ? plank (extdev-002, 021, 022, 030, 038). D nh?n nh?m 5/10 side plank trong pilot. Kh?ng ch?n s?a prompt ho?c rerun t? v?ng n?y.
- Known A c? 1 ASK + 1 ABSTAIN_UNKNOWN, D c? 1 ASK, kh?ng c? known k?t lu?n nh?n sai. Accuracy tr?n m?i known v?n t?nh ASK l? ch?a ??ng, kh?ng b? kh?i m?u s?.
- Th??c ?o t?ng h?p kh?m ph?: known ??ng + OOC kh?ng ?p nh?n known, A=68/70, B=11/70, D=64/70. ??y l? utility ph? theo mix m?u 30/40, kh?ng ph?i accuracy nh?n di?n 22 l?p hay unknown identification; ASK v? UNKNOWN v?n t?ch ri?ng.

## Chi ph? v? ?? tr?

140/161 request (70 A + 70 D), t?t c? HTTP 200, ??ng response model, 0 retry, 0 timeout/invalid/error, 0 attempt thi?u usage. T?ng chi ph? theo usage $0.546325 / $1.00; ch?a ??i so?t OpenAI Billing. Nh?nh B kh?ng g?i API; compute local kh?ng ???c coi mi?n ph?.

Gi? ???c ki?m tra t? t?i li?u ch?nh th?c tr??c run: input $0.15, cached input $0.075, output $0.60 m?i tri?u token. D? ph?ng nominal $0.567021; maximum 161 calls $0.65207415. Snapshot ???c API ki?m tra HTTP 200 tr??c inference. Model ?ang g?n deprecated; phi?n n?y kh?ng ??i model.

Ngu?n: [model/pricing](https://developers.openai.com/api/docs/models/gpt-4o-mini), [image tokenization](https://developers.openai.com/api/docs/guides/images-vision). File `verification.json` ghi p50/p95 v? cost t?ng nh?nh. Latency A/D l? HTTP call, kh?ng bao g?m to?n b? Mobile/Backend. Latency B l? metadata replay c?, kh?ng ?o l?i v? kh?ng d?ng so s?nh E2E tr?c ti?p.

## Review, t?nh to?n v?n v? gi?i h?n

70 case IDs/source groups duy nh?t; 70/70 AGREE t? CSV ng??i d?ng, 0 ??i nh?n, 0 lo?i th?m ?nh. CSV SHA-256 `fed01453a41b9769c3d80aa883d0b819e39527d9b1f0aa50e40d2ba9859bf891`. Review l? ??nh gi? AI ban ??u + x?c nh?n ng??i d?ng; kh?ng x?c l?p hai chuy?n gia ??c l?p. Manifest version m?i ghi ??ng gi?i h?n n?y, kh?ng thay v1.

?? ki?m hash to?n b? ?nh tr??c run; 210 prediction records A/B/D, m?i case/arm ??ng m?t record; hash manifest/replay kh?p run-manifest. T?i s? d?ng nguy?n replay B ?? freeze ?? tr?nh metadata latency gi? ??nh t? b??c apply-review. C?c file JSON frozen-config/run-manifest/receipt l? ngu?n hash c? th?m quy?n; proposal Markdown ???c sinh tr??c hi?u ch?nh metadata review l? b?n tham kh?o c?.

Ngu?n m?i so v?i benchmark n?i b? nh?ng v?n l? dev ?? ???c ph?n t?ch; known ch? g?m plank/squat, OOC g?m 4 lo?i; provenance theo ng??i/video ch?a x?c minh. Kh?ng suy r?ng cho 22 l?p ho?c traffic th?t. Kh?ng d?ng pilot n?y nh? holdout ho?c production acceptance.

## K?t lu?n

LLM nh?n ?nh kh?c ph?c nhi?u l?i classifier tr?n ngu?n n?y. Th?m top3 t?ng 1 known ??ng nh?ng t?o 5 false acceptance OOC so v?i LLM-only, n?n ch?a c? b?ng ch?ng l?i ?ch t?ng th? so v?i A. Ch?a b?t D cho s?n ph?m ho?c ch?t fallback policy. Ti?p theo l? ph?n t?ch offline 5 side-plank false acceptance v? m? r?ng dev known/OOC ?a ngu?n tr??c khi freeze policy, r?i ??nh gi? tr?n holdout ??c l?p.

Runner checks: 8 passed, 1 skipped; l?n ch?y pytest ??u g?p quy?n temp/cache, ch?y l?i v?i basetemp trong workspace v? t?t cache ??t. Kh?ng s?a code ?ng d?ng trong phi?n. Release gates gi? OPEN; kh?ng commit/push/deploy.
