# P2 Cohort 1 ? m?t v?ng live ?? ???c ph? duy?t

Ng?y: 02/12/2026 (UTC+7). Mode `SHARED_STAGE1_AS_A_V2`; model `gpt-4o-mini-2024-07-18`, detail high, temperature 0, max_completion_tokens 300. ??ng 75 ?nh reviewed: 30 known (15 plank + 15 squat), 45 OOC. Kh?ng m? valid/test, kh?ng thay prompt/model/ng??ng ho?c policy s?n ph?m.

## K?t qu? Stage 1 so v?i sau Reconcile

| Ch? s? | Stage 1 = A-v2 | P2 cu?i |
|---|---:|---:|
| Known ??ng / t?ng | 14/30 (46,67%) | 14/30 (46,67%) |
| Plank ??ng | 0/15 | 0/15 |
| Squat ??ng | 14/15 | 14/15 |
| Known coverage | 14/30 (46,67%) | 14/30 (46,67%) |
| Known selective accuracy | 14/14 (100%) | 14/14 (100%) |
| Known ABSTAIN_UNKNOWN | 16 | 15 |
| Known DEFER_AMBIGUOUS | 0 | 1 |
| OOC false acceptance | 0/45 (0%) | 0/45 (0%) |
| OOC ABSTAIN_UNKNOWN | 45/45 | 45/45 |

Classifier B replay: known 8/30 (26,67%), plank 8/15, squat 0/15; OOC false acceptance 45/45. B latency l? metadata replay, kh?ng ?o l?i.

Reconcile s?a ??ng 0 known, l?m m?t 0 known ??ng; kh?ng th?m ho?c s?a OOC false acceptance v? Stage 1 ?? t? ch?i c? 45 OOC. Ch? c? `p2dev-062` (plank) ??i ABSTAIN_UNKNOWN sang DEFER_AMBIGUOUS; kh?ng tr? th?nh prediction ??ng.

P2?A-v2 known = 0 ?i?m ph?n tr?m. Paired counts: both_right=14, only_A=0, only_P2=0, both_wrong=16. Bootstrap CI [0;0] trong m?u hi?n t?i l? k?t qu? m?i c?p correctness gi?ng nhau, **kh?ng** ch?ng minh t??ng ???ng tr?n population ho?c m? h?nh kh?ng c? bi?n thi?n. 100% selective accuracy ch? x?t 14 ca c? k?t lu?n, kh?ng thay accuracy 14/30.

## Routing, chi ph? v? ?? tr?

75 Stage 1 calls, 75 Reconcile calls, 0 consensus skip, **0 extra A-v2 call**. Stage 1 ?? l?u trong attempts ledger tr??c Stage 2; file `p2_stage1_predictions.jsonl` t?ng h?p ???c ghi cu?i run. A-v2 d?ng ch?nh output Stage 1 ?? ki?m tra kh?p cho c? 75 case.

| Th?nh ph?n | Calls | Chi ph? usage USD | HTTP latency p50 / p95 |
|---|---:|---:|---:|
| Baseline Stage 1 / A-v2 | 75 | 0.295905 | 1575.761 / 2228.273 ms |
| T?ng th?m: Reconcile | 75 | 0.298267 | 1975.811 / 2926.149 ms |
| T?ng P2 th?c t? (kh?ng c?ng tr?ng baseline) | 150 | 0.594172 | 3604.800 / 4737.467 ms |

T?ng P2 latency t?nh ri?ng t?ng ?nh Stage1 + Stage2 t? attempts, sau ?? l?y percentile; kh?ng c?ng hai percentile. Ch? l? HTTP latency, ch?a g?m Mobile/upload/Media/classifier. `summary.json` hi?n c?ng th?m 21.922 ms metadata replay B v?o final latency; d?ng `verification.json` cho so s?nh HTTP ?o th?t. Kh?ng c? retry n?n chi ph?/latency kh?ng thi?u attempt retry ? v?ng n?y.

150 inference requests v? m?t GET ki?m tra model tr??c run, d??i tr?n 173; t?t c? inference HTTP 200, ??ng response snapshot, 0 retry/timeout/invalid/error, 0 thi?u usage. Cost $0.594172 d??i cap ri?ng $1.00; ch?a ??i so?t OpenAI Billing. Kh?ng ch?y th?m v?ng ho?c d?ng d? ng?n s?ch cho th? nghi?m kh?c.

## Preflight v? ki?m ch?ng

- Manifest reviewed SHA256 `dcd7cbd9e1da48ad4d18335c8fd527644cd020f1599b284e43d1abfb79221156`; config SHA256 `38a1d0acf3c82138ba06500c082966ff4204f1c4d5ae11832a2c95866558f199`.
- Ki?m hash ?? 75 ?nh, model weights, taxonomy, prompt Stage1/Reconcile, system prompt, schema, replay B v? CSV reviewed theo frozen config. Ngu?n user CSV g?c v? b?n normalized l?u trong repo c? c?ng 75 quy?t ??nh/nh?n/source groups, kh?c byte hash do bi?u di?n file.
- 75 source groups/case IDs ri?ng; disjointness v?i 183 case/group trong 3 manifest lo?i tr? ??t. Kh?ng coi ??y l? ??c l?p ho?n to?n theo ng??i/video.
- 225 prediction records A/B/P2, 75 stage1 + 75 stage2 records, 150 attempts; ki?m ??ng mode v? no-double-counting. Receipt ? `../live-authorization-preflight.json`, l?nh t?i l?p t?i `../run-authorized-p2.py` (ch?n ch?y l?i c?ng run ID; kh?ng t? resume).
- Gi? ch?nh th?c ki?m tra tr??c run: input $0.15, cached input $0.075, output $0.60 / tri?u token. D? ph?ng nominal max $0.6187725; hard cap max $0.71365095. [Model/pricing](https://developers.openai.com/api/docs/models/gpt-4o-mini), [vision tokens](https://developers.openai.com/api/docs/guides/images-vision). Model ?ang deprecated; kh?ng ??i snapshot.
- Test runner th?c ch?y phi?n n?y: 12 passed, 1 skipped (real Torch trong non-vision env); pytest d?ng basetemp ri?ng v? t?t cache.

## K?t lu?n v? gi?i h?n

Trong cohort n?y, Reconcile kh?ng th?m prediction ??ng ho?c gi?m OOC false acceptance, nh?ng t?ng chi ph? th?m $0.298267 v? p50 HTTP latency t? 1.576 l?n 3.605 gi?y. Kh?ng c? b?ng ch?ng l?i ?ch ?? b?t P2 m?c ??nh.

?i?m c?n ?i?u tra offline l? false rejection to?n b? 15 plank: Stage 1 t? ch?i UNKNOWN, Reconcile ch? ??i m?t ca sang ASK. Ch?a quy nguy?n nh?n cho prompt hay model n?u ch?a c? ki?m ch?ng. Kh?ng so tr?c ti?p accuracy v?i pilot v1 tr?n 70 ?nh kh?c r?i g?i ?? l? regression do taxonomy.

??y l? dev b? sung ?? ???c ph?n t?ch, ch? ph? 2/22 known v? 4 lo?i OOC. Review AI ban ??u + ng??i d?ng x?c nh?n nh?n kh?ng thay hai chuy?n gia ??c l?p; taxonomy to?n b? ch?a approved production. Gi? G-IMG0..4 OPEN; kh?ng train l?i, kh?ng s?a policy ?ng d?ng, kh?ng commit/push/deploy. C?c thay ??i code c? s?n ???c gi? nguy?n.
