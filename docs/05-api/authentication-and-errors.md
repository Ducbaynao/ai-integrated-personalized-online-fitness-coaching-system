# Authentication authorization and errors

## Authentication

The initial identity flow uses email/password and returns short-lived Access Token plus rotatable Refresh Token. Refresh tokens are stored, rotated, revoked, and bound to session/device policy as appropriate. Future Google, Apple, or Facebook login must map to the same User Account model.

### M1B session behavior

**Account auth cutoff (local checkpoint):** Every new bearer-token authentication checks
the JWT signature/issuer/expiry and reads the current Account status from PostgreSQL,
without an ACTIVE-status cache. A token issued before a committed transition away
from `ACTIVE` receives `401 UNAUTHORIZED` on the next HTTP request, including export
and attachment download; the same decoder protects the Chat WebSocket handshake.
Refresh of a non-ACTIVE account remains `401 INVALID_REFRESH_TOKEN` and revokes its
remaining refresh tokens. This revocation and its security event commit despite the
`InvalidRefreshTokenException` response; a database write failure rolls the transaction
back and returns a server error instead. Login with correct credentials remains
`403 ACCOUNT_UNAVAILABLE`.
Login and refresh re-read Account status under a PostgreSQL shared row lock before
issuing a token pair; a concurrent disable update either waits for issuance to
commit or wins first, in which case issuance is rejected. The lock is held only
for the session transaction, not for later API requests.
Public requests without a bearer token and internal service authentication are not
subject to a user-account lookup. A request authenticated before the disable commit,
or bytes already sent by a stream, cannot be recalled; the export stream additionally
rechecks Account and Chat authority between chunks. Account erasure and retention
policy are separate, unimplemented work. The current Account API has no transition from
`DISABLED` back to `ACTIVE` (email confirmation only activates `PENDING_VERIFICATION`).
Do not introduce reactivation without defining session invalidation: the current
status-only JWT check is not a permanent revocation marker for a previously issued
access token if an operator changes the database status back to `ACTIVE` before expiry.

- `POST /auth/sessions` accepts an email, password, and optional device name. Only an `ACTIVE` account can create a session.
- Access tokens are signed HS256 JWTs containing the issuer, User ID subject, issue/expiry timestamps, token ID, email, and the roles currently available to the account. The default access-token lifetime is 15 minutes.
- Refresh tokens are opaque 256-bit random values. The raw value is returned only in the successful response; PostgreSQL stores only its SHA-256 hash. The default lifetime is 30 days.
- `POST /auth/token-refreshes` atomically revokes the presented token and creates a linked replacement. A concurrent loser or replay of an already-revoked token revokes all still-active refresh tokens for that User and records a critical security event.
- Unknown email and wrong password return the same `401 INVALID_CREDENTIALS` response. A dummy BCrypt comparison is performed for an unknown account to reduce timing-based account discovery.
- Correct credentials for a non-active account return `403 ACCOUNT_UNAVAILABLE`. Invalid, expired, or revoked refresh credentials return `401 INVALID_REFRESH_TOKEN`.
- M1B's token-pair response includes the contract's current-user projection published by the `user` module:
  - Active roles come from PostgreSQL (`fitness.user_roles` where `revoked_at IS NULL`).
  - Capabilities are derived from active roles, profile existence (`hasStudentProfile`, `hasTrainerProfile`), and the canonical coaching eligibility policy (`canCoach` evaluates account active status, active TRAINER role, trainer profile existence, active status, verification status `VERIFIED`, activity status `ACTIVE`, and policy restriction).
  - User settings come from PostgreSQL (`fitness.user_settings`); missing optional settings fall back to defaults according to the API contract (`weekStartsOn = 1`, `measurementSystem = 'METRIC'`, empty preferences).
  - Malformed or non-object persisted settings JSON is treated as a server/data integrity failure, not silently accepted as missing settings.
- Logout is implemented in Milestone M1C.

### M1C session logout behavior

- `DELETE /auth/sessions` accepts a `LogoutRequest` (`refreshToken`) and requires an authenticated Bearer JWT access token. Unauthenticated or invalid token requests return `401 UNAUTHORIZED` (or `AUTH_TOKEN_EXPIRED`). The User ID is derived exclusively from the verified JWT subject.
- **Idempotent Revocation**: Atomically revokes the presented active refresh token belonging to the authenticated User by setting `revoked_at` and `revoke_reason = 'LOGOUT'`. Successful revocation returns HTTP `204 No Content`.
- **Safe Ownership & Non-Enumeration**: If the presented refresh token does not exist, belongs to another user, is already revoked, or is expired, the endpoint returns HTTP `204 No Content`. The server never revokes another user's token and never reveals whether an unknown or cross-user token exists. When a presented token belongs to another user, a security event (`LOGOUT_TOKEN_OWNER_MISMATCH`, severity `MEDIUM`) is recorded for the authenticated caller without exposing cross-user identifiers or token details.
- **Repeated & Concurrent Idempotency**: Subsequent or concurrent logout requests for the same token return HTTP `204 No Content`. Only the first successful revocation mutates the database row and emits the `SESSION_REVOKED` audit record and `SESSION_LOGOUT` security event; subsequent calls perform 0 row updates and omit duplicate audit entries.
- **Targeted Scope & Session Isolation**: The logout operation itself revokes strictly the presented session (the single refresh token passed in `LogoutRequest`). Other sessions and devices belonging to the user remain active immediately after self-service single-session logout. Multi-device user self-service logout remains deferred, whereas administrative multi-session force-revocation is implemented in Milestone M8 / A05 (see below).
- **Replay Protection vs. Immediate Session State**: Refresh tokens revoked via logout cannot be refreshed. If an adversary or faulty client later attempts to use that already-revoked token at `POST /auth/token-refreshes`, that subsequent request triggers the existing M1B token-reuse policy: all remaining active refresh tokens for that user are revoked with reason `REUSE_DETECTED`, and a critical security event `REFRESH_TOKEN_REUSE` is recorded. In normal operation where the revoked token is discarded, other sessions remain active indefinitely until their own expiration or logout.
- **Stateless Access Token Lifecycle**: Access tokens are signed HS256 JWTs without a server-side token blacklist. Logout of one session does not revoke its already-issued access token before expiry, but every new authenticated request also requires the account to remain `ACTIVE`. Clients clear locally stored access and refresh tokens after HTTP `204 No Content`.

### Current User profile and settings (M1)

- `GET /users/me` requires an authenticated Bearer JWT access token. Unauthenticated requests or invalid tokens return `401 UNAUTHORIZED`. The User ID is derived exclusively from the verified JWT subject.
- **Contract Projection**: Returns `CurrentUserResponse` combining user account identity (`id`, `email`, `displayName`, `status`, `preferredLocale`, `timezone`, `emailVerifiedAt`, `createdAt`, `phoneNumber`), active roles (`fitness.user_roles` where `revoked_at IS NULL`), capabilities (`hasStudentProfile`, `hasTrainerProfile`, and `canCoach` derived from the canonical coaching eligibility policy), and user settings.
- **Default Settings Fallback**: If the user does not yet have a record in `fitness.user_settings`, the query returns default contract settings (`weekStartsOn = 1`, `measurementSystem = 'METRIC'`, empty maps for `accessibilityPreferences` and `privacyPreferences`).
- `PATCH /users/me` accepts `UpdateCurrentUserRequest` with partial updates to mutable account profile attributes and settings. Requires at least one property (`minProperties: 1`).
- **Partial Update Semantics**:
  - Omitted fields in the request payload are preserved without modification.
  - An explicit `"phoneNumber": null` clears the phone number; omitting `phoneNumber` leaves the existing phone number unchanged.
  - Partial nested `settings` updates only specified fields while preserving existing persisted settings fields. If no prior settings record exists, missing fields are initialized with contract defaults.
  - Profile and settings updates are executed in a single atomic database transaction (`@Transactional`); any failure triggers a complete rollback.
  - Updates `updated_at` timestamps on modified rows.
  - Read-only fields cannot be altered: `email`, `status`, `roles`, `capabilities`, and coaching authority cannot be modified through this endpoint.
  - Returns the updated `CurrentUserResponse`.
- **Sensitive Data Redaction**: `phoneNumber` and `privacyPreferences` are treated as sensitive data and redacted (`[REDACTED]`) in all DTO, model, command, view, and logging string representations (`toString()`).

## Authorization layers

Endpoints enforce all relevant layers:

1. authenticated identity and valid session;
2. coarse role or permission;
3. capability state, such as verified/active Trainer;
4. object-level relationship or ownership;
5. Data Sharing Permission and time scope;
6. purpose/privileged access for sensitive Admin reads;
7. current domain state and decision authority;
8. source version/concurrency guard.

A frontend control is not authorization. Every request is checked on the server.

## Recommended status mapping

| Condition | HTTP status |
| --- | --- |
| Invalid input/field validation | `400` |
| Missing/invalid authentication | `401` |
| Authenticated but unauthorized | `403` |
| Resource not found or intentionally concealed | `404` |
| State/version/conflict violation | `409` |
| Business rule rejected with valid syntax | `422` where adopted consistently |
| Rate limit | `429` |
| Unexpected server failure | `500` |
| Upstream AI/provider unavailable | `502` or `503` according to failure |

## Stable error codes

Examples include:

- `AUTH_TOKEN_EXPIRED`, `AUTH_SESSION_REVOKED`;
- `TRAINER_NOT_ELIGIBLE`, `COACHING_RELATIONSHIP_NOT_ACTIVE`;
- `DATA_SCOPE_NOT_GRANTED`, `PRIVILEGED_ACCESS_REQUIRED`;
- `GOAL_PROPOSAL_ALREADY_DECIDED`, `STALE_GOAL_PROPOSAL`;
- `APPOINTMENT_TIME_CONFLICT`, `RESCHEDULE_REQUEST_EXPIRED`;
- `COACH_REQUIRED`, `WORKOUT_ALREADY_COMPLETED`;
- `MEASUREMENT_REJECTED`, `UNSUPPORTED_UNIT`;
- `NUTRITION_LOG_INCOMPLETE` when relevant as a warning/business condition;
- `AI_OUTPUT_INVALID`, `AI_RULE_BLOCKED`, `AI_CONTEXT_INSUFFICIENT`.

Errors should state what the caller can do next without revealing unrelated data. The `requestId` must correlate API, backend, AI-service, and operational logs.

## Rate limiting status

Rate limiting (`429 Too Many Requests`) and its accompanying `Retry-After` response header are fully defined in `contracts/openapi/openapi.yaml`. Active enforcement is assigned to Milestone M8 / infrastructure reverse proxy and Redis token-bucket rate limiter. For the M1A identity and email verification slice, 429 rate limiting remains deferred while the error contract and status mapping remain reserved.

## Email verification delivery status

In Milestone M1A, email verification delivery is implemented as follows:
- **Local Development**: The simulated email sender bean `DevelopmentVerificationEmailSender` requires explicit activation via the `dev` profile (`spring.profiles.active=dev`). It simulates verification dispatch without logging plaintext tokens.
- **Testing**: Test suites explicitly activate the `test` profile (`@ActiveProfiles("test")`), which provides a dedicated in-memory capturing adapter (`TestVerificationEmailSender`).
- **Production & Default Environments**: The default/production configuration does not register a fallback or dummy email sender. If a production-ready mail provider is not configured, Spring Boot will fail fast at startup to prevent silent message loss.
- **Post-Commit Delivery & Deferrals**: M1A dispatches verification emails post-commit to ensure transaction integrity. If dispatch fails, the system increments the Micrometer metric `auth.email.verification.delivery.failures` and logs a structured warning. External durable outbox delivery, persistent retry queues, and user-initiated resend workflows remain deferred beyond M1B. M1A/M1B are explicitly **not production-email-ready**.

## Admin Trainer Verification behavior (M1J)

Milestone M1J implements administrative review, approval, and rejection of trainer verification applications.

### Endpoints
- `GET /api/v1/admin/trainer-applications`:
  - Lists applications with optional `status` filter (defaults to `PENDING` queue).
  - Deterministic ordering: `submitted_at ASC, id ASC` (FIFO queue for administrative attention).
  - Pagination: `page` (0-indexed, default `0`), `size` (default `20`, maximum `100`).
  - Response contains page metadata (`items`, `page`, `size`, `totalItems`, `totalPages`).
- `GET /api/v1/admin/trainer-applications/{applicationId}`:
  - Detailed view of a single trainer application, exposing administrative review notes (`reviewNotes`), reviewer identity (`reviewedBy`), timestamps, attached certificates, and verification documents.
- `POST /api/v1/admin/trainer-applications/{applicationId}/decisions`:
  - Records verification decision (`APPROVE` or `REJECT`).
  - Validation: When `decision` is `REJECT`, `rejectionReason` is required and non-blank (max 2000 characters). When `decision` is `APPROVE`, `rejectionReason` must be null or omitted. `reviewNotes` is optional (max 2000 characters).

### Security and Authorization
- All endpoints enforce `@PreAuthorize("hasRole('ADMIN')")` at the controller layer.
- At the domain/service layer, `AdminTrainerVerificationService` verifies both:
  1. The authenticated account is in `ACTIVE` state in PostgreSQL (`AccountUnavailableException` -> `403 ACCOUNT_UNAVAILABLE`).
  2. The authenticated user has an active, non-revoked `ADMIN` role in `fitness.user_roles` (`AccessDeniedException` -> `403 ACCESS_DENIED`).
- Stale tokens with revoked roles or suspended accounts are rejected against the system of record.

### Concurrency and Transaction Boundary
- State transitions are strictly atomic within a `@Transactional` boundary.
- Concurrency protection combines row-level locking (`SELECT ... FOR UPDATE`) with conditional update (`UPDATE fitness.trainer_applications SET ... WHERE id = ? AND status = 'PENDING'`).
- If an application is not in `PENDING` state or another administrator decides it concurrently, the loser receives `409 TRAINER_APPLICATION_ALREADY_DECIDED`.
- State updates mutate `trainer_applications`, update `trainer_profiles` (`verification_status = VERIFIED` with `verified_at`/`verified_by`, or `REJECTED` with null verification timestamp), record immutable `trainer_application_status_history`, and emit `audit_logs` (`TRAINER_APPLICATION_APPROVED` or `TRAINER_APPLICATION_REJECTED`).
- Any failure during audit logging or downstream operations triggers a complete transaction rollback.

### Boundary and Decoupling Invariants
- Admin verification sets profile verification status only. It **never** creates coaching relationships and **never** directly grants coaching authority.
- `canCoach` remains derived from the canonical coaching eligibility policy: even an approved trainer cannot coach if their profile is inactive, their activity status is not `ACTIVE`, or their account is suspended.
- Administrative review notes (`reviewNotes`) are strictly confidential and never exposed to trainers via self-service endpoints (`GET /trainer-applications/me/current`).

## Admin Account Governance and Session Invalidation (M8 / A05)

Milestone M8 / A05 implements administrative account lifecycle governance, role management, and strict immediate session invalidation.

### Endpoints
- `GET /api/v1/admin/users`:
  - Lists users across all roles and account statuses with deterministic sorting (`created_at DESC, id DESC`).
  - Search filter `search` matches against `email`, `display_name`, and `phone_number`.
  - Filter `status` accepts `ACTIVE`, `SUSPENDED`, `DISABLED`, `PENDING_VERIFICATION`.
  - Filter `role` accepts `STUDENT`, `TRAINER`, `ADMIN`.
  - Pagination (`page`, `size`) with `items`, `page`, `size`, `totalItems`, `totalPages`.
- `GET /api/v1/admin/users/{userId}`:
  - Retrieves full administrative detail for an account, including identity, roles, capabilities, profiles, and immutable status history.
- `POST /api/v1/admin/users/{userId}/suspend`:
  - Suspends an `ACTIVE` account (`SUSPENDED`). Requires non-blank `reason` and step-up password.
  - Automatically revokes all active refresh tokens and records an immediate session revocation event.
- `POST /api/v1/admin/users/{userId}/restore`:
  - Restores a `SUSPENDED` account back to `ACTIVE`. Requires non-blank `reason` and step-up password.
  - Records a fresh session revocation event (`RESTORE_FRESH_LOGIN_REQUIRED`); tokens issued prior to suspend cannot resurrect, forcing a clean login.
- `POST /api/v1/admin/users/{userId}/disable`:
  - Permanently disables an account (`DISABLED`). Requires non-blank `reason` and step-up password.
  - Revokes all active refresh tokens and records a session revocation event. Disabled accounts cannot log in or refresh.
- `POST /api/v1/admin/users/{userId}/force-logout`:
  - Immediately terminates all active sessions for a target user.
  - Requires non-blank `reason`, step-up password, and `SESSION_REVOKE` permission.
  - Invalidates all refresh tokens and access tokens issued up to that moment, while keeping account status `ACTIVE` so the user may perform a fresh login.
- `POST /api/v1/admin/users/{userId}/roles`:
  - Grants or revokes platform roles (`action: GRANT` or `REVOKE`, `role: STUDENT | TRAINER | ADMIN`).
  - Revoking the `ADMIN` role revokes all active refresh tokens, logs a session revocation event, and immediately cuts off administrative privileges across all endpoints.

### Immediate Access Token Revocation and Authority Invariants
1. **Zero-Blacklist PostgreSQL Session Cutoff**:
   - Access tokens are signed JWTs carrying an exact millisecond timestamp claim `iat_epoch_ms`.
   - Every bearer authentication request checks `ActiveAccountJwtValidator` against PostgreSQL `fitness.users` and `fitness.session_revocation_events`.
   - Any token whose issued timestamp is earlier than or equal to the latest session revocation event (`token_issued_at_ms <= revoked_at_ms`) is rejected with HTTP `401 Unauthorized` (`UNAUTHORIZED`).
   - Legacy tokens lacking the `iat_epoch_ms` claim fall back safely to `token.getIssuedAt()` and are fail-safely rejected if issued in the same second or millisecond as a revocation event.
2. **Dynamic Granted Authority Resolution**:
   - Granted authorities (`ROLE_ADMIN`, `ROLE_TRAINER`, `ROLE_STUDENT`) are resolved directly from the system of record (`fitness.user_roles WHERE revoked_at IS NULL`) by `jwtAuthenticationConverter`.
   - If an account's `ADMIN` role is revoked, subsequent API requests are instantly denied (`403 Forbidden` / `401 Unauthorized`) even if the client presents an unexpired JWT claiming `roles: ["ADMIN"]`.
3. **Restoration Safety**:
   - Transitioning an account from `SUSPENDED` back to `ACTIVE` logs a session revocation event (`RESTORE_FRESH_LOGIN_REQUIRED`). No stale token issued prior to the suspension can resurrect or authenticate.
4. **Concurrency and Serialization**:
   - After password verification, login updates the active account's last login timestamp before issuing a session. The conditional update holds the row lock until commit, serializing concurrent logins for that account. A failed session write rolls back the timestamp. Each device receives its own refresh token.
   - Administrative actions acquire PostgreSQL row locks (`SELECT id FROM fitness.users WHERE id = :userId FOR NO KEY UPDATE`), preventing race conditions with concurrent refresh token rotation (`SELECT ... FOR SHARE`) or concurrent logins within the tested transactional boundaries.
   - Admin role revocation and suspension/disable checks acquire row locks on `fitness.user_roles WHERE role = 'ADMIN' FOR UPDATE` to serialize concurrent operations affecting administrator quotas.
5. **Governance Safety Rules**:
   - **Self-action guard**: An administrator cannot suspend, disable, or force-logout their own account, nor revoke their own ADMIN role (`400 SELF_ACTION_NOT_ALLOWED`).
   - **Last admin guard**: An administrator acting on another administrator account cannot revoke the `ADMIN` role or suspend/disable that user if they are the last active administrator on the platform (`409 LAST_ADMIN_PROTECTED`).
   - **Mandatory step-up authentication**: Sensitive administrative state mutations require verified reauthentication (`stepUpPassword` payload field, `X-Admin-Step-Up-Password` header, or a valid `stepUpAuthenticationId`), returning `403 STEP_UP_REQUIRED` if missing or unverified. Direct verification at `POST /api/v1/admin/auth/step-up` returns `401 INVALID_CREDENTIALS` if the password is incorrect.
   - **Audit and security events**: Every administrative action emits structured immutable audit logs (`audit_logs`) and security events (`security_events`). Failing to persist audit logs rolls back the entire transaction.

## Student Fitness Goal behavior (GOAL-01)

Milestone GOAL-01 implements the backend foundation for Student-owned Fitness Goals and measurable Goal Targets.

### Endpoints
- `POST /api/v1/fitness-goals`:
  - Creates a new Student-owned Fitness Goal with version 1, objectives, and targets.
  - Can be initialized in `DRAFT` or `ACTIVE` state (`activateImmediately: true`).
  - Validation requires:
    - Non-empty title (up to 200 characters).
    - Start date is required; optional target date must be strictly after start date (`targetDate > startDate`); positive duration days.
    - Timeline consistency: when both `targetDate` and `durationDays` are provided, `durationDays` must exactly equal `ChronoUnit.DAYS.between(startDate, targetDate)`; if mismatched, returns `400 VALIDATION_FAILED` (code `Mismatch`). If only one is provided, the missing value is automatically calculated.
    - Exactly one `PRIMARY` objective (and optional `SECONDARY` objectives).
    - Valid, active `goal_types`.
    - No duplicate goal types within version objectives.
    - If targets are provided: valid active `metric_definitions`, matching `measurement_units` dimension, at least one target value (`targetValue`, `targetMinValue`, `targetMaxValue`), range consistency (`targetMinValue <= targetMaxValue`), positive repetitions, valid timeline (`targetDate >= startDate`).
    - No duplicate target metrics within version targets.
    - Missing measurement values are unknown, never zero.
  - When activating immediately: checks that the student does not already have an active goal.
- `GET /api/v1/fitness-goals`:
  - Retrieves paginated list of fitness goals belonging to the authenticated student (`page`, `size`, optional `status` filter).
  - Returns `200 OK` with `FitnessGoalPageResponse`.
- `GET /api/v1/fitness-goals/me/current`:
  - Retrieves the authenticated student's current active fitness goal with current version, objectives, and targets.
  - Supports optional query parameter `includePaused=true` (default: `false`): when `true`, returns the active goal if present, or the latest paused goal if no active goal exists.
  - Returns `404 FITNESS_GOAL_NOT_FOUND` if no matching goal exists.
- `GET /api/v1/fitness-goals/{goalId}`:
  - Retrieves details of a fitness goal by ID.
  - Strictly verifies ownership (`student_id == authenticatedUserId`). Cross-student access is denied (`403 ACCESS_DENIED`).
- `POST /api/v1/fitness-goals/{goalId}/activate`:
  - Transitions a `DRAFT` goal to `ACTIVE`.
  - Verifies ownership and validates that no active goal currently exists for the student.
  - Locks current version (`locked_at = now()`, `locked_by = studentId`, `lock_reason = 'ACTIVATED'`).
  - Appends to `fitness_goal_status_history` and records immutable audit log.

### Authority and Invariants
- Student owns and finally activates Fitness Goals in both `SELF_DIRECTED` and `HUMAN_COACH` modes.
- Trainers, AI, and Administrators cannot create, activate, or directly mutate Student fitness goals.
- At most one `ACTIVE` fitness goal per student concurrently (enforced by `uq_student_active_fitness_goal` partial index and application concurrency checks).
- Concurrency safety during activation:
  - Concurrent activation of the same goal is serialized via atomic compare-and-set (`WHERE id = ? AND status = 'DRAFT'`), resulting in one `200 OK` and one `409 INVALID_LIFECYCLE_TRANSITION`. Exactly one status history row and one audit log are created.
  - Concurrent activation of different goals for the same student is protected by the PostgreSQL partial unique index `uq_student_active_fitness_goal`, resulting in one `200 OK` and one `409 ACTIVE_FITNESS_GOAL_ALREADY_EXISTS`.
- Version locking invariants:
  - When a goal is active, its current version is locked (`locked_at IS NOT NULL`).
  - Objectives and targets are inserted before the version is locked, respecting `protect_goal_objective_content` and `protect_goal_target_content` triggers.
  - All operations are strictly atomic within `@Transactional` boundaries; audit logging failure rolls back the entire database transaction.

## Goal Proposal and Student Confirmation (GOAL-02)

Milestone GOAL-02 implements the collaborative goal proposal and student confirmation workflow between Trainers and Students.

### Endpoints
- `POST /api/v1/fitness-goals/{goalId}/proposals`:
  - Allows an authorized Trainer to propose modifications to an existing active Student Fitness Goal.
  - Validates all 7 trainer authority layers against the PostgreSQL system of record:
    1. Trainer account status `ACTIVE`.
    2. Trainer role `TRAINER` active.
    3. Trainer profile exists and active.
    4. Canonical coaching eligibility verified (`canCoach == true`).
    5. Active coaching relationship (`status = 'ACTIVE'`).
    6. Current coaching period in `HUMAN_COACH` mode.
    7. Active data-sharing permission (`FITNESS_GOAL` scope, `decision = 'ALLOW'`).
  - Requires `reason` and valid proposed objectives and targets (at least 1 objective, exactly 1 PRIMARY, valid metrics, units, ranges, and no duplicates).
  - Active goal and its current version remain completely untouched while proposal is `PENDING`.
  - Returns `201 Created` with Location header `/api/v1/fitness-goal-proposals/{id}` and full proposal representation.
- `GET /api/v1/fitness-goal-proposals/me`:
  - Lists proposals for the authenticated student with optional `status` filter (`PENDING`, `ACCEPTED`, `REJECTED`, `CANCELLED`, `EXPIRED`).
  - Deterministic ordering: `created_at DESC, id DESC`.
  - Safe pagination with checked bounds and metadata (`items`, `page`, `size`, `totalItems`, `totalPages`).
- `GET /api/v1/fitness-goal-proposals/{proposalId}`:
  - Retrieves detailed goal proposal including current-versus-proposed comparison data (`baseVersion`).
  - Authorization: Only the owning Student or the proposing Trainer can access (`403 ACCESS_DENIED`).
- `POST /api/v1/fitness-goal-proposals/{proposalId}/decisions`:
  - Student accepts or rejects the goal proposal (`decision: ACCEPT | REJECT`, `decisionNote` required on REJECT, max 2000 chars).
  - Authorization: Strictly restricted to the owning Student. Re-verifies student capability against PostgreSQL. Trainers and Admins are rejected (`403 GOAL_PROPOSAL_ACCESS_DENIED`).

### Decision Invariants and State Transitions
- **REJECT**:
  - Proposal atomically transitions `PENDING -> REJECTED` via CAS.
  - Records `decided_at = now()`, `decided_by = studentId`, `decision_note = decisionNote`.
  - Appends to `fitness.goal_proposal_status_history`.
  - Fitness goal and current version remain completely untouched.
  - Records immutable audit log `GOAL_PROPOSAL_REJECTED`.
- **ACCEPT**:
  - Proposal atomically transitions `PENDING -> ACCEPTED` via CAS.
  - Concurrency & freshness check: Verifies that `base_goal_version_id` is still the current active version (`effective_until IS NULL`). If the goal has been superseded in the meantime, rejects with `409 STALE_GOAL_PROPOSAL`.
  - Closes base version: sets `effective_until = now()` via atomic CAS.
  - Creates next `FitnessGoalVersion`:
    - `version_number = base_version_number + 1`.
    - `effective_from = now()`, `effective_until = NULL`.
    - Preserves historical title or adopts `proposedTitle` if provided.
    - Copies proposed objectives into `fitness.goal_objectives` and targets into `fitness.goal_targets`.
    - Locks new version: `locked_at = now()`, `locked_by = studentId`, `lock_reason = 'APPROVED'`.
  - Updates goal title in `fitness.fitness_goals` if `proposedTitle` was specified.
  - Appends to `fitness.goal_proposal_status_history`.
  - Records immutable audit logs: `GOAL_PROPOSAL_ACCEPTED` and `FITNESS_GOAL_VERSION_CREATED`.
- **Atomicity and Rollback**:
  - The entire acceptance/rejection sequence runs within a single `@Transactional` boundary.
  - Any error, including audit logging failure, causes full rollback.

### Error Codes
- `GOAL_PROPOSAL_NOT_FOUND` (404): Proposal ID does not exist.
- `GOAL_PROPOSAL_ACCESS_DENIED` (403): User is not authorized to view or decide proposal.
- `INVALID_GOAL_PROPOSAL_DECISION` (400): Unsupported or malformed decision value.
- `GOAL_PROPOSAL_ALREADY_DECIDED` (409): Proposal is no longer in PENDING status.
- `GOAL_PROPOSAL_EXPIRED` (409): Proposal has passed its expiration timestamp.
- `STALE_GOAL_PROPOSAL` (409): Goal base version is no longer active; cannot accept stale proposal.
- `TRAINER_NOT_ELIGIBLE` (403): Trainer fails canonical coaching eligibility policy.
- `COACHING_RELATIONSHIP_REQUIRED` (403): Trainer has no active coaching relationship or human coaching period with student.
- `DATA_SHARING_PERMISSION_REQUIRED` (403): Student has not granted active FITNESS_GOAL data-sharing permission to trainer.

## Goal Pause and Resume (GOAL-05)

Milestone GOAL-05 implements the lifecycle transitions between `ACTIVE` and `PAUSED` for Student Fitness Goals.

### Endpoints
- `POST /api/v1/fitness-goals/{goalId}/pause`:
  - Pauses an active student fitness goal.
  - Requires request body with non-blank `reason` (max 1000 characters).
  - Precondition: Goal must be in `ACTIVE` status.
  - In a single transaction:
    - Verifies student authority and goal ownership.
    - Conditionally updates `status = 'PAUSED'`, sets `paused_at = now()` from injected Clock, updates `status_reason`, and bumps `updated_at`.
    - Appends to `fitness.fitness_goal_status_history`: `from_status = ACTIVE`, `to_status = PAUSED`, `changed_by = studentId`, `reason`, `changed_at`.
    - Records immutable audit record `FITNESS_GOAL_PAUSED` with reason and status transition.
  - Returns `200 OK` with `FitnessGoalResponse`.

- `POST /api/v1/fitness-goals/{goalId}/resume`:
  - Resumes a paused student fitness goal.
  - Requires request body with non-blank `reason` (max 1000 characters).
  - Preconditions:
    - Goal must be in `PAUSED` status.
    - Student must not have another concurrently active fitness goal.
  - In a single transaction:
    - Verifies student authority and goal ownership.
    - Conditionally updates `status = 'ACTIVE'`, clears `paused_at = NULL`, updates `status_reason`, and bumps `updated_at`.
    - Appends to `fitness.fitness_goal_status_history`: `from_status = PAUSED`, `to_status = ACTIVE`, `changed_by = studentId`, `reason`, `changed_at`.
    - Records immutable audit record `FITNESS_GOAL_RESUMED` with reason, status transition, and `pausedDurationSeconds` (if `paused_at` was present).
  - Returns `200 OK` with `FitnessGoalResponse`.

### Authority & Lifecycle Invariants
- **Authority**:
  - Only the owning Student may directly invoke pause and resume.
  - Non-owner Student: `403 ACCESS_DENIED`.
  - Trainer or Administrator without Student capability: `403 STUDENT_CAPABILITY_UNAVAILABLE`.
  - Student account suspended or unavailable: `403 ACCOUNT_UNAVAILABLE`.
  - Student profile not found: `404 STUDENT_PROFILE_NOT_FOUND`.
  - Unauthenticated request: `401 UNAUTHORIZED`.
  - AI service has no business authority.
- **Concurrency & Stale Requests**:
  - CAS conditional update checks expected status (`ACTIVE` for pause, `PAUSED` for resume).
  - Losing a race or encountering a stale request throws `GoalLifecycleConflictException`, returning `409 GOAL_LIFECYCLE_CONFLICT`.
- **Target Date & History Invariants**:
  - Resume does not alter `target_date` or `duration_days`.
  - Goal versions are NOT created or unlocked by pause/resume.
  - Missing workout/nutrition/measurement data during a pause period remains `UNKNOWN` / `NULL`, never zero.
  - Status history is immutable (append-only) and preserves all pause intervals for downstream active-duration calculations.
- **Transaction Rollback**:
  - Status update, status history insertion, and audit logging commit or rollback together atomically.

### Error Codes
- `FITNESS_GOAL_NOT_FOUND` (404): Goal ID does not exist.
- `STUDENT_PROFILE_NOT_FOUND` (404): Authenticated user does not have a student profile.
- `ACCESS_DENIED` (403): Authenticated student does not own the fitness goal.
- `STUDENT_CAPABILITY_UNAVAILABLE` (403): User lacks active STUDENT capability (e.g., Trainer or Administrator).
- `ACCOUNT_UNAVAILABLE` (403): User account is suspended or unavailable.
- `UNAUTHORIZED` (401): Missing or invalid authentication token.
- `GOAL_LIFECYCLE_CONFLICT` (409): Goal is not in expected status (not ACTIVE for pause, not PAUSED for resume) or concurrent modification occurred.
- `ACTIVE_FITNESS_GOAL_ALREADY_EXISTS` (409): Student already has another active fitness goal upon resume.
- `VALIDATION_FAILED` (400): Missing or invalid request fields (blank reason or reason exceeding 1000 characters).
