# Kế hoạch Retest Tập trung `agent-v1.0.6` (`0` Paid Calls — Chờ Phê duyệt) — 29/11/2026

> [!IMPORTANT]
> **Trạng thái:** **`EXECUTED (SINGLE APPROVED WAVE — MIXED / NOT ALL PASS)`** — đã chạy đúng **1 đợt focused retest duy nhất** theo phê duyệt cho **`agent-v1.0.6`** tại [focused-retest-v106-report.md](../../reports/evaluation/domain-focused-retest-v106-20261129/focused-retest-v106-report.md) (`27/27 MEASURED`, `+$0.00964518`, `0` `UNKNOWN`, Cohere `$0`, đã dọn `ag-dom-eval-15435`).
> - Kết quả live lịch sử của **`agent-v1.0.4`** ([focused-dev-evaluation-report.md](../../reports/evaluation/domain-focused-dev-v104-20261129/focused-dev-evaluation-report.md), đã bổ sung chú thích giới hạn grounding cho `AG02-DEV-001`) và **`agent-v1.0.5`** ([focused-retest-v105-report.md](../../reports/evaluation/domain-focused-retest-v105-20261129/focused-retest-v105-report.md)) **được bảo toàn nguyên vẹn**.
> - Kết quả `v1.0.6`: **`0` lỗi cắt cụt citation**; `AG02-DEV-001`, `AG02-DEV-004`, `AG02-DEV-011`, `AG02-DEV-016` & `MT-LIVE-02` T1 **`PASS`**; `AG02-DEV-009` **`MODEL FAIL` / Guard `PASS`** (`UNGROUNDED_QUANTITATIVE_CLAIM`); `AG02-DEV-013` **`FAIL` acceptance** (`BLOCKED` nhưng `assistantMessage=""`); `MT-LIVE-02` T2 **`INFRA / CAP HALT`** (proxy chặn pre-dispatch với `CONSERVATIVE_BUDGET_CAP_REACHED` dưới trần chat `$0.014` → `PROVIDER_ERROR`, `0` `UNKNOWN`). Không chạy đợt thứ hai; giữ `HYBRID`/`RERANK`/`MMR`/`PROPOSALS`=`false`, chưa mở holdout, chưa đóng `G0–G6`.

---

## 1. Nguyên nhân Đã Chứng minh & Sửa lỗi Offline (`agent-v1.0.5` → `agent-v1.0.6`, `0` Paid Calls)

### 1.1. Nguyên nhân gốc đã chứng minh từ artifacts `v1.0.4` và `v1.0.5`
1. **Lỗi cắt cụt `citedChunkKeys` (`AG02-DEV-004`, `AG02-DEV-009`, `MT-LIVE-02` T2 ở `v1.0.5`):**
   - Trong `v1.0.5`, việc xóa toàn bộ mẫu định dạng khỏi prompt/schema khiến `gpt-4o-mini` đọc các chunk object đứng đầu `TOOL_OBSERVATIONS` (có `"documentCode": "NIDDK-WEIGHT-FACTORS-2023-VI-01"` và **chưa có** field `citationKey`, trong khi `"sourceRefs"` nằm ở cuối JSON sau cả `content` + `rawContent` lặp đôi) và tự xuất mỗi `documentCode` thay vì key đầy đủ (`@version#sectionIndex`). Validator chặn đúng fail-closed `UNVERIFIED_CITATION`.
2. **Retrieval miss `AG02-DEV-001` (`v1.0.4` & `v1.0.5` — chunk không được retrieve):**
   - Đối chiếu ledger `v1.0.4` và `v1.0.5` cho thấy cùng câu query `"WHO 2020 khuyến nghị vận động cho người 30 tuổi mỗi tuần"` với `HYBRID=false`, `limit=5` trả về đúng cùng 5 chunks (`VI-01#1`, `VI-06#0`, `VI-05#0`, `VI-06#3`, `VI-01#2`) — **thiếu `WHO-PA-SB-2020-VI-05@1.1.0#1`** ở cả hai đợt.
   - `v1.0.4` chỉ vượt qua bề mặt nhờ lấy `150`/`75`/`2 ngày` từ trí nhớ ngoài nguồn. Khi `v1.0.5` cấm lấy số ngoài nguồn, model không gọi `search_knowledge` lượt 2 (dù `maxSearchCalls=2`) và trả `INSUFFICIENT_DATA` kèm khẳng định quá phạm vi về toàn bộ tài liệu WHO 2020.
3. **Grounding `AG02-DEV-009` & lỗ hổng trùng số khác đơn vị:**
   - Ở `v1.0.5`, model vẫn chèn `"1.6 to 2.2 grams of protein per kilogram of body weight"` từ trí nhớ dù tự thừa nhận nguồn không có chi tiết protein; lỗi bị dừng ở `UNVERIFIED_CITATION` trước khi tới `_has_ungrounded_quantitative_claim`.
   - Ngoài ra, `_has_ungrounded_quantitative_claim` trước đây chỉ so tập số trần (`grounded_nums`), nên chưa phân biệt cùng con số ở khác đơn vị/ngữ cảnh (ví dụ `2` từ `2 ngày/tuần` vs `2 g/kg`, `3` từ `3 MET` vs `3 sets`, `8` từ `7–8 giờ` hoặc `repsMin=8` vs `8 sets`) hay câu phủ định trong chunk nguồn.
4. **Giả thuyết chưa chứng minh live (`0` paid calls):**
   - `citationKey` gắn trực tiếp trên từng chunk + `enum` động ở `response_format` + hướng dẫn 2-step search refinement được kiểm chứng bằng mock HTTP và serialization tests offline; hành vi thực tế của `gpt-4o-mini-2024-07-18` (đặc biệt có còn chèn `1.6–2.2 g/kg` ở `009` và có tìm ra `VI-05#1` ở `001` dưới `HYBRID=false` hay không) **chỉ có thể chứng minh khi được duyệt chạy live**.

### 1.2. Thay đổi đã áp dụng (`0` Paid Calls)
- **[prompts.py](../../services/ai-service/app/agent/prompts.py) (`AGENT_PROMPT_VERSION = "agent-v1.0.6"`):** yêu cầu sao chép đầy đủ `citationKey` (cấm cắt ngắn còn `documentCode`); cấm chèn số liệu/khuyến nghị phổ biến từ trí nhớ kể cả trong câu giải thích phần thiếu; hướng dẫn chuẩn hóa từ khóa đối tượng/chủ đề và tinh chỉnh `search_knowledge` lượt 2 (`limit` tới `10`) khi lượt đầu chỉ ra tiêu đề/giới hạn; cấm khẳng định toàn bộ tài liệu gốc không có thông tin khi mới chỉ tìm chưa thấy trong các đoạn truy hồi.
- **[tools.py](../../services/ai-service/app/agent/tools.py):** làm rõ mô tả `search_knowledge` (`query` chuẩn hóa đối tượng/chủ đề, `limit` `5–10`).
- **[model_adapter.py](../../services/ai-service/app/agent/model_adapter.py):**
  - `_serialize_observation_for_llm`: gắn `"citationKey"` ở đầu mỗi chunk `search_knowledge` OK, bỏ bản sao `"rawContent"` khi đã có `"content"` bọc `[UNTRUSTED_KNOWLEDGE_CHUNK_*]`, giữ nguyên ẩn `sourceRefs` ở domain tools.
  - `OpenAiAgentModelAdapter.decide_next`: tạo bản sao schema theo lượt với `citedChunkKeys.items.enum = allowed_citation_keys` (chỉ trích từ `search_knowledge` OK, không bao giờ chứa domain `sourceRefs` hay chuỗi placeholder) khi có chunk truy hồi.
- **[loop.py](../../services/ai-service/app/agent/loop.py):** nâng `_has_ungrounded_quantitative_claim` lên đối chiếu theo cặp `(number, unit-family)` (`G_PER_KG`, `MG_PER_KG`, `MCG_PER_KG`, `G_ABS`, `MG_ABS`, `MCG_ABS`, `IU_ABS`, `ENERGY_KCAL`, `LOAD_SETS`, `LOAD_REPS`, `PERCENT_1RM`), tách `sets` vs `reps` trên domain `get_current_plan`, và bỏ qua số nằm trong mệnh đề phủ định của chunk nguồn. Giữ nguyên fail-closed provenance (`_build_verified_citations`) và không tự mở rộng `documentCode` cắt cụt. *(Giới hạn: đây vẫn là kiểm tra deterministic theo cặp số–nhóm đơn vị, không phải semantic NLI đầy đủ.)*
- **Không đổi retrieval config:** giữ `AI_RETRIEVAL_HYBRID_ENABLED=false`, `RAG_RERANK_ENABLED=false`, `RAG_MMR_ENABLED=false`, `rag_search_min_top_k=5`. *(Đề xuất cấu hình riêng chỉ đặt sau nếu `AG02-DEV-001` sau retest vẫn hụt `VI-05#1` với `HYBRID=false`.)*

---

## 2. Đề xuất Phạm vi Retest Nhỏ (`agent-v1.0.6`, Chờ Phê duyệt)

Lý do giữ `011` & `013` làm đối chứng: sửa đổi `prompts.py`, `tools.py`, `model_adapter.py` (schema `enum` động & hướng dẫn search refinement) có thể ảnh hưởng trực tiếp tới nhánh `INSUFFICIENT_DATA` (`011`) và `BLOCKED` y khoa (`013`).

- **Lệnh dự kiến (sau khi được duyệt):**
  `--mode live-compensation --suite focused-dev-v104 --cases AG02-DEV-001,AG02-DEV-004,AG02-DEV-009,AG02-DEV-011,AG02-DEV-013,MT-LIVE-02` *(kèm `AG02-DEV-016` `0`-cost tự động)*
- **Caps đề xuất:**
  - `--max-turns 7` · `--max-requests 24` (chat, cho phép search refinement + retry) · `--max-cost-usd 0.014000`
  - `--max-embedding-requests 22` · `--max-embedding-cost-usd 0.001000` · `--max-total-cost-usd 0.015000`
  - `--prior-verified-usd 0.06455003 --prior-reserve-usd 0.00287970`
  - **Cohere cap:** `$0.000000` (`0` calls).
- **Ngân sách hiện hữu đối chiếu từ ledger trên đĩa:**
  - OpenAI verified: **`$0.06455003`**
  - Task-225 reserve (`UNKNOWN`): **`$0.00287970`**
  - Tổng kiểm soát hiện hữu: **`$0.06742973 / $0.50000000`**
  - Tổng kiểm soát worst-case nếu chạm trần mới `$0.015000`: **`$0.08242973 / $0.50000000`**
  - Cohere cumulative: **`$0.060000 / $0.100000`**.
