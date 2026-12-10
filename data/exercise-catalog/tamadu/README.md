# GymStar curated exercise catalog

42 exercises: 35 resistance and 7 familiar bodyweight/cardio entries. English
source names are unchanged; equipment distinguishes variants. 79 committed
JPEG images total **4,119,030 bytes (3.93 MiB)**: 75 Tamadu adaptations and 4
separately licensed supplemental files. No network download is needed to import.
Original source data/AI illustrations are not professional technique certification.

The `2026-12-10.vi.1` revision translates descriptions and available instructions
into Vietnamese; English official names and equipment identities remain stable.
Each entry retains its exact previous prose in `sourceContent` and its translation
origin. Source snapshots remain unchanged. Mobile uses an exact-source fallback
for existing imports, plus Vietnamese display labels, without replacing Admin edits.
The explicit bootstrap updates only receipt-owned, unmodified records; rerun and
Admin-override safeguards remain in force. UI attribution is available through the
exercise header information action rather than repeated below the gallery.

`manifest.json` pins version, whole research-source hashes, selected dataset hash
and totals. `exercises.json` records stable source keys, deterministic Exercise
and default Variation UUIDs, original names, equipment, browsing group, source
muscle labels, instructions and ordered per-asset provenance/license/checksums.
`source/` retains only the selected records, not the full gallery. The three full
source hashes still match the 2026-12-09 research snapshot.

Tamadu has no image mapping for 1689 **or 1185** in the actual downloaded
snapshot. Incline treadmill walking is absent as a separate Tamadu exercise.
All three use [separately credited assets](../supplemental/ATTRIBUTION.md).
Swimming 1574 depicts swimming in water; 1620 remains Dumbbell. No treadmill
running image or flat walking image was relabeled to complete this collection.

## Fresh clone on Windows (PowerShell 7)

Prerequisites: Java 21 on PATH, Node 22+, Python 3.11+, Docker Desktop running
Linux containers. Allow enough free memory for ClamAV signature loading and its
update process. Use a new shell from the repository root:

```powershell
npm ci
npm ci --prefix apps/mobile
python -m pip install -r tools/requirements-exercise-catalog.txt
. .\tools\Initialize-CuratedCatalogDev.ps1
.\services\backend\mvnw.cmd -f services/backend/pom.xml -DskipTests package
python tools/exercise_catalog.py validate
python tools/exercise_catalog.py bootstrap --dry-run
python tools/exercise_catalog.py bootstrap
python tools/exercise_catalog.py bootstrap
```

The initializer creates per-clone random local credentials in ignored
`infrastructure/data/curated-catalog/environment.local.json`, exports environment
variables, starts the isolated `gymstar-curated-catalog` Compose project and
creates a private bucket. It never selects the owner's demo DB or changes a
bucket to public. Reload variables in each new PowerShell shell with:

```powershell
. .\tools\Initialize-CuratedCatalogDev.ps1 -LoadOnly
```

The first explicit bootstrap launches Flyway on the prepared DB, validates every
image and notice **before catalog writes**, then reports one outcome per key.
Dry-run validates offline and inspects the DB without writing catalog/media.
Flyway schema initialization is a separate startup operation even on dry-run.
Scanner startup can take several minutes; if unavailable, import fails closed.
Retry the same command after scanner/storage is ready; never mark files CLEAN
manually. Nonzero failure includes the original entry; earlier entry commits
are retained. Exit code 2 means an Admin override was preserved and the requested
dataset update was not fully applied. Inspect the per-entry report.

Ordinary backend startup never imports. Only the explicit CLI property enables
the runner, which prints JSON then exits. Do not use it against production.

## Start backend, Web, Admin and Expo Go

In one configured shell:

```powershell
java -Xmx512m -XX:+UseSerialGC -jar services/backend/target/backend-0.0.1-SNAPSHOT.jar
```

In a separate repository-root shell:

```powershell
$env:EXPO_PUBLIC_API_BASE_URL = 'http://127.0.0.1:18090/api/v1'
$env:EXPO_PUBLIC_WEB_API_BASE_URL = $env:EXPO_PUBLIC_API_BASE_URL
$env:NODE_OPTIONS = '--max-old-space-size=2048'
npm --prefix apps/mobile run web -- --port 18091 --max-workers 1
```

If Windows reports `EMFILE` while Metro handles file changes/HMR, use its
non-watching CI mode for the QA session, keeping the same app, API and port:

```powershell
$env:CI = '1'
npm --prefix apps/mobile run web -- --port 18091 --max-workers 1
```

This disables Metro's automatic watch/reload. Restart Metro after source edits
and reload the Browser page; remove `CI` from the shell environment to resume
normal development watch mode. It does not change application authorization,
media scanning or data access. A successful startup still needs Browser QA.

Web: http://localhost:18091; API: http://127.0.0.1:18090/api/v1.
Use ordinary registration/verification/onboarding for a new local Student;
verification mail is in Mailpit at http://127.0.0.1:18025. Bootstrap does not create
or replace any user. Existing environments use their existing fixture accounts.

Optional Admin, a third configured shell:

```powershell
$env:VITE_API_BASE_URL = 'http://127.0.0.1:18090/api/v1'
npm run dev --workspace=@fitness-coaching/admin-web -- --host 127.0.0.1 --port 15183
```

For a phone on the same LAN, use the laptop's actual reachable IPv4 address:

```powershell
Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' }
$env:EXPO_PUBLIC_API_BASE_URL = 'http://<LAPTOP_LAN_IPV4>:18090/api/v1'
$env:EXPO_PUBLIC_WEB_API_BASE_URL = $env:EXPO_PUBLIC_API_BASE_URL
npm --prefix apps/mobile run start -- --lan --port 18091 --max-workers 1
```

If opening Mobile Web from another LAN device as well, append that exact Web
origin in the backend shell before starting/restarting the backend:

```powershell
$env:APP_CORS_ALLOWED_ORIGINS += ',http://<LAPTOP_LAN_IPV4>:18091'
```

The Web-specific API variable above deliberately matches the API variable so an
older shell/mobile `.env` Web override cannot silently target a different backend.

The backend initializer binds `0.0.0.0`. Allow the intended LAN ports in the host
firewall using the operator's normal settings. Do not use phone localhost for the
laptop API. All media bytes go through the same configured API base and
authenticated endpoints, so no bucket endpoint/credential is exposed to the phone.
Only share the QR printed by the currently running Metro process; a QR alone is
not device verification. A real Expo Go run must be reported separately.

Linux/macOS: the Python validator/bootstrap and Maven wrapper are portable. Start
the same Compose file with your own random `CATALOG_DB_PASSWORD` and
`CATALOG_S3_SECRET`; export the equivalent environment variables shown by
`tools/Initialize-CuratedCatalogDev.ps1`, run `python tools/prepare_catalog_storage.py`,
then `./services/backend/mvnw -f services/backend/pom.xml -DskipTests package`
and the Python commands above. The PowerShell initializer is the supported
one-command Windows infrastructure setup; it is not a POSIX shell script.

## Existing data, updates and interruption

No fuzzy name matching is performed. Existing ~40 legacy Exercise/Variation UUIDs
remain untouched, including every plan/log reference and archived entry. The
42 imported records form a collection via `GYMSTAR_CURATED_42`; Mobile starts
with that tag selected, and removing the chip exposes the broader active library.
The entire DB is never forced to 42 exercises.

Source keys and the `gymstar:curated:` UUID derivation are permanent. Import
receipts in V84 store dataset version, payload checksum, applied optimistic
version and a fingerprint of Exercise, Variation, equipment/muscle/tag/media
links. An altered version/fingerprint preserves Admin edits and archive state.
No implicit force-update or automatic reactivation is provided. Review a conflict
with the content owner before any separate reconciliation operation.

Each entry is transactional and serialized with the collection advisory lock.
Objects/media IDs derive from source key, private bucket and content checksum.
Scan runs through `BinaryMediaStorage.scanAndVerifyClean`; only successfully
scanned uploads are registered through `CatalogMediaStore`. A crash after object
upload can leave an unreferenced deterministic object. Retry reuses that key;
objects with shared references are never deleted by this importer. Dataset
updates detach superseded links only after optimistic/fingerprint checks and
retain prior objects/metadata. Each committed update records a SYSTEM audit event.

Reconciliation reads every media link and fetches/checksums every object after
create/update and on an unchanged rerun. A different configured bucket, missing
object, deleted/quarantined metadata or checksum drift fails, rather than silently
registering/reviving content. Storage credentials come from the target environment.

## Verification commands

```powershell
python -m unittest discover -s tools -p test_exercise_catalog.py
.\services\backend\mvnw.cmd -f services/backend/pom.xml '-Dtest=CuratedCatalogDatasetTest,CuratedCatalogIntegrationTest,WorkoutHistoryAuthorityIntegrationTest,CoachingSharingIntegrationTest' test
npm --prefix apps/mobile run typecheck
npm --prefix apps/mobile run lint
npm --prefix apps/mobile test -- --runInBand --testPathPatterns='Exercise|exerciseImages|exerciseGallery|trainerWorkoutHistory'
npm run validate:contracts
npm run validate:ux-docs
```

The catalog integration test starts isolated PostgreSQL 18, real S3-compatible
storage and ClamAV. It covers dry-run, partial interruption/retry, rerun counts,
dataset update, Admin edits/archive, preserved legacy identity, authenticated
binary reads and unrelated private-media denial. The history integration test
executes actual PostgreSQL transactions/row locks, pagination/windows, detail,
missing/revoked/expired scope, outsider/ended relationship and concurrent
revocation. Source tests, storage/DB integration, Browser and native are separate
evidence layers. See the implementation evidence for actual run results.
