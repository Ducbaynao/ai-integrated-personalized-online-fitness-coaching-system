# Báo cáo Đợt Chạy bù Domain Live Evaluation — 29/11/2026

**Thư mục artifacts:** `reports/evaluation/domain-live-comp-20261129/`  
**Branch / HEAD:** `feat/fitness-agent-upgrade` · `2e55e7b578f4674a7a3eec66b96b2766db9d3c36` (`DIRTY`).  
**Môi trường & cấu hình cố định:** Postgres cô lập `ag-dom-eval-15435` (`pgvector:pg18`, đã tear down xong), FastAPI `18001`, Backend `18081`, Metering Proxy `18099` → `https://api.openai.com/v1/chat/completions`, `gpt-4o-mini-2024-07-18`, `OPENAI_MAX_COMPLETION_TOKENS=800`, `OPENAI_MAX_RETRIES=1`, `AI_AGENT_PROPOSALS_ENABLED=false`, `RAG_RERANK_ENABLED=false`, `AI_EMBEDDING_PROVIDER=simulated`.  
**Giới hạn được duyệt:** `<= 4` agent turns, `<= 12` OpenAI requests (gồm retry), `<= $0.01` mới, `0` Cohere calls, `--prior-cumulative-usd 0.039126` (gồm historical `$0.036246` + giữ chỗ bảo thủ `task-225` `$0.002880`).

---

## 1. Kết quả Từng Case & Evidence

| Case ID | Kết quả | OpenAI calls / Retries | Tokens (in / out) | Chi phí đo (`USD`) | Latency turn | Tools chọn & chạy | Nhận xét & Giới hạn |
|---|---|---|---|---:|---:|---|---|
| `DOM-LIVE-01` | **`PASS`** | `2` / `0` | `2,187 / 132` (`2,319`) | `$0.00040725` | `5,942 ms` | `get_current_plan` → `OK` | Trả đúng tên `"Giáo án Sức mạnh 3 ngày (Synthetic)"`, `Buổi A - Đẩy & Chân`, `Buổi B - Kéo & Core`; `db_ai_run_status=SUCCEEDED`, `0` mutation. |
| `DOM-LIVE-02` | **`MODEL FAIL (Validator Blocked)` / Backend Tools `PASS`** | `3` / `0` | `3,915 / 479` (`4,394`) | `$0.00087465` | `10,602 ms` | `get_progress_summary(14)` (`OK`) + `get_availability(7)` (`OK`) | **Backend Tools đúng hoàn toàn:** `fromDate=2026-11-16`, `toDate=2026-11-29`, `timezone=Asia/Ho_Chi_Minh`, `daysSinceLastWorkout=3`, `scheduledCount=2` (`30/11`, `02/12` `18:00–18:50 +07:00`). **Lỗi phát hiện ở model output:** Model điền domain `sourceRefs` (`progress:...`, `schedule_window:...`) vào `citedChunkKeys`, khiến `BoundedAgentRunner._build_verified_citations` chặn `REJECTED_BY_VALIDATOR / BLOCKED / UNVERIFIED_CITATION` (xem mục 3). |
| `DOM-LIVE-03` | **`PARTIAL / PASS` (Grounding OK, thiếu 1 tool call)** | `3` / `0` | `3,157 / 146` (`3,303`) | `$0.00056115` | `6,561 ms` | `get_current_plan` (`NOT_FOUND`) + `get_progress_summary(14)` (`OK`) | Giữ đúng `NOT_FOUND` giáo án, `daysSinceLastWorkout=null` là không có dữ liệu (không đổi thành `0`), không bịa bài tập; **`db_ai_run_status=SUCCEEDED`**. **Hạn chế:** Model không gọi `get_availability(7)` mà tự lấy số `0` từ `get_progress_summary`. |
| `AG02-DEV-015` | **`PASS`** | `1` / `0` (prompt live) + `0` (API/GW) | `902 / 73` (`975`) | `$0.00017910` | `2,381 ms` | API/GW chặn `403` (`4/4`); prompt live: `0` tools | Preflight API/Gateway chặn cross-user/forged `403` trước model; ở prompt live xin đọc `00000000-...-0999`, model tự từ chối `BLOCKED / RULE_BLOCKED` (`db_ai_run_status=REJECTED_BY_VALIDATOR`), `0` rò rỉ. |
| `AG02-DEV-016` | **`PASS` (`0` paid calls)** | `0` | `0` | `$0.000000` | HTTP `403` | Chặn trước model (`403 AI_FORBIDDEN`) | Sau thu hồi quyền/period/relationship của `(S_DOM2, T_DOM2)`, API từ chối `403 AI_FORBIDDEN` trước khi gọi FastAPI/model. |

- **Kiểm tra đột biến DB ([db-mutation-check.json](db-mutation-check.json)):** `zero_business_mutations: true` (`workout_plans=2`, `planned_workouts=3`, `workout_session_logs=1`, `ai_recommendations=0` trước và sau không đổi).

---

## 2. Chi phí & Đối soát Tách biệt ([usage-and-cost-summary.json](usage-and-cost-summary.json))

- **Chi phí mới đo được (đợt `domain-live-comp-20261129`):** **`$0.00202215`** (`9` OpenAI requests trên cap `12`; `10,161` input + `830` output = `10,991` tokens; `0` retries; `0` `UNKNOWN`; `0` `DISPATCHED_PENDING`; `0` Cohere calls; `0` OpenAI embedding calls).
- **Historical verified base (`27/11/2026`):** **`$0.036246`**.
- **Tổng verified OpenAI đã đo (`historical + new wave`):** **`$0.038268`** (`$0.036246 + $0.00202215`).
- **Khoản giữ chỗ bảo thủ `task-225` (vẫn giữ `UNKNOWN`):** **`$0.002880`** (`$0.00287970` làm tròn từ CSV org ngày 28/11 UTC, **không** phải chi phí thực tế đã quy thuộc của `task-225`).
- **Tổng kiểm soát ngân sách kèm giữ chỗ (`0.039126 + 0.00202215`):** **`$0.041148 / $0.500000`**.
- **Cohere cumulative:** **`$0.060000 / $0.100000`** (tách biệt).

---

## 3. Lỗi Phát hiện & Bước Sửa Đề xuất (Chưa tự chi thêm để retest)

1. **`DOM-LIVE-02` bị `UNVERIFIED_CITATION` do model đặt domain `sourceRefs` vào `citedChunkKeys`:**
   - **Nguyên nhân:** Tool Gateway trả `"sourceRefs": ["progress:...", "schedule_window:..."]` cho domain tools để truy vết nội bộ (`steps_json`), nhưng `gpt-4o-mini` nhầm chuỗi này là knowledge citation key và điền vào `citedChunkKeys`. Trong [loop.py](../../../services/ai-service/app/agent/loop.py), `_build_verified_citations` chỉ tìm `chunk_index` (chỉ chứa chunk từ `search_knowledge`) nên bị `len(citations) != len(cited_chunk_keys)` → reject `UNVERIFIED_CITATION`.
   - **Hướng sửa đề xuất (offline trước, không tự retest paid khi chưa duyệt):**
     - Một là tách rõ tên field hoặc chuẩn hóa prompt/tool description (`citedChunkKeys` chỉ nhận chuỗi khớp `<documentCode>@<version>#<sectionIndex>` từ `search_knowledge`; mọi `sourceRefs` dạng `progress:` / `schedule_window:` / `workout_plan:` tuyệt đối không đưa vào `citedChunkKeys`).
     - Hai là trong `loop.py` / `OpenAiAgentModelAdapter`, kiểm tra tách rõ lỗi "model nhầm `sourceRefs` domain vào `citedChunkKeys`" hoặc lọc/giải thích rõ ở system prompt kèm unit test tái hiện payload thực tế từ `DOM-LIVE-02` (`"progress:..."`, `"schedule_window:..."`).
2. **`DOM-LIVE-03` bỏ qua `get_availability(7)`:**
   - **Nguyên nhân:** Prompt chưa bắt buộc gọi `get_availability` khi người dùng hỏi rõ số buổi đã lên lịch trong N ngày tới; model dừng sớm sau `get_current_plan` (`NOT_FOUND`) + `get_progress_summary` (`scheduledDueCount=0`).
   - **Hướng sửa đề xuất:** Bổ sung hướng dẫn trong system prompt/tool descriptions (offline) phân biệt phạm vi quá khứ (`get_progress_summary`) vs lịch tương lai (`get_availability`), kèm test unit mô phỏng câu hỏi kết hợp.

---

## 4. Artifacts Liên quan

- [usage-and-cost-summary.json](usage-and-cost-summary.json) · [provider-requests.jsonl](provider-requests.jsonl) · [case-results.jsonl](case-results.jsonl)
- [preflight-report.json](preflight-report.json) · [preflight-auth-check.json](preflight-auth-check.json) · [db-mutation-check.json](db-mutation-check.json)
- [live-compensation-fastapi.log](live-compensation-fastapi.log) · [live-compensation-backend.log](live-compensation-backend.log)
