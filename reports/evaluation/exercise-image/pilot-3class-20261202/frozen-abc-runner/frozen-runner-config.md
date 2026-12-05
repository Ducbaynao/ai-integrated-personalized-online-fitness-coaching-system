# Freeze Hash Runner & Dự Toán Worst-Case A / B / C — Pilot 3 Bài (`Chưa Chạy Live`)

> **Composite Config Hash:** `8e163f831c95ead32ef2189aa0e6a73478597433c8c491e6b20e07f727b18bef` | **`liveExecutionEnabled = false` (`paidApiCalled = false`)**

## 1. Hashes đóng băng (Runner / Config / Prompt / Schema / B Replay)

| Thành phần | Giá trị / SHA-256 |
|---|---|
| `runnerScriptFile` | `tools/pilot_3class.py` |
| `runnerScriptSha256` | `f0d5cab5364fdfa5860df3cbb0afdc6c64f951ae301c4ff9b27917dc7f812fc6` |
| `manifestFile` | `pilot-3class-manifest-v3-dev.json` |
| `manifestSha256` | `78f5e36b5c764603faf3d165797a74ec9e3a976147c3889db2b15133a4e7ba53` |
| `taxonomyVersion` | `IMAGE-001-3class-pilot-v1` |
| `systemPromptSha256` | `ba80bcfaaff3eb1c08e6dfb73a603b9dd8d986be710e196b9fb5ce5e519e36cf` |
| `responseSchemaName` | `exercise_image_3class_pilot_v1_prediction` |
| `responseSchemaSha256` | `1d96584fff821452d14eab096794a793cea1d9ea190c7b08d330c3b5142eec84` |
| `armAPromptVersion` | `arm-a-3class-v1` |
| `armAPromptSha256` | `60f4e1419ec3853de609af535c8ae854ec7b6eb9d9705eb4273ff5b7b332d82c` |
| `armCPromptTemplateVersion` | `arm-c-3class-vision-reconcile-v1` |
| `armCPromptTemplateSha256` | `24fdd763e8ff95029fb74ede335cd06be1633232228213a64120c6bddfa3f109` |
| `reusedArmBSummarySha256` | `0109bec8081d29602661e9a538c6b535bb0e72755f0e99b9e59d8aa207044eef` |
| `reusedArmBPredictionsSha256` | `2143ac05cee57e8d1687530192538fdfb6d3db3c4b5e295ea60fd42fd5b40e3d` |
| `bundleModelSha256` | `d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507` |
| `runnerConfigCompositeSha256` | `8e163f831c95ead32ef2189aa0e6a73478597433c8c491e6b20e07f727b18bef` |

## 2. Giá hiện hành & Tính lại Worst-Case Cost (`N = 105`, `640×640`, `max_completion_tokens = 250`)

| Model Snapshot | Đơn giá (Input / Cached / Output `/1M`) | Img tok (`640×640`) | Worst/call (`250` out) | Kỳ vọng `2N=210` | Worst-case tại cap `242` req | Worst-case `100%` retry (`420` req) | Cap đề xuất | Ghi chú vòng đời |
|---|---|---:|---:|---:|---:|---:|---:|---|
| `gpt-4.1-mini_high` | `$0.4 / $0.1 / $1.6` | 648 | `$0.000939` | `$0.1325` | **`$0.2272`** | `$0.3944` | **`$0.50`** | Active long-lived mini generation (recommended replacement for deprecated gpt-4o-mini-2024-07-18; pin exact dated snapshot at preflight GET /v1/models). |
| `gpt-4o-mini-2024-07-18_high` | `$0.15 / $0.075 / $0.6` | 25501 | `$0.004080` | `$0.8327` | **`$0.9874`** | `$1.7136` | **`$1.25`** | Repo-pinned F01 snapshot (deprecated 2026-10-14; shutdown 2027-01-14; short dev comparison ONLY). |
| `gpt-4o-mini-2024-07-18_low` | `$0.15 / $0.075 / $0.6` | 2833 | `$0.000680` | `$0.1184` | **`$0.1646`** | `$0.2856` | **`$0.50`** | Repo-pinned F01 snapshot (deprecated 2026-10-14; shutdown 2027-01-14; short dev comparison ONLY). |
| `gpt-4o-2024-11-20_high` | `$2.5 / $1.25 / $10.0` | 765 | `$0.006162` | `$0.8898` | **`$1.4912`** | `$2.5880` | **`$1.75`** | High-capacity reference snapshot. |

> **Lưu ý `gpt-4o-mini-2024-07-18` vs `gpt-4.1-mini`:** với ảnh `640×640` ở `detail=high`, `gpt-4o-mini` bị nhân hệ số tile lên `25.501` image token (`$0.004080`/call max), đắt gấp `~4.3×` **`gpt-4.1-mini`** (tính `20×20×1.62 = 648` image token tại `$0.40/1M` → `$0.000939`/call max, đồng thời chưa bị deprecated). **Kiểm tra lại `GET /v1/models/<snapshot>` và OpenAI Billing trước khi mở live.**

## 3. Lệnh Preflight (0-cost) & Mẫu lệnh Live (Chưa mở khóa)

### Lệnh Preflight
```powershell
$env:PYTHONPATH="D:\Projects\image-001-inference-env\Lib\site-packages"; services\ai-service\.venv\Scripts\python.exe tools\pilot_3class.py abc-preflight
```

### Mẫu lệnh Live (chỉ chạy sau khi chốt snapshot, duyệt cap và bật `--execute-live --confirm-live-budget-approved`)
```powershell
# REQUIRES EXPLICIT BUDGET APPROVAL + EXACT DATED SNAPSHOT + $env:OPENAI_API_KEY
$env:PYTHONPATH="D:\Projects\image-001-inference-env\Lib\site-packages"
services\ai-service\.venv\Scripts\python.exe tools\pilot_3class.py abc-live `
  --model gpt-4.1-mini-2025-04-14 --detail high --max-requests 242 --max-budget-usd 0.50 `
  --run-id pilot-3class-abc-live-v3-20261202 --execute-live --confirm-live-budget-approved
```
