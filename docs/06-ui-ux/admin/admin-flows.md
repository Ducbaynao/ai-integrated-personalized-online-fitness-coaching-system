# Admin Flows

[GymStar canonical](../references/gymstar-prototype-reference.md) chưa có Admin HTML trong tập entry/import đã kiểm. Các flow/screen dưới là product specs; dùng shared light palette/system typography với desktop density, tables/sidebar và permission-scoped actions. Không suy Student prototype bao phủ Admin hoặc hạ điều kiện authority để giống mock.

## 1. Trainer application review

1. Admin có `TRAINER_VERIFY` mở review queue.
2. Xem profile, application, certificate và previous review.
3. Approve, Reject hoặc Request More Information.
4. Sensitive decision yêu cầu reason và có thể step-up authentication.
5. Kết quả lưu audit; capability coaching chỉ kích hoạt khi policy đầy đủ.

## 2. User lifecycle action

Admin tìm User trong allowed scope, xem lifecycle/security/report context, chọn Suspend/Unsuspend/Disable/Force Logout. Dialog hiển thị impact, reason, permission và audit. Không cho sửa workout/goal tùy ý.

## 3. Knowledge publishing

Create/Import → Metadata → Processing → Review → Publish. ACTIVE version không sửa đè. Thay đổi tạo DRAFT version mới và publish qua permission/step-up policy.

## 4. Moderation case

Review reporter, subject, evidence và history. Chọn Dismiss, Warn, Feature Restriction, Suspend hoặc Escalate. Mọi action lưu reason, actor, target và time.

## 5. Privileged data access

Admin mở từ Support/Report/Security case, nhập reason, target, scope và duration. Step-up khi cần. Session hiển thị expiry banner và mọi truy cập được audit. Không dùng quyền ADMIN chung để đọc private chat hoặc progress photo.

## 6. Data correction

Support Case → proposed correction → business validation → before/after review → execute → audit. Không cung cấp generic database editor trong Admin UI.

## 7. AI operations

Admin xem run status, latency, token usage, model/prompt version, validation và error. Replay/evaluation tạo evaluation result, không tự tạo business action hoặc áp dụng vào Student data.


## GymStar Admin update — 03/12/2026

- Configuration: open F01 status → review impact → reason + step-up → submit expected state/time → atomic flag/audit. A stale or replayed command returns 409 and needs a refreshed review. `OPERATIONS_ADMIN` composes SYSTEM_CONFIG_MANAGE without auto-granting it to existing ADMIN users.
- Knowledge publication: explicit KNOWLEDGE_PUBLISH, reason, reviewed content hash and step-up; lock/recheck lifecycle and specialist/technical readiness; append audit and indexing job in one transaction. General provider/validator free text is omitted from operational AI responses.
- Correction: support case → scoped DATA_CORRECTION grant → `/data-corrections/new` → backend preview with shared validation and audited access → review before/proposed changes → step-up → apply with expected source snapshot. Scope/expiry/source are rechecked under row lock; a source change requires a new preview. Historical measurement records survive. Legacy execution callers remain supported.
- Operations: one infrastructure workspace has knowledge-job, notification-delivery, media-scan aggregate and integration-health tabs. These are read-only projections; secret health details, raw notification bodies/recipients, private media IDs and storage references are excluded.
