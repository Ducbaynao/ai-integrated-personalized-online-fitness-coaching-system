# Báo Cáo Trạng Thái Dừng Fail-Closed `live-aba2c-v2_1-gpt41mini-20261202` (`48/134` Hoàn Tất — Hết Cap `463/463` Do `HTTP 429`)

> **Trạng thái vòng chạy:** **`HALTED_AT_REQUEST_CAP_463_DUE_TO_HTTP_429` (`KHÔNG ĐỦ 134 ẢNH — KHÔNG ĐƯỢC COI LÀ KẾT QUẢ HỒI QUY ĐẦY ĐỦ`)**  
> **Run ID:** `live-aba2c-v2_1-gpt41mini-20261202` · **Model:** `gpt-4.1-mini-2025-04-14` (`detail=high`) · **Config Freeze:** `10d2d21297f442ac45ae14507794d969675e1a9c6d766f0c30f25ab95737c0fc` (`v5` giữ nguyên `64ea291c...080`).

## 1. Tóm tắt Sự Cố `HTTP 429` & Bảo Vệ Trần Ngân Sách

- **Hoàn tất bình thường (`HTTP 200`):** `130` call đầu tiên (`attempt #1..130`, `14:51:04 → 14:56:36 UTC`, `331.9s`, `~23.5 req/min`) xử lý trọn vẹn **`48` ảnh đầu tiên (`c2cand-001` → `c2cand-048`)** với **`0` lỗi**.
- **Bão `HTTP 429` từ `attempt #131` (`14:56:37 UTC`, `c2cand-049:stage1`):** OpenAI bắt đầu trả `HTTP 429` liên tục (`333` lần liên tiếp trong `112.3s`, `~3 req/s`) kéo dài tới `c2cand-049..p3ask-023` vì runner hiện tại:
  1. Không ngủ chờ theo header `Retry-After` / exponential backoff khi gặp `429`.
  2. Không ngắt mạch (*circuit breaker*) khi gặp nhiều `429` liên tiếp và vẫn gọi tiếp `stage2_a2`/`stage2_c` sau khi `stage1` lỗi `429` (`6` request `429` cho mỗi ảnh).
- **Fail-closed đúng cam kết cap:** `PersistentBudgetLedger.check_pre_call()` dừng cứng tại **`463 / 463` request** (`LiveBudgetExhaustedError: Request cap reached (463/463); halting before overspend.`).
  - **Chi phí usage thực đo từ `130` call `200 OK`:** **`$0.131859 USD`** (`stage1 = 48 / $0.045232`, `stage2_a2 = 41 / $0.041818`, `stage2_c = 41 / $0.044809`).
  - **Chi phí conservative trên ledger (tính cả dự phòng cho `333` ca lỗi `429`):** **`$0.660663 / $1.00 USD` cap** (`0` vượt trần USD, `0` vượt trần `463` request).
- **Trạng thái dữ liệu trên đĩa:** `attempts.jsonl` và `budget-state.json` được bảo toàn nguyên vẹn (`48` ca xong, `56` ca lỗi `429`, `30` ca chưa chạm tới); **chưa** ghi `summary.json` hoàn chỉnh vì chưa đủ `134` ảnh.

## 2. Quan Sát Cục Bộ Trên `48` Ảnh Đã Chạy (`c2cand-001..048`, Tuyệt Đối KHÔNG Suy Rộng Cho `134` Ảnh)

> **Cảnh báo:** Số liệu dưới đây chỉ là **phần đã chạy xong trước khi dính `429` (`48/134`)**; vẫn còn **`86/134` ảnh chưa chạy xong** (gồm `6/7` `side_plank` FA, `5/5` OOC FA khác, `9/12` `side_plank` TN, `18/18` `forearm plank`, `p3ask-017`).

| Tập so sánh cục bộ (cùng ID `c2cand-001..048`) | Nhánh `v5` (`A / A2 / C`) | Nhánh `v2.1` (`A / A2 / C`) |
|---|---|---|
| **48 ca có `c2cand-006`** (`Known=33, OOC=14, ASK=1`) | `A`: Known `25/33 (75.76%)`, OOC FA `3/14 (21.43%)`<br>`A2`: `25/33 (75.76%)`, OOC FA `2/14 (14.29%)`<br>`C`: `27/33 (81.82%)`, OOC FA `2/14 (14.29%)` | `A`: `27/33 (81.82%)`, OOC FA `1/14 (7.14%)`<br>`A2`: `28/33 (84.85%)`, OOC FA `0/14 (0.00%)`<br>`C`: `28/33 (84.85%)`, OOC FA `1/14 (7.14%)` |
| **47 ca loại `c2cand-006`** (`Known=33, OOC=13, ASK=1`) | `A`: `25/33`, OOC FA `2/13 (15.38%)`<br>`A2`: `25/33`, OOC FA `1/13 (7.69%)`<br>`C`: `27/33`, OOC FA `1/13 (7.69%)` | `A`: `27/33`, OOC FA **`0/13 (0.00%)`**<br>`A2`: `28/33`, OOC FA **`0/13 (0.00%)`**<br>`C`: `28/33`, OOC FA **`0/13 (0.00%)`** |

- **Khác biệt ghi nhận trên `48` ca (`v2.1 C` vs `v5 C`):**
  - `c2cand-008` (`OUT_OF_SCOPE:side_plank`): `v5 C = SUPPORTED:plank` → `v2.1 A/A2/C = OUT_OF_SCOPE` (đã sửa trong `48` ca).
  - `c2cand-020` (`SUPPORTED:push-up`): `v5 C = SUPPORTED:plank` → `v2.1 C = SUPPORTED:push-up`.
  - `c2cand-023` (`SUPPORTED:push-up`): `v5 C = SUPPORTED:plank` → `v2.1 C = ASK` (`high_plank` vs `push-up`).
  - `c2cand-004, 007, 012` (`side_plank` TN): giữ `3/3` `OUT_OF_SCOPE`; `c2cand-021, 028` (`push-up` C từng sửa): giữ `2/2` `SUPPORTED:push-up`.
  - **`c2cand-006` (báo riêng):** GT giữ `OUT_OF_SCOPE:handstand`; trong `v2.1`: `A = SUPPORTED:plank`, `A2 = OUT_OF_SCOPE`, `C = SUPPORTED:plank`.
  - **Chi phí & độ trễ 130 call `200 OK`:** `stage1` (`48` calls, `$0.045232`, p50 `2384.5 ms` / mean `2519.2 ms`); `stage2_a2` (`41` calls, `$0.041818`, p50 `2422.6 ms` / mean `2574.6 ms`); `stage2_c` (`41` calls, `$0.044809`, p50 `2342.6 ms` / mean `2669.0 ms`).

## 3. Việc Cần Làm Trước Khi Chạy Tiếp (`--resume` Đang Tắt Theo Cap)

1. **Chưa chạy `--resume`** khi chưa kiểm tra lại quota `RPD/TPD` trên OpenAI Platform (trong ngày 02/12/2026 tài khoản đã gọi tổng `199` + `356` + `463` = `1.018` requests nên nhiều khả năng chạm ngưỡng RPM/RPD Tier-1).
2. **Nếu muốn tiếp tục trên một ngân sách/cấu hình sửa lỗi vận hành mới:** cân nhắc bổ sung `Retry-After` / exponential backoff + circuit breaker dừng sớm sau ~`5–10` lần `429` liên tiếp (và không gọi `stage2` khi `stage1` lỗi vận hành), re-freeze hash mới và xin phê duyệt trước khi tiếp tục từ `attempts.jsonl` (tránh mất `48` ca đã trả tiền).
