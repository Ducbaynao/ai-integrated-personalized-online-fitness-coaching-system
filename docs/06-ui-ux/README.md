# UX UI Specification

Đặc tả UX/UI nối presentation với dữ liệu/quyền nghiệp vụ. **Nguồn visual hiện hành là [GymStar prototype và quyết định owner](references/gymstar-prototype-reference.md)**; SuperFit/Figma chỉ là lịch sử hoặc tham khảo bổ sung cho phần chưa có mẫu tương ứng.

## Cách đọc

Từ root AGENTS, đọc [core](../../.agent/skills/digital-fitness-core/SKILL.md) → [UI skill](../../.agent/skills/digital-fitness-ui/SKILL.md) → [reference GymStar canonical](references/gymstar-prototype-reference.md), rồi:

1. [Nguyên tắc](design-principles.md), [tokens](design-tokens.md) và [components](component-specifications.md).
2. [Navigation](navigation-architecture.md), [screen inventory](screen-inventory.md), actor flows/screens tương ứng và [traceability](references/traceability-matrix.md).
3. [Workflow](../../.agent/skills/digital-fitness-ui/references/implementation-workflow.md), [states](screen-states.md), [accessibility](accessibility.md) và [checklist](../../.agent/skills/digital-fitness-ui/references/review-checklist.md).
4. [Source section map](references/source-section-map.md) khi đối chiếu domain coverage.

Reference canonical xác định đường dẫn prototype/import thật, coverage Student/Trainer một phần và phần Admin chưa có HTML. Với màn chưa có mẫu, dùng shared design system và product specs, ghi rõ extension. Không copy mock/localStorage/authority; không quay về UI cũ vì token/route legacy tồn tại.

## Bề mặt sản phẩm

| Bề mặt | Nền tảng | Người dùng | Mục tiêu |
|---|---|---|---|
| Student App | React Native | Học viên tự tập hoặc có PT | Thực hiện kế hoạch, theo dõi goal, workout, nutrition và progress |
| Trainer App | React Native | PT đã được xác minh | Quản lý học viên theo exception, xây plan và review progress |
| Admin Web | ReactJS | Admin theo permission | Quản trị nền tảng, nội dung, AI operations, support và audit |

## Bất biến không được phá vỡ

- Chỉ có hai Coaching Mode: `SELF_DIRECTED` và `HUMAN_COACH`.
- AI Assistance không phải Coaching Mode và không có business authority.
- Fitness Goal và Nutrition Goal thuộc Student; thay đổi chiến lược trong `HUMAN_COACH` đi qua proposal và Student xác nhận.
- Trainer có authority đối với Workout Plan trong coaching hợp lệ, nhưng không được trực tiếp đổi goal cá nhân.
- Coaching Mode được quản lý theo Coaching Period, không gắn cố định vào Student Profile.
- Goal mới, đổi PT hoặc kết thúc coaching không xóa fitness history.
- Coaching Appointment và Planned Workout có lifecycle độc lập.
- Missing nutrition hoặc measurement data phải hiển thị là thiếu/không xác định, không được biến thành số 0.
- System Alert và AI Recommendation phải khác nhau về nhãn, nguồn, hành động và màu sắc.
- Admin là Platform Authority, không phải Coaching Authority.

## Quy tắc hoàn thành màn hình

Một màn hình chỉ được coi là hoàn thành khi có:

- Trạng thái mặc định, loading, empty, error và permission denied khi phù hợp.
- Nội dung thực tế bằng tiếng Việt, không dùng lorem ipsum.
- Hành động chính và authority rõ ràng.
- Dữ liệu thiếu, chất lượng thấp hoặc ước lượng được đánh dấu.
- Touch target tối thiểu 44 × 44 trên mobile.
- Không hardcode màu, spacing, radius hoặc typography ngoài design tokens.
