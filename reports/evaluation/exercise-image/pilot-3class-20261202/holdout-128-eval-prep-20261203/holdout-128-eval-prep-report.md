# Chuẩn Bị Đánh Giá Holdout Đợt Đầu — `128` Ảnh R1 (`Wave 1 + Wave 2`, Offline)

> **Trạng thái:** **`HOLDOUT_128_PREP_FROZEN_OFFLINE_READY`** (`paidApiCalled = false`, `liveExecutionEnabled = false`).  
> **Bất biến đã giữ:** Prompt/schema/model/routing của `A2 v2.1` & `C v2.1` và policy thực thi `exec-v2` giữ nguyên byte-for-byte; bản review gốc Wave 1 & Wave 2 giữ nguyên; `0` truy cập `valid/`/`test/`, `0` tải ảnh ngoài, `0` sửa policy sản phẩm.

---

## 1. Xác minh dữ liệu R1 (`128` ảnh) & Manifest đóng băng

- **Nguồn gộp giữ nguyên bản gốc:**
  - Wave 1 (`116` ca): [holdout-wave1-r1-reviewed-draft.json](../holdout-r1-owner-confirmed-20261203/holdout-wave1-r1-reviewed-draft.json) (`auditSha256 = 80cdf7cc2aa0ffdc5fbd508e77c651c6f32670fd9c684f68ce4556f4471fb6a7`).
  - Wave 2 (`12` ca): bản nộp gốc `holdout-reviewed-r1 (2).csv` (`auditSha256 = 24a8e2dafc3403838196319768064644fd05dd7829640fb8f60206e32396154f`), lưu bản sao nguyên trạng tại [holdout-wave2-submitted-r1-original.csv](./holdout-wave2-submitted-r1-original.csv).
- **Manifest gộp đã xác minh (`128/128` SHA-256 trên đĩa, `128` ID/source_group duy nhất, toàn bộ `640x640`):** [pilot-3class-manifest-holdout-r1-128.json](../pilot-3class-manifest-holdout-r1-128.json) (`SHA-256 = e9ddb3bd48951ec0d0308ec812a288d996904cd05809084f1449f4f1302fcf81`):
  - **`SUPPORTED` (`72`):** **`31` `plank`** (`26` W1 + `5` W2), **`11` `push-up`**, **`30` `squat`**
  - **`OUT_OF_SCOPE` (`56`):** `15` `side_plank`, `12` `lunge`, `7` `wave2_r1`, `6` `crunches`, `6` `jumping_jacks`, `4` `reverse_plank`, `6` gym khác
  - **`ASK`:** **`0`** (`DEFERRED_NOT_REQUESTED`)
- **Cấu hình đóng băng holdout:** [frozen-runner-config.json](../frozen-aba2c-v2_1-holdout-128/frozen-runner-config.json) (`runnerConfigCompositeSha256 = 01ac849756db7765ce1783dcac39334517d9d6eadc1c9a3ce3a1e7ced2f7b298`), đối chiếu khớp byte-for-byte `systemPromptSha256`, `sharedRulesSha256`, `stage1PromptSha256`, `stage2A2TemplateSha256`, `responseSchemaSha256`, `runnerScriptSha256` và `executionPolicySha256` với `exec-v2` (`cb5fbe2c...`).

---

## 2. Quy ước hướng ảnh & Tiêu chí đạt quy đổi theo số ca (`N = 128`) — Chờ chốt trước khi gọi model

### A. Quy ước hướng ảnh
- Toàn bộ `128/128` ảnh Wave 1 + Wave 2 có `orientation_flag = NORMAL` (không có ảnh gắn cờ xoay ngang/ngược khung trong đợt này).
- **Quy ước áp dụng:** đánh giá **nguyên trạng hiển thị sau chuẩn hóa EXIF** (đồng nhất luồng Mobile thực tế). Nếu về sau phát sinh ca xoay bất thường làm mất ngữ cảnh trọng lực, phải gắn cờ riêng và báo song song 2 bảng (toàn tập và loại ca tranh chấp hướng).

### B. Tiêu chí đạt quy đổi thành số ca cụ thể trên mẫu số `128`

| Chỉ tiêu | Ngưỡng gốc | Mẫu số thực | Số ca đạt yêu cầu | Ghi chú áp dụng |
|---|---:|---:|---:|---|
| **Known Top-1 Accuracy** | `>= 85.0%` | `72` | **`>= 62 / 72`** *(`86.11%`)* | `61/72` = `84.72%` (chưa đạt) |
| **Macro F1 (tính cả OOC FP)** | `>= 0.880` | `3` lớp + OOC FP | **`>= 0.880`** | Tính kèm 95% bootstrap CI theo `source_group` |
| **Recall `plank`** | `>= 82.0%` | `31` | **`>= 26 / 31`** *(`83.87%`)* | Tối đa `5` ca sai |
| **Recall `push-up`** | `>= 82.0%` | `11` | **`>= 10 / 11`** *(`90.91%`)* | `9/11` = `81.82%` (chưa đạt); mẫu số nhỏ |
| **Recall `squat`** | `>= 82.0%` | `30` | **`>= 25 / 30`** *(`83.33%`)* | Tối đa `5` ca sai |
| **F1 từng lớp (incl. OOC FP)** | `>= 0.850` | `plank / push-up / squat` | **`>= 0.850`** mỗi lớp | Kèm phân tích nếu OOC đổ FP vào lớp nhỏ |
| **OOC False Acceptance Rate** | `<= 5.0%` | `56` | **`<= 2 / 56`** ca nhầm | Tương ứng chặn đúng **`>= 54 / 56`** (`96.43%`) |
| **`side_plank` False Acceptance** | `0` ca | `15` | **`0 / 15`** | Khớp quy tắc loại `side_plank` khỏi `plank` |
| **`lunge` OOC Watch** | `<= 2` ca | `12` | **`<= 2 / 12`** *(`<= 16.67%`)* | Báo riêng nhóm `lunge` |
| **Quy tắc chọn `C v2.1` vs `A2 v2.1`** | — | `128` | Chọn `C` chỉ khi vượt `A2` rõ rệt và không làm xấu OOC FA | Ngược lại ưu tiên `A2 v2.1` |

---

## 3. Baseline B CPU & Kiểm tra Runner Offline (`0` API calls)

- **Baseline B (`IMAGE-001` CPU, `0` LLM call):** [summary.json](../offline-baseline-image001-holdout-128/summary.json) (`bSummarySha256 = 2f8b9248a5ae04ce14269f98ce3495ab21555adf2ba4bf06777a0f5730200dc3`, `bPredictionsSha256 = 848d0eaf703e3f70c46a67bdf904c1e605e2b056b1aa1350063fb80b149f0c48`):
  - Vận hành: **`128 / 128` OK** (`0` lỗi/timeout), `p50 = 19.064 ms`, `p95 = 27.172 ms`.
  - Chất lượng thô: Known Top-1 = **`22.22%` (`16 / 72`)** (`plank = 7/31`, `push-up = 9/11`, `squat = 0/30`), OOC FA = **`50.00%` (`28 / 56`)** (`side_plank FA = 14/15`, `lunge FA = 4/12`, `reverse_plank FA = 4/4`, `wave2_r1 FA = 4/7`).
- **Preflight (`pilot_3class_v2_1_exp.py preflight`):** `preflightPassed = true`, `verifiedCases = 128`, `paidApiCalled = false`.
- **Mock Eval offline (`MockTransport`, [mock-aba2c-v2_1-holdout-128](../mock-aba2c-v2_1-holdout-128/)):**
  - `Stage 1` dùng chung (`Arm A`): **`128`** calls (`0` gọi lại `Stage 1` cho `A2`/`C`).
  - `Arm B` LLM calls: **`0`**.
  - `A2` **không thấy `B`** (`_assert_v5_prompt_security`); `A2` và `C` dùng chung routing `Stage1.SUPPORTED == B.SUPPORTED` (`14` ca đồng thuận bỏ qua Stage 2, **`114`** ca định tuyến vào `A2 = 114` và `C = 114`, tổng `356` bước duy nhất).
  - Giữ nguyên cơ chế retry (`maxRetriesPerStep = 2`), bounded backoff (`1.0s → 30.0s`, dừng không cắt ngắn nếu `Retry-After > 30s`), ngắt mạch (`maxConsecutive429CircuitBreaker = 8`), và cap ngân sách.

---

## 4. Dự toán Request/Chi phí & Lệnh chờ duyệt chạy Live (`gpt-4.1-mini-2025-04-14`, `detail = high`)

- **Token ảnh (`640x640`, `detail = high`):** `648` tokens/call (`worstPromptTokensPerCall = 2.771`, `maxCompletionTokens = 300`).
- **Số calls danh nghĩa:** **`128 .. 384`** calls (`128` nếu đồng thuận 100%, `384` nếu bất đồng 100%).
- **Chi phí danh nghĩa ước tính:** **`$0.1649 – $0.4946 USD`** (`$0.001288`/call danh nghĩa; kịch bản tham chiếu `356` calls như Mock = **`~$0.4585 USD`**).
- **Cap cứng đề xuất:** `--max-requests 442` (`384 × 1.15`, worst-case tại cap = `$0.7019 USD`), **`--max-budget-usd 1.00`** (`paidApiCalled = false` cho tới khi chủ dự án duyệt).
- **Lệnh chạy live (chưa mở khóa):**
  ```powershell
  services\ai-service\.venv\Scripts\python.exe tools\pilot_3class_v2_1_exp.py live --run-id live-aba2c-v2_1-holdout128-gpt41mini-20261203 --frozen-config reports\evaluation\exercise-image\pilot-3class-20261202\frozen-aba2c-v2_1-holdout-128\frozen-runner-config.json --manifest reports\evaluation\exercise-image\pilot-3class-20261202\pilot-3class-manifest-holdout-r1-128.json --b-summary reports\evaluation\exercise-image\pilot-3class-20261202\offline-baseline-image001-holdout-128\summary.json --b-predictions reports\evaluation\exercise-image\pilot-3class-20261202\offline-baseline-image001-holdout-128\predictions.jsonl --v5-live-dir reports\evaluation\exercise-image\pilot-3class-20261202\frozen-aba2c-v2_1-holdout-128\none --model gpt-4.1-mini-2025-04-14 --detail high --max-requests 442 --max-budget-usd 1.00 --out-dir reports\evaluation\exercise-image\pilot-3class-20261202\live-aba2c-v2_1-holdout128-gpt41mini-20261203 --execute-live --confirm-live-budget-approved
  ```

---

## 5. Giới hạn bắt buộc của đợt đánh giá `128` ảnh

1. **Cơ cấu lớp lệch (`31 plank`, `11 push-up`, `30 squat`, `56 OOC`):** nhóm `push-up` chỉ có `11` mẫu (mỗi ca sai làm thay đổi ~`9.1%` recall).
2. **Chỉ một reviewer (`R1`):** chưa có `R2` độc lập và `ADJUDICATOR` xác nhận chéo (`reviewerCount = 1`, `independentDualSpecialistReviewCompleted = false`).
3. **Chưa kiểm chứng `ASK`:** `askTotal = 0` (`DEFERRED_NOT_REQUESTED`).
4. **Chưa kiểm chứng độc lập người/nguồn:** `sourceAndPersonIndependenceVerified = false`.
5. **Chưa kiểm chứng không trùng dữ liệu train gốc của `IMAGE-001`:** `trainProvenanceStatus = UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`.
