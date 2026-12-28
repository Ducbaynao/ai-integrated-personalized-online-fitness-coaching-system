# Database

PostgreSQL 18 with pgvector is the system of record for normalized business data.

## Sources of truth

- Executable schema migrations: `services/backend/src/main/resources/db/migration`
- Development seed: `database/seed/dev_seed.sql`
- Physical domain-to-table map: `database/design/domain-map.md`
- Conceptual data model: `docs/04-database/data-model.md`
- Migration rules: `docs/04-database/migration-guidelines.md`

## Rules

- Flyway manages every persistent schema change.
- Never edit a migration already applied to a shared environment.
- Add the next ordered migration, starting from `V17` after the current migration set.
- Hibernate uses `ddl-auto=validate` outside isolated tests.
- PostgreSQL data is stored in a Docker volume and is not committed.
- Missing fitness or nutrition data is `NULL`/unavailable, never a fabricated zero.
- Media bytes belong in object storage; PostgreSQL stores metadata and object references.
- AI outputs are evidence/audit records and never become business decisions automatically.

## Local commands

From the repository root:

```powershell
docker compose up -d postgres
docker compose run --rm flyway
```

To rebuild disposable local data, use an explicit Docker volume operation only after confirming that no needed local data will be lost. Never use destructive database commands against a shared or production environment.

## Documentation responsibilities

- Update `database/design/domain-map.md` when a table is added, moved to another owning domain, or materially changes authority.
- Update `docs/04-database/data-model.md` when conceptual entities or relationships change.
- Keep seed data synthetic, repeatable, and free of secrets or personal data.
- Document backup and restoration changes in `database/backup/README.md`.


## Local V71 monthly-planner collision

Main owns V71 (`user_social_links`). The formerly local V71 monthly planner SQL is unchanged at V78. Databases where the local monthly planner migration already ran must be backed up and restored to an isolated clone before reconciling its exact script/checksum entry to V78 and catching up main V71?V77. Validate all applied checksums and preserve old data. This is a local reconciliation, not permission to rewrite published migrations or reset databases. See `docs/07-development/monthly-planner-library-20261204.md`.

## Chat and AI conversation history indexes (V83)

`V83__optimize_chat_and_ai_history_queries.sql` adds keyset pagination and unread/context partial indexes (`idx_ai_conversations_owner_updated_id`, `idx_ai_conversation_turns_conv_succeeded_desc`, `ix_conversations_coaching_student_updated`, `ix_conversations_coaching_trainer_updated`, `ix_messages_active_page`, `ix_message_read_receipts_user_unread`, `ix_coaching_periods_trainer_started`) and drops superseded non-tie-breaker indexes (`idx_ai_conversations_owner_updated`, `idx_messages_conversation_time`). Apply forward via Flyway (`docker compose run --rm flyway`) or Spring Boot Flyway startup; do not edit prior applied migrations.

### Verified SQL counts & PostgreSQL execution plans (Testcontainers PG 18)

Measured via `ChatAndAiHistoryOptimizationIntegrationTest` (`ANALYZE` before `EXPLAIN (ANALYZE, BUFFERS)`):

- **AI `sendTurn` (65-turn conversation)**: `29` SQL statements (constant regardless of total turns; context reads only last `SUCCEEDED` turns via `idx_ai_conversation_turns_conv_succeeded_desc`, `Index Scan`, `0.020 ms`, `shared hit=2`).
- **AI conversations list (20/page)**: `Index Scan using idx_ai_conversations_owner_updated_id` (`0.046 ms`, `shared hit=3`).
- **Coaching inbox (20 active of 25 active + 15 closed)**: `17` SQL statements (down from `36` prior to batching `StudentCapabilityQuery` / `TrainerCoachingEligibilityQuery`, and `~150+` before optimization; `ix_conversations_coaching_trainer_updated` verified on small 65-row fixture with `enable_seqscan=off` at `0.052 ms`).
- **Social inbox (20 threads batched)**: `10` SQL statements (down from `~150+`; `ix_message_read_receipts_user_unread` `Index Only Scan` verified with `enable_seqscan=off` at `0.084 ms`).
- **Social messages (30 msgs batched)**: `8` SQL statements (down from `~120+`; `Index Scan using ix_messages_active_page`, `0.033 ms`, `shared hit=5`).

### Table-lock & production rollout note

`V83` runs standard `CREATE INDEX IF NOT EXISTS` / `DROP INDEX IF EXISTS` inside Flyway's default transactional migration (PostgreSQL `SHARE` lock blocks concurrent writes during index build). On the local development database (`ai_conversations`: 0 rows, `ai_conversation_turns`: 0 rows, `conversations`: 3 rows, `messages`: 17 rows, `message_read_receipts`: 17 rows), index builds finish in milliseconds. For large high-traffic production tables, pre-create these `IF NOT EXISTS` indexes using `CREATE INDEX CONCURRENTLY` outside a transaction during a maintenance window before running Flyway `V83` (so `IF NOT EXISTS` becomes a metadata no-op), and drop the two superseded indexes cleanly afterward.

## V97 · Direct social chat

`V97__social_block_friendship.sql` adds `fitness.social_connections.blocked_as_friends` with a false default. A true value requires a blocked pair and a blocker. Only a transition from ACCEPTED to BLOCKED records this flag. Unblock and account erasure clear it. Existing blocks have no reliable prior state, so remain blocked with the flag false. Unblocking those rows leaves them CANCELLED. The existence of a thread cannot prove that the users were still friends at block time.

REMOVE keeps the CANCELLED row and the unique V74 thread link. The API filters hidden pairs before pagination and checks membership plus pair status for direct history. No historical messages, files, receipts or group memberships are rewritten. Apply only through Flyway.

### Registration email OTP (V106)

Only the latest unused EMAIL_VERIFICATION row per pending account is eligible.
The token_hash column stores a salted BCrypt hash. The pending user row lock
serializes resend and confirmation. Five failed attempts consume the code.
V106 retires old email links. Deploy the updated mobile client and API together
and use resend for outstanding registrations.
