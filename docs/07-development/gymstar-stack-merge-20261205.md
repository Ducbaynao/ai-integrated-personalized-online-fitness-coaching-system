# GymStar stack integration — 05/12/2026

Merge the published PR heads in order #212, #213, #214, then #216. Preserve local uncommitted UX work; it is not included in these published PRs.

## Main/chat reconciliation

Both main and the chat branch added paths at the start of OpenAPI. Keep both social/chat-content paths and `/ai/media/exercise-images`; neither API group replaces the other.

Main already contains `V70__ai_exercise_image_media_binding.sql`. Keep that migration unchanged. The incoming chat migrations are renumbered without changing SQL bodies:

| Original chat version | Integrated main version | Migration |
|---|---|---|
| V70 | V71 | user_social_links |
| V71 | V72 | canonical_day_planner |
| V72 | V73 | profile_caption_and_saved_inbody |
| V73 | V74 | social_connections_and_chat |
| V74 | V75 | trainer_intake_receipts |
| V75 | V76 | chat_content |
| V76 | V77 | chat_content_audience |

This reconciles the source sequence for fresh databases and databases on canonical main V70. It is NOT an upgrade procedure for integration/QA databases that already applied the old chat numbering. Do not start the integrated artifact against those databases, repair their Flyway history, or remove validation as part of this merge. Those databases require a separately verified preservation/upgrade plan. Existing QA runtimes and data are unchanged by the merge operation.

Local merge checks: OpenAPI lint, UX documentation validation, and 22 contract-validator tests passed. Disposable Flyway and head-specific CI results are recorded in the merge handoff; they do not establish Browser/native acceptance or migration compatibility of the older QA numbering.
