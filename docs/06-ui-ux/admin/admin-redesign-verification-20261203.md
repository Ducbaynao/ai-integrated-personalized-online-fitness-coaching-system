# GymStar Admin verification — 2026-12-03

## Scope and source

Branch `codex/gymstar-admin-redesign-20261203`, based on main `37184d626bc012b2d46be4d7b9a4ac4b25af6d0f`. This is an independent Admin PR, not part of chat PRs #213/#214. [Inventory and endpoint decisions](admin-inventory-20261203.md) contains the surface and API ledger. The original GymStar prototype and dirty integration checkout were not edited.

Six navigation groups: Tổng quan; Người dùng & HLV; Nội dung; Hỗ trợ & Kiểm duyệt; Vận hành; Bảo mật & Cấu hình. Operations is one workspace with health/jobs/deliveries/media tabs. New dedicated correction editor and F01 configuration use actual backend commands. Existing exercise, trainer, user, knowledge, support, moderation, privileged access and audit workflows remain connected.

## Local automated checks

- Frontend: 177 tests / 25 files pass; typecheck, build and lint pass. Vite reports a 557 KB main chunk; splitting remains a performance follow-up. Existing draft-page jsdom navigation/act warnings are not browser evidence.
- Backend: 104 relevant integration/unit tests passed across AdminOperationsIntegrationTest (5), AdminP2M2IntegrationTest (16), AdminSupportModerationAuditIntegrationTest (28), ContentManagementIntegrationTest (5), AiKnowledgeRetrievalIntegrationTest (16), AdminAiControllersUnitTest (7), AdminAiRunQueryServiceUnitTest (6), AdminTrainerApplicationControllerUnitTest (21). The governance subset (28 tests) also passed after final DTO-to-command cleanup; CI must be checked on the submitted head.
- OpenAPI lint valid; UX documentation validator passes 18 required documents. No existing endpoint removed. Added repeatable role bootstrap assigns no existing user.

## Clone API checks

API target `127.0.0.1:18785`, database `gymstar_followup_candidate_20261202`; actor was verified through `/users/me` before writes. Dedicated synthetic fixture user was used, never the protected project owner.

API PASS: all four operations sources with pagination and a limited ADMIN denied (403); F01 step-up, stale replay 409, original state restored; correction preview with no domain write, apply, replay 409 and exactly one saved history record; support assignment and event timestamps/notes; moderation warning; trainer application rejection; exercise draft/edit/activate/archive; synthetic food draft/publish/revise/retire with null distinct from zero; approved WHO derivative import/review/publish/archive; sensitive audit readback; privileged grant revoked after use. Food fixture is explicitly marked QA synthetic and retired on clone; it is not real USDA provenance. The knowledge source is a real existing approved derivative; no fabricated review/readiness was introduced.

Evidence outside git: `../qa-reports/admin-redesign-api-flows.json`, `admin-redesign-browser-fixtures.json`, `admin-redesign-account-clone.json`, frontend/backend logs and runtime manifests. These contain identifiers and results, not passwords/tokens. Private local credential/config files are not staged.

## Browser observations and limitation

Observed in real Chrome before browser access became unavailable: requested account login, real dashboard queues, user search/detail, trainer list, exercise list, nutrition form, knowledge import panel, AI explorer, operations jobs/deliveries/media. At 390 px, media page had no document overflow; drawer Escape restored focus. Dashboard/user list were visually inspected at desktop width. Support create and OPEN → IN_PROGRESS were exercised on a dedicated clone fixture.

Browser inspection found support events rendered `Invalid Date` and omitted notes because frontend field names differed from the real DTO. Source, contract and a regression test now use `occurredAt`, `note`, `actorId`, `metadataJson`. This correction still requires a final browser recheck.

NOT RUN / BLOCKED in final real browser: final 1280/1024/768 viewport matrix, latest health tab and nutrition layout, limited actor direct URLs, logout/reload/session-expiry, full sensitive/business write journeys and final QA-account login. Local browser control reports “Local browser access is unavailable for this chat”. API and unit results are not substituted for these checks. Do not mark this work fully accepted until these checks can run. No final screenshots were saved; earlier tool images alone are not delivered evidence.

## Self-review changes

Fixed permission-based route/menu visibility, self-target lifecycle controls, real pending HLV status, scoped query/cache keys, support timestamp/notes contract mismatch, stale AI request-type options, table overflow/toolbar overlap, focus-managed dialogs, correction source review invalidation, configuration serialization/conflict/replay, JSON-safe audit reasons, publish step-up/hash guard and private AI error/validator text redaction. New food drafts clear the previous selection’s provenance/nutrients; catalog navigation is disabled while a write is pending. Publish success no longer claims immediate retrieval readiness before indexing.

Retained/deferred: existing authority/history/private-storage/scanner protections; all existing endpoints; manual retry/cancel and generic incident/secret/rollout editors require real domain commands/contracts before UI is added. No placeholder routes represent those deferred capabilities. No coaching edits or AI result apply/replay were introduced.

## Owner QA checklist

1. Open local Admin at `http://127.0.0.1:5173/login`; sign in with the requested QA account and supplied password.
2. Inspect six navigation groups, desktop collapse and mobile drawer; visit each work queue and operations tab; test filtering/pagination.
3. Use the clone fixture environment for any write testing. Inspect preview/before/after/audit, step-up, stale conflicts and permission denial. Do not use the protected owner for these actions.
4. Complete the blocked browser matrix before acceptance. Review the independent Admin PR and CI at its exact head; do not merge automatically.

Runtime/account/PR final identifiers are recorded in the local handoff JSON and the PR description after launch. Original QA database is not reset, restored or seeded; only the explicitly requested new QA account is provisioned there through official APIs.

## Full-CI finding and correction

The first full backend run executed 2,267 tests and found 16 failures in historical migration checkpoints and the isolated backup/restore drill. The new repeatable Flyway migration correctly has a null `version`; the old “latest schema version” readers incorrectly selected that newest repeatable history row. Checkpoint assertions and backup/restore metadata now select the latest successful non-null version, preserving the distinction between versioned schema and repeatable reference data. No migration history is deleted or repaired. Backup/restore verification remains enabled; the isolated V59 drill explicitly checks the manifest schema version. The affected local migration/drill subset now passes (41 tests, including the staged-role upgrade, strict V62 validation and isolated restore). Initial Windows resource failures were rerun with a smaller JVM heap and the temporary candidate API stopped; the backup/restore drill then passed on an isolated database/storage fixture. Full CI must still pass on the final head before reporting green.


The role bootstrap uses a stable checksum and idempotently creates the existing SYSTEM_CONFIG_MANAGE reference permission if absent, then links OPERATIONS_ADMIN. This also handles V15 → V16 staging before that permission normally appears. Standalone Flyway validation remains strict. An earlier timestamp-based reapply attempt was rejected by the full suite’s explicit V62 validation and was replaced, without ignoring pending migrations or disabling validation. The staged-upgrade regression verifies one permission link, unchanged existing-account membership and successful standalone validation.


A final controller/service comparison removed ignored support-category and moderation-target controls, unsupported POST/COMMENT creation and record-only content removal from the UI. NO_ACTION no longer claims to close the case. Moderation account actions use their effective account permissions, and summary text uses actual resolution instead of an invented violation. Regression tests cover these controls and the real create-response projection. Compatibility request fields/action codes/endpoints are retained and documented in the inventory/contract.


## ADM216 follow-up — 04/12/2026

Knowledge review/publish/archive deliberately consume empty200 success; the transport supports explicit void (including204), while JSON-required endpoints reject missing/malformed bodies. Errors/non-2xx remain errors. Post-commit invalidation includes document/list/versions/version caches. Failed readback locks stale decisions and offers only read-only reconciliation, not a repeated command. Published is not indexed/retrieval-ready. Existing auth logout explicitly consumes void204; active privileged grant explicitly allows absent204.

Moderation wire lifecycle is OPEN→IN_REVIEW/RESOLVED/CLOSED, IN_REVIEW→RESOLVED/CLOSED, RESOLVED→CLOSED; CLOSED has no outgoing transition. Resolution is optional and retained when blank/omitted; resolvedAt retains the first terminal timestamp. UI/filter/types/OpenAPI/service agree, with optimistic current-status update guarding competing changes. Obsolete frontend states/notes are not compatibility aliases and strict unknown-property validation remains. NO_ACTION and sanctions remain separate append-only decisions with unchanged permission/step-up. No historical data rewrite or migration.

History actor/target uses the existing semantic muted token (no global token change); status and optional resolution have visible associated labels/help/error descriptions. Runtime computed contrast must be checked on the actual surface. Source/tests do not prove Browser acceptance; latest evidence is outside Git in qa-reports/20261204-admin-findings-1796353292999. Earlier results above remain historical.
