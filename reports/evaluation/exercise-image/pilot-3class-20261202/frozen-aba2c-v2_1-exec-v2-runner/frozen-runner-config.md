# Freeze Riêng Cơ Chế Thực Thi `v2.1 Exec-v2` (Chuẩn Bị Resume `86` Ca Còn Lại — Chưa Gọi API)

> **Composite Hash (`exec-v2`):** `cb5fbe2c7d834643be8fd3cf0ac973ae4214c54fddaae51442ebacc7779dfaec` | **`liveExecutionEnabled = false` (`paidApiCalled = false`)**
> **Giữ nguyên 100% từ vòng `v2.1` đầu:** `manifestSha256`, `stage1PromptSha256`, `stage2A2TemplateSha256`, `stage2CTemplateSha256`, `systemPromptSha256`, `responseSchemaSha256`, `bPredictionsSha256`, model `gpt-4.1-mini-2025-04-14` (`detail=high`), routing `Stage1.SUPPORTED == B.SUPPORTED`.

## 1. Thay đổi cơ chế thực thi (đóng băng riêng)

- Bắt `Retry-After` / `retry-after-ms`, `rate_limit_headers` & `error_type/code/message` khi HTTP != 200.
- Bounded exponential backoff (`1s → 2s → ...`, trần `30s`). Nếu `Retry-After > 30s`, **lưu trạng thái ledger rồi dừng ngay (`RetryAfterExceededError`)**; tuyệt đối không cắt ngắn thời gian chờ để gọi lại sớm.
- Ngắt mạch (`max_consecutive_429 = 8` hoặc ngắt ngay khi `insufficient_quota`).
- Không gọi `A2`/`C` khi `Stage 1` lỗi vận hành (`ERROR`/`TIMEOUT`/`INVALID_OUTPUT`), vẫn giữ nguyên routing cho `ASK` & `OUT_OF_SCOPE` hợp lệ.
- Resume giữ nguyên lịch sử `attempts.jsonl` / `budget-state.json` (`48` ca xong = `130` OK giữ `0` re-call; `56` ca `429` + `30` ca chưa chạy được chạy tiếp).

## 2. Kế hoạch Resume, Dự Toán vs Cap Cứng (`86` ca còn lại, giữ ledger `463` req cũ)

- **Đã hoàn tất & tái sử dụng:** **`48/134`** ca (`130` calls `200 OK`, usage đã đo `$0.131859 USD`, conservative ledger `$0.660663 USD`, `totalRequestsMade = 463`).
- **Còn thiếu:** **`86`** ca (`56` ca kẹt `429` + `30` ca chưa chạm tới).
- **Cap cứng bắt buộc thực thi (`enforcedHardCaps`):** bổ sung tối đa **`+297` requests**, trần tích lũy **`--max-requests 760`**, và trần ngân sách bảo thủ tích lũy trên ledger **`--max-budget-usd 1.25`**.
- **Dự toán chi phí tham khảo (KHÔNG phải khẳng định trần chi tiêu thực tế ở OpenAI):** gọi danh nghĩa `86..258` (`$0.1108–$0.3323` thêm); tại kịch bản `+297` call × `$0.001588`/call (`worstPromptTok = 2771, maxCompletion = 300`), dự toán thêm `~$0.4716` / tổng `~$0.6035` — thực tế phụ thuộc số token API trả về và không được cam kết cứng `<= $0.6035`.

## 3. Lệnh Preflight & Mẫu Lệnh Resume Live (Chưa mở khóa)

```powershell
services\ai-service\.venv\Scripts\python.exe tools\pilot_3class_v2_1_exp.py preflight --frozen-config reports\evaluation\exercise-image\pilot-3class-20261202\frozen-aba2c-v2_1-exec-v2-runner\frozen-runner-config.json
```

```powershell
services\ai-service\.venv\Scripts\python.exe tools\pilot_3class_v2_1_exp.py live --run-id live-aba2c-v2_1-gpt41mini-20261202 --frozen-config reports\evaluation\exercise-image\pilot-3class-20261202\frozen-aba2c-v2_1-exec-v2-runner\frozen-runner-config.json --model gpt-4.1-mini-2025-04-14 --detail high --max-requests 760 --max-budget-usd 1.25 --out-dir reports\evaluation\exercise-image\pilot-3class-20261202\live-aba2c-v2_1-gpt41mini-20261202 --execute-live --confirm-live-budget-approved
```
