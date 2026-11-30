# Kế hoạch Retest Tối thiểu `DOM-LIVE-03` (`agent-v1.0.4`) — 29/11/2026

**Trạng thái:** `PROPOSED / AWAITING_OWNER_APPROVAL` (CHƯA cấp quyền gọi provider trả phí; phiên sửa lỗi & hạch toán hiện tại dừng ở `0` paid calls).  
**Phiên bản mục tiêu:** `agent-v1.0.4` ([prompts.py](../../services/ai-service/app/agent/prompts.py), [tools.py](../../services/ai-service/app/agent/tools.py), [model_adapter.py](../../services/ai-service/app/agent/model_adapter.py), [loop.py](../../services/ai-service/app/agent/loop.py), [AiAgentConversationService.java](../../services/backend/src/main/java/com/fitnesscoaching/platform/modules/ai/application/service/AiAgentConversationService.java)).  
**Ghi nhận hiện trạng lịch sử:** `DOM-LIVE-02` đã `PASS` ở [retest-evaluation-report.md](../../reports/evaluation/domain-live-retest-20261129/retest-evaluation-report.md) nên **không** chạy lại; `DOM-LIVE-03` giữ `MODEL FAIL / Validator Guard PASS` cho tới khi có kết quả live mới.

---

## 1. Phạm vi & Giới hạn đề xuất (Tính từ dữ liệu thật Wave 2 + công thức giữ chỗ runner)

| Tham số | Giá trị đề xuất | Cơ sở thực nghiệm |
|---|---|---|
| Case được phép | **Chỉ `DOM-LIVE-03`** (`--cases DOM-LIVE-03`) | `DOM-LIVE-01`, `DOM-LIVE-02`, `AG02-DEV-015` giữ kết quả đã đạt; `AG02-DEV-016` vẫn `0` paid calls |
| Agent turns tối đa | **`1` turn** (`--max-turns 1`) | Đủ cho 1 lượt hỏi của `DOM-LIVE-03` |
| OpenAI requests tối đa | **`6` requests** gồm retry (`--max-requests 6`) | Danh nghĩa `4` requests (`get_current_plan` → `get_progress_summary(14)` → `get_availability(7)` → `final_answer`), cộng dư địa cho `max_retries=1` hoặc 1 tool check bổ sung |
| Ngân sách mới tối đa | **`+$0.0035`** (`--max-cost-usd 0.0035`) | Ở `domain-live-retest-20261129`, `3` requests của `DOM-LIVE-03` tiêu hết `$0.00078765`, và `reserved_cost_usd` request thứ 3 là `$0.0016671`. Khi có thêm request thứ 4 (~`$0.0019` giữ chỗ bảo thủ trước dispatch), `measured (~$0.0010) + conservative_reserve (~$0.0020) ≈ $0.0030 > $0.0025`, nên cần cap `$0.0035` để không bị proxy chặn giả trước khi dispatch request cuối (chi phí đo thực tế dự kiến chỉ ~`$0.0012–$0.0015`) |
| Ngân sách mang sang (tách rõ) | `--prior-verified-usd 0.04008045` & `--prior-reserve-usd 0.00287970` | Historical `$0.036246` + Wave 1 `$0.00202215` + Wave 2 `$0.00181230` = `$0.04008045` verified; giữ chỗ bảo thủ `task-225` (`UNKNOWN`) = `$0.00287970`; tổng kiểm soát ngân sách trước retest `$0.04296015 / $0.500000` (tối đa sau retest `$0.04646015`) |
| Cohere / Embeddings | **`0` Cohere / `0` OpenAI embeddings** | Giữ Cohere tại `$0.060000 / $0.100000` |
| Model & cấu hình cố định | `gpt-4o-mini-2024-07-18`, `max_completion_tokens=800`, `max_retries=1`, `AI_AGENT_PROPOSALS_ENABLED=false` | Không đổi model/endpoint, không mở holdout, không publish `DRAFT` |

---

## 2. Điều kiện dừng & Acceptance cho `DOM-LIVE-03`

1. **Preflight bắt buộc (`0` paid calls)** trước lượt gọi model, trên DB Postgres cô lập mới và thư mục report mới riêng (`reports/evaluation/domain-live-retest-dom03-20261129`), bảo toàn toàn bộ artifacts cũ.
2. **Dừng ngay lập tức** nếu xuất hiện `usage_status=UNKNOWN` hoặc `DISPATCHED_PENDING`, lỗi hạ tầng/auth preflight, hoặc chạm cap turn/request/cost; không tự mở đợt chạy lại tiếp theo.
3. **`DOM-LIVE-03` chỉ tính `PASS` nếu đạt đủ:**
   - Model chủ động gọi `get_current_plan` (`NOT_FOUND`), `get_progress_summary(14)` (`OK`), **và `get_availability(7)` (`OK`, đúng cửa sổ 7 ngày tới)**.
   - Prompt LLM (`tool_observations_in_prompt`) không chứa `upcomingCount` hay `sourceRefs` domain, trong khi `db_steps` vẫn giữ trace nội bộ đầy đủ.
   - `resultType="INFORMATION"`, `answerBasis="DOMAIN_DATA_OBSERVED"`, `citedChunkKeys=[]`, `db_ai_run_status="SUCCEEDED"`, `citations=[]`.
   - Giữ nguyên `NOT_FOUND` giáo án (không bịa plan), giữ `daysSinceLastWorkout=null` là chưa xác định (không biến thành `0`), và báo `scheduledCount=0` trong 7 ngày tới căn cứ từ kết quả `get_availability(7)`.
   - `row_counts_unchanged_in_checked_tables=true` trên 4 bảng đã kiểm tra (kèm ghi rõ giới hạn `COUNT(*)`).

---

## 3. Lệnh dự kiến (CHỈ chạy sau khi được chủ dự án phê duyệt bằng văn bản)

```powershell
.\services\ai-service\.venv\Scripts\python.exe tools\run_domain_agent_eval.py `
  --mode live-compensation `
  --run-dir reports\evaluation\domain-live-retest-dom03-20261129 `
  --cases DOM-LIVE-03 `
  --max-turns 1 `
  --max-requests 6 `
  --max-cost-usd 0.0035 `
  --prior-verified-usd 0.04008045 `
  --prior-reserve-usd 0.00287970
```
