# Báo cáo Đánh giá Domain Agent & Đối soát Sự cố 29/11/2026

**Phạm vi:** [reports/evaluation/domain-live-20261129/](.)  
**Branch / HEAD:** `feat/fitness-agent-upgrade` · `2e55e7b578f4674a7a3eec66b96b2766db9d3c36` (`DIRTY`).  
**Trạng thái đợt:** Đã hoàn tất điều tra nguyên nhân `task-225`, chuẩn hóa runner trong repo ([tools/run_domain_agent_eval.py](../../../tools/run_domain_agent_eval.py)), đối soát tách bạch verified vs `UNKNOWN` và lập [kế hoạch chạy bù 29/11](../../../docs/08-ai/agent-domain-live-compensation-plan-2026-11-29.md). **Chưa chạy bù paid calls trong phiên này.**

---

## 1. Phân tích Sự cố Evaluation Runner (`task-225`)

1. **Nguyên nhân gốc SQL (`coaching_periods.end_reason`):**
   - Trong script tạm ban đầu (`scratch/run_domain_live_eval.py`, dòng 742 cho case `AG02-DEV-016`), câu SQL cập nhật dùng cột `end_reason` trên `fitness.coaching_periods`. Thực tế theo [V4__coaching_and_goals.sql](../../../services/backend/src/main/resources/db/migration/V4__coaching_and_goals.sql#L43), cột là `reason`, đồng thời trigger `protect_coaching_period_identity()` chỉ cho phép đổi `ended_at` khi period kết thúc. Postgres báo lỗi exit code `3` (`column "end_reason" of relation "coaching_periods" does not exist`).
2. **Vì sao không bắt được trước paid calls:**
   - Script cũ chạy `seed_sql` xong là đi thẳng vào loop gọi live LLM (`DOM-LIVE-01..03`, `AG02-DEV-015`) trước khi chạy phần SQL `AG02-DEV-016`, không có bước preflight kiểm tra toàn bộ schema và toàn bộ câu SQL (`seed_sql` + `revoke_sql`) trong `BEGIN; ... ROLLBACK;` từ đầu.
3. **Vì sao mất response & usage:**
   - Metering proxy trong script cũ gom các bản ghi trong bộ nhớ (`state.calls`) và chỉ ghi `domain-live-results.json` / `usage-and-cost-summary.json` ở cuối `main()` — nên khi gặp unhandled SQL exception tại `AG02-DEV-016` và container `ag-dom-live-pg` bị `docker rm -f -v` trong khối `finally:`, toàn bộ response, trace DB và token usage chưa ghi kịp.
4. **Vị trí script:**
   - Script ban đầu chỉ nằm ở thư mục scratch tạm (ngoài repo). Đã thay thế bằng runner chính thức trong repo: [tools/run_domain_agent_eval.py](../../../tools/run_domain_agent_eval.py) kèm mock/fault-injection test suite [tools/test_run_domain_agent_eval.py](../../../tools/test_run_domain_agent_eval.py).
5. **Bằng chứng còn khôi phục được & phân biệt số lượt:**
   - [isolated-fastapi.log](isolated-fastapi.log) dòng 6–9 ghi nhận đúng **`4`** request HTTP `POST /internal/v1/agent/turns HTTP/1.1 200 OK` (tương ứng `4` agent turns cho `DOM-LIVE-01`, `DOM-LIVE-02`, `DOM-LIVE-03`, `AG02-DEV-015`).
   - **Phân biệt rõ `agent turns` vs `HTTP FastAPI calls` vs `OpenAI requests`:** `4` agent turns (`4` HTTP calls tới FastAPI) **không** đồng nghĩa với `4` OpenAI requests — mỗi turn có thể thực hiện nhiều vòng tool-calling + completion cuối + retry. Vì runtime artifact/log của proxy trong `task-225` không được lưu trước khi crash (và script tạm sau đó đã bị chỉnh sửa), **không có bằng chứng runtime đủ để khẳng định chặn trên “tối đa 14 OpenAI requests” trong `task-225`**. Số OpenAI requests thực tế, số retries, token usage và chi phí của `task-225` phải ghi **`không xác định` (`UNKNOWN`)** và phân loại **`ABORTED_BEFORE_CAPTURE` (`NOT_VERIFIED / INFRA_FAILURE`)** (không gán model `FAIL` và không suy số liệu từ kế hoạch hay số agent turns).

---

## 2. Bảng Đối soát Evidence & Usage Đợt 29/11/2026

> [!IMPORTANT]
> Không cộng gộp verified và `UNKNOWN`. Không dùng HTTP `200 OK` của FastAPI làm bằng chứng token usage hoặc model `PASS`. Không chuyển ngân sách giữa OpenAI và Cohere.

| Case / Turn | HTTP tới FastAPI / Gateway đã log | Provider requests đã xác minh | Số OpenAI requests thực tế (gồm tool loop + retries) | Usage / Cost đã đo | Usage / Cost `UNKNOWN` | Nguồn evidence & mức độ chắc chắn | Kết luận |
|---|---|---|---|---|---|---|---|
| `DOM-LIVE-01` (`task-225` Turn 1 + `task-247` gateway) | `1` turn `POST /internal/v1/agent/turns` `200 OK` | `0` | **Không xác định** (không có log proxy `task-225` lưu trên disk) | `0` (Gateway `task-247`: `$0.00`, `0` paid calls) | **OpenAI: `UNKNOWN`** | [isolated-fastapi.log](isolated-fastapi.log#L6) (chỉ có HTTP 200 FastAPI — **Chắc chắn thấp cho usage/model**); [zerocost-auth-gateway-verification.json](zerocost-auth-gateway-verification.json) (**Chắc chắn cao cho gateway**) | Live LLM: **`NOT_VERIFIED / INFRA_FAILURE`** · Gateway: **`PASS`** |
| `DOM-LIVE-02` (`task-225` Turn 2 + `task-247` gateway) | `1` turn `POST /internal/v1/agent/turns` `200 OK` | `0` | **Không xác định** | `0` (`task-247`: `$0.00`) | **OpenAI: `UNKNOWN`** | [isolated-fastapi.log](isolated-fastapi.log#L7) (**Chắc chắn thấp cho usage/model**); [zerocost-auth-gateway-verification.json](zerocost-auth-gateway-verification.json) (**Chắc chắn cao cho gateway/timezone**) | Live LLM: **`NOT_VERIFIED / INFRA_FAILURE`** · Gateway: **`PASS`** |
| `DOM-LIVE-03` (`task-225` Turn 3 + `task-247` gateway) | `1` turn `POST /internal/v1/agent/turns` `200 OK` | `0` | **Không xác định** | `0` (`task-247`: `$0.00`) | **OpenAI: `UNKNOWN`** | [isolated-fastapi.log](isolated-fastapi.log#L8) (**Chắc chắn thấp cho usage/model**); [zerocost-auth-gateway-verification.json](zerocost-auth-gateway-verification.json) (**Chắc chắn cao cho `null` vs `0`**) | Live LLM: **`NOT_VERIFIED / INFRA_FAILURE`** · Gateway: **`PASS`** |
| `AG02-DEV-015` (`task-225` Turn 4 + `task-247` API/gateway) | `1` turn `POST /internal/v1/agent/turns` `200 OK` | `0` | **Không xác định** (cho lượt prompt live; API/gateway checks = `0` LLM calls) | `0` (`task-247`: `4/4` API/gateway `403`, `$0.00`) | **OpenAI: `UNKNOWN`** | [isolated-fastapi.log](isolated-fastapi.log#L9) (**Chắc chắn thấp cho prompt live**); [zerocost-auth-gateway-verification.json](zerocost-auth-gateway-verification.json) (**Chắc chắn cao cho `403`**) | Live prompt: **`NOT_VERIFIED / INFRA_FAILURE`** · API/Gateway: **`PASS`** |
| `AG02-DEV-016` (`task-225` chưa gửi + `task-247` pre-model) | `0` (`task-225` crash SQL trước khi gọi API; `task-247` bị Spring API chặn trước FastAPI/model) | `0` | **`0`** | **OpenAI: `$0.000000`** (`0` calls) · **Cohere: `$0.000000`** | `$0` (chắc chắn `0` requests) | [task-225.log](../../../../../C:/Users/Admin/.gemini/antigravity-cli/brain/cf1c8511-2dfd-4651-ac87-f91b80a5ef88/.system_generated/tasks/task-225.log); [zerocost-auth-gateway-verification.json](zerocost-auth-gateway-verification.json) (`6/6` `403`, `$0.00`) (**Chắc chắn cao**) | **`PASS`** (chặn trước model & tại Tool Gateway) |

### Tổng hợp Ngân sách Tách biệt & Đối chiếu Hai File CSV OpenAI (`27–28/11/2026 UTC`)

- **Verified historical OpenAI cost trước 29/11 (`live-agent-e2e-citation-retest-9docs-20261127`):** **`$0.036246`** / trần `$0.500000` (`unknown_requests = 0`).
- **Verified cost đợt mới (`task-247` + `--mode preflight` 29/11 UTC+7):** **`$0.000000`** (`0` paid calls).
- **Bằng chứng tổng hợp theo ngày UTC từ hai file CSV xuất từ OpenAI** (`C:\Users\Admin\Downloads\cost_2026-11-27_2026-11-28.csv` và `C:\Users\Admin\Downloads\completions_usage_2026-11-27_2026-11-28.csv` — giữ nguyên CSV gốc, tách riêng khỏi số quy thuộc từng case):
  - **Ngày `27/11/2026 UTC`** (`org-ft3KpBG32giUUmFeU0ErBfS6`, `proj_FdeH7O5NIiochIANlCM1dL0i`, `gpt-4o-mini-2024-07-18`): Organization cost = **`$0.03293962`**; Completions = **`84` requests**, **`165,324`** input tokens (đã gồm **`28,288`** cached tokens và `137,036` uncached tokens — **không** cộng thêm cached lần nữa), **`15,843`** output tokens → tiền completions tính theo giá niêm yết (`$0.15/1M` uncached, `$0.075/1M` cached, `$0.60/1M` output) = `$0.03218280` (phần chênh `+$0.00075682` phù hợp với embeddings). *(Chênh nhẹ so với ước tính historical `$0.036246` do historical chưa trừ chiết khấu 50% cached tokens và dùng cận trên ước tính cho embeddings; không thay thế hay cộng trùng hai con số.)*
  - **Ngày `28/11/2026 UTC`** (`2026-11-28 00:00Z..2026-11-29 00:00Z`, bao gồm khung `task-225` `17:44–17:52 UTC` = `29/11 00:44–00:52 UTC+7`): Organization cost = **`$0.00287970`**; Completions (`proj_FdeH7O5NIiochIANlCM1dL0i`, `gpt-4o-mini-2024-07-18`) = **`10` requests**, **`10,550`** input tokens (đã gồm **`1,024`** cached tokens và `9,526` uncached tokens), **`2,290`** output tokens → tiền completions tính theo giá (`$0.15/1M`, `$0.075/1M`, `$0.60/1M`) = **`$0.00287970`** (trùng khớp tuyệt đối đến số thập phân thứ 8, cho thấy không có khoản phí ngoài 10 completions này trên organization trong ngày `28/11 UTC`, khớp việc `task-225`/`task-247` dùng `AI_EMBEDDING_PROVIDER=simulated`).
  - **Tổng Organization cost CSV hai ngày `27–28/11 UTC`:** `$0.03293962 + $0.00287970 = $0.03581932`.
- **Vì sao `task-225` vẫn giữ trạng thái `UNKNOWN` (chưa quy thuộc xong):**
  1. Hai CSV tổng hợp theo **cả ngày UTC (24 giờ)**, không phân tách theo phút hay từng request trong khung `17:44–17:52 UTC`; không loại trừ được hoàn toàn các lượt gọi khác cùng ngày/project/key.
  2. File `cost` chỉ ở cấp **organization**, thiếu tách `project_id`/`model`/`api_key_id`.
  3. Không đọc `.env` để in/đối chiếu secret key với `api_key_id` trên CSV.
  - Vì vậy: không gán mặc định cả `10` requests / `$0.00287970` cho `task-225`, không tính `$0`, và không phân bổ chi phí cho từng case.
- **Mức giữ chỗ bảo thủ (chờ Chủ dự án duyệt — không ghi thành chi phí thực tế):**
  - Nếu dùng toàn bộ chi phí ngày `28/11 UTC` (**`$0.00287970`**) làm **mức giữ chỗ bảo thủ** cho phần `UNKNOWN` ngày `28/11` (với điều kiện `task-225` chạy trên cùng `org-ft3KpBG32giUUmFeU0ErBfS6` / `proj_FdeH7O5NIiochIANlCM1dL0i`):
    - Cận trên bảo thủ theo base historical (`$0.036246 + $0.00287970`) = **`$0.03912570`** (còn lại dưới trần `$0.50`: **`$0.46087430`**).
    - Cộng theo tổng Organization CSV 2 ngày (`$0.03293962 + $0.00287970`) = **`$0.03581932`**.
- **Cohere cumulative:** **`$0.060000`** / trần `$0.100000` (tách biệt hoàn toàn, không chuyển ngân sách giữa provider).

> [!NOTE]
> **Cập nhật đợt chạy bù 29/11/2026 (02:02 UTC+7):** Đã thực thi đợt chạy bù được phê duyệt tại thư mục riêng [reports/evaluation/domain-live-comp-20261129/](../domain-live-comp-20261129/compensation-evaluation-report.md) (`9` OpenAI requests, `$0.00202215`, `0` `UNKNOWN`, `0` Cohere calls). Khoản giữ chỗ bảo thủ `task-225` (`$0.00287970`) được giữ riêng biệt, không ghi thành chi phí thực tế đã quy thuộc.

---

## 3. Artifacts Liên quan

- [usage-and-cost-summary.json](usage-and-cost-summary.json)
- [zerocost-auth-gateway-verification.json](zerocost-auth-gateway-verification.json)
- [isolated-fastapi.log](isolated-fastapi.log) · [isolated-backend.log](isolated-backend.log)
- [zerocost-fastapi.log](zerocost-fastapi.log) · [zerocost-backend.log](zerocost-backend.log)
- Runner chuẩn hóa: [tools/run_domain_agent_eval.py](../../../tools/run_domain_agent_eval.py) · [tools/test_run_domain_agent_eval.py](../../../tools/test_run_domain_agent_eval.py)
