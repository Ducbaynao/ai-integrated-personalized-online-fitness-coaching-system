# AI subsystem

- [V14 thử nghiệm, kết quả gọi model thật và đối chiếu V7](langgraph-v14.md)
- [Nền tảng V8 và kế hoạch cải tiến](langgraph-v8.md)
- [Agent V5 và điều phối hội thoại bằng LangGraph](langgraph-v5.md)

- [Agent V4 và kết quả kiểm thử trước và sau](langgraph-v4.md)

- [Nâng cấp LangGraph và kết quả kiểm thử so sánh](langgraph-v3.md)

- [Thử nghiệm LangGraph V2 cho lịch tập và thực đơn](langgraph-v2.md)

- [Kiểm thử hội thoại tự nhiên, trí nhớ và chi phí tạo giáo án](natural-dialogue-evaluation.md)

- [Đánh giá lập kế hoạch qua nhiều lượt và gọi hàm](dialogue-functions-evaluation.md)

- [Nhận diện ảnh LLM với danh sách mở](exercise-image-open-vocabulary.md): phạm vi sản phẩm hiện tại theo yêu cầu 03/12/2026; thay thế giới hạn ba bài của pilot, giữ tài liệu và kết quả pilot cũ làm lịch sử.

## Agent upgrade planning

- [Đặc tả mở rộng agent theo workflow](agent-workflow-extension-spec.md): ảnh bài tập → đề xuất lưu kho, nhập InBody có xác nhận, giáo án theo khoảng ngày và dinh dưỡng; yêu cầu mở rộng ngày 07/12/2026, chưa triển khai.
- [Hợp đồng kỹ thuật (WF-02)](agent-workflow-extension-contracts.md): schemas, API, state machine, ownership và persistence đề xuất (review kỹ thuật `DONE`, chờ phê duyệt chủ dự án).
- [Thiết kế kho giáo án & Apply (WF-03)](agent-workflow-extension-planner-design.md): mô hình `DATED_RANGE`, tương thích mẫu 30 ngày và mapping Apply (review kỹ thuật `DONE`, chờ phê duyệt chủ dự án).
- [Gói quyết định & Scope bản đầu (WF-04)](../07-development/agent-workflow-extension-decisions.md): bảng quyết định `WF-O01`–`WF-O06b`, giới hạn, lát cắt Đợt 1 và readiness (`IN_REVIEW`).
- [Roadmap](../07-development/agent-workflow-extension-roadmap.md) · [Inventory (WF-01)](../07-development/agent-workflow-extension-inventory.md) · [Tiến độ và nhật ký](../07-development/agent-workflow-extension-progress.md) · [Checklist nghiệm thu](../07-development/agent-workflow-extension-acceptance.md) của phần mở rộng workflow. Theo dõi riêng với nâng cấp retrieval/agent cũ bên dưới.

- [Nhận diện bài tập từ ảnh — IMAGE-001 roadmap và protocol](exercise-image-recognition-roadmap.md): tích hợp classifier ảnh và benchmark A/B/C với LLM nhận ảnh; phạm vi giai đoạn đầu thu hẹp còn pilot 3 bài (`plank`, `push-up`, `squat`), chưa nghiệm thu hoặc phê duyệt release.
- [Taxonomy pilot 3 bài (`IMAGE-001-3class-pilot-v1`)](exercise-image-label-taxonomy-3class-pilot.md): định nghĩa `plank`, `push-up`, `squat`, trạng thái `SUPPORTED` / `OUT_OF_SCOPE` / `ASK`, đối chiếu contract hiện hành và các ranh giới chờ 2 chuyên gia xác nhận.
- [Tiến độ và số liệu IMAGE-001](../07-development/exercise-image-recognition-progress.md): backlog, evidence, metric và các gate còn mở.

- [Sửa lỗi sau review — 27/11/2026](agent-review-fixes-2026-11-27.md): citation, real FastAPI HTTP E2E, quyền, cancellation/idempotency, Mobile history/retry và proposal gateway regression; các gate live evaluation vẫn mở.

- [Fitness Agent upgrade roadmap — PROPOSED](agent-upgrade-roadmap.md): hybrid retrieval, RRF, rerank/MMR, bounded tool loop, guardrails, evaluation and release gates.
- [Implementation backlog and progress](../07-development/agent-upgrade-progress.md): current status, dependencies, evidence log and open decisions. Implementation and review fixes are recorded; live-quality and release gates remain open.

AI Assistance is a shared capability for `SELF_DIRECTED` Students and Trainers operating in `HUMAN_COACH`. It is not a third Coaching Mode, not the system of record, and not a business decision maker.

## Phase 2 reading order and status

1. [Release scope — APPROVED](../00-project-overview/phase-2-release-scope.md).
2. [Feature data and authority matrix — APPROVED](phase-2-feature-data-authority-matrix.md).
3. [Implementation plan — APPROVED](../07-development/phase-2-implementation-plan.md).

The documents are APPROVED version 1.0 by the project owner on 2026-10-04 and distinguish inherited invariants from release decisions. DTO names, reason codes, expiry values and retry storage specify design intent, not implemented contracts. Flyway and executable schemas remain the evidence for current database/API structure. The detailed matrix owns the approved DB/API mapping and V1 transaction behavior; this overview summarizes the approved baseline without claiming implementation.

## Corpus preparation for F01

The [imported DRAFT corpus](../../data/knowledge/README.md) contains WHO, ISSN, NIDDK and
NIH ODS snapshots. Read the [integration review](knowledge-corpus-review-2026-10-08.md),
[detailed review and specialist readiness](f01-knowledge-corpus-detailed-review.md),
[staging-to-Knowledge mapping](knowledge-import-contract.md),
[F01 AI Run persistence handoff (A-28)](f01-a28-ai-run-persistence-handoff.md),
[F01 Spring orchestration and envelope handoff (A-22/A-23)](f01-a22-a23-orchestration-handoff.md),
[F01 FastAPI endpoint and HTTP client handoff (A-26)](f01-a26-fastapi-mock-handoff.md),
[F01 runtime output validation and E2E verification handoff (A-25/A-31)](f01-a25-a31-runtime-validation-handoff.md),
and [F01 real retrieval, chunking, and indexing handoff (A-27)](f01-a27-real-retrieval-handoff.md) before using it.
For OpenAI real embedding adapter configuration, offline mocking, live experiment protocol, and rollback procedures, consult the [F01 OpenAI embeddings adapter guide (A-27)](f01-a27-openai-embeddings-guide.md).
Refer to [F01 evaluation runner guide (A-49)](f01-a49-evaluation-runner-guide.md) for offline retrieval and public query evaluation harness.
See [F01 provider decision and experimental configuration (A-13) — APPROVED](f01-a13-provider-decision.md): the project owner approved DEC-A13-01–DEC-A13-06 on 2026-10-19. This establishes the decision baseline for A-27/A-26; provider activation, corpus publication, implementation, and quality evaluation still require separate execution evidence. Operational values still marked PROPOSED remain subject to implementation verification.
Retrieval is supported through pgvector over published ACTIVE sources with index readiness verification. Held drafts (NIDDK 05/06) remain unindexed. Production LLM evaluation and release remain in subsequent milestones (A-49/A-52).

## Supported capabilities

- propose Workout Plans, splits, exercises, replacements, volume, or load changes;
- explain technique and training principles using governed knowledge;
- analyze validated Workout/Progress history;
- help adjust scheduling after missed sessions while respecting recovery and availability;
- summarize progress and identify contextual recommendations;
- assist food recognition, ingredient detection, portion estimation, and structured matching;
- assist Trainers with Student review while preserving Trainer decision authority.

## Required pipeline

```mermaid
flowchart TB
    Request["Authorized request"] --> Context["Context Builder"]
    Context --> Rules["Rule Engine"]
    Rules --> Retrieval["Governed RAG retrieval"]
    Retrieval --> Model["LLM or vision model"]
    Model --> Structured["Structured output"]
    Structured --> Validate["Schema and domain validation"]
    Validate --> Kind{"Result type"}
    Kind --> Information["INFORMATION: scoped explanation"]
    Kind --> Recommendation["PROPOSAL: pending recommendation"]
    Kind --> Estimate["ESTIMATE: Nutrition draft"]
    Kind --> Limited["INSUFFICIENT_DATA or BLOCKED: no application"]
    Recommendation --> Decision["Authorized human decision"]
    Decision --> Apply["Spring domain validation and transactional application"]
    Estimate --> Confirm["Student confirms or corrects food and quantity"]
    Confirm --> Nutrition["Nutrition validation and deterministic calculation"]
    Nutrition --> FoodLog["Transactional confirmed Food Log"]
```

## Safety and authority

- The AI service receives minimized context from/through Spring Boot and cannot freely browse the application database.
- Missing values are labelled unavailable; they are never serialized as zero.
- Progress/recovery output considers training continuity and inactivity.
- Unsupported inference is prohibited.
- Rules may require more data or block an otherwise plausible model output.
- Application of accepted output rechecks current versions and authority.

See [context, rules, and RAG](context-rules-rag.md) and [recommendation lifecycle](recommendation-lifecycle.md).

## P2-M4 feature milestones and checkpoints

- **F03 Workout Adjustment:** [F03 closure checklist](p2-m4-f03-closure-checklist.md) & [F03 Mobile acceptance report](f03-mobile-acceptance-report-20261103.md).
- **F04 Progress Summarization:** [F04 readiness report](f04-progress-readiness-report.md) & [F04 closure checklist](p2-m4-f04-closure-checklist.md) — *Checkpoint status:* **OPEN / UNDER VERIFICATION (CHƯA ĐÓNG CHECKPOINT)** (128 Backend tests PASS across 9 Surefire XML reports, 57 Mobile tests PASS across 4 targeted suites, 9 FastAPI tests PASS, 40 contract fixtures PASS, 13 live Android runtime screenshots including verified GUI backend connection disruption & retry recovery, decoupled readback source authority verification with fail-closed security, strict timezone preservation on refresh, and PostgreSQL mutation freshness evidence; awaiting D06/OD-3 specialist review).

## Result boundaries

INFORMATION has no application action. A validated PROPOSAL becomes a recommendation with the domain's responsible decision maker. ESTIMATE remains a Nutrition draft and uses Food Confirmation, not recommendation Apply. Operational Run state is separate from result type and reason code; see matrix section 1.6. These result labels are the Phase 2 approved design vocabulary, not additional database enum values.
