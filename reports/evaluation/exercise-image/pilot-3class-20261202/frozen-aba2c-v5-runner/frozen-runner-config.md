# Freeze Config A / B / A2 / C — Pilot 3 Bài `v5-dev` (`134` ảnh, Chưa Chạy Live)

> **Composite Hash:** `64ea291c01bae0bdbbd67c921cdc68ce1c973eb9b37ad787d456aff35c2b9080` | **`liveExecutionEnabled = false` (`paidApiCalled = false`)**
> **ASK Caveat:** `askTotal = 1` (tạm hoãn thu thập thêm ASK; **không đánh giá được khả năng ASK**).

## 1. Hashes đóng băng (Runner / Manifest v5 / Prompt v2 / Schema / B Replay)

| Thành phần | Giá trị / SHA-256 |
|---|---|
| `runnerScript` | `tools/pilot_3class_aba2c_v5.py` |
| `runnerScriptSha256` | `a217648d3192465df1c30a710c8777c2effe9546488ab311a5313e12ac63d558` |
| `manifestFile` | `pilot-3class-manifest-v5-dev.json` |
| `manifestVersion` | `3class-pilot-v5-dev` |
| `manifestSha256` | `100a7d1f7665416d39e03c5fd6dca9d037641c1266c60f97b8930b514a62a06d` |
| `taxonomyVersion` | `IMAGE-001-3class-pilot-v2-owner-reviewed` |
| `sharedRulesSha256` | `79b8728042601c34d196332dc26c0efeea89093481c9c449f9caee78af053f4c` |
| `systemPromptSha256` | `fe10c0e2ed5e9e1ca3958d59a43f51075978b69ac1d058eb73ed2839938f4afb` |
| `stage1PromptSha256` | `a621b327bf76a5815de0ec2ad175b594d886592d190ad7af04420101f5498a27` |
| `stage2A2TemplateSha256` | `3a448ea7092e6995a535d4e077d2cacc448ec03438397fda4ad942c8b5efac83` |
| `stage2CTemplateSha256` | `d7a5cabe8e11ec69795efc7e69f28e34279e34cecea723ad859f768953315e97` |
| `responseSchemaName` | `exercise_image_3class_pilot_v2_prediction` |
| `responseSchemaSha256` | `c10c0ae6d4e49aa347202470b273337bcfa2682a10579619b6041c906571b6ce` |
| `bSummarySha256` | `5561d11c10ff94d2c8ad21dcf377dd17ffd9927712ab5c1c98a0d7126fa050af` |
| `bPredictionsSha256` | `a5c8f2df7107bfc74774361bb82b3d763d03a535f701c459bea2a473871f70c1` |
| `bModelSha256` | `d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507` |
| `runnerConfigCompositeSha256` | `64ea291c01bae0bdbbd67c921cdc68ce1c973eb9b37ad787d456aff35c2b9080` |

## 2. Dự Toán Ngân Sách `gpt-4.1-mini-2025-04-14` (`N = 134`, `640×640`, `detail = high`, `max_completion_tokens = 300`)

- **Đơn giá:** Input `$0.4/1M` · Cached `$0.1/1M` · Output `$1.6/1M`.
- **Image tokens/call (`640×640`):** `648` | **Worst prompt tokens/call:** `2422` (text bound `1774`).
- **Số call danh nghĩa (`A=N` + `A2<=N` + `C<=N`, `B=0`):** min `134` (100% đồng thuận) → max **`402`** (0% đồng thuận).
- **Cap request cứng (+15% retry headroom):** **`463`** requests (cộng 0–1 `GET /v1/models/gpt-4.1-mini-2025-04-14` miễn phí ngoài ledger).
- **Chi phí danh nghĩa kỳ vọng (`134..402` calls):** `$0.1518` – `$0.4555`.
- **Worst-case tại cap `463` req:** **`$0.6709`** (uncapped 100% retry `804` req = `$1.1650`).
- **Hard USD cap đề xuất (standalone):** **`$1.00`**.

## 3. Lệnh Preflight (0-cost) & Mẫu Lệnh Live (Chờ xác nhận riêng)

```powershell
services\ai-service\.venv\Scripts\python.exe tools\pilot_3class_aba2c_v5.py preflight --frozen-config reports\evaluation\exercise-image\pilot-3class-20261202\frozen-aba2c-v5-runner\frozen-runner-config.json
```

```powershell
services\ai-service\.venv\Scripts\python.exe tools\pilot_3class_aba2c_v5.py live --run-id live-aba2c-v5-gpt41mini-YYYYMMDD --model gpt-4.1-mini-2025-04-14 --detail high --max-requests 463 --max-budget-usd 1.00 --out-dir reports\evaluation\exercise-image\pilot-3class-20261202\live-aba2c-gpt41mini-YYYYMMDD --execute-live --confirm-live-budget-approved
```
