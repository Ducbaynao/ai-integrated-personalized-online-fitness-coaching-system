# Freeze Config `prompt v2.1` — Hồi Quy Offline `A / B / A2 / C` (`N = 134`, Chưa Chạy Live)

> **Composite Hash (`v2.1`):** `10d2d21297f442ac45ae14507794d969675e1a9c6d766f0c30f25ab95737c0fc` | **`liveExecutionEnabled = false` (`paidApiCalled = false`)**
> **Giữ nguyên hoàn toàn từ `v5`:** schema `exercise_image_3class_pilot_v2_prediction` (`c10c0ae6d4e4...`), system prompt (`fe10c0e2ed5e...`), model `gpt-4.1-mini-2025-04-14` (`detail=high`), routing (`Stage1.SUPPORTED == B.SUPPORTED`), manifest `v5-dev` (`134` ảnh) và CPU `B` (`a5c8f2df...`). Chỉ thay đổi user prompt `v2 -> v2.1` ([prompt-diff-v2-vs-v2_1.md](./prompt-diff-v2-vs-v2_1.md)).
> **Cảnh báo bắt buộc:** Mọi dự đoán tác dụng/rủi ro hồi quy trên tập dev hiện tại chỉ là **dự đoán offline**, **chưa phải kết quả nhận diện đã kiểm chứng**; `askTotal = 1` (chưa đánh giá được `ASK`); `c2cand-006` giữ nguyên GT `OUT_OF_SCOPE:handstand` và báo riêng chờ xác nhận quy ước xoay ảnh.

## 1. Hashes đóng băng `v2.1`

| Thành phần | SHA-256 / Giá trị |
|---|---|
| `runnerScript` | `tools/pilot_3class_v2_1_exp.py` |
| `runnerScriptSha256` | `d414828ddbf1aaae2aafb9f20e6d7ac36511c02723e44d6c49b6ba2688021d4c` |
| `promptVersion` | `IMAGE-001-3class-pilot-v2.1-regression-draft` |
| `manifestFile` | `pilot-3class-manifest-v5-dev.json` |
| `manifestVersion` | `3class-pilot-v5-dev` |
| `manifestSha256` | `100a7d1f7665416d39e03c5fd6dca9d037641c1266c60f97b8930b514a62a06d` |
| `taxonomyVersion` | `IMAGE-001-3class-pilot-v2-owner-reviewed` |
| `sharedRulesSha256` | `41b2f002a1ff5624f9c45d9e60bf447c258b717b64bfb32dad2fc7db2a39d0da` |
| `systemPromptSha256` | `fe10c0e2ed5e9e1ca3958d59a43f51075978b69ac1d058eb73ed2839938f4afb` |
| `stage1PromptSha256` | `d94f48029da89c37809f94d8d724436c85d49980193225f86a79624e5b89df31` |
| `stage2A2TemplateSha256` | `4cf9424e49174eff0b7e90b0537a80d01233f5ae89b526e8cddbab1f8c4b458f` |
| `stage2CTemplateSha256` | `c6a91e5f3132ca8080605a44086c9c838c40b89152fdbb5d2c1af720aeb6244c` |
| `responseSchemaName` | `exercise_image_3class_pilot_v2_prediction` |
| `responseSchemaSha256` | `c10c0ae6d4e49aa347202470b273337bcfa2682a10579619b6041c906571b6ce` |
| `bSummarySha256` | `5561d11c10ff94d2c8ad21dcf377dd17ffd9927712ab5c1c98a0d7126fa050af` |
| `bPredictionsSha256` | `a5c8f2df7107bfc74774361bb82b3d763d03a535f701c459bea2a473871f70c1` |
| `bModelSha256` | `d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507` |
| `v5BaselineFrozenCompositeSha256` | `64ea291c01bae0bdbbd67c921cdc68ce1c973eb9b37ad787d456aff35c2b9080` |
| `runnerConfigCompositeSha256` | `10d2d21297f442ac45ae14507794d969675e1a9c6d766f0c30f25ab95737c0fc` |

## 2. Dự Toán Ngân Sách & Cap Đề Xuất (`gpt-4.1-mini-2025-04-14`, `N = 134`, `detail = high`)

- **Calls danh nghĩa (`Stage 1 + A2 + C`):** `134..402` calls (theo `v5` thực tế `356` calls ~ `$0.4585`; biên danh nghĩa `$0.1726` – `$0.5178`).
- **Worst-case per call (`2771` prompt tok incl `648` img tok + `300` out):** `$0.001588`.
- **Request cap đề xuất (+15% retry headroom):** **`463`** requests (`worstAtCap = $0.7352`, uncapped 100% retry `804` req = `$1.2768`).
- **Hard USD cap đề xuất (standalone):** **`$1.00`**.

## 3. Lệnh Preflight & Mẫu Lệnh Live (Chờ phê duyệt)

```powershell
services\ai-service\.venv\Scripts\python.exe tools\pilot_3class_v2_1_exp.py preflight --frozen-config reports\evaluation\exercise-image\pilot-3class-20261202\frozen-aba2c-v2_1-runner\frozen-runner-config.json
```

```powershell
services\ai-service\.venv\Scripts\python.exe tools\pilot_3class_v2_1_exp.py live --run-id live-aba2c-v2_1-gpt41mini-YYYYMMDD --model gpt-4.1-mini-2025-04-14 --detail high --max-requests 463 --max-budget-usd 1.00 --out-dir reports\evaluation\exercise-image\pilot-3class-20261202\live-aba2c-v2_1-gpt41mini-YYYYMMDD --execute-live --confirm-live-budget-approved
```
