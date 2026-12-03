# UI Review Checklist

Use the [canonical GymStar reference](../../../../docs/06-ui-ux/references/gymstar-prototype-reference.md) and the actual selected screen/state, not an old baseline.

## Product correctness

- [ ] Actor, capability, data scope and current server authority are correct.
- [ ] SELF_DIRECTED/HUMAN_COACH remain separate from AI Assistance; proposals do not silently apply.
- [ ] History, planned/actual and appointment/workout remain distinct.
- [ ] Missing/partial/estimated data is labeled, never invented as zero.
- [ ] Prototype demo/localStorage/role behavior has not entered production contracts.
- [ ] Permission-driven disabled/read-only behavior was not weakened to match a mock.

## Visual consistency

- [ ] Covered surface matches GymStar source/current owner decisions; uncovered design is labeled as an extension.
- [ ] Web UI uses Segoe UI / Arial / sans-serif; native UI uses platform system font. Verify computed family, weight and italic against current tokens/callers. There is no blanket ban on fontWeight/fontStyle.
- [ ] Vietnamese glyphs, fallback, truncation/wrapping and readable hierarchy are checked. PDF embedded fonts are assessed separately; historical Be Vietnam Pro assets/evidence are not automatically defects.
- [ ] Light palette, semantic/accent colors, spacing, cards and header/icon order match the selected reference. Legacy dark APIs do not permit a dark GymStar surface.
- [ ] Default composer has one row, ordered tools, trailing in-input emoji and transparent outlined like/send; bounded multiline, draft, focus, disabled/busy and intentional recording/preview controls work.
- [ ] Changed media states have real loading/error/retry, authorized viewer/player/download and correct lifecycle cleanup; no fake waveform or automatic incoming playback.
- [ ] Changed shared-plan preview/detail use the same read-only snapshot presentation, truthful time/count/unknown, secondary sender-only confirmed revoke and no live editor/completion logic.
- [ ] Modal/sheet/footer, bottom nav and scroll remain reachable; Admin retains appropriate desktop density rather than inheriting Student cards everywhere.

## States and accessibility

- [ ] Loading, empty/no-result, error, permission, busy and revoked states are checked where applicable.
- [ ] Touch targets, contrast, accessible names, value/unit text and visible focus meet the accessibility spec.
- [ ] Forms have labels, units and linked errors; charts have textual alternatives.
- [ ] Web keyboard, focus return and keyboard/footer layout work for the changed surface; native checks are recorded separately.
- [ ] Component/DOM assertions have not been presented as screen-reader or real-device acceptance.

## Final comparison and evidence

- [ ] App and reference use the same actual CSS viewport360/390/430; viewport/zoom and data differences are recorded.
- [ ] Source/import/commit/runtime mapping is explicit; render success, geometry/unit tests and HTTP are not Browser PASS.
- [ ] Missing browser/upload/device capability is NOT RUN; no policy/settings bypass.
- [ ] Inventory, traceability and docs reflect the change without upgrading historical NOT RUN or copying template brand/assets without verified scope.

## Chat — owner update03/12/2026
- [ ] Không header tím, gradient/fade hoặc nút gọi thoại/video; tên/quan hệ thật, truncate và ⓘ.
- [ ] Voice inline có playback progress thật, pause/resume/ended/replay, một player và session cleanup; không download voice; recording preview chưa gửi.
- [ ] Multiline→empty/code clear/send/emoji/draft đo lại, empty40px; một hàng CSS360/390/430 và vùng chạm44px.
- [ ] Tên bữa shared timeline14px/700 đo computed; PDF giữ riêng.
- [ ] Chi tiết hội thoại tải metadata theo loại có keyset, empty/error/retry; mở mục recheck current access+frozen audience, revoked không dùng cache cũ.
