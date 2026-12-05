# Admin Screen Specifications

[GymStar canonical](../references/gymstar-prototype-reference.md) chưa có Admin HTML trong tập entry/import đã kiểm. Các flow/screen dưới là product specs; dùng shared light palette/system typography với desktop density, tables/sidebar và permission-scoped actions. Không suy Student prototype bao phủ Admin hoặc hạ điều kiện authority để giống mock.

## AD-01 Dashboard

Layout desktop có sidebar và top bar. Hàng đầu là Action Required: trainer applications, moderation cases, failed AI runs, degraded integrations, content review và incidents. Platform/AI/System metrics nằm sau. Widget chỉ xuất hiện khi Admin có permission.

## AD-02 Users and Roles

Data table: identity, roles, profiles, lifecycle status, security state và last activity. Row detail chia Account, Roles/Permissions, Security, Reports, Audit. Sensitive action dùng AdminActionDialog.

## AD-03 Trainer Applications

Queue theo status/age/risk. Detail có application data, certificates, document viewer, verification vs activity status và review history. Decision bắt buộc reason.

## AD-05 Exercise Library

Table/list có status Draft/Active/Archived, muscle, equipment và trạng thái tư liệu khả dụng lấy từ backend. “Khả dụng” nghĩa là có ít nhất một file đã scan sạch và chưa bị xóa; không đồng nghĩa với việc không tồn tại media đang chờ xử lý hoặc bị từ chối. Danh sách không hiển thị object-storage reference và phải giữ phân trang/thứ tự ổn định khi một Exercise có nhiều variation, muscle hoặc equipment. Archived thay hard-delete khi đã có historical reference. Merge flow hiển thị canonical mapping và impact.

Canonical replacement trong B02 chỉ cập nhật ánh xạ từ Exercise đã lưu trữ đến một Exercise đang hoạt động; không viết lại tham chiếu lịch sử. Dialog hiển thị target hiện tại, tìm/chọn target mới, lý do và optimistic version. Khi B04/B05 usage consumer chưa có, impact phải ghi `Chưa khả dụng`, không hiển thị `0`; thao tác đặt lại cùng target hoặc xóa khi chưa có target bị khóa.

Usage counting và khả năng đọc Exercise archived từ màn hình lịch sử thuộc tích hợp B04 Workout Plan/B05 Workout Log; B02 chỉ cung cấp nền tảng lưu trữ, lifecycle và Admin read bảo toàn ID. “Duplicate signal” chưa có semantics phát hiện được phê duyệt, không được suy ra từ `ARCHIVED` hoặc canonical mapping và được deferred cho đến khi Product xác định nguồn tín hiệu, confidence/evidence và hành động review.

Create/Edit dùng Admin form metadata và stable code từ API. Create luôn tạo `DRAFT`; chỉ `DRAFT` có action Edit. Form hỗ trợ variations, muscles và equipment theo contract, cảnh báo thay đổi chưa lưu và xử lý optimistic version conflict mà không ghi đè âm thầm. `ACTIVE` và `ARCHIVED` giữ read-only trong checkpoint Draft Create/Edit.

## AD-06 Knowledge Publishing

Version list và pipeline state. Editor metadata tách processing/review/publish. Active version read-only; Create New Version là CTA thay cho Edit Active.

## AD-07 AI Operations

Dashboard có success/error/validation-failed/timeouts, latency và cost trend. Run Explorer filter request type, model, prompt version, status và time. Không lộ raw private input khi permission/scope không cho phép.

## AD-09 Moderation Cases

Case lifecycle, evidence, previous cases và action history. Action panel theo permission. Escalation giữ reason và target team.

## AD-10 Support Cases

Status Open/In Progress/Waiting User/Resolved/Closed. Tabs conversation, linked resources, correction actions và audit. Data correction luôn có before/after.

## AD-11 Privileged Access

Request list có reason, scope, target, opened/expired time và actor. Active session banner luôn nhìn thấy. Không cho quyền vô thời hạn mặc định.

## AD-14 Audit Log

Search/filter actor, action, target, time và correlation ID. Detail hiển thị before/after phù hợp với permission. Admin UI không có edit/delete audit event.

## AD-15 Configuration and Flags

Feature flag có environment, rollout strategy, audience, owner, status và history. Critical change yêu cầu validation, reason và audit; staged rollout cho Nutrition AI, AI Workout Generation, Pose Estimation và integrations.

## AD-16 Governed Nutrition Catalog

Route `/nutrition/catalog` chỉ dành cho Admin có `CATALOG_MANAGE`. Chọn tập nhỏ USDA Foundation Foods với FDC ID, release/date, URL bản ghi và nutrient trên 100 g; nutrient thiếu để trống, số 0 là giá trị xác nhận. Hệ số gram/serving hoặc gram/ml cần nguồn riêng. Tạo DRAFT, công bố, tạo revision và ngừng dùng bằng lệnh có audit; revision do Admin xác nhận trên food đang PUBLISHED có hiệu lực ngay cho lần ghi mới, nên UI cảnh báo trước khi gửi. Food Log cũ giữ snapshot. Form một portion không được âm thầm làm mất các portion khác khi tạo revision. Không có import hàng loạt hoặc API USDA live trong giao diện này.

## GymStar desktop implementation extension — 03/12/2026

AD-01 now shows permission-scoped live queues and source/definition labels; failures remain unavailable rather than zero. AD-02 gates every sensitive action with effective permissions and hides self suspend/disable. AD-03 uses privacy-minimal applicant display names. AD-05/06/09/10/11/14/16 share the light shell, form/table controls and dialog keyboard behavior.

AD-10 adds `/data-corrections/new` with real preview API, shared validation, before/after review, step-up and source-conflict protection. AD-13 is `/operations/{jobs,deliveries,media,health}` under one tabbed workspace; SYSTEM_CONFIG_MANAGE is mandatory. Job retries remain automatic worker lifecycle; no admin manual retry/cancel contract exists. AD-15 `/configuration` contains the F01 switch previously embedded in AI operations, with permission, reason, version conflict, step-up and audit. No generic secret editor, synthetic KPI, private data browser or live AI Apply control is introduced.

These are supplemental Admin designs: the chosen GymStar prototype has no Admin entry. Browser/test completion is recorded separately in the task evidence, never inferred from this specification.
