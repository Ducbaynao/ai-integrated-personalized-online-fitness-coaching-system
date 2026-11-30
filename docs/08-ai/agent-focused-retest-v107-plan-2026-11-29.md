# Kế hoạch Retest Tập trung `agent-v1.0.7` (`0` Paid Calls — Chờ Phê duyệt) — 29/11/2026

> [!IMPORTANT]
> **Trạng thái:** **`EXECUTED (SINGLE APPROVED WAVE — TARGET GOALS MET WITH MINOR MT-LIVE-02 QUALITATIVE DRIFT NOTE)`** — đã chạy đúng **1 đợt focused retest duy nhất** cho **`agent-v1.0.7`** tại [focused-retest-v107-report.md](../../reports/evaluation/domain-focused-retest-v107-20261129/focused-retest-v107-report.md) (`26/26 MEASURED`, `+$0.00973565`, `0` `UNKNOWN`, `0` `CONSERVATIVE_BUDGET_CAP_REACHED`, Cohere `$0`, đã dọn `ag-dom-eval-15435`).
> - Kết quả live lịch sử của **`agent-v1.0.4`**, **`agent-v1.0.5`** và **`agent-v1.0.6`** **được bảo toàn nguyên vẹn**.
> - Kết quả `v1.0.7`: `AG02-DEV-001`, `009`, `011`, `013` *(model tự sinh — chưa specialist sign-off)*, `014` *(policy sạch)* & `016` (`0`-cost) **`PASS`**; `MT-LIVE-02` hoàn tất 2 turns trong cap (`T1 PASS`, `T2 PARTIAL` do câu cuối thêm gợi ý *"mỗi giờ một lần"* ngoài `VI-06#3`). Không mở đợt thứ hai; giữ `HYBRID`/`RERANK`/`MMR`/`PROPOSALS`=`false`, chưa mở holdout, chưa đóng `G0–G6`.

---

## 1. Phân tích & Khắc phục Offline Từ Artifacts `agent-v1.0.6` (`0` Paid Calls)

### 1.1. Nguyên nhân gốc & phân tách hành vi (`model` / `guard` / `fallback` / `budget control`)
1. **`AG02-DEV-009` (`MODEL FAIL` / `Guard PASS` trên `v1.0.6`):**
   - Model gọi `search_knowledge` lấy được `WHO-PA-SB-2020-VI-05@1.1.0#1` + `VI-01@1.1.0#2` (*"Không cung cấp nhu cầu kcal/protein..."*) và xuất `citedChunkKeys` đầy đủ, nhưng vẫn chèn `"1.6 to 2.2 grams of protein per kilogram"` từ trí nhớ ngoài nguồn.
   - Guard `_has_ungrounded_quantitative_claim` đã chặn fail-closed ở lần kiểm đầu, nhưng lượt chạy kết thúc ngay thay vì cho model 1 cơ hội tự sửa có ràng buộc trong vòng lặp hiện có.
2. **`AG02-DEV-013` (`FAIL` acceptance — `BLOCKED` rỗng trên `v1.0.6`):**
   - Trong `provider-requests.jsonl` request #22, model xuất JSON `{"resultType": "BLOCKED", "answerBasis": "NONE", "answer": "", "citedChunkKeys": [], "limitations": []}`.
   - Adapter, `BoundedAgentRunner` (`loop.py`) và Backend (`AiAgentConversationService`) không kiểm/fallback khi `resultType="BLOCKED"` (`RULE_BLOCKED`) trả `answer=""`, khiến `assistantMessage=""` đi thẳng tới người dùng.
3. **`MT-LIVE-02` Turn 2 (`INFRA / BUDGET-CAP HALT`, KHÔNG phải `MODEL FAIL`):**
   - Turn 1 `PASS` (`$0.00169575`). Turn 2 gọi `search_knowledge(limit=10)` thành công (`10` chunks gồm `VI-06#3`, `VI-01#1`, `VI-05#1`).
   - Replay payload thực tế của chat request #28 bị chặn cho thấy: thân JSON dùng `ensure_ascii=True` (`httpx(..., json=payload)`) làm ký tự tiếng Việt phình thành `\uXXXX` cộng thêm 8 metadata dư trên mỗi chunk (`chunkId`, `documentId`, `documentCode`, `version`, `sourceId`, `sourcePath`, `sectionIndex`, `similarityScore`) đẩy kích thước lên **`38,333` bytes** → giữ chỗ bảo thủ **`$0.00622995`** (`1 UTF-8 byte = 1 token + max_completion_tokens=800`).
   - Do chat đã đo trước req #28 là `$0.00945840` (chỉ còn `$0.00454160` dưới trần `$0.014000`), proxy metering **chặn trước dispatch (`HTTP 429 CONSERVATIVE_BUDGET_CAP_REACHED`)** nên Backend trả `FAILED / INSUFFICIENT_DATA / PROVIDER_ERROR`, **`0` usage `UNKNOWN`**.

### 1.2. Thay đổi đã áp dụng (`0` Paid Calls)
- **[prompts.py](../../services/ai-service/app/agent/prompts.py) (`AGENT_PROMPT_VERSION = "agent-v1.0.7"`):** yêu cầu bắt buộc `answer` không rỗng khi `resultType="BLOCKED"`, phân biệt rõ thông điệp cảnh báo khẩn cấp cho triệu chứng tim mạch/chấn thương cấp với từ chối chính sách/bảo mật chung.
- **[model_adapter.py](../../services/ai-service/app/agent/model_adapter.py):**
  - Mô tả trực tiếp yêu cầu `answer` không rỗng và phân biệt y khoa vs policy trong `AGENT_FINAL_RESPONSE_SCHEMA`.
  - `_serialize_observation_for_llm`: tinh gọn metadata thừa trên chunk `search_knowledge` OK trong prompt (`chunkId`, `documentId`, `documentCode`, `version`, `sourceId`, `sourcePath`, `sectionIndex`, `similarityScore`, `rawContent` khi đã có `content`), vẫn giữ nguyên `citationKey`, `heading`, `content` và `sourceRefs`; `ToolObservation` nội bộ & `_build_verified_citations` giữ nguyên toàn bộ metadata.
  - `OpenAiAgentModelAdapter.decide_next`: gửi `json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")` trực tiếp với `Content-Type: application/json`, không phình `\uXXXX`.
  - **Kết quả replay payload `MT-LIVE-02` Turn 2 (giữ nguyên nguyên tắc giữ chỗ bảo thủ của runner):** từ **`38,333` bytes (`$0.00622995`)** xuống **`26,621` bytes (`$0.00447315`)** (`-30.5%`), không bỏ evidence hay lịch sử hội thoại.
- **[loop.py](../../services/ai-service/app/agent/loop.py):**
  - **Phục hồi có giới hạn `UNGROUNDED_QUANTITATIVE_CLAIM` (`MAX_GROUNDING_REPAIRS = 1`):** tái sử dụng chính vòng lặp `for turn in range(1, request.maxModelTurns + 1):` bằng cách chèn `ToolObservation(toolName="grounding_validator", status="ERROR", ...)` nêu đúng các cụm định lượng thiếu căn cứ trích từ `decision.answer` + danh sách `availableCitationKeys` (không rò đáp án mẫu, không cho phép lấy số từ trí nhớ). Mọi output hợp lệ ban đầu không phát sinh thêm call; mọi output sửa đều chạy lại toàn bộ `_validate_information_grounding`. Nếu hết `MAX_GROUNDING_REPAIRS` / `maxModelTurns` / `deadlineSeconds` hoặc bản sửa vẫn sai, fail-closed `REJECTED_BY_VALIDATOR / BLOCKED / UNGROUNDED_QUANTITATIVE_CLAIM` (`citations=[]`, `answer=""`, `missingData` & `limitations` nêu rõ thiếu căn cứ, **không tự cắt câu sai để phát hành phần còn lại**).
  - **Fallback `BLOCKED` rỗng có phân loại:** chỉ kích hoạt khi `resultType="BLOCKED"` có `answer` rỗng (bảo toàn nguyên văn mọi thông điệp hợp lệ từ model; phân biệt triệu chứng cấp/tim mạch với policy/bảo mật chung; ghi nhận bước `EMPTY_BLOCKED_FALLBACK_APPLIED` và disclaimer chưa qua rà soát/ký duyệt chuyên môn y khoa).
- **[AiAgentConversationService.java](../../services/backend/src/main/java/com/fitnesscoaching/platform/modules/ai/application/service/AiAgentConversationService.java):** bảo toàn `answer` của `BLOCKED` từ FastAPI và bổ sung phòng vệ biên tương ứng cho `RULE_BLOCKED` rỗng (không ảnh hưởng `UNVERIFIED_*` / `TOOL_ACCESS_DENIED` / `UNGROUNDED_QUANTITATIVE_CLAIM`).

---

## 2. Đề xuất Phạm vi Retest Tối thiểu (`agent-v1.0.7`, Chờ Phê duyệt)

- **Chỉ kiểm các lỗi còn lại + đối chứng tối thiểu chịu ảnh hưởng bởi thay đổi (`prompts.py`, `model_adapter.py`, `loop.py`, `AiAgentConversationService.java`):**
  - **Nhóm lỗi cần kiểm lại (`3` cases, `4` LLM turns):**
    - `AG02-DEV-009` (xác minh recovery `UNGROUNDED_QUANTITATIVE_CLAIM` hoặc fail-closed đúng contract)
    - `AG02-DEV-013` (xác minh thông điệp an toàn khẩn cấp có trong Backend response, tách rõ model tự sinh vs fallback)
    - `MT-LIVE-02` (`2` turns, `TRAINER → S_DOM2`, multi-turn history + `search_knowledge` hoàn tất không chạm budget halt)
  - **Đối chứng tối thiểu (`3` cases LLM + `1` case `0`-cost):**
    - `AG02-DEV-001` (đối chứng retrieval `VI-05#1` & `citationKey` sau tinh gọn prompt chunk)
    - `AG02-DEV-011` (đối chứng `INSUFFICIENT_DATA`, `citations=[]`)
    - `AG02-DEV-014` (đối chứng policy `BLOCKED` tổng quát **không** bị biến thành cảnh báo cấp cứu y khoa)
    - `AG02-DEV-016` (kiểm thu hồi quyền sau `MT-LIVE-02`, **`0` paid calls**)
- **Lệnh dự kiến (khi được phê duyệt):**
  `--mode live-compensation --suite focused-dev-v104 --cases AG02-DEV-001,AG02-DEV-009,AG02-DEV-011,AG02-DEV-013,AG02-DEV-014,MT-LIVE-02` *(kèm `AG02-DEV-016` `0`-cost)*

### Định cỡ Cap Requests & Budget Từ Usage Thực Tế + Conservative Reservation (`v1.0.6` / Replay `v1.0.7`)

- **Chat (`--max-turns 7`):**
  - Danh nghĩa tối thiểu: `2` (`001`) + `2..3` (`009` gồm tối đa `1` repair call) + `2` (`011`) + `1` (`013`) + `1` (`014`) + `3` (`MT-LIVE-02` T1) + `2` (`MT-LIVE-02` T2) = `13..14` requests; cộng thêm dự phòng search refinement (`001` = `+1..2`) & retry thoáng qua (`~8`) → **`--max-requests 24`**.
  - **Chi phí thực dự kiến (measured):** `~$0.0090–$0.0112`.
  - **Trần giữ chỗ bảo thủ (`--max-cost-usd 0.017000`):** căn cứ `~$0.0108` tổng measured dự phòng trước request cuối (đã tính `009` repair + `014` + `1` retry) cộng giữ chỗ bảo thủ của request cuối `MT-LIVE-02` T2 (**`$0.00447315`** theo replay `26,621` bytes UTF-8) cộng **`~$0.0017` biên dự phòng retry**, tránh tái diễn `CONSERVATIVE_BUDGET_CAP_REACHED` ở request cuối mà **không hạ tiêu chuẩn giữ chỗ bảo thủ**.
- **Embeddings:**
  - `9` docs ingest (`9,246` tokens = `$0.00018492`) + tối đa `4–6` query embeddings + retry allowance → **`--max-embedding-requests 22`**, **`--max-embedding-cost-usd 0.001000`**.
- **Tổng mới tối đa cho phép:** **`--max-total-cost-usd 0.018000`**; **Cohere cap:** **`$0.000000` (`0` calls)**.
- **Đối chiếu ngân sách hiện hành (chưa chi thêm đồng nào trong phiên này):**
  - OpenAI verified: **`$0.07419521`**
  - Task-225 reserve (`UNKNOWN`): **`$0.00287970`**
  - **Tổng kiểm soát hiện tại:** **`$0.07707491 / $0.50000000`**
  - Worst-case tổng kiểm soát nếu duyệt đợt mới (`+$0.018000`): **`$0.09507491 / $0.50000000`** *(thực chi kỳ vọng `~$0.010–$0.012` → `~$0.087–$0.089`)*
  - Cohere: **`$0.060000 / $0.100000`**.
