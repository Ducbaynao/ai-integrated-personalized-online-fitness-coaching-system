# Chat time interaction and lifecycle QA — 2026-12-10

Base: `bc64562650182b0286154396ef6ef1697e6281a9`; branch
`codex/gymstar-curated-catalog-history-20261209`, Draft PR223.
Scope: B08 coaching standalone/embedded modal and social direct/group presentation.
No backend, DB, credentials, demo history or F06 changes.

## Findings and remaining runtime investigation

The owner's observed 10–20s reload is **OPEN**, not certified resolved by source
or simulated tests. No document reload was observed in this checkpoint: Browser
could not reach a live page. A prior retry timed out at Page.navigate and
Emulation.setFocusEmulationEnabled; the latest attempt returned
`Local browser access is unavailable for this chat`. Owner then explicitly chose
source/tests first.

Confirmed source path: CoachChatModal previously chose its error branch for any
outer lookup failure, unmounting the loaded ConversationScreen and its composer,
even with retained successful query data. A transport/service failure after
invalidation could therefore discard sheet/local selection/focus. The modal now
uses the same cached-read guard as the inner coaching/social screens: retain an
already loaded read for transport/408/429/5xx, conceal on authority denial or an
unknown error. This does **not** prove that such a failure caused the owner's
specific periodic observation. Social's cached title and messages query eligibility
also remain stable during an explicitly classified transient thread-read failure.

Inspected identity: conversation keys own actor/capability/auth epochs and thread;
useDiaryScope and its live callback are memoized by that identity. Successful
15s polls/presence renders do not inherently change those keys. Composer focus
cleanup calls clear(), so a real blur/remount or focus-effect restart is observable
and must be correlated before changing focus cleanup. WebSocket 1008 authority
concealment remains; reconnect, polling interval and real-time are unchanged.

Opt-in development trace: `EXPO_PUBLIC_CHAT_DIAGNOSTICS=1`, prefix
`[GymStarChatTrace]`, build `chat-time-20261210-v1`. Trace includes component instance
mount/unmount, query read counts/flags, focus start/cleanup/composer clear, socket
open/close code and scroll corrections. Auth/capability epochs and Web document
performance.timeOrigin distinguish session changes and document replacement.
Whitelist accepts finite numbers/booleans only; no message/actor/thread IDs,
content, query payload, URI, credential, token or error text is serialized.
Disabled by default and excluded from production execution by __DEV__.

## Owner time interaction

- No visible “Ngày giờ” text/control. Tap plain message to toggle its clock and
  persistent background highlight; tap again to restore. Interactive media has a
  separate44px clock icon action with accessible button label/state and keyboard
  activation, as a sibling of content controls. No outer button around buttons.
- HH:mm centers in the whole conversation row, above the bubble. Opening creates
  a24px gap with140ms easing; reduced motion is static, including while preference
  is initially unknown. Existing GymStar lavender/purple tokens remain.
- Server instants only, explicit Asia/Ho_Chi_Minh display timezone. Missing/invalid/
  date-only/offset-less values are unknown; device clock/timezone never supplies
  a fabricated sent time. Actual server receipts alone supply status.
- A fixed day marker precedes the first loaded row and any display-day change.
  In the same day a gap >=2h creates a fixed HH:mm group marker. Two hours is an
  **initial implementation choice**, not a rule inferred from the reference app.
  Adjacent message comparison uses the combined deduplicated chronological pages,
  including the seam after prepend and identical instants. A selected clock equal
  to the fixed clock immediately above it is not repeated.
- Selection belongs to the stable message key and survives refreshed objects.
  Opening media/playback/resources does not select/toggle time. Sent/received
  surfaces darken using existing tokens; nested content surfaces share selection.

## Scroll ownership

Automatic older pagination and its small fixed loading/retry slot remain. No
“Tải tin cũ” action returns. Unchanged content size does not issue a redundant
scrollToEnd. Inspecting a message turns off bottom-following for that layout
change. A retained Web history anchor rebases to the tapped whole-width row,
whose top remains stable as its inner clock gap opens; pending prepends still
have a reading anchor. Native keeps ScrollView's single anchoring owner.
New incoming messages while reading show the existing explicit newest action.
Source/fixture tests cannot establish native layout behavior.

## Validation

Local focused regression: **196 tests /27 suites PASS**, including existing AI
turn-viewer scroll consumers; counts are not added across repeated runs.
TypeScript PASS; focused ESLint PASS with zero warnings; UX docs validator PASS
(18 required files); whitespace check PASS. Modal regression under the pre-fix conditional FAILS: loaded
`retained-chat` disappears on transient error; restored guard PASS (1/1).
This before/after is component evidence, not the owner's live periodic symptom.
The first new time-interaction regression also failed against the old visible
“Ngày giờ” implementation. Final suites cover sent/received selection across
updates, highlight/centering, reduced motion/140ms option, exact2h, midnight,
timezone/invalid instants, identical stamps, pagination seams, non-nested actions,
concurrent prepend/incoming/inspection, draft/sheet, transient errors and denial.
Final accessibility review preserves the plain message's text as its accessible
name rather than overriding it with a generic time-action label. Toggle help is
an accessibility hint; the separate media clock retains its explicit label/state.
After this adjustment, the five affected suites pass57 tests and focused lint
passes with zero warnings. These counts are not added to the196-test run.

HTTP readiness rechecked: API18090 /actuator/health200; Metro18091 /status returns
packager-status:running; current Wi-Fi192.168.1.6. Listening PIDs3560 (API) and
29064 (Metro). These probes establish server readiness only. Metro's CI-mode
graph predates these edits; restart is still required to serve this source.
No backend/domain/data operation or DB switch was performed in this checkpoint.
Previous base-head CI48509344005 completed successfully for bc645626; it does
not certify this change. The PR tracks the new exact-head CI separately.

Browser CSS360/390/430
2-minute focus/draft/incoming/history/sheet/time acceptance: **NOT RUN**.
Physical Expo Go keyboard/gesture/animation acceptance: **NOT RUN**, no connected
physical test device. HTTP readiness is a separate result, not visual proof.

## Owner replay and trace interpretation

Restart the CI-mode Metro from this worktree after edits, preserving CI=1,
heap2048 and max-workers1 (Windows watch previously exhausted file handles).
Enable the diagnostic flag before restart. Hard reload Web; reload Expo Go.
Use existing synthetic accounts/QA template and isolated clone, without reset/seed.
At CSS360/390/430 leave each coaching standalone/modal/social direct path open
at least2min. Type a draft, keep focus/keyboard, scroll older history, receive a
synthetic peer message, keep a share sheet open and toggle sent/received/plain/
media times. Verify the selected bubble remains and no overlapping/nested action.

Correlate the symptom with trace: changed documentStart => new document; same
document but changed instance with UNMOUNT/MOUNT => component replacement; stable
instance plus pending/readable/row transition => render replacement; stable rows
and focus but scroll correction => layout/anchor. Correlate epochs and socket
close codes without inferring cause from the15s interval alone. Normal actor/
logout/permission changes should still conceal, clean up and replace scope.

## PowerShell runtime replay

In the existing Metro terminal press Ctrl+C first to release18091. Then:

```powershell
Set-Location 'C:\Users\ADMIN\.codex\worktrees\gymstar-curated-catalog-history-20261209\gymstar'
$env:EXPO_PUBLIC_API_BASE_URL = 'http://192.168.1.6:18090/api/v1'
$env:EXPO_PUBLIC_WEB_API_BASE_URL = 'http://127.0.0.1:18090/api/v1'
$env:EXPO_PUBLIC_CHAT_DIAGNOSTICS = '1'
$env:NODE_OPTIONS = '--max-old-space-size=2048'
$env:CI = '1'
$env:BROWSER = 'none'
npm --prefix apps/mobile run start -- --go --lan --web --clear --port 18091 --max-workers 1
```

Web uses http://localhost:18091. Expo Go on the same LAN uses
exp://192.168.1.6:18091 (or the QR printed by Expo when available).
Neither URL proves that a phone has connected. Do not run a second Metro on
the occupied port. After collecting the opt-in trace, remove the diagnostic
flag and restart to turn it off.
