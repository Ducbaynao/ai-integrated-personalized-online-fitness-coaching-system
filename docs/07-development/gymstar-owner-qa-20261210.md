# Owner QA follow-up — exercise language and shared schedules

Source base: `2f5c6242d330121a48cb6d636712e17ab45e09c7`, branch
`codex/gymstar-curated-catalog-history-20261209`, Draft PR #223. This follow-up
does not change backend commands or restore F06. Main comparison remains
`61d2cb4122cf15aae7c3bdf38611396273901365`; main has not been merged by this task.

## Findings and changes

- Owner's screenshot contains the React Web error that a button cannot contain
  another button. `MessageBubble` rendered a role=button Pressable around
  `ChatContentCard`, whose snapshot/media actions are also buttons. `accessible=false`
  did not remove the outer button role. Interactive content now has a plain View
  parent and a separate timestamp disclosure; text-only messages keep their action.
- A sent schedule card with server status “Đã gửi” is present in owner evidence.
  It does not establish a failing share HTTP request. Local HTTP verification below
  succeeded; the confirmed render defect is reported separately from send semantics.
- Coaching and social conversation reads previously removed the composer/sheet
  for any detail refetch error. Message reads also hid previously loaded rows on
  transport errors. Retain a prior successful read only for transport/408/429/5xx,
  keeping mounted UI/drafts and existing polling/WebSocket behavior. Unknown errors
  and authority/source failures still conceal content; 403 revocation is tested.
  Uncertain sends (transport/408/429/5xx) retain payload and command key; changing
  templates stays unavailable until that attempt is resolved.
- Successful background refetch does not reproduce the reported reset in source
  tests. The owner's idle 10s/15–20s reset and “Chọn giáo án khác” interruption are
  **not yet confirmed resolved in Browser**. Do not equate the transient-error
  regression or invalid DOM correction with proof of their sole runtime cause.
- All 42 curated descriptions and available instructions are translated in context;
  official exercise names, source IDs, UUIDs, equipment identities and images remain.
  `sourceContent` retains the exact prior prose, alongside untouched source snapshots.
  Incline treadmill walking had no source instructions; none were invented.
- Dataset version `2026-12-10.vi.1` and manifest checksum updated. Existing importer
  version/fingerprint protections remain unchanged. Exact-source Mobile fallbacks
  localize already imported records and labels without overriding custom/Admin prose.
  Read-only DB audit found 40 legacy exercises with Vietnamese instructions, null
  variation prose and no guidance rows. Their English description prefixes are
  translated by exact source match; no extra techniques are inferred.
- Gallery no longer repeats image credits/legal copy or a license link below images.
  Header information action opens a deliberate source/license sheet. Tamadu/wger
  CC BY-SA 4.0, Raturi adaptation CC BY 4.0 and supplemental CC0 remain distinct;
  source URLs, AI/transform provenance and license links stay accessible. Repo
  LICENSE/ATTRIBUTION files and image metadata are retained.

## Verification layers

- Mobile focused regression: **252 tests / 33 suites PASS**; TypeScript and focused
  ESLint PASS. Simulated 60s refetch coverage
  is a unit test, not a real Browser idle acceptance result.
- HTTP, API18090 / isolated DB `report_demo_catalog_clone_20261209`: Student sends
  existing isolated QA template to demo Coach; Coach opens and reopens matching
  snapshot, same command retry returns same message ID, template unchanged, stale
  template version returns409. Evidence outside Git: `owner-qa-chat-http-20261210.json`.
- Dataset validation:42 entries /79 images /4,119,030bytes; Python3 tests PASS.
  Clone backed up before applying localized data. Dry run42 WOULD_UPDATE, import42
  UPDATED, second import42 UNCHANGED. Authenticated Student HTTP reads verified all42
  descriptions/instructions and original names. Original demo DB was not selected/reset/seeded.
- Browser360/390/430: **NOT RUN / BLOCKED**. Browser Use returned
  `Local browser access is unavailable for this chat` before tab access. No alternate
  UI automation or mock screenshot is substituted. Scroll/focus, successful live
  refetch, choose-again and sender/recipient UI acceptance remain open.
- Expo Go / phone: **NOT RUN by agent**; no physical device available.

## Owner recheck

Metro18091 is run in CI mode and does not watch edits. Restart it from this worktree
with heap2048, Web API127.0.0.1:18090 and native API192.168.1.6:18090, then hard reload.
Check the information icon/translated text; choose another template repeatedly;
leave list and preview open60s; retain a text draft through incoming messages;
send, receive as Coach and reopen after refresh. Record actual CSS360/390/430.
Keep original demo plan/history intact; use the existing isolated QA template.
