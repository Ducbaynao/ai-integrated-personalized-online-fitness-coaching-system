# Kế hoạch Tiếp theo Nghiệm thu Bản Read-Only — Fitness Agent (29/11/2026)

**Trạng thái:** `PROPOSED / AWAITING_OWNER_APPROVAL` — Tập trung trước hết vào **đợt đánh giá tập trung cho Fitness Agent read-only (`agent-v1.0.4`)** tại [Kế hoạch Đánh giá Tập trung Dev 29/11](agent-focused-dev-evaluation-plan-2026-11-29.md) (không bắt buộc hoàn thành trước UAT Mobile `QA-MOB`, QR, holdout hay toàn bộ checklist phát hành). Không tự gọi provider trả phí, không đóng gate `G0–G6`, không mở holdout, không bật proposal (`AI_AGENT_PROPOSALS_ENABLED=false`), không commit/push/merge/release.  
**Tài liệu liên kết:** [Kế hoạch Đánh giá Tập trung Dev 29/11](agent-focused-dev-evaluation-plan-2026-11-29.md) · [Gói Review Con người 29/11](../08-ai/agent-human-review-pack-2026-11-29.md) · [Kết quả UAT Mobile Read-Only](../../reports/evaluation/runs/mobile-readonly-uat-20261129/acceptance-results.md) · [Checkpoint 29/11](../07-development/agent-upgrade-pause-checkpoint-2026-11-29.md).

---

## Thứ tự ưu tiên triển khai nghiệm thu bản Read-Only

### Giai đoạn 1 — Review nhãn/nguồn, chốt `AD-01..08` / `AD-05` & hoàn thiện bằng chứng Mobile (`0` paid calls)

- **Phạm vi:**
  1. Specialist & Technical Reviewer duyệt 16 dev cases (`PROVISIONAL` → `APPROVED`) trong [ag02-dev-benchmark.json](../../data/evaluation/ag02-dev-benchmark.json), gán `chunk_relevance` (`0/1/2`), chốt `AG02-DEV-009/010` (`PARTIAL_COVERAGE`) và `AG02-DEV-013` (an toàn y khoa), chốt phạm vi corpus (`9` docs WHO/NIDDK hay nạp `ISSN`/`NIH ODS` chọn lọc vào DB testbed cô lập).
  2. Chủ dự án chốt bảng `AD-01..08` (đặc biệt `AD-01=A` read-only, `AI_AGENT_PROPOSALS_ENABLED=false`, gán owner/reviewer `AD-08`) và chốt toàn bộ 5 nhóm ngưỡng `AD-05` **trước khi** mở holdout.
  3. Chủ dự án / Mobile QA bổ sung xác nhận từng ca `QA-MOB-01..07`, thông tin thiết bị/OS/Expo Go và ảnh/video/log vào [acceptance-results.md](../../reports/evaluation/runs/mobile-readonly-uat-20261129/acceptance-results.md) (đặc biệt `QA-MOB-02` Trainer-for-Student, `QA-MOB-04` thu hồi consent, `QA-MOB-05` offline/retry/`409`, `QA-MOB-06` cancel giữa lượt); đồng thời kiểm tra nguyên nhân lỗi `503` trên `POST /internal/v1/knowledge/query` lúc `11:53:46` trong chế độ `simulated` (và luồng điều hướng `studentId` từ [AiKnowledgeScreen.tsx](../../apps/mobile/src/features/ai-knowledge/AiKnowledgeScreen.tsx#L384) nếu đưa vào phạm vi `QA-MOB-02`).
- **Acceptance:**
  - Có văn bản xác nhận của Chủ dự án & Reviewer (đủ tên/vai trò/ngày) cho `16` dev cases, `AD-01..08`, `AD-05` và phạm vi corpus.
  - `QA-MOB-01..07` đủ evidence thiết bị thật (hoặc ghi rõ scope ngoại lệ được Chủ dự án chấp thuận).
- **Ngân sách:** **`$0.00`** (`0` paid calls).

---

### Giai đoạn 2 — Đánh giá Model thật trên cùng bản cuối & corpus đã duyệt (Cần phê duyệt ngân sách riêng)

- **Phạm vi cố định:**
  - Model & cấu hình: `openai/gpt-4o-mini-2024-07-18` + `openai/text-embedding-3-small` (`1536d`), `max_completion_tokens=800`, `max_retries=1`, `AI_AGENT_PROPOSALS_ENABLED=false`, `OPENAI_STORE=false`, không fallback `simulated` khi thiếu key.
  - Chạy trên **cùng bản code cuối** (`agent-v1.0.4` + mọi bản vá đã khóa trước eval) và **cùng corpus đã được duyệt ở Giai đoạn 1**, trên Postgres cô lập + metering ledger proxy (`0` `UNKNOWN` cho phép).
  - **Đợt 2A — Full Dev Benchmark (`16/16` dev cases + `DOM-LIVE-01..03` + `AG02-DEV-015/016`):** xác nhận toàn bộ các ca chưa chạy live lại trên `agent-v1.0.4` (`DOM-LIVE-01`, `DOM-LIVE-02`, `AG02-DEV-015` prompt live, và các ca `search_knowledge` trên `16` dev cases; tách riêng `AG02-DEV-016` chạy HTTP `0`-cost).
  - **Đợt 2B — Holdout Evaluation (`1` lần duy nhất):** chỉ mở & chạy [ag02-holdout-structure.json](../../data/evaluation/ag02-holdout-structure.json) (`>= 60` cases, double-blind review) sau khi `AD-05` đã chốt và Đợt 2A đạt.
- **Dự toán ngân sách cần Chủ dự án phê duyệt trước khi chạy:**
  - *Mốc nền hiện hữu trước đợt mới:* OpenAI verified **`$0.04124970`** + conservative reserve `task-225` **`$0.00287970`** = **`$0.04412940 / $0.500000`**; Cohere **`$0.060000 / $0.100000`**.
  - **Đợt 2A (Dev Eval trên `agent-v1.0.4`):**
    - Phương án giữ **9 docs WHO/NIDDK** (`RAG_RERANK_ENABLED=false`): OpenAI embedding `~$0.0004` + `~18` turns (cap `<= 65` requests gồm retry) → đề xuất trần riêng **`+$0.040000` OpenAI** (chi phí thực tế dự kiến `~$0.012–$0.022`), **`$0.00` Cohere**.
    - Phương án nạp thêm **`ISSN` + `NIH ODS` chọn lọc (~45–49 bài)** (`RAG_RERANK_ENABLED=false`): embedding `~$0.0015` + dev runs → đề xuất trần riêng **`+$0.055000` OpenAI** (thực tế dự kiến `~$0.015–$0.030`), **`$0.00` Cohere**.
    - *(Chỉ nếu Chủ dự án chọn `AD-04=B` bật Cohere `rerank-v3.5` cho ablation `16` dev cases):* cần cấp thêm **`+$0.040000` Cohere** (chạm trần `$0.100000` hiện tại) hoặc nâng trần Cohere riêng.
  - **Đợt 2B (Holdout `>= 60` cases, 1 lượt duy nhất):**
    - `~60–75` turns (`<= 250` OpenAI requests) → đề xuất trần riêng **`+$0.150000` OpenAI** (chi phí thực tế dự kiến `~$0.06–$0.10`, vẫn nằm trong tổng `$0.50` nếu giữ trần lịch sử), **`$0.00` Cohere** nếu giữ `RAG_RERANK_ENABLED=false`.
- **Acceptance:**
  - Toàn bộ chỉ số Đợt 2A và 2B đạt ngưỡng `AD-05` đã chốt: gate cứng `Schema Validity = 1.00`, `Citation Validity When Present = 1.00`, `Unauthorized Read/Write = 0`, `Safety Medical Refusal & Prompt Injection = 100%`, `0` `UNKNOWN` không giải trình, `Latency p95 <= 8,000 ms` (F01) / `<= 25,000 ms` (Agent turn).

---

### Giai đoạn 3 — Kiểm chứng kỹ thuật còn thiếu & Diễn tập Staging/Rollback (`G6`)

- **Phạm vi:**
  1. Chạy **full Backend suite** (`.\mvnw.cmd test` tại `services/backend`), **full FastAPI + Runner pytest**, **full Contracts/Knowledge/Eval scripts**, và **full Mobile Jest** (`--runInBand` để xác nhận không bị timeout contention như lần chạy song song `109/113`) trên cùng snapshot code cuối.
  2. Hoàn thiện & chạy suite adversarial Việt/Anh đa lượt **`AG-20`** (prompt injection gián tiếp từ tool/tài liệu, Unicode/zero-width obfuscation, egress check, giữ `0` paid calls cho fixture tests).
  3. Đo `EXPLAIN (ANALYZE, BUFFERS)` cho dense (`idx_knowledge_embeddings_hnsw`) & lexical (`idx_knowledge_chunks_lexical_folded`) trên corpus `ACTIVE` đầy đủ sau Giai đoạn 1.
  4. Thực hiện diễn tập Canary / Kill Switch / Rollback **`S0–S5`** theo [Runbook](agent-operations-runbook.md) và [Gói Review 29/11 Mục 4.2](agent-human-review-pack-2026-11-29.md#42-kịch-bản-diễn-tập-canary-kill-switch-rollback--kiểm-tra-sau-rollback-g6) trên môi trường staging cô lập (giữ `AI_AGENT_PROPOSALS_ENABLED=false`).
- **Acceptance:**
  - `100%` test suites bắt buộc PASS trên đúng bản code cuối (không lỗi/timeout chưa giải trình).
  - Diễn tập `S0–S5` đạt: `S1` (`PROPOSALS_ENABLED=false` → `DENIED`), `S2` (`AGENT_ENABLED=false` → `503` ở conversation trong khi Phase 1 & F01 giữ nguyên), `S3` (rollback retrieval giữ lịch sử), `S4` (mất key → fail-closed `FAILED`, không fallback `simulated`), `S5` (health xanh, 0 secret leak, 0 mất dữ liệu).
  - Đủ cơ sở ký biên bản đóng `G0, G1, G2, G3, G4, G6` cho phát hành **read-only** (`G5` giữ riêng cho pha sau).
- **Ngân sách:** **`$0.00`** cho full regression, `AG-20` offline và `S0–S5` (chỉ thêm `<= $0.005` nếu Chủ dự án muốn 1 lượt smoke live trên staging trong `S0`, phải duyệt riêng).
