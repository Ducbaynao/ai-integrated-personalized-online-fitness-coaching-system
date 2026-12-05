# Saved report and planner QA prerequisites

These are reviewed pre-existing integration adapters, isolated from PR213 media changes. V71/V72 persistence and erasure hooks already exist in that stack. No new schema is introduced.

- GET /api/v1/inbody-reports/latest: actor-owned saved transcription or version0 empty report.
- PUT same route: expectedVersion, commandKey, fields string map and history rows; validates the canonical inbody-field-schema.json, stores immutable version and receipt atomically. Same payload/key replays, changed payload/key conflicts. Foreign owners cannot be selected by clients.
- GET /api/v1/planner-days: from inclusive, until exclusive (up to62days), timezone, optional studentId; PlannerService checks owner/coaching authority.
- GET /api/v1/planner-days/{date}: exact sourceToken and authority projection.
- PUT same date: commandKey,sourceToken,content; delegates canonical planner transaction, source and authority guards.
- POST date/move: existing canonical move lifecycle.

This closes missing backend routes for QA; integration frontend InBody/planner screens remain outside PR213. Their full source acceptance is separate. Media source checks run on PR213 worktree; the prerequisite JAR is tested independently. No existing owner writes, schema edits or global scheduler changes.
