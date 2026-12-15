# Design Tokens

15/12/2026 — Trang chủ giữ nền tím `#7055DB`. Biểu đồ dùng `dashboard.trendWeight` (#159C91) cho cân nặng và `dashboard.trendEnergy` (#EF8A3C) cho kcal. Huy hiệu chuông dùng `dashboard.unread` (#B9254A). Kết hợp màu với nhãn, dấu chọn và số chưa đọc.

> Chuẩn visual/font hiện hành: [GymStar canonical](references/gymstar-prototype-reference.md). Tokens là shared implementation target; đối chiếu code và caller của đúng checkout, không suy parity từ tài liệu.

01/12/2026 — GymStar 3.10 dùng palette sản phẩm mới theo yêu cầu chủ dự án: brand `#7055DB`, canvas `#FAF9FD`, ink `#25223A`, muted `#777488`, border `#EEEDF3`. Toàn app light, kể cả Chatbot/QR; không có theme switch/OS override. Dashboard có accent weight xanh ngọc và kcal cam trong `colors.dashboard`; không dùng chúng làm trạng thái success/warning. Chi tiết và các khác biệt nguồn dữ liệu: [kế hoạch 3.10](../07-development/gymstar-v310-implementation.md). Bảng lịch sử dưới đây cần đọc cùng cập nhật này.

Token triển khai mẫu nằm tại `apps/mobile/src/design-system/tokens`. Mọi component phải lấy giá trị từ token thay vì hardcode.

Các giá trị dưới đây là token sản phẩm đã chuẩn hóa, không phải bản sao 1:1 của SuperFit. Figma MCP xác minh preset dùng `Blue/500 #5B33E6`, `Netral/50 #F8F9FA`, `Netral/100 #F1F3F4` và `Netral/500 #9AA0A6`; sản phẩm cố ý dùng brand/neutral palette bên dưới để có semantic states và consistency riêng. Không đổi token code chỉ để khớp preset nếu chưa có quyết định design-system.

## Màu

| Token | Giá trị | Mục đích |
|---|---:|---|
| `brand.50` | `#F4F1FF` | Nền AI và brand nhẹ |
| `brand.100` | `#E9E0FF` | Selected/AI surface |
| `brand.500` | `#7055DB` | Brand chính |
| `brand.600` | `#7055DB` | Primary action |
| `brand.700` | `#6043CD` | Pressed/strong brand |
| `neutral.0` | `#FFFFFF` | Surface |
| `neutral.50` | `#FAF9FD` | Canvas |
| `neutral.100` | `#F0F2F7` | Subtle surface |
| `neutral.200` | `#EEEDF3` | Border |
| `neutral.500` | `#777488` | Secondary text |
| `neutral.900` | `#25223A` | Primary text |
| `success.600` | `#159A61` | Completed/on-track |
| `warning.600` | `#D88800` | Review/medium attention |
| `danger.600` | `#D9434E` | Error/high attention/destructive |

Không dùng đỏ cho AI recommendation. Đỏ chỉ dành cho error, dangerous action hoặc high-severity deterministic alert.

## Typography

Chuẩn UI hiện hành theo [GymStar canonical](references/gymstar-prototype-reference.md): Web dùng `"Segoe UI", Arial, sans-serif`; iOS dùng `System`, Android dùng `sans-serif`. Không đóng gói Segoe UI độc quyền. Dùng weight400/500/600/700 và italic thực tế theo style, kiểm computed styles và glyph tiếng Việt trên từng nền tảng.

[Token code](../../apps/mobile/src/design-system/tokens/typography.ts) dùng system family theo nền tảng với weight tường minh; caller direct-family giữ weight/italic theo token đã chọn. Đồng bộ font follow-up ngày03/12/2026 chỉ port typography, không nhập các thay đổi nghiệp vụ dirty của integration. Kiểm source/commit và computed styles của runtime thực tế; source/unit checks không tự chứng minh Browser/native PASS.

PDF được quản lý riêng: có thể giữ Be Vietnam Pro Regular/Bold nhúng để đủ glyph hoặc font PDF đã cấu hình. Prototype import PDF font helper riêng; không đổi PDF theo font UI hoặc xóa assets vì tên font cũ. [P7-012](../07-development/p7-012-vietnamese-fonts-handoff.md) là audit/baseline lịch sử, không còn là quy tắc family UI hiện hành.

| Style | Size/Line | Weight | Dùng cho |
|---|---|---|---|
| Display |32/38|700|Cover/milestone|
| H1 |28/34|700|Tiêu đề màn hình|
| H2 |22/28|700|Section lớn|
| H3 |18/24|600|Card title|
| Body |16/24|400|Nội dung chính|
| Body Small |14/20|400|Metadata/supporting text|
| Label |14/18|600|Button/tab/field|
| Caption |12/16|500|Timestamp/provenance|

Các size này là shared defaults, không được dùng để bác geometry đã được owner chọn; cập nhật token/variant phù hợp khi đối chiếu source. Nội dung đọc liên tục không nhỏ hơn14px trên mobile.

**Weight và italic:** không còn blanket ban `fontWeight/fontStyle` của font face cũ. Với system family, đặt weight/style tường minh và kiểm appearance thực tế. Nếu một asset/PDF thực sự dùng face nhúng, chọn đúng face theo cấu hình riêng; không suy quy tắc đó cho toàn UI. Kiểm tra source/font test không thay kiểm rendered/computed styles.

## Spacing và radius

- Spacing: `2, 4, 8, 12, 16, 24, 32`.
- Screen padding mobile: `16`.
- Khoảng giữa section: `24`.
- Card radius: `16`; hero/feature card có thể dùng `24`.
- Button/input radius: `12` hoặc pill khi là filter chip.
- Touch target tối thiểu: `44 × 44`.

## Elevation

- `shadow.sm`: card nổi nhẹ, không thay cho border.
- `shadow.md`: bottom sheet, modal hoặc sticky action.
- Không dùng shadow đậm cho mọi card; dashboard dữ liệu ưu tiên border nhẹ.

## Semantic status

| Loại | Nền | Chữ/icon | Ví dụ |
|---|---|---|---|
| Success | xanh nhạt | xanh đậm | Completed, On track |
| Warning | vàng nhạt | vàng đậm | Review due, medium alert |
| Danger | đỏ nhạt | đỏ đậm | Conflict, high alert |
| AI | tím nhạt | tím đậm | AI Recommendation |
| Neutral | xám nhạt | xám đậm | Draft, unknown, unavailable |


Component sizing triển khai trong `spacing.ts`: button 48/54 px (min-height), icon 20/24/32 px, feature icon container 64 px, content Home tối đa 640 px trên viewport rộng. Nội dung dài được tự xuống dòng và tăng chiều cao.


GymStar coach ring (`colors.coachRing`) uses #3184F5 around most of the circle, blending through #508EF7, #6692FA and #94A2F8 to #A9AAF1 at 36° clockwise from noon. Check photos and initials at actual sizes on Web and Expo Go, with a small surface gap. Only backend coach eligibility enables this decoration. It grants no authority.

## Admin Web GymStar — owner extension 03/12/2026

Admin desktop uses `"Segoe UI", Arial, sans-serif`, light canvas `#FAF9FD`, accent `#7055DB`, ink `#25223A`, muted text `#6F6B80` (stronger contrast for small text), border `#EEEDF3`, white surfaces. CSS source: `apps/admin-web/src/index.css`. This explicit owner decision supersedes legacy Admin blue/Inter and the historical typography above for this surface. PDF fonts and Mobile are unaffected. Controls have 44px minimum height, visible purple focus, 8/12/18px radii and 8/12/16/24/32px spacing. Status colors convey named states alongside text.
