# API conventions

Spring Boot exposes versioned REST APIs and WebSocket channels. Clients use DTO contracts; persistence entities are never external response models.

## Dashboard, check-ins and calendar cutovers

The [OpenAPI specification](../../contracts/openapi/openapi.yaml) describes the following authenticated paths under `/api/v1`.

- `GET /planner/daily-checkins` reads 1–42 civil dates from `from`, grouping scheduled sessions by local day. Cross-account reads require both current workout-plan and history access. Training results are limited to the history grant window.
- `POST /planner/daily-checkins` accepts `day`, the observed `revision`, `result` (`DONE` or `UNCONFIRMED`) and a `commandId` UUID. Only the owner can confirm or undo today's scheduled day in their profile timezone. Check `editable` because changing timezones may leave the previous day open or today's date already settled. HTTP 409 (`MONTHLY_PLANNER_409`) covers unavailable days, stale revisions, unchanged outcomes and conflicting command IDs. Reload before offering another action. Retry a lost response with the original ID and body, even after midnight.
- `GET /planner/active-selection` includes the effective `periods` for both present and future. Use `POST /planner/active-selection/cancel` only for the latest choice before its start. The calendar is already dated, so crossing midnight requires no background write.
- `POST /notifications/me/read-all?through=...` takes the newest visible notification's creation instant. This covers unread pages without marking later arrivals or changing chat read receipts.

## Personal EXP

All paths below require an active account with a student profile. The JWT subject owns the data. Neither coaching access nor history consent grants access to another user's EXP.

- `GET /me/experience` returns credited EXP, ranks, remaining EXP and server day boundaries. Show `pendingExp` separately. Refetch at `nextRolloverAt`, after a successful check-in or undo, and on resume. At the highest rank, both `nextRank` and `remainingExp` are null.
- `GET /me/experience/ranks` lists thresholds in ascending order. See the [rollout rules](../07-development/gymstar-dashboard-rollout.md#exp).
- `GET /me/experience/history` returns credited days newest first. Pass `nextBefore` back as `before` until null. The cursor is exclusive and `limit` defaults to 20 (1–100).
- `GET /me/experience/rank-ups` returns pending events oldest first. After displaying an event, `POST /me/experience/rank-ups/{id}/acknowledgement` with no body. A retry returns 204. An unknown or foreign ID returns 404.

## Phase 2 F12 Coaching QR — approved design, not implemented

D08 (2026-11-25) assigns Dev A the Coaching-owned QR issue/read/rotate and authenticated minimal-profile resolver contracts. Existing `/api/v1/coaching/relationships/requests`, `/invitations` and `/{relationshipId}/{accept|reject|cancel}` remain the mutation boundary with command keys/version checks and current authority. QR is a public discovery identifier, never a credential or sharing grant. New paths, DTOs, concealment/rate limits and any forward Flyway migration must be reviewed and added to executable OpenAPI together with implementation. See [F12 Coaching QR contract design (A-QR-01, PLANNED)](coaching-qr-contract.md) and [F12 plan and tests](../07-development/features/phase-2-dev-a-coaching-qr.md).

## Resource conventions

- Prefix public REST endpoints with `/api/v1`.
- Use nouns for resources and explicit action subresources when a lifecycle decision is not ordinary CRUD, for example `/goal-proposals/{id}/accept`.
- Use pagination, filtering, and stable sorting for collection endpoints.
- Use ISO 8601 timestamps with explicit offset or UTC transport semantics; display conversion happens per user timezone.
- Units must be explicit in request/response models.
- Mutating requests validate authority, source version, and current lifecycle state.
- Use optimistic locking or equivalent source-version checks for concurrent Goal, Plan, Target, and Recommendation application.

## API groups

Likely public groups include:

- `/api/v1/auth`, `/users`, `/student-profiles`, `/trainer-profiles`;
- `/trainer-applications`, `/trainer-verifications`;
- `/goals`, `/goal-proposals`, `/coaching-relationships`, `/coaching-periods`;
- `/exercises`, `/workout-plans`, `/planned-workouts`, `/actual-workouts`;
- `/appointments`, `/appointment-change-requests`;
- `/measurements`, `/progress`, `/attention-signals`;
- `/nutrition-goals`, `/nutrition-targets`, `/meals`, `/food-logs`;
- `/conversations`, `/messages`, `/notifications`;
- `/ai-runs` where permitted and `/ai-recommendations`;
- `/admin/...` resources governed by fine-grained permissions.

The generated OpenAPI artifact belongs in `contracts/openapi`. This directory explains cross-cutting behavior.

## Stable error envelope

```json
{
  "errorCode": "APPOINTMENT_TIME_CONFLICT",
  "message": "The proposed time is no longer available.",
  "timestamp": "2026-09-18T09:00:00Z",
  "requestId": "01K...",
  "fieldErrors": []
}
```

Do not expose stack traces, secrets, SQL, or sensitive authorization detail.

## WebSocket

WebSocket may carry chat messages, read receipts, notifications, and presence/typing signals where appropriate. Durable facts remain persisted in PostgreSQL. Event schemas are versioned when breaking changes occur and belong in `contracts`.

See [authentication and errors](authentication-and-errors.md).

## Phase 2 approved contract design

The [feature data and authority matrix](../08-ai/phase-2-feature-data-authority-matrix.md) is the design input for future AI/Nutrition confirmation endpoints. It distinguishes Run status, result type, reason code, recommendation decisions and Food Confirmation. Operation identity, server-normalized payload fingerprints and committed receipts are approved design semantics; no `Idempotency-Key` header or new endpoint is claimed to exist. Extend and validate executable contracts together with implementation following the approved baseline.
