---
name: digital-fitness-ui
description: Design, implement, or review Student Mobile, Trainer Mobile, and Admin Web screens, navigation, tokens, components, accessibility, or visual acceptance for GymStar; use with digital-fitness-core.
---

# Digital Fitness UI

The owner-selected **GymStar HTML prototype and current owner decisions** are the visual/interaction reference for covered surfaces. Start with the [canonical GymStar reference](../../../docs/06-ui-ux/references/gymstar-prototype-reference.md), which identifies source/imports, coverage, precedence and extensions. SuperFit/Figma is historical or supplementary; it does not override GymStar or require a Figma inspection for covered HTML screens.

## Required workflow

1. Load [digital-fitness-core](../digital-fitness-core/SKILL.md). Keep business contracts, authority, unknown data and lifecycle independent of prototype demo behavior.
2. Read the canonical GymStar reference, [UI overview](../../../docs/06-ui-ux/README.md), [tokens](../../../docs/06-ui-ux/design-tokens.md) and [components](../../../docs/06-ui-ux/component-specifications.md).
3. Identify actor, screen/feature, navigation entry, relevant source files/states and [traceability row](../../../docs/06-ui-ux/references/traceability-matrix.md). Use the actor routing below; do not infer coverage from filenames.
4. Follow [implementation workflow](references/implementation-workflow.md): inspect actual prototype imports/state and current app code before editing. Use Figma only when it is actually the selected supplementary source.
5. Reuse shared components/tokens, updating a stale visual rule when it conflicts with an approved owner decision. An existing legacy route or token is not a reason to revert to the old UI.
6. Preserve [domain invariants](references/domain-invariants.md), applicable [screen states](../../../docs/06-ui-ux/screen-states.md) and [accessibility](../../../docs/06-ui-ux/accessibility.md). Prototype localStorage, mock roles, demo data and permissions are not production behavior.
7. Compare rendered app/prototype at actual CSS360/390/430 and relevant native sizes/states; use the [review checklist](references/review-checklist.md). Rendering a component or passing geometry/unit tests is not visual acceptance. Report missing capability/device as NOT RUN; do not bypass policy.
8. Update the relevant docs/traceability when a pattern, token or navigation contract changes; record implementation and verification separately, preserving historical evidence.

## Actor routing

- Student: [flows](../../../docs/06-ui-ux/student/student-flows.md) and [screens](../../../docs/06-ui-ux/student/student-screens.md); use only the canonical mapped HTML coverage.
- Trainer: [flows](../../../docs/06-ui-ux/trainer/trainer-flows.md) and [screens](../../../docs/06-ui-ux/trainer/trainer-screens.md). Main index has shared shell/selected coaching presentation; the separate coach dashboard is partial supplementary coverage, not a replacement shell or full Trainer specification.
- Admin: [flows](../../../docs/06-ui-ux/admin/admin-flows.md) and [screens](../../../docs/06-ui-ux/admin/admin-screens.md). No Admin HTML coverage was found in the inspected source set; use product specs/shared design system at desktop density and label supplementary design.
- New navigation/screen: update [inventory](../../../docs/06-ui-ux/screen-inventory.md) and traceability. New reusable pattern: update its spec and affected tokens/callers within authorized scope.

## Authority and visual boundaries

Only SELF_DIRECTED and HUMAN_COACH are coaching modes; AI Assistance has no business authority. Student owns Goal/strategic Nutrition decisions; Trainer authority requires the valid relationship/scope. Preserve history, planned/actual separation, unknown rather than zero and confirmed authorized transitions. Admin is Platform Authority, not Coaching Authority.

The canonical reference records the current system UI font, light palette, one-row composer and read-only Home-style shared snapshot requirements. PDF font assets are separate. Do not treat permission-driven disabled, missing data or real error/busy states as defects merely because a mock differs. Raise an exact contract/authority conflict when one exists; do not ask again for settled visual decisions.
