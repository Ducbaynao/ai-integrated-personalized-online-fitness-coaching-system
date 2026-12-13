# Development guide

This section explains how to run, understand, plan, change, and verify the monorepo.

- [Development setup](setup.md)
- [GymStar Metro QA for Web and Expo Go](metro-qa.md)
- [Mobile Expo SDK 58 upgrade and verification — 03/12/2026](mobile-sdk-58-upgrade-20261203.md)
- [PR #215 Mobile main adoption handoff — 03/12/2026](pr-215-mobile-main-adoption-20261203.md)
- [Project structure](project-structure.md)
- [Phase 1 implementation plan](phase-1-implementation-plan.md)
- [Phase 2 implementation plan — APPROVED](phase-2-implementation-plan.md)
- [Fitness Agent upgrade roadmap — PROPOSED](../08-ai/agent-upgrade-roadmap.md)
- [Fitness Agent implementation backlog and progress](agent-upgrade-progress.md)
- [Mở rộng agent theo workflow — roadmap](agent-workflow-extension-roadmap.md)
- [Mở rộng agent theo workflow — inventory (WF-01)](agent-workflow-extension-inventory.md)
- [Mở rộng agent theo workflow — gói quyết định & scope (WF-04)](agent-workflow-extension-decisions.md)
- [Mở rộng agent theo workflow — tiến độ và nhật ký](agent-workflow-extension-progress.md)
- [Mở rộng agent theo workflow — checklist nghiệm thu](agent-workflow-extension-acceptance.md)
- [IMAGE-001 nhận diện bài tập từ ảnh — roadmap và protocol](../08-ai/exercise-image-recognition-roadmap.md)
- [IMAGE-001 tiến độ, kiểm thử và so sánh LLM](exercise-image-recognition-progress.md)
- [Fitness Agent pause checkpoint — 27/11/2026, chưa merge](agent-upgrade-pause-checkpoint-2026-11-27.md)
- [F12 Phase 2 Coaching QR — Dev A; approved scope, implementation PLANNED](features/phase-2-dev-a-coaching-qr.md)
- [Testing guide](testing-guide.md)
- [B03 Coaching Relationship and Coaching Period decisions](features/03-coaching.md)
- [B06 Planned Workout occurrence decisions — APPROVED](features/06-schedule.md)
- [B07 Basic Nutrition first-slice decisions — APPROVED](features/07-nutrition.md)
- [B08 Chat and In-App Notification first-slice decisions — APPROVED](features/08-chat-notification.md)

Before changing code, read the repository `AGENTS.md` and any component-specific instructions. A feature change is incomplete when it changes a business rule but leaves the corresponding documentation, contract, migration, or test outdated.

## Engineering rules

- Keep the backend modular monolith until measured evidence supports extraction.
- Keep business logic out of controllers.
- Do not expose persistence entities in external APIs.
- Do not access another module's repository directly.
- Use Flyway for every persistent schema change.
- Preserve history and effective versions instead of overwriting strategic data.
- Add tests for authority, lifecycle, history, missing data, and failure paths.
- Use structured logs and stable error codes without leaking sensitive data.
