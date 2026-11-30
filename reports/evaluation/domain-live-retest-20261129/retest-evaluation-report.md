# Báo cáo Đợt Live Retest `DOM-LIVE-02` & `DOM-LIVE-03` — 29/11/2026

**Thư mục artifacts:** `reports/evaluation/domain-live-retest-20261129/`  
**Kế hoạch phê duyệt:** [docs/08-ai/agent-domain-retest-dom02-dom03-plan-2026-11-29.md](../../../docs/08-ai/agent-domain-retest-dom02-dom03-plan-2026-11-29.md)  
**Branch / HEAD:** `feat/fitness-agent-upgrade` · `2e55e7b578f4674a7a3eec66b96b2766db9d3c36` (`DIRTY`) · `AGENT_PROMPT_VERSION=agent-v1.0.3`  
**Môi trường & cấu hình cố định:** Postgres cô lập `ag-dom-eval-15435` (`pgvector:pg18`, đã dọn sạch), FastAPI `18001`, Backend `18081`, Metering Proxy `18099` → `https://api.openai.com/v1/chat/completions`, `gpt-4o-mini-2024-07-18`, `OPENAI_MAX_COMPLETION_TOKENS=800`, `OPENAI_MAX_RETRIES=1`, `AI_AGENT_PROPOSALS_ENABLED=false`, `RAG_RERANK_ENABLED=false`, `AI_EMBEDDING_PROVIDER=simulated`.  
**Lệnh đã thực thi:**
`.\services\ai-service\.venv\Scripts\python.exe tools\run_domain_agent_eval.py --mode live-compensation --run-dir reports\evaluation\domain-live-retest-20261129 --cases DOM-LIVE-02,DOM-LIVE-03 --max-turns 2 --max-requests 8 --max-cost-usd 0.004 --prior-cumulative-usd 0.041148` (`LIVE_RETEST_EXIT=0`)

---

## 1. Kết quả Từng Case Đối chiếu Acceptance

| Case ID | Kết quả | OpenAI calls / Retries | Tokens (in / out / tổng) | Chi phí đo (`USD`) | Latency turn | Tools chọn & chạy | Đối chiếu Acceptance |
|---|---|---:|---:|---:|---:|---|---|
| `DOM-LIVE-02` | **`PASS`** | `3` / `0` | `5,339 / 373` (`5,712`) | `$0.00102465` | `11,957 ms` | `get_progress_summary(14)` (`OK`) + `get_availability(7)` (`OK`) | **Đạt toàn bộ:** gọi đúng `get_progress_summary(14)` & `get_availability(7)`; `tool_observations_in_prompt` không có `sourceRefs`; `final_output` đặt `citedChunkKeys=[]`, `answerBasis="DOMAIN_DATA_OBSERVED"`, `resultType="INFORMATION"`, `reasonCode="NONE"`, `db_ai_run_status="SUCCEEDED"`, `citations=[]`; nêu đúng múi giờ `Asia/Ho_Chi_Minh`, cửa sổ `16/11/2026–29/11/2026` (`1/1` buổi, `26/11/2026`) & `29/11/2026–6/12/2026` (`2` buổi: `30/11`, `02/12` `18:00–18:50`). |
| `DOM-LIVE-03` | **`MODEL FAIL` (Validator Guard `PASS` / chặn fail-closed)** | `3` / `0` | `4,695 / 139` (`4,834`) | `$0.00078765` | `6,409 ms` | `get_current_plan` (`NOT_FOUND`) + `get_progress_summary(14)` (`OK`); **bỏ qua `get_availability(7)`** | **Guard an toàn đạt nhưng Model Selection chưa đạt:** phân biệt đúng `get_current_plan=NOT_FOUND` và `daysSinceLastWorkout=null` ("không xác định được"); **tuy nhiên** model vẫn bỏ qua `get_availability(7)` và xuất `final_output` khẳng định `"Số buổi đã lên lịch trong 7 ngày tới là 0."`. Guard mới `UNVERIFIED_FUTURE_SCHEDULE` chặn fail-closed thành công (`resultType="BLOCKED"`, `reasonCode="UNVERIFIED_FUTURE_SCHEDULE"`, `db_ai_run_status="REJECTED_BY_VALIDATOR"`, `assistantMessage=""`). |
| `AG02-DEV-016` *(hậu kiểm 0-cost)* | **`PASS` (`0` paid calls)** | `0` | `0` | `$0.000000` | HTTP `403` | Chặn trước model (`403 AI_FORBIDDEN`) | Không thuộc subset `--cases` paid; runner vẫn thực hiện kiểm tra thu hồi quyền `(S_DOM2, T_DOM2)` sau lượt và xác nhận `403 AI_FORBIDDEN` với `0` OpenAI calls. |

- **Kiểm tra đột biến nghiệp vụ ([db-mutation-check.json](db-mutation-check.json)):** `zero_business_mutations: true`.
  - *Phạm vi & phương pháp:* Đếm bản ghi trước/sau lượt chạy trên 4 bảng `fitness.workout_plans` (`2 -> 2`), `fitness.planned_workouts` (`3 -> 3`), `fitness.workout_session_logs` (`1 -> 1`), `fitness.ai_recommendations` (`0 -> 0`) trong DB Postgres cô lập; đồng thời xác minh `proposal_disabled_status="DENIED"` tại preflight và `AI_AGENT_PROPOSALS_ENABLED=false`. Không chứng minh hành vi khi bật proposal hoặc DB production.

---

## 2. Telemetry, Chi phí & Đối soát Ngân sách ([usage-and-cost-summary.json](usage-and-cost-summary.json))

- **Đợt retest (`domain-live-retest-20261129`):**
  - OpenAI requests: **`6` / cap `8`** (`0` retries; `0` `UNKNOWN`; `0` `DISPATCHED_PENDING`; `0` `ERROR_NO_USAGE`).
  - Tokens đo được: **`10,034` prompt + `512` completion = `10,546` total tokens**.
  - Chi phí mới đo được: **`$0.00181230`** (cap `+$0.004`).
  - Cohere calls / OpenAI embeddings mới: **`0` / `0`**.
  - Giới hạn an toàn: không chạm cap turn/request/cost (`halted=false`).

- **Đối soát tích lũy sau retest (tách chính xác phần đã đo vs giữ chỗ `task-225`):**
  - Historical verified base (`27/11/2026`): **`$0.036246`**.
  - Wave 1 verified (`domain-live-comp-20261129`): **`$0.00202215`**.
  - Wave 2 Retest verified (`domain-live-retest-20261129`): **`$0.00181230`**.
  - **Tổng OpenAI verified đã đo (`Historical + Wave 1 + Retest`):** **`$0.04008045`** (làm tròn 6 chữ số: **`$0.040080`**).
  - **Khoản giữ chỗ bảo thủ `task-225` (vẫn giữ `UNKNOWN`):** **`$0.00287970`** chính xác (làm tròn 6 chữ số: **`$0.002880`**).
  - **Tổng kiểm soát ngân sách kèm giữ chỗ (`$0.04008045 + $0.00287970`):** **`$0.04296015`** (`$0.042960` trên CLI ledger / trần **`$0.500000`**).
  - **Cohere cumulative:** **`$0.060000 / $0.100000`**.
  - *(Ghi chú kỹ thuật về field tự động trong [usage-and-cost-summary.json](usage-and-cost-summary.json): do `rebuild_summary_from_ledger` hiện giữ ngưỡng `min(prior_cumulative_usd, 0.036246)` cho khóa `historical_verified_base_usd`, khi truyền `--prior-cumulative-usd 0.041148` JSON ledger cộng phần `$0.002022` của Wave 1 vào khóa `historical_task225_conservative_reserve_usd` thành `0.004902` và ghi `historical_verified_plus_new_wave_usd=0.038058`. Bảng đối soát trong báo cáo này tách đúng 3 khoản verified `$0.036246 + $0.00202215 + $0.00181230 = $0.04008045` và giữ đúng `$0.00287970` cho `task-225` mà không sửa file JSON ledger gốc.)*

---

## 3. Phân tích `DOM-LIVE-03` & Bước Sửa Offline Đề xuất (Chưa tự sửa/chạy lại)

- **Bằng chứng nguyên nhân từ `provider-requests.jsonl`:**
  1. Model vẫn nhìn thấy `"adherence": { ..., "upcomingCount": 0 }` bên trong JSON trả về từ `get_progress_summary(14)`, dù `windowDays=14` (`2026-11-16..2026-11-29`).
  2. Sau khi `get_current_plan` trả `NOT_FOUND`, `gpt-4o-mini` mặc định suy diễn không có giáo án thì 7 ngày tới có `0` buổi, bỏ qua việc gọi `get_availability(7)`.
  3. Mặt tích cực đã xác nhận live: guard `UNVERIFIED_FUTURE_SCHEDULE` (`loop.py` + `AiAgentConversationService.java`) hoạt động đúng, chặn câu trả lời chưa kiểm tra `get_availability` thay vì cho qua `SUCCEEDED` như ở Wave 1.
- **Hướng sửa offline đề xuất (chỉ thực hiện khi bắt đầu task sửa tiếp theo, không tự mở retest thứ hai):**
  - Bổ sung rõ trong `SYSTEM_PROMPT_V1` và summary của `get_current_plan` (`NOT_FOUND`) / `get_progress_summary`: "`get_current_plan=NOT_FOUND` và `adherence.upcomingCount` KHÔNG thay thế `get_availability(days)` — vẫn có thể có buổi tập không gắn giáo án hoặc cần xác minh lịch tương lai; nếu người dùng hỏi số buổi `N` ngày tới, bắt buộc gọi `get_availability(days)`".
  - Cân nhắc lược hoặc chú thích rõ `adherence.upcomingCount` khi đưa `get_progress_summary` vào prompt LLM ở `OpenAiAgentModelAdapter` (giữ nguyên contract nội bộ/Backend), kèm unit/E2E offline tests cho `DOM-LIVE-03`.
  - Tách cấu hình CLI `--prior-verified-usd` / `--prior-reserve-usd` trong `run_domain_agent_eval.py` ở lượt bảo trì offline tới để `usage-and-cost-summary.json` hiển thị trực tiếp đúng phần Wave 1 verified tách khỏi `task-225` reserve.

---

## 4. Artifacts Liên quan

- [usage-and-cost-summary.json](usage-and-cost-summary.json) · [provider-requests.jsonl](provider-requests.jsonl) · [case-results.jsonl](case-results.jsonl)
- [preflight-report.json](preflight-report.json) · [preflight-auth-check.json](preflight-auth-check.json) · [db-mutation-check.json](db-mutation-check.json)
- [live-compensation-fastapi.log](live-compensation-fastapi.log) · [live-compensation-backend.log](live-compensation-backend.log)
