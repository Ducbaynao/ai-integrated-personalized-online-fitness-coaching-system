# Báo Cáo Chi Phí Chuẩn Hóa — `live-aba2c-v2_1-gpt41mini-20261202`

> **Nguyên tắc tách 3 cột chi phí:** `(1) Usage đo được` từ token các call `200 OK` · `(2) Dự phòng bảo thủ trên ledger` cho các lần `429`/lỗi · `(3) UNKNOWN` (chưa đối soát OpenAI Billing). File `summary.json` và ledger gốc được giữ nguyên.

## 1. Tổng hợp toàn thí nghiệm `v2.1` vs `v5`

| Chỉ số | `v2.1` (354 OK + 334 lỗi `429` cũ) | `v5` (356 OK + 0 lỗi) | Ghi chú |
|---|---:|---:|---|
| Tổng requests trên ledger | **688 / 760** | `356 / 463` | Tái sử dụng 48 ca + resume 86 ca trong 224 req |
| **(1) Usage đo được (`200 OK`)** | **`$0.358733`** | `$0.325126` | Cộng từ token thực tế của `354` call `200 OK` |
| **(2) Dự phòng bảo thủ (`429`)** | **`$0.530392`** | `$0.000000` | `334` × `$0.001588` trên ledger (không reset) |
| Tổng bảo thủ (`1 + 2`) trên ledger | **`$0.889125 / $1.25`** | `$0.325126` | Giới hạn fail-closed khi chạy live |
| **(3) Số call `UNKNOWN` chưa đối soát** | **`334`** (`HTTP 429`) | `0` | `NOT_RECONCILED_WITH_OPENAI_BILLING` |

## 2. Chi tiết theo Bước & Nhánh (`v2.1`)

| Bước / Nhánh | Call `200 OK` | (1) Usage đo được (`200 OK`) | (2) Dự phòng `429` (`UNKNOWN` count) | Tổng bảo thủ ledger |
|---|---:|---:|---:|---:|
| `Stage 1 / Arm A` | 134 | **$0.126852** | $0.179444 (113) | $0.306296 |
| `Stage 2 — A2` (incremental) | 110 | **$0.111908** | $0.176268 (111) | $0.288176 |
| `Stage 2 — C` (incremental) | 110 | **$0.119973** | $0.174680 (110) | $0.294653 |
| **`Arm A2 v2.1` (End-to-End)** | 244 | **$0.238760** | $0.355712 (224) | $0.594472 |
| **`Arm C v2.1` (End-to-End)** | 244 | **$0.246825** | $0.354124 (223) | $0.600949 |
| `Arm B` (CPU offline replay) | 0 | **$0.000000** | $0.000000 (0) | $0.000000 |
