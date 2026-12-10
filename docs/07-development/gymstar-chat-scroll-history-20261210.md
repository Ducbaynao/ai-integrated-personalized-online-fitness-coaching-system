# Conversation history on upward scroll — 2026-12-10

Base: `d66bcdddbdd2070ab7aebc66e8c0a3022667be59`, branch
`codex/gymstar-curated-catalog-history-20261209`, Draft PR #223.
Scope: B08 conversation UI for Student/Trainer coaching (standalone and embedded
coach modal), plus social direct/group conversations. No backend/domain or DB changes.

## Behavior

- Remove all three “Tải tin cũ” controls. Scrolling upward within160px of the top
  requests the next authorized page through the existing query/cursor API.
- A synchronous lock and attempted cursor prevent duplicate calls from consecutive
  events. Background refetch is not cancelled; upward intent waits for it to finish.
  Exhausted, failed or unauthorized reads do not loop. Retry is explicit after failure.
  Incoming-message invalidation can silently cancel an older-page fetch; a successful
  query result without page advancement requeues that read after refetch. A real
  error never becomes an automatic retry loop. This race has a real QueryClient
  regression (RED before the follow-up fix, then PASS), retaining draft and share sheet.
- Loader/retry occupies the same44px top slot in every state. Transient cached-read
  errors use that slot too, rather than inserting a large card above the reader.
- Native ScrollView uses maintainVisibleContentPosition (skipping the fixed header)
  during its layout transaction, without a second JS prepend correction. Web disables
  browser overflow anchoring to avoid double correction.
- On Web, measure the first visible message before requesting. After added rows commit,
  correct against that same message's window position. Total height growth is not
  an anchor: incoming messages below must not affect the prepend correction. Keep
  the anchor through later size updates; explicitly scrolling to newest clears it.
- Incoming messages while reading history show the existing new-message affordance.
  History never forces the bottom. Status updates/unchanged IDs are not new messages.
  Composer/draft/sheet ownership stays in existing mounted components.
- Late measurements after unmount cannot start requests or scroll another thread.
  Actor/session/capability and authority concealment remain. A compatibility adapter
  retains the AI turn viewer's separate history behavior; no AI domain/F06 change.

## Verification and limits

A new regression first failed: upward scrolling made zero history requests. Hook
tests cover fetch/deduplication, cursor retry/exhaustion, refetch queuing, old/new
rows together, unchanged IDs, bottom behavior and unmount during measurement.
Coaching integration covers both presentations and draft retention. Existing
sheet/retry/permission and social/AI consumer regressions are included. Final focused suite: **182 tests /23 suites PASS**; TypeScript, focused ESLint
and UX documentation validation (18 required files) PASS. CI is tracked for the
new commit separately; no older-head CI result substitutes for it.

Browser Use returned `Local browser access is unavailable for this chat` before
tab access. Actual CSS360/390/430 scroll/focus acceptance is **NOT RUN**. Physical
Expo Go acceptance is **NOT RUN**; unit/type checks are not native proof. No
substitute UI automation or fabricated screenshots are used.

## Owner acceptance

Restart CI-mode Metro18091 after source changes. Open an authorized conversation
with more than one page on Web and Expo Go. Scroll near the top and check the same
visible message before/after; scroll rapidly, retry failure and reach the beginning.
While reading, receive a new message and wait through multiple15s refetch cycles:
retain offset, draft, keyboard focus and an open share sheet. The explicit new-message
action must still return to newest. Repeat standalone Coach, embedded Coach and
social direct/group paths using existing synthetic fixtures. No demo reset/seed.
