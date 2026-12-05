# Admin GymStar — inventory trước triển khai (03/12/2026)

Base `37184d6`; QA source `f42ecdd`. New worktree isolated from dirty integration and chat PRs. This is a source inventory, not browser acceptance. New Admin design extends GymStar; prototype has no Admin HTML.

## Route → component → action/API → service → permission → lifecycle → tests

| ID | Route | Component | API client | Service | Authorization | Lifecycle | Tests |
|---|---|---|---|---|---|---|---|
| AD-01 | / | DashboardPage | userAdminApi; supportApi; moderationApi; aiRunApi | Dashboard/User queries; queue services | Active ADMIN for summary; per-widget permission | Read-only live counts | DashboardPage.test.tsx |
| AD-02 | /users; /users/:id | UserListPage; UserDetailPage | userAdminApi | AdminUserQueryService; AdminUserLifecycleService | Active ADMIN reads; USER_SUSPEND / USER_DISABLE / SESSION_REVOKE / USER_ROLE_MANAGE writes | suspend/restore/disable/logout/role; reason + step-up; self/last-admin guard | UserPages; AdminUserLifecycleIntegration |
| AD-03 | /trainer-applications; /:id | TrainerApplication* | trainerApplicationApi | TrainerApplicationReviewService | ADMIN + TRAINER_VERIFY | decision, documents/certificates; verification separate from activity | TrainerApplicationPages; TrainerApplicationIntegration |
| AD-05 | /exercises; /new; /:id; /:id/edit | Exercise* | exerciseApi | Exercise catalog services | ADMIN + CATALOG_MANAGE | DRAFT edit; ACTIVE; ARCHIVED; canonical replacement retains history | ExerciseCatalog; ExerciseDetail; ExerciseDraft; ExerciseCatalogIntegration |
| AD-16 | /nutrition/catalog | NutritionCatalogPage | nutritionCatalogApi | NutritionCatalogService | ADMIN + CATALOG_MANAGE | draft/publish/revision/retire; food-log snapshots | nutritionCatalogApi; NutritionCatalogIntegration |
| AD-06 | /knowledge; /:documentId | Knowledge* | knowledgeApi | ContentImportService; ContentLifecycleService; KnowledgeQueryUseCase | ADMIN reads per existing policy; IMPORT / REVIEW / PUBLISH per action | import/process/review/publish/archive; active immutable | KnowledgePages; Knowledge governance integration |
| AD-07 | /ai/operations; /ai/runs/:id | AiOperationsPage; AiRunDetailPage | aiRunApi | AdminAiRunQueryService | ADMIN reads per current service/controller; configuration separate | operational run states; no live apply | AiOperationsPage; AI integration |
| AD-10 | /support-cases; /:caseId | SupportCase* | supportApi | SupportCaseService | ADMIN + SUPPORT_MANAGE | OPEN/IN_PROGRESS/WAITING_USER/RESOLVED/CLOSED; owner/notes/history | SupportModerationAuditPages; Support integration |
| AD-09 | /moderation-cases; /:caseId | ModerationCase* | moderationApi | ModerationCaseService | ADMIN + MODERATION_MANAGE | status/action/evidence; sensitive sanctions step-up | SupportModerationAuditPages; Moderation integration |
| AD-10 | /data-corrections | DataCorrectionListPage | dataCorrectionApi | DataCorrectionService | ADMIN + DATA_CORRECTION_EXECUTE + scoped privileged grant | support case + validation + before/after + step-up + audit | SupportModerationAuditPages; DataCorrection integration |
| AD-11 | /privileged-access; persistent shell banner | PrivilegedAccessPage; PrivilegedAccessBanner | privilegedAccessApi | PrivilegedAccessService | ADMIN + PRIVILEGED_ACCESS_MANAGE | time-bound scope, reason, expiry, revoke | SupportModerationAuditPages; PrivilegedAccess integration |
| AD-14 | /audit-logs | AuditLogListPage | auditApi | Audit query service | ADMIN + AUDIT_VIEW | read-only list/detail; no edit/delete | SupportModerationAuditPages; Audit integration |
| AD-13 | /operations/jobs (gap) | OperationsPage | NEW operationsApi | NEW source-module projections + administration service | ADMIN + SYSTEM_CONFIG_MANAGE | knowledge processing lifecycle read only; worker retry remains automatic | NEW operations tests |
| AD-13 | /operations/deliveries (gap) | OperationsPage | NEW operationsApi | NEW notification projection | ADMIN + SYSTEM_CONFIG_MANAGE | delivery metadata; no notification body/recipient/device/provider secrets | NEW operations tests |
| AD-13 | /operations/media (gap) | OperationsPage | NEW operationsApi | NEW media projection | ADMIN + SYSTEM_CONFIG_MANAGE | scan state aggregates only; no private objects/downloads | NEW operations tests |
| AD-15 | /configuration (currently embedded in AI) | ConfigurationPage | aiRunApi | AiFeatureControlService | ADMIN + SYSTEM_CONFIG_MANAGE; tighten mutation to approved permission policy | F01 switch; reason, expected state conflict, step-up, audit | NEW configuration/security tests |
| AUTH | /login; refresh/logout/step-up | LoginPage; AuthProvider; ProtectedRoute | authApi; apiClient; userAdminApi | Auth and AdminStepUp services | active ADMIN shell; action permissions per server | rotation/revocation/session cleanup | AuthFoundation; apiClient |

## Classification and removal decision

1. Keep/redesign every existing business surface above.
2. Move the F01 configuration panel out of the AI explorer into Configuration; retain its endpoint and deep-link from AI. No duplicate switch.
3. Backend tables/workers exist for knowledge processing and notification delivery; UI/authorized projections missing. Add read-only vertical slices. Private media governance uses aggregate scan status, never bulk private evidence.
4. Correction currently executes from a raw form without preview; move execution to a dedicated route with authorized preview and validation before commit if implementable.
5. Remove Vite/React starter assets and FitCoach labels only after caller search. Remove no endpoint: authenticated/internal callbacks, job consumers and Mobile use are supported.
6. Generic job retry/cancel, integration incident management, generic flags/role editor have no approved per-command lifecycle contract; preserve workers/config mechanisms, document specific gaps instead of fake controls.

## Source endpoint ledger

All Admin controller mappings below are retained. Per-method permission validation may live in application services; the table above records the domain policy. OpenAPI and all Mobile/Trainer/AI/internal consumers remain intact.

| Controller | Method | Path | Handler |
|---|---|---|---|
| AdminAuthController | POST | `/api/v1/admin/auth/step-up` | issueStepUp |
| AdminDashboardController | GET | `/api/v1/admin/dashboard/summary` | getSummary |
| AdminUserController | GET | `/api/v1/admin/users` | listUsers |
| AdminUserController | GET | `/api/v1/admin/users/{userId}` | getUserDetail |
| AdminUserController | POST | `/api/v1/admin/users/{userId}/suspend` | suspendUser |
| AdminUserController | POST | `/api/v1/admin/users/{userId}/restore` | restoreUser |
| AdminUserController | POST | `/api/v1/admin/users/{userId}/disable` | disableUser |
| AdminUserController | POST | `/api/v1/admin/users/{userId}/force-logout` | forceLogoutUser |
| AdminUserController | POST | `/api/v1/admin/users/{userId}/roles` | changeUserRole |
| AdminPrivilegedAccessController | GET | `/api/v1/admin/privileged-access` | listRequests |
| AdminPrivilegedAccessController | GET | `/api/v1/admin/privileged-access/active` | getActiveRequest |
| AdminPrivilegedAccessController | GET | `/api/v1/admin/privileged-access/{requestId}` | getRequest |
| AdminPrivilegedAccessController | POST | `/api/v1/admin/privileged-access` | requestAccess |
| AdminPrivilegedAccessController | POST | `/api/v1/admin/privileged-access/{requestId}/revoke` | revokeAccess |
| AdminAiFeatureController | GET | `/api/v1/admin/ai/features/f01` | getF01Status |
| AdminAiFeatureController | POST | `/api/v1/admin/ai/features/f01/toggle` | toggleF01 |
| AdminAiRunQueryController | GET | `/api/v1/admin/ai/runs` | listRuns |
| AdminAiRunQueryController | GET | `/api/v1/admin/ai/runs/{runId}` | getRunDetail |
| AdminAuditController | GET | `/api/v1/admin/audit-logs` | searchAuditLogs |
| AdminAuditController | GET | `/api/v1/admin/audit-logs/{id}` | getAuditLogEntry |
| AdminContentController | POST | `/api/v1/admin/content/knowledge/import` | importCorpus |
| AdminContentController | POST | `/api/v1/admin/content/knowledge/versions/{versionId}/review` | reviewVersion |
| AdminContentController | POST | `/api/v1/admin/content/knowledge/versions/{versionId}/publish` | publishVersion |
| AdminContentController | POST | `/api/v1/admin/content/knowledge/versions/{versionId}/archive` | archiveVersion |
| AdminContentController | GET | `/api/v1/admin/content/knowledge/documents` | listDocuments |
| AdminContentController | GET | `/api/v1/admin/content/knowledge/documents/{documentId}` | getDocument |
| AdminContentController | GET | `/api/v1/admin/content/knowledge/documents/{documentId}/versions` | listVersions |
| AdminContentController | GET | `/api/v1/admin/content/knowledge/versions/{versionId}` | getVersion |
| AdminExerciseController | GET | `/api/v1/admin/exercises` | search |
| AdminExerciseController | GET | `/api/v1/admin/exercises/metadata` | metadata |
| AdminExerciseController | GET | `/api/v1/admin/exercises/{exerciseId}` | detail |
| AdminExerciseController | POST | `/api/v1/admin/exercises` | create |
| AdminExerciseController | PUT | `/api/v1/admin/exercises/{exerciseId}` | update |
| AdminExerciseController | POST | `/api/v1/admin/exercises/{exerciseId}/activate` | activate |
| AdminExerciseController | POST | `/api/v1/admin/exercises/{exerciseId}/archive` | archive |
| AdminExerciseController | PUT | `/api/v1/admin/exercises/{exerciseId}/canonical-replacement` | setCanonicalReplacement |
| AdminExerciseController | GET | `/api/v1/admin/exercises/{exerciseId}/canonical-replacement/preview` | canonicalReplacementPreview |
| AdminModerationController | GET | `/api/v1/admin/moderation-cases` | searchModerationCases |
| AdminModerationController | POST | `/api/v1/admin/moderation-cases` | createModerationCase |
| AdminModerationController | GET | `/api/v1/admin/moderation-cases/{caseId}` | getModerationCaseDetail |
| AdminModerationController | POST | `/api/v1/admin/moderation-cases/{caseId}/status` | updateStatus |
| AdminModerationController | POST | `/api/v1/admin/moderation-cases/{caseId}/actions` | performAction |
| AdminSupportCaseController | GET | `/api/v1/admin/support-cases` | searchSupportCases |
| AdminSupportCaseController | POST | `/api/v1/admin/support-cases` | createSupportCase |
| AdminSupportCaseController | GET | `/api/v1/admin/support-cases/{caseId}` | getSupportCaseDetail |
| AdminSupportCaseController | POST | `/api/v1/admin/support-cases/{caseId}/status` | updateStatus |
| AdminSupportCaseController | POST | `/api/v1/admin/support-cases/{caseId}/assign` | assignCase |
| AdminSupportCaseController | POST | `/api/v1/admin/support-cases/{caseId}/notes` | addNote |
| AdminDataCorrectionController | GET | `/api/v1/admin/data-corrections` | searchCorrections |
| AdminDataCorrectionController | GET | `/api/v1/admin/data-corrections/{correctionId}` | getCorrection |
| AdminDataCorrectionController | POST | `/api/v1/admin/data-corrections` | executeCorrection |
| AdminTrainerApplicationController | GET | `/api/v1/admin/trainer-applications` | getApplications |
| AdminTrainerApplicationController | GET | `/api/v1/admin/trainer-applications/{applicationId}` | getApplicationDetail |
| AdminTrainerApplicationController | POST | `/api/v1/admin/trainer-applications/{applicationId}/decisions` | decideApplication |
| AdminTrainerApplicationController | GET | `/api/v1/admin/trainer-applications/{applicationId}/documents` | getApplicationDocuments |
| AdminTrainerApplicationController | GET | `/api/v1/admin/trainer-applications/{applicationId}/documents/{mediaId}/download` | downloadApplicationDocument |
| AdminTrainerApplicationController | GET | `/api/v1/admin/trainer-applications/{applicationId}/certificates` | getApplicationCertificates |

## Consumer check

Repository search covers `apps/admin-web/src/services`, `apps/mobile`, `services/ai`, backend schedulers/internal controllers and `contracts/openapi/openapi.yaml`. No obsolete endpoint established. Keep compatibility; no schema/data deletion. Details/tests/browser/runtime evidence will be appended after execution.

## Implementation decisions after review

- All existing Admin endpoints retained. F01 toggle is no longer duplicated in the explorer; its path is retained and its request now requires reason, expected state/time and step-up. All supported callers/tests updated. Knowledge publish now requires reason, reviewed hash and step-up; all repository HTTP callers updated.
- New read-only APIs: operational source projections and nutrition server pagination; new preview API shares correction validation and rechecks snapshot at execution.
- Additive repeatable Flyway reference data creates OPERATIONS_ADMIN → SYSTEM_CONFIG_MANAGE only; no existing user gets this role automatically. This avoids taking unmerged chat migrations as the Admin PR base. The already exercised clone retains its earlier V77 artifact/history; main QA will retain its V76 schema plus repeatable data bootstrap. No history is deleted or repaired.
- Removed unused React/Vite/hero starter assets after zero-caller search; replaced starter favicon/branding. Audit role filter was removed because backend never consumed it; supported actor/time filters replace it.
- Deferred: manual job retry/cancel (no authorized lifecycle command), generic incident management/rollout/secrets editor (no supported release contract), coaching edits/private bulk inspection (outside Admin authority), AI live replay/apply (prohibited). No placeholder route is supplied for these.

## Added endpoint ledger

| Method/path | Owning service/port | Effective permission | Lifecycle and verification |
|---|---|---|---|
| GET `/admin/operations/{jobs,deliveries,media,health}` | Administration → Content/Notification/Media query ports; health indicators | Active ADMIN + SYSTEM_CONFIG_MANAGE | Metadata only, bounded paging/filter; AdminOperationsIntegrationTest + clone API |
| GET `/admin/nutrition/catalog/foods/page` | NutritionCatalogService | Active ADMIN + CATALOG_MANAGE | Search/status/server pagination; unknown nutrients remain null; AdminOperationsIntegrationTest |
| POST `/admin/data-corrections/preview` | DataCorrectionUseCase / DataCorrectionService | DATA_CORRECTION_EXECUTE + actor-owned, unexpired scoped grant + matching support requester | Read source under lock, validate, audit preview; no domain mutation; AdminSupportModerationAuditIntegrationTest |
| POST `/admin/data-corrections` (retained) | DataCorrectionService | Same scope + DATA_CORRECTION step-up | Existing measurement supersession/history; new reviewed snapshot detects source conflict/replay |
| POST `/admin/ai/features/f01/toggle` (retained) | AdminAiFeatureChangeService | Active ADMIN + SYSTEM_CONFIG_MANAGE + step-up | Serialized expected state/time, reason, atomic audit; AdminOperationsIntegrationTest |
| POST `/admin/content/knowledge/versions/{id}/publish` (retained) | GovernedKnowledgePublicationService → existing content lifecycle | Active ADMIN + KNOWLEDGE_PUBLISH + step-up | Reviewed hash, row lock, existing specialist/readiness/outbox checks, reason/audit; AdminP2M2IntegrationTest |

Paths above are relative to `/api/v1`. DTO-to-command mapping keeps new application facades independent of web request classes. Existing read policies for ADMIN-only dashboard/users/AI/knowledge are retained; mutation buttons and governed route entries use effective permissions. No existing user receives the new operations role through migration.


## Unsupported legacy controls removed after final review

Support `category` is accepted by its legacy request DTO but never persisted; its create control and unused query parameter were removed, while the DTO field remains documented as deprecated compatibility input. Moderation search never consumed `targetType`, and cases are projected as USER subjects. The ignored filter and POST/COMMENT create choices were removed. The Admin UI now creates user cases and stores the actual opening reason in the action timeline. Extra opening notes are not offered because that legacy request path chooses notes instead of reason.

CONTENT_REMOVAL only appends a moderation action and has no content-domain removal command. Its UI option is removed; the existing API action code remains documented as record-only compatibility behavior. NO_ACTION is labelled as a recorded decision and does not claim to close a case. Account sanctions appear only with the corresponding USER_SUSPEND/USER_DISABLE permission and a user subject. Summaries return no invented violation when resolution is absent; the UI shows the actual resolution and opening timeline. No endpoint or historical action row is deleted.


## ADM216 follow-up — 04/12/2026

Knowledge review/publish/archive deliberately consume empty200 success; the transport supports explicit void (including204), while JSON-required endpoints reject missing/malformed bodies. Errors/non-2xx remain errors. Post-commit invalidation includes document/list/versions/version caches. Failed readback locks stale decisions and offers only read-only reconciliation, not a repeated command. Published is not indexed/retrieval-ready. Existing auth logout explicitly consumes void204; active privileged grant explicitly allows absent204.

Moderation wire lifecycle is OPEN→IN_REVIEW/RESOLVED/CLOSED, IN_REVIEW→RESOLVED/CLOSED, RESOLVED→CLOSED; CLOSED has no outgoing transition. Resolution is optional and retained when blank/omitted; resolvedAt retains the first terminal timestamp. UI/filter/types/OpenAPI/service agree, with optimistic current-status update guarding competing changes. Obsolete frontend states/notes are not compatibility aliases and strict unknown-property validation remains. NO_ACTION and sanctions remain separate append-only decisions with unchanged permission/step-up. No historical data rewrite or migration.

History actor/target uses the existing semantic muted token (no global token change); status and optional resolution have visible associated labels/help/error descriptions. Runtime computed contrast must be checked on the actual surface. Source/tests do not prove Browser acceptance; latest evidence is outside Git in qa-reports/20261204-admin-findings-1796353292999. Earlier results above remain historical.
