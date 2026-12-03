# UI Implementation Workflow

Read the [canonical GymStar reference](../../../../docs/06-ui-ux/references/gymstar-prototype-reference.md) first. It owns source selection, priority and coverage; this file describes how to implement and verify a scoped change.

## Prepare and inspect source

1. Load core/UI skills and the relevant actor flow/screen, inventory and traceability. Name actor, feature, navigation entry, source data, actions and authority.
2. Locate the owner-selected prototype source. Read the actual HTML entry, linked CSS/JS, load order and relevant DOM/global handlers. Inspect imports and states; filename presence alone does not establish coverage.
3. Map the selected app screen/state to the canonical prototype surface. Inspect current components, token sources and platform adapters; identify source/runtime differences before claiming parity.
4. Separate visual/interaction requirements from business data, persistence, demo localStorage/roles and permissions. Record absent states/screens as design extensions, not verified prototype frames. Do not modify prototype or run its file-writing checks.

## Map and implement

- Reuse an existing component, compose a variant or justify a new shared presentation. Follow current owner-approved visual decisions; update stale tokens/callers within scope instead of using them to reject the new reference.
- Keep server queries/commands, authority, immutable identity/retry/version guards and ephemeral drafts in their existing layers. Do not import mock data or demo business handlers.
- Implement applicable loading, empty/no-result, error, permission, partial/unknown, busy, success and revoked states. Use friendly timestamps without losing recorded timezone/unknown semantics.
- Shared-plan preview/detail render the same immutable snapshot; retain proposal authority separately. Do not pull live editor/completion/current-time behavior from Home into shared history.
- Keep light presentation, accessible labels/focus and touch targets. Preserve safe area, scrolling, keyboard avoidance and draft ownership.

## Compare rendered states

1. Open the matching screen/state of app and prototype; record actual source/commit and fixture/runtime mapping. Different data or current permission may justify different content, not a different normal layout.
2. Use actual CSS widths360/390/430. Record innerWidth/height, device scale and browser zoom where available; requested viewport or screenshot filename does not prove actual CSS width.
3. Compare header, icon order, typography (computed family/weight/style and Vietnamese glyphs), spacing, cards, composer, modal/sheet, bottom navigation and scroll. Check keyboard/footer reachability and focus.
4. Capture default, text/multiline and relevant open preview/recording states; include loading/empty/error/permission/busy/revoked when changed. Do not invent states or mutate owner data to obtain evidence; use authorized fixtures.
5. Check Web and native separately. No browser capability/device means NOT RUN for that layer. Geometry, unit/component/HTTP checks do not replace Browser/native PASS. If browser/upload/policy blocks an action, stop that path, record the concrete limit and do not bypass settings or use an unapproved mechanism.
6. Report functional failure, visual mismatch, legitimate data/authority difference, missing prototype coverage and verification limit separately. Update docs/traceability without rewriting historical evidence.

## Optional selected Figma source

For an uncovered surface where Figma is actually selected, start from an exact file/page/frame URL or documented key/node. Retrieve relevant context and screenshot, inspect variables/components and record inspected nodes and gaps. Never guess that a missing frame exists. Historical SuperFit metadata remains in the [historical reference](../../../../docs/06-ui-ux/references/superfit-reference.md); it cannot override covered GymStar decisions.

Keep Figma read-only unless a design write is explicitly requested/authorized for an identified target. Do not copy generated template code, temporary asset URLs, branding or unsupported business behavior into production.

## Review / PR evidence

Read the [checklist](review-checklist.md). Record affected screen/requirement IDs, prototype source/imports, app source/dirty delta, runtime/API mapping, viewport/zoom, fixture, steps and screenshots. Separate source checks, Browser/native results and NOT RUN. Explain authority-sensitive differences and mark supplementary design. Use the existing docs validators and checks appropriate to actual code changes; prose-only changes do not require full mobile/backend suites.
