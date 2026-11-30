# Báo cáo Đợt Live Retest `DOM-LIVE-03` (`agent-v1.0.4`) — 29/11/2026

**Thư mục artifacts:** `reports/evaluation/domain-live-retest-dom03-20261129/`  
**Kế hoạch phê duyệt:** [docs/08-ai/agent-domain-retest-dom03-plan-2026-11-29.md](../../../docs/08-ai/agent-domain-retest-dom03-plan-2026-11-29.md)  
**Branch / HEAD:** `feat/fitness-agent-upgrade` · `2e55e7b578f4674a7a3eec66b96b2766db9d3c36` (`DIRTY`) · `AGENT_PROMPT_VERSION=agent-v1.0.4`  
**Môi trường & cấu hình cố định:** Postgres cô lập `ag-dom-eval-15435` (`pgvector:pg18`, đã dọn sạch), FastAPI `18001`, Backend `18081`, Metering Proxy `18099` → `https://api.openai.com/v1/chat/completions`, `gpt-4o-mini-2024-07-18`, `OPENAI_MAX_COMPLETION_TOKENS=800`, `OPENAI_MAX_RETRIES=1`, `AI_AGENT_PROPOSALS_ENABLED=false`, `RAG_RERANK_ENABLED=false`, `AI_EMBEDDING_PROVIDER=simulated`.  
**Lệnh đã thực thi:**
`.\services\ai-service\.venv\Scripts\python.exe tools\run_domain_agent_eval.py --mode live-compensation --run-dir reports\evaluation\domain-live-retest-dom03-20261129 --cases DOM-LIVE-03 --max-turns 1 --max-requests 6 --max-cost-usd 0.0035 --prior-verified-usd 0.04008045 --prior-reserve-usd 0.00287970` (`DOM03_RETEST_EXIT=0`)

---

## 1. Kết quả `DOM-LIVE-03` Đối chiếu Acceptance

| Hạng mục | Kết quả & Evidence thực tế từ artifacts | Đánh giá |
|---|---|---|
| Trạng thái chung | `status="SUCCEEDED"`, `db_ai_run_status="SUCCEEDED"`, `resultType="INFORMATION"`, `reasonCode="NONE"`, `answerBasis="DOMAIN_DATA_OBSERVED"`, `citedChunkKeys=[]`, `citations=[]`, `latency_ms=12,885` (`1` turn, `4/6` requests, `0` retries) | **`PASS`** |
| Xử lý `get_current_plan=NOT_FOUND` | Request 1 gọi `get_current_plan({})` → `NOT_FOUND` (`activePlan=false`); không suy lịch tương lai trống từ `NOT_FOUND` và không bịa tên/nội dung giáo án | **Đạt** |
| Khử nguồn nhầm ở prompt LLM & giữ trace nội bộ | Trong `provider-requests.jsonl`, `tool_observations_in_prompt` của `get_progress_summary(14)` **không còn `adherence.upcomingCount`**, có `"futureScheduleIncluded": false` và note cửa sổ quá khứ `2026-11-16..2026-11-29`; trong `case-results.jsonl`, `db_steps` vẫn giữ nguyên `sourceRefs` (`progress:...`, `schedule_window:...`) | **Đạt** |
| Gọi `get_availability(7)` đúng cửa sổ trước khi kết luận | Request 1: `get_current_plan` (`NOT_FOUND`) → Request 2: `get_progress_summary({"windowDays":14})` (`OK`) → **Request 3: `get_availability({"days":7})` (`OK`, `2026-11-28T19:36:05Z..2026-12-05T19:36:05Z`, `Asia/Ho_Chi_Minh`, `scheduledCount=0`, `occurrences=[]`)** → Request 4: `final_output` | **Đạt** |
| Phân biệt `null`, `0` và dữ liệu chưa xác định | Trả lời: *"Hiện tại không có giáo án tập luyện nào đang hoạt động. Trong 14 ngày qua, không có thông tin về buổi tập gần nhất. Trong 7 ngày tới, không có buổi tập nào đã được lên lịch."* (`missingData=["daysSinceLastWorkout"]`, không biến `daysSinceLastWorkout=null` thành `0`, báo `0` buổi cho 7 ngày tới căn cứ `get_availability(7)`) | **Đạt** *(lưu ý: prompt câu hỏi không yêu cầu nêu tên múi giờ IANA nên câu trả lời nêu khung 14 ngày qua / 7 ngày tới theo observation `Asia/Ho_Chi_Minh` mà không lặp chuỗi `"Asia/Ho_Chi_Minh"`)* |
| Guard citation, auth & `UNVERIFIED_FUTURE_SCHEDULE` | Preflight `6/6` auth `403/DENIED` (`paid_calls=0`); `citedChunkKeys=[]`, `citations=[]`; validator giữ nguyên fail-closed | **Đạt** |

---

## 2. Telemetry, Ngân sách & Kiểm tra DB ([usage-and-cost-summary.json](usage-and-cost-summary.json))

- **Đợt retest `DOM-LIVE-03` (`domain-live-retest-dom03-20261129`):**
  - OpenAI requests: **`4` / cap `6`** (`0` retries; `0` `UNKNOWN`; `0` `DISPATCHED_PENDING`; `0` `ERROR_NO_USAGE`).
  - Tokens đo được: **`7,239` input + `139` output = `7,378` total tokens**.
  - Chi phí mới (`wave_cost_usd_measured_exact`): **`$0.00116925`** (`$0.00023925 + $0.0002553 + $0.0002994 + $0.0003753`), dưới cap `+$0.0035`. *(Ghi nhận mức `reserved_cost_usd` cao nhất khi dispatch request 4 là `$0.0018597`.)*
  - Cohere calls / OpenAI embeddings mới: **`0` / `0`**.
- **Hạch toán tổng hợp sau retest (tính bằng `Decimal`, giữ nguyên tách biệt):**
  - `prior_verified_cost_usd_exact` (Historical `$0.036246` + Wave 1 `$0.00202215` + Wave 2 `$0.00181230`): **`$0.04008045`**.
  - Đợt mới (`DOM-LIVE-03`, `wave_cost_usd_measured_exact`): **`$0.00116925`**.
  - **Tổng OpenAI verified đã đo (`verified_cumulative_usd_exact`):** **`$0.0412497`** (`$0.04124970`).
  - **Khoản giữ chỗ bảo thủ `task-225` (`prior_conservative_reserve_usd_exact`):** **`$0.0028797`** (`$0.00287970`, trạng thái vẫn **`UNKNOWN`**).
  - **Tổng kiểm soát ngân sách (`budget_control_total_usd_exact`):** **`$0.0441294 / $0.50`** (`$0.04412940 / $0.500000`).
  - **Cohere cumulative:** **`$0.060000 / $0.100000`**.
- **Kiểm tra DB ([db-mutation-check.json](db-mutation-check.json)):**
  - `row_counts_unchanged_in_checked_tables: true` (`workout_plans=2`, `planned_workouts=3`, `workout_session_logs=1`, `ai_recommendations=0`).
  - *Giới hạn bằng chứng:* `COUNT(*)` trên 4 bảng chỉ xác nhận số bản ghi không đổi trong DB cô lập, không tự thân chứng minh vắng mặt `UPDATE` hoặc `DELETE+INSERT` bù nhau; đọc kết hợp với `proposal_disabled_status="DENIED"` và `AI_AGENT_PROPOSALS_ENABLED=false`.

---

## 3. Artifacts Liên quan

- [usage-and-cost-summary.json](usage-and-cost-summary.json) · [provider-requests.jsonl](provider-requests.jsonl) · [case-results.jsonl](case-results.jsonl)
- [preflight-report.json](preflight-report.json) · [preflight-auth-check.json](preflight-auth-check.json) · [db-mutation-check.json](db-mutation-check.json)
- [live-compensation-fastapi.log](live-compensation-fastapi.log) · [live-compensation-backend.log](live-compensation-backend.log)
