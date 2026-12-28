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

## Student UI references

Compare Student screens and shared Mobile components with the closest current pattern alongside the canonical HTML. Check the active capability. Paths below are relative to `apps/mobile/src/features/`. Reuse the relevant interaction and hierarchy. Keep the Home gradient, profile ruler and editing controls local to screens that need them.

| Student tab | Inspect | Reuse |
| --- | --- | --- |
| Trang chủ | `daily-diary/StudentDailyDiaryHome.tsx`, HomeMetricCards, HomeScheduleTimeline | Two compact cards emphasize values over units. Arrows flank a centered “Hôm nay · 12/12” calendar trigger. Show the day's timeline or one short empty state. |
| Cá nhân hóa | `daily-diary/PersonalizationTabScreen.tsx`, PersonalPlannerCalendar, ReadOnlyScheduleCalendar | Rounded white rows with icon, left-aligned text and chevron. Center month navigation over a seven-column grid. Distinguish planned, selected, today and unavailable dates with accessible states. Open day details on demand. |
| Cá nhân | `student/StudentPersonalScreen.tsx`, `measurements/BodyMap.tsx` | Group related facts. Use a short muted label, prominent localized value and smaller unit, e.g. “76,6 kg”. Show “—” for missing values. Separate editing from inspection. |

### Copy and sharing

- Review the whole sheet including child components. State each fact once. Keep actionable errors, confirmation, permission and missing-data states. Move obvious tap instructions into accessible hints. Use the light sheet, short heading, close action and a reachable primary action.
- In direct chat with a clear destination, omit the repeated “Người nhận” line. Preserve target binding. Identify the destination when ambiguous or switchable.
- **Chia sẻ lịch** — Prefer selectable library rows. Omit redundant “Giáo án đã lưu trong Kho” and the permanent unsupported nutrition notice. Preserve the saved title verbatim. Avoid redundant generated ranges, retain unambiguous years and show the inclusive last day. Never parse free text as date authority. Disable out-of-range cells with accessible labels. Remove repeated “Chọn ngày…” and “Ngày xám…” legends including calendar fallbacks. Keep previews and received snapshots read-only.
- **Chia sẻ chỉ số** — Prefer the Home day selector and date picker over raw ISO entry. Load readings on day change, distinguishing empty, loading and retry. Offer selectable rows with metric, value, unit and time. Distinguish multiple readings. Keep selection explicit, preview before sending and prevent stale selections after a day change.
- **Date and time** — Keep ISO dates, timezone identifiers and exclusive bounds in data. Omit raw IANA identifiers such as `Asia/Ho_Chi_Minh` from ordinary date-only summaries. Preserve [component time rules](../../../docs/06-ui-ux/component-specifications.md) for recorded instants, unknown zones, scheduling, DST choices and confirmations. Never strip offsets globally or silently use device time.

## Actor routing

- Student: [flows](../../../docs/06-ui-ux/student/student-flows.md) and [screens](../../../docs/06-ui-ux/student/student-screens.md); use only the canonical mapped HTML coverage.
- Trainer: [flows](../../../docs/06-ui-ux/trainer/trainer-flows.md) and [screens](../../../docs/06-ui-ux/trainer/trainer-screens.md). Main index has shared shell/selected coaching presentation; the separate coach dashboard is partial supplementary coverage, not a replacement shell or full Trainer specification.
- Admin: [flows](../../../docs/06-ui-ux/admin/admin-flows.md) and [screens](../../../docs/06-ui-ux/admin/admin-screens.md). No Admin HTML coverage was found in the inspected source set; use product specs/shared design system at desktop density and label supplementary design.
- New navigation/screen: update [inventory](../../../docs/06-ui-ux/screen-inventory.md) and traceability. New reusable pattern: update its spec and affected tokens/callers within authorized scope.

## Authority and visual boundaries

Only SELF_DIRECTED and HUMAN_COACH are coaching modes; AI Assistance has no business authority. Student owns Goal/strategic Nutrition decisions; Trainer authority requires the valid relationship/scope. Preserve history, planned/actual separation, unknown rather than zero and confirmed authorized transitions. Admin is Platform Authority, not Coaching Authority.

The canonical reference records the current system UI font, light palette, one-row composer and read-only Home-style shared snapshot requirements. PDF font assets are separate. Do not treat permission-driven disabled, missing data or real error/busy states as defects merely because a mock differs. Raise an exact contract/authority conflict when one exists; do not ask again for settled visual decisions.

### Messaging surfaces

- Use the shared chat avatar. Only eligible coach metadata enables a continuous blue (#3184F5) ring with a localized lavender (#A9AAF1) highlight at 1–2 o’clock via colors.coachRing. Leave a small surface gap around photos and initials. Never use hard color blocks or give student accounts a coach ring.
- For long previews and forms, keep the header and primary actions visible where appropriate. Let one body scroll between them. Reuse existing sheet controls and allow short sheets to fit content.
- Use existing Vietnamese catalog labels for live values and frozen snapshots. Keep internal English labels, keys and enums out of visible text and accessibility names. Preserve user content, standard symbols, precision and timestamps.

## GymStar · 2026-12-12

Use the five shared GymStar tabs for all mobile accounts. The only primary student-management entry is the Home group icon. Keep professional fields in Personal and omit personal goals for eligible coaches. Maintain the blue–lavender ring.

## GymStar · 13/12/2026 · Trải nghiệm cá nhân

Dùng màn học viên hiện hành làm chuẩn cho chức năng cá nhân của HLV. Ưu tiên cùng component, token và điều hướng. Chức năng huấn luyện mở rộng theo quyền, tách người thao tác và học viên trong truy vấn và lệnh ghi. Tránh duy trì hai giao diện cá nhân song song. Khi sửa thành phần dùng chung, đối chiếu hai tài khoản có dữ liệu ở cùng kích thước, cả màn con, sheet, thao tác, tải lại và quay về. Ghi riêng bằng chứng Browser và thiết bị. CI xanh chưa xác nhận giao diện. Không lấy SuperFit cũ ghi đè GymStar.

## GymStar v5.3 · Lịch cá nhân và huấn luyện

Chỉ mở yêu cầu AI tạo hoặc đổi lịch trong ChatGiHiHi. Giữ quyền xem đề xuất đã có. Hiển thị người nhận, nút quay lại và trạng thái kế hoạch trước khi cho phép xếp lịch. Phân biệt thiếu kế hoạch với thiếu quyền. Tách lịch cá nhân của HLV khỏi lịch học viên. Dùng bộ lọc nháp chung, thu gọn tiêu chí nâng cao và chỉ hiển thị tổng do API trả về. Xem danh mục trong docs/07-development/gymstar-v53.md.

## GymStar v5.4

- Dùng trang chủ, Cá nhân hóa, Tin nhắn và Học viên của tôi làm mẫu. Header căn trái, mũi tên có nhãn truy cập, vùng chạm ít nhất 44 × 44. Một hành động chính, nội dung cuộn độc lập với nút lưu.
- Đối chiếu giá trị lớn, ngày, điểm được chọn và độ đầy đủ. Không thay số liệu thiếu bằng 0 hay số ngày khác. Kiểm tra dấu phẩy thập phân, tên người nhận và tên bản chụp khi chia sẻ.
- Kiểm tra ảnh chụp trước và sau ở 360 × 780, 390 × 844, 430 × 932, 360 × 540, 360 × 400 và 1366 × 768. Thử bàn phím, thu hồi quyền, mất mạng, quay lại và thay đổi người xem. Ghi riêng kết quả trên thiết bị.

Trong hội thoại Web, kiểm tra Home và PageUp trước mọi thao tác chuột. Dùng cùng cơ chế chống tải trùng và neo tin nhắn. Với lịch tháng, truy vấn từ đầu tháng đến trước đầu tháng sau trong múi giờ hiển thị.

## Kiểm tra giao diện v5.6

Mỗi trạng thái và thông tin phụ chỉ xuất hiện một lần trong cùng ngữ cảnh. Dùng nhãn tiếng Việt cho mã kỹ thuật, có nhãn dự phòng. Khi đi từ hồ sơ học viên, giữ đúng người và kiểm tra lại quyền. Chỉ mở bộ chọn ở luồng chung. Tách danh sách, tạo mới và xem trước. Khi đổi học viên, bỏ dữ liệu nháp gắn với người trước.

## Luồng nhiều bước v5.7

Giữ người nhận và ngày lịch địa phương khi mở biểu mẫu. Tính tuần đầu từ tuần của buổi, báo ngày khác trước khi chọn. Tham số điều hướng chỉ dùng để gợi ý. Kiểm tra quan hệ và quyền hiện hành khi mở và gửi.

Tách giáo án cá nhân khỏi kế hoạch huấn luyện. Tách lịch sử khỏi màn soạn và xem trước. Khi trống, nêu phạm vi dữ liệu đã tải và đưa ra bước tiếp theo có thể thực hiện. Không dẫn người dùng trở lại chính bộ chọn đang trống. Khi thiếu ảnh, thu gọn vùng thay thế.

## GymStar v5.11 · Phạm vi huấn luyện

Quyết định của owner thay thế hướng dẫn cũ về điều hướng. Chi tiết học viên chỉ gồm Nhắn tin, Lịch tập, Đề xuất lịch tập, Tiến độ và số đo cùng thao tác vòng đời quan hệ. Giữ xác nhận khi tạm dừng hoặc kết thúc. Hai vai trò giữ lịch và Kho giáo án cá nhân. Từ 19/12/2026 đã gỡ hai màn nhật ký và API ghi tay. Đã gỡ ước tính bữa ăn và quản lý mục tiêu dinh dưỡng. Chatbot hỏi mục tiêu cho từng thực đơn. Giữ dữ liệu lịch sử, biểu đồ năng lượng và thực hiện buổi tập.

HLV xây dựng bài tập trong Cá nhân hóa và Kho giáo án. Dùng Đề xuất lịch tập để tạo, chỉnh sửa và gửi lịch. Không mở lại Chương trình tập luyện riêng, lịch hẹn, đề xuất lặp mới, trang thay đổi riêng, lịch sử quan hệ, đánh giá, kiến thức AI, tóm tắt AI hay chức năng quản lý nhật ký và mục tiêu của học viên. Giữ chatbot, dữ liệu lịch sử, quyền truy cập và yêu cầu giám sát. Kiểm tra liên kết cũ, thông báo, lịch qua ngày, trang thấp và trạng thái chờ khi rà giao diện.

## GymStar v5.12

Dùng GymStarLogo từ assets/brand/gymstar-mark.png cho xác thực và trang chủ. Dùng màu gốc trên nền sáng, trắng trên nền tím. Không lặp logo ở màn con. Dùng CoachHeading, ProposalSummary và LibraryProposal cho luồng lịch. Tránh nút quay lại toàn chiều rộng, nhãn múi giờ lặp và mã phiên bản trên màn thông thường.

## GymStar v5.13

- Đặt icon quay lại trong header. Tránh nút Quay lại toàn chiều rộng ở đầu trang.
- Cho phép nhấn cả card. Tách thao tác nhanh thành nút ngang hàng, bỏ nút Xem chi tiết lặp lại.
- Ẩn heading rỗng. Hiển thị múi giờ khi cần phân biệt, tránh lặp metadata, tên giáo án và tên buổi.
- Dùng sheet ngắn cho phản hồi với một động từ như Chấp nhận. Tránh ghép hai lần xác nhận.
- Tạo mới, chỉnh sửa và đổi giờ dùng chung ScheduleTime. Kiểm tra qua ngày và giờ địa phương mơ hồ.
- Phân biệt bản đã cập nhật với bản rút cuối cùng và trạng thái đề xuất với hiệu lực từng buổi.
- Không phục hồi tính năng đã gỡ dựa vào tài liệu cũ hoặc API còn phục vụ dữ liệu lịch sử.

## GymStar v5.14

Một lỗi chỉ hiện tại một vị trí. Điều kiện trong View phải là boolean để tránh chuỗi rỗng trên Web. Đặt lỗi chọn ảnh cạnh footer cố định, kiểm tra ở 360×400. Một mốc đo chỉ hiện giá trị hiện tại, hai mốc so sánh được có delta 0 vẫn phải hiển thị 0.

## GymStar v5.15

Ưu tiên thẻ có tìm kiếm trong kho giáo án. Đặt hành động chính ở chi tiết, giữ footer ngoài vùng cuộn. Dùng tiêu đề chức năng riêng với tên dữ liệu. Đưa lỗi đầu tiên vào vùng nhìn thấy. Đối chiếu checklist trên màn thấp, bàn phím mở và tên dài. Tách bằng chứng hiển thị khỏi kết quả ghi dữ liệu.

## GymStar v5.16

- Student và Coach chỉ lọc bài tập theo nhóm cơ và thiết bị. Loại điều kiện cũ trước khi đếm, hiển thị và truy vấn. Không hiển thị độ khó hay bộ lọc nâng cao. Thẻ ưu tiên ảnh, tên, nhóm cơ và thiết bị. Hiển thị tổng kết quả chính xác, ẩn tiến trình phân trang kỹ thuật.
- Xem trước áp dụng phải dùng cùng mốc với dữ liệu ghi. Giữ ngày gốc, yêu cầu chọn lại nếu ngày không hợp lệ. Dịch từng ngày theo độ lệch so với đầu kỳ, gồm ngày nghỉ. Hiện phạm vi thay thế và ngày xung đột trước khi xác nhận.
- So sánh ngày nguồn, yêu cầu, PostgreSQL, API tháng, Trang chủ, Cá nhân hóa và chi tiết từng ngày. Kiểm riêng lịch qua năm, nháp ngoài phạm vi, tài khoản, vai trò và gửi lại cùng lệnh. Ghi rõ bằng chứng theo từng tầng.


## GymStar v5.17

Tách ngày khỏi tên học viên trong tiêu đề. Ưu tiên hiển thị tên bài tập khi thiếu ảnh. Với giáo án đã bắt đầu, phân biệt giữ lịch còn lại và dời lịch. Thước cân chỉ xem trước đến khi bấm Lưu số đo.
