# PR #202 — QR compatibility and migration version collision

Date: 2026-12-01.

Compared branch head `847af2398a36c0014413735fd7503552e40bd1b2` with main `4d9314b5688e80fc18bb49fecd370b0366744144`, common ancestor `57e27f8f40ed385c931979e5b35cff660b9f9fa8`. This change prepares working-tree fixes; it does not merge branches, modify the Git index, commit, push, or update the remote PR.

## QR resolution

The QR screen delegates image export to the platform hook already present on main. The default and web hooks, scope helper, back button/icon and their spacing tokens are carried over from that main revision. Native builds select an additional `.native.ts` hook using `expo-media-library/legacy` and `saveToLibraryAsync`, preserving the SDK 57 Expo Go compatibility fix. The web implementation never imports native media/file-system modules. Auth/capability epoch checks prevent stale QR operations from updating another session.

Three-way `git merge-file -p` checks using temporary inputs return exit 0 for the screen, QR screen tests and coaching API. Shared files added from main retain the upstream content; no conflict markers are written to the working tree. The check applies to the main revision above, not future commits.

## Migration numbering

- Keep main's `V66__unplanned_and_quick_confirm_workout_execution.sql` unchanged.
- Keep agent `V67__ai_agent_conversations.sql` and `V68__knowledge_lexical_folded_search.sql` unchanged.
- Rename the agent's lexical migration from V66 to `V69__knowledge_lexical_search.sql`, retaining its SQL. The folded and original lexical columns/indexes are independent, so folded search can be installed before the original lexical column.

Historical reports referring to the agent lexical migration as V66 describe the old test snapshots and are not rewritten.

**Existing agent test databases:** a database that already applied the old agent V66 has a different Flyway history from main V66. Do not run the new migration set against it, run `flyway repair`, change checksums/history, or reset it automatically. Preserve it with its matching build, or export/back up its required data and plan migration into a separate database using the corrected chain. This fix does not modify any existing UAT or production database. Disposable verification databases alone are created and removed.

## Verification

- QR screens, QR web export and coaching API: 3 suites / 22 tests PASS.
- Mobile TypeScript and targeted ESLint: PASS.
- Fresh disposable PostgreSQL 18 + pgvector: V1–V69 migrate PASS.
- Separate disposable database: migrate through main V66, upgrade V67–V69, then Flyway validate PASS. Both lexical indexes and `ai_conversations` exist afterward.
- Full Backend/Mobile suites and remote CI are not claimed by these focused checks. GitHub CI must run after the user commits and pushes the changes.
