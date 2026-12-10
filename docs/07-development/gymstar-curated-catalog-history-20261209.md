# Curated catalog and coach workout-history boundary

Base: `61d2cb4122cf15aae7c3bdf38611396273901365`, fetched and verified against
origin/main at task start. Worktree/branch:
`codex/gymstar-curated-catalog-history-20261209`. See the PR for final HEAD/CI;
local evidence is supplementary and does not substitute for exact-HEAD checks.

## Catalog, provenance and bootstrap

The repository contains all 42 selected entries and 79 JPEG files, totaling
4,119,030 bytes (3.93 MiB). 39 entries/75 files come from Tamadu. The actual
snapshot is also missing ID 1185's image mapping, in addition to 1689 and the
absent incline-treadmill entry. 1689 uses an explicitly credited CC BY 4.0 AI-assisted mid-height adaptation of Nitin Raturi's cable-fly poster. 1185 and incline treadmill walking use three Open Exercise Illustrations
CC0 images. [Dataset instructions and attribution](../../data/exercise-catalog/tamadu/README.md)
include original URLs, licenses, hashes, changes and copyable environment commands.

All selected images were inspected using contact sheets plus individual images
for the supplemental sources and dumbbell calf raise. ID 1689's initially selected high-pulley poster was rejected on self-review and replaced with the credited AI-assisted mid-height adaptation; both pulley wheels and cable paths were checked against the source instruction. Swimming is in water;
1620 is seated with a dumbbell on the knee; incline treadmill walking has a
raised deck and a walking stance. One licensed incline-treadmill plate found in
research was rejected because the actual image caption described running.
This visual selection is not a professional review of exercise technique.

Legacy content is not merged by name. The inspected demo clone has 40 legacy
exercises; these keep their UUIDs and plan/log references. The new collection
uses explicit deterministic source mappings and a removable catalog tag. V84
records source receipts, optimistic version and full content/link fingerprints;
its composite FK enforces the Exercise/Variation parent. Admin changes/archive
are reported and preserved. Every import entry commits atomically, uses real
scan-before-registration, verifies stored bytes, and retains superseded/shared
objects. Ordinary startup never seeds. Application code is not relicensed.

## Coach history and related consumers

The new PostgreSQL regression reproduced SQLSTATE 25006:
`cannot execute SELECT FOR SHARE in a read-only transaction` through
`WorkoutExecutionQueryService.history → historyWindow → evaluateCurrent →
lockAuthorityBoundary`. Both `history` and `detail` now have a read-write
consumer transaction. `current` stays read-only because it is Student-only.
The authority helper, relationship checks and locks are retained through query
projection; no `REQUIRES_NEW` check releases the revocation barrier early.

Caller review found the same boundary mistake in
`NutritionTargetDayService.correctionHistory`; its method transaction was fixed
and covered by the same PostgreSQL suite. Existing workout-plan reads,
trainer calendar/detail, progress/measurement aggregations, trainer nutrition
reads and notification authorization already establish writable transactions
or mandatory enclosing writes. Student-only read paths remain read-only.
The authority port now documents the lock/consumer contract.

TR-03 relationship detail links to read-only Trainer history/detail using the
existing `/workout-executions` endpoints. Each focus/action re-reads relationship
and domain authority, binds actor/auth/capability scope, clears data on blur or
background, and hides old results on a failed read. No Student-only coaching
current route or weaker Admin endpoint is used. This is supplementary GymStar
UI coverage, not a copied SuperFit frame or new coaching authority.

## Source and unit checks

Local PASS: Python validator/unit checks (3); Java committed-dataset decoder
check (1); 102 focused Mobile tests across 12 suites; Mobile typecheck; focused
lint; OpenAPI/AI contracts and UX documentation validation; backend packaging;
diff whitespace check. Repeated runs are not added to these unique counts.
Source checks do not establish Browser or native acceptance.

## PostgreSQL and HTTP/storage integration

Local PostgreSQL 18 PASS: four authority tests cover Student ownership,
valid/absent/revoked/expired scope, outsider, ended relationship, half-open time
windows before pagination/count, detail denial, concurrent revocation and the
related nutrition read. The consumer holds its barrier until the read finishes;
the subsequent read is denied. An HTTP MockMvc regression is included against
the same real DB/transaction boundary. The supplied demo request's old 500 is
not described as a new live-runtime 200 without an actual live request.

Local CLI dry-run PASS on an isolated restored demo clone: all 42 entries report
`WOULD_CREATE`; zero source receipts, no catalog/media writes. After freeing host
memory, the real ClamAV scanner returned PONG and the documented one-shot apply
completed with 42 CREATED; rerun returned 42 UNCHANGED and verified stored bytes.
The clone retains all 40 legacy exercises, 19 existing media files, 13 completed
workouts and 156 sets, alongside the new 42-entry/79-image collection.

Full real S3/ClamAV integration is isolated in the dedicated CI job
`Curated catalog storage & authority` so its scanner signature load does not
compete with the full backend suite. It covers clean import, scanner failure,
interrupted upload/retry, rerun counts, source update, Admin override/archive,
legacy identity, content authorization and private-media isolation. The normal
backend job excludes this one test because the dedicated job executes it; it is
not replaced by a mock scanner. Inspect that job at the final PR HEAD for PASS
or failure. An earlier local scanner startup exhausted host memory (exit 255);
the subsequent successful local CLI apply/rerun used the real recovered scanner.

## Demo preservation

A new full backup of `report_demo_20261209_171244` was restored into isolated
`report_demo_catalog_clone_20261209` in the new Compose project's PostgreSQL.
36 account/aggregate table snapshots (1,543 rows) matched 36/36 after restore.
Both original and clone still matched all 36 snapshots after the clone's V84
migration, dry-run, apply and rerun. Backup SHA-256:
`bdc07aad1616329d1a3a90995a24a74660eff2d892fd69f7259ff50c511123fa`.
No demo seeder, reset, checksum repair or original-DB migration/import was run.
The three synthetic Minh accounts and their month fixture were retained.

Private backup, aggregate snapshots, logs and source/runtime evidence remain
outside Git at `C:\Users\ADMIN\.codex\tmp\gymstar-catalog-implementation-20261209`.
No credential, DB dump, runtime env or four protected QA launcher files is staged.

## Browser check

NOT RUN on the new runtime, including real CSS widths 360/390/430 and the
catalog → search → gallery → select → save/reopen → coach-history journey.
The tool rejected `Start-Process java` for the new background backend on the
isolated clone with `blocked by policy`. No alternative launcher, shell or
server-start mechanism was used to bypass that rejection. Prepared API/Web/Admin
ports are 18090/18091/15183; these are configuration, not verified running URLs.
The original demo runtime was not replaced.

## Expo Go/native check

NOT RUN: ADB inventory found no connected device. No QR was published. The
documented LAN API configuration and shared authenticated binary client are
source evidence, not physical-device verification.

## Self-review and owner QA

Grounded findings fixed before PR: consumer read-only/row-lock conflicts;
additional missing source asset 1185; incorrect high-pulley setup for 1689 (replaced by a licensed, disclosed mid-height adaptation); transparent images composited on black
during initial conversion; missing authenticated customer media path; stable
mapping/parent constraint and Admin fingerprint preservation; late-image/session
cleanup; one active binary frame while the gallery modal is open, explicit
two-times enlargement with horizontal/vertical pan; and old Trainer data
concealment on failed refresh. No known reviewed
source defect is intentionally hidden behind a PASS from another test layer.

Remaining acceptance work: inspect final-HEAD CI results, then run
Browser/native where permitted. Do not mark the full 42-exercise runtime goal
accepted solely because all 42 asset records validate offline.

Owner QA: open Library, keep the GymStar collection selected, search Bench press
and compare equipment, open each ordered frame/full image, select an exercise
into an isolated fixture schedule and save/reopen; open an old schedule; then
open the Coach relationship's workout history and detail. Revoke WORKOUT_HISTORY
in a disposable fixture, refresh/refocus, and confirm old rows/detail disappear.

## Browser follow-up — 2026-12-10

The new backend was started successfully after the owner's renewed startup
instruction. Its readiness endpoint returns 200 on port 18090 against the
isolated restored demo clone. The original demo database remains separate.

Browser Use reached the new Web on port 18091 with a real 360 × 800 viewport.
Student login, profile and the December planner rendered through the UI. The
initial Student library showed 82 records with placeholder images and no
equipment: its separate `StudentLibraryScreen` branch had missed the curated
collection/authenticated-thumbnail integration. This was a real Browser finding,
not a storage permission failure. The branch now reuses `ExerciseImage`, defaults
to the removable curated tag, shows equipment and scrolls the muscle chips
horizontally so the expanded metadata does not bury the exercise cards.

Metro first failed with V8 heap exhaustion at the documented 768 MiB cap. At
2048 MiB it served the initial UI, then exited with EMFILE while handling an HMR
file change; opening exercise detail consequently failed to fetch its lazy
bundle. The Windows QA instructions now include Metro's non-watching CI mode.
The installed Expo CLI's `isWatchEnabled()` explicitly returns false for CI.
This keeps application/scanner/authorization behavior and requires restarting
Metro after source edits. Its runtime recovery is still pending verification.

The Student-library correction passes 117 focused tests in 14 suites, typecheck
and focused lint. The observed pre-fix library had DOM clientWidth/scrollWidth
360/360. That measurement does not establish visual acceptance of the corrected
library. Corrected images, gallery, save/reopen, coach history and CSS390/430
remain pending the next Browser run; native remains NOT RUN. Screenshots and
chronological detail are in the private `browser-acceptance-20261210.json` evidence.
