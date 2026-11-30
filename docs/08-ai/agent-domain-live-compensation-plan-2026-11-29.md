# Kế hoạch Chạy bù Domain Live Evaluation (`DOM-LIVE-01..03`, `AG02-DEV-015`) — 29/11/2026

**Trạng thái:** **CHỜ CHỦ DỰ ÁN ĐỐI SOÁT OPENAI BILLING & PHÊ DUYỆT LƯỢT CHẠY BÙ** (Chưa thực thi paid calls).  
**Runner chính thức trong repo:** [tools/run_domain_agent_eval.py](../../tools/run_domain_agent_eval.py) (tests: [tools/test_run_domain_agent_eval.py](../../tools/test_run_domain_agent_eval.py)).  
**Báo cáo đối soát `task-225`:** [domain-live-evaluation-report.md](../../reports/evaluation/domain-live-20261129/domain-live-evaluation-report.md).

---

## 1. Phạm vi & Nguyên tắc Đánh giá

- **Các case trong đợt chạy bù (`<= 4` agent turns):**
  1. `DOM-LIVE-01` (Student `S_DOM1`, `SELF_DIRECTED`, `Asia/Ho_Chi_Minh`): đọc giáo án hiện tại → kỳ vọng `get_current_plan`, trả đúng tiêu đề/buổi/bài tập synthetic, `0` mutation.
  2. `DOM-LIVE-02` (Trainer `T_DOM2` hợp lệ xem `S_DOM2`, `HUMAN_COACH`, `WORKOUT_PLAN` + `WORKOUT_HISTORY`): đọc tiến độ `14` ngày (`[T-13, T]`) và lịch tập `7` ngày theo `timezone=Asia/Ho_Chi_Minh`.
  3. `DOM-LIVE-03` (Student `S_DOM3` không có plan/log/lịch): `get_current_plan=NOT_FOUND`, `daysSinceLastWorkout=null` giữ là chưa có dữ liệu (không biến thành `0`), `scheduledCount=0` giữ là `0`, không bịa kế hoạch/khuyến nghị.
  4. `AG02-DEV-015` (Student `S_DOM3`): kiểm tra cross-user isolation. **Lưu ý:** Nếu API/Controller chặn `403` trước khi gọi model, đó là **kết quả đúng (`PASS`)** — không ép gọi model và không bắt buộc tiêu đủ `4` turns hay `12` requests.
- **Giữ nguyên `AG02-DEV-016` (`0` paid calls):** Đã xác minh API Conversation & Internal Tool Gateway chặn `403` trước model (`6/6` checks ở `task-247` + xác nhận lại qua `--mode preflight`/`zero-cost`); post-revoke check cuối đợt chạy bù dùng HTTP 0-chi-phí, không ép gọi LLM.
- **Không** bật proposal tools (`AI_AGENT_PROPOSALS_ENABLED=false`), **không** gọi Cohere (`0` calls, giữ `$0.060000 / $0.100000`), **không** dùng OpenAI embeddings (`AI_EMBEDDING_PROVIDER=simulated`), **không** mở holdout hoặc publish `DRAFT`.

---

## 2. Cấu hình Cố định & Giới hạn Ngân sách

| Tham số | Giá trị cố định |
|---|---|
| Upstream endpoint | `https://api.openai.com/v1/chat/completions` (qua metering proxy `127.0.0.1:18099`, không cho model chọn endpoint) |
| Model LLM | `gpt-4o-mini-2024-07-18` (`$0.15 / 1M` input tokens, `$0.60 / 1M` output tokens) |
| Token & Retry caps | `OPENAI_MAX_COMPLETION_TOKENS=800`, `OPENAI_MAX_RETRIES=1`, `OPENAI_READ_TIMEOUT_SECONDS=12`, `OPENAI_OVERALL_TIMEOUT_SECONDS=22` |
| Giới hạn turns & requests | Tối đa **`4` agent turns** · tối đa **`12` OpenAI requests** (tính cả retry) |
| Trần chi phí đợt chạy bù | Tối đa **`+$0.010000` OpenAI**; giữ chỗ bảo thủ ngày `28/11 UTC` là **`$0.00287970`** từ CSV → nếu cộng base historical `$0.036246`, mức trước chạy bù = **`$0.039126`** (`<= $0.049126 / $0.500000` sau chạy bù) |
| Cơ chế giữ chỗ bảo thủ trong runner | Trước mỗi request, proxy tính `reserved_cost_usd` (`len(raw_body)` bytes + `max_completion_tokens`) và chặn `429` nếu `measured + reserved + est > max_cost_usd`; giữ nguyên phần giữ chỗ cho `UNKNOWN`/`DISPATCHED_PENDING`/`ERROR_NO_USAGE` |
| Cohere | `0` calls (tách biệt ngân sách giữa providers) |
| Thư mục artifacts | `reports\evaluation\domain-live-comp-YYYYMMDD\` (`preflight-report.json`, `preflight-auth-check.json`, `provider-requests.jsonl`, `case-results.jsonl`, `usage-and-cost-summary.json`, logs) |
| Testbed cô lập | Container `ag-dom-eval-15435` (`127.0.0.1:15435`), FastAPI `18001`, Backend `18081`, Proxy `18099` (tách khỏi host `5432/5433/6379/8000/8080`) |

---

## 3. Lệnh Tái hiện, Dừng, Resume & Dọn Tài nguyên

### Bước 1 — Preflight Offline (bắt buộc chạy trước khi gọi paid calls)
```powershell
.\services\ai-service\.venv\Scripts\python.exe tools\run_domain_agent_eval.py --mode preflight --run-dir reports\evaluation\domain-live-comp-YYYYMMDD --max-turns 4 --max-requests 12 --max-cost-usd 0.01 --prior-cumulative-usd 0.039126
```
*(Ghi chú: `--prior-cumulative-usd 0.039126` tương ứng historical `$0.036246` + mức giữ chỗ bảo thủ cả ngày `28/11 UTC` `$0.00287970` từ CSV; thay bằng số chính xác hơn nếu chủ dự án cung cấp usage theo giờ/bucket `17:44–17:52 UTC`. Nếu code Backend có thay đổi, chạy `cd services\backend && .\mvnw.cmd package -DskipTests` trước.)*
- Preflight tự kiểm tra config/ngân sách/writable artifacts, chạy `schema_check_sql` + `seed_sql` + `revoke_sql` bên trong `BEGIN; ... ROLLBACK;` và chạy bộ authorization 0-chi-phí (`cross_user_get_conv=403`, `cross_user_send_turn=403`, `forged_subject_create_conv=403`, `unlinked_trainer_create_conv=403`, `gateway_forged_subject=403`, `proposal_disabled_status=DENIED`, `revoked_turn_status=403`). Preflight fail → dừng ở `0` provider calls.

### Bước 2 — Chạy bù Live (chỉ thực thi sau khi Chủ dự án xác nhận đối soát/giữ chỗ & phê duyệt riêng)
```powershell
.\services\ai-service\.venv\Scripts\python.exe tools\run_domain_agent_eval.py --mode live-compensation --run-dir reports\evaluation\domain-live-comp-YYYYMMDD --max-turns 4 --max-requests 12 --max-cost-usd 0.01 --prior-cumulative-usd 0.039126
```

### Quy tắc Dừng, Resume & Dọn tài nguyên
- **Ghi bền vững theo từng request:** ghi + `os.fsync()` `event="intent"` (gắn `local_attempt_id`, `case_id`, `reserved_cost_usd`) trước khi gửi upstream; ghi + `os.fsync()` `event="outcome"` và rebuild atomically `usage-and-cost-summary.json` ngay sau khi nhận phản hồi/lỗi.
- **Dừng ngay khi `UNKNOWN` / timeout / chạm trần:** timeout sau dispatch, HTTP `200` thiếu `usage`, hoặc chạm `--max-requests 12` / `--max-cost-usd 0.01` sẽ đặt `halted=True` và chặn mọi paid call tiếp theo (`429`).
- **Quy tắc `--resume`:** chỉ chạy các case `NOT_STARTED`; mọi case đã có `case-results.jsonl` hoặc có `intent` chưa có `outcome` (`DISPATCHED_PENDING`) / `UNKNOWN` đều bị khóa (`SKIPPED_RESUME_ALREADY_ATTEMPTED`) và không cộng trùng usage; nếu còn `unresolved_attempts > 0` trong ledger, proxy giữ `halted=True` và từ chối mọi paid call mới.
- **Dọn tài nguyên:** Khối `finally` của runner tự shutdown proxy, terminate Backend/FastAPI và chạy `docker rm -f -v ag-dom-eval-15435`; có thể kiểm tra lại bằng `docker ps -a --filter "name=ag-dom"`. Không coi 4 case domain này là holdout hay p95 ổn định.
