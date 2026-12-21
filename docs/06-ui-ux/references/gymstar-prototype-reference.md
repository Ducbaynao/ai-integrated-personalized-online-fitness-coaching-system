# GymStar — nguồn visual hiện hành

### Tin nhắn · 19/12/2026

#### Tiện ích hội thoại P2

- Dấu ba chấm hoặc nhấn giữ dòng hội thoại để ghim, bỏ ghim và bật tắt Cần phản hồi. Dấu riêng theo thành viên hội thoại đồng bộ qua /chat/marks khi mở hộp thư, khi WebSocket xác nhận đăng ký và ngay khi nhận MARKS_UPDATED. Chỉ kiểm tra lại mỗi 5 giây khi mất kết nối hoặc gặp lỗi đồng bộ. Dấu cũ trên máy chỉ khởi tạo những cờ tài khoản chưa từng đặt. Không lưu nội dung tin nhắn vào dấu. HLV hiện tại vẫn nằm trước các dòng ghim thủ công. Lọc và sắp xếp áp dụng trên các trang đã tải.
- Chạm bong bóng để hiện Trả lời, sau đó soạn văn bản. Hủy trả lời vẫn giữ bản nháp. API lưu replyToMessageId riêng và giữ đủ 4.000 ký tự cho nội dung. Mã tham chiếu chỉ dùng để tìm tin gốc trong các tin còn quyền đọc thuộc chính hội thoại này. Không sao chép nội dung thu hồi vào tin mới.
- Kính lúp tìm theo nội dung tin nhắn không phân biệt dấu. Tìm tiếp trong tin cũ dùng phân trang hiện có. Chọn kết quả để quay lại vị trí tin nhắn. Chỉ hiển thị kết quả tìm kiếm hoặc trích dẫn không làm tin gốc chuyển sang đã đọc.
- Gợi ý trong hội thoại trống chỉ điền vào ô soạn. Người dùng tự xác nhận gửi.

#### Hộp thư và chia sẻ P0–P1

- Hộp thư dùng danh sách gọn, không lặp dải avatar. Bộ lọc Chưa đọc áp dụng cho cả kênh huấn luyện và xã hội trên các trang đã tải. Giữ Tải thêm khi còn trang. Ghim HLV của bạn theo quan hệ và kỳ hiện tại. Phân biệt kênh bạn bè và huấn luyện dù trùng người.
- Nút lịch trong tiêu đề hội thoại huấn luyện mở lịch cá nhân của học viên hoặc lịch của đúng học viên theo quyền của HLV. Giữ quyền kiểm tra lại khi mở nội dung liên kết.
- Khi ô soạn có tiêu điểm, thu gọn máy ảnh và album vào dấu cộng. Ưu tiên Buổi tập và Giáo án với HLV, Số đo của tôi với học viên. Lần đo gần nhất chỉ điều hướng tới ngày có số đo hợp lệ. Người dùng chọn và xem trước trước khi gửi.
- Trong kênh huấn luyện, tự xác nhận đã đọc khi phần cuối của tin đến đủ quyền nằm trong vùng nhìn thấy ổn định 400 ms. Tạm dừng khi chuyển màn hình, chạy nền, tìm kiếm hoặc mở thông tin hội thoại. Dấu Cần phản hồi vẫn do người dùng quản lý. Sử dụng mã lệnh cũ khi thử gửi lại. Trạng thái tin đã gửi lấy từ máy chủ.

### Trang chủ và thông báo · 15/12/2026

Chủ dự án chọn phương án **Xu hướng 7 ngày** cho học viên và HLV. Hai chỉ số dùng chung một biểu đồ tương tác. Chuông ở góc phải thay lối tắt Học viên của tôi trên Trang chủ. Giữ thanh chọn ngày và Lịch ăn & tập hiện hành. Quyết định này thay mẫu hai biểu đồ riêng bên dưới. Xem [đặc tả thành phần](../component-specifications.md).

### Điều chỉnh chat trực tiếp của owner — 12/12/2026

- Chat bạn bè trên main hiện hành là chuẩn header/bubble/composer cho cả coaching, gồm route mới, lịch sử và modal. Quan hệ, channel và quyền gửi vẫn theo backend.
- Viền xanh dương sáng lavender ở góc trên phải trên ảnh và chữ cái dùng eligibility HLV hiện hành từ metadata backend tối thiểu/batch; SOCIAL không mất nhận diện HLV và không nhận coaching authority vì viền.
- Mở thread ở tin mới nhất sau layout; cuộn lên tự tải lịch sử, giữ vị trí đọc; loading/retry nhỏ ở đầu, bỏ “Tải tin cũ”. Refetch/tin mới không đóng sheet hoặc mất draft/focus/selection.
- Chạm tin bật/tắt HH:mm giữa vùng hội thoại, phía trên tin, mở khoảng trống nhẹ và nền đậm hơn. Không dòng “Ngày giờ” hay nút đồng hồ lặp. Media mở/phát theo thao tác riêng; giữ cách kiểm giờ bằng bàn phím/accessibility. Tôn trọng reduced motion; không cuộn để tạo hiệu ứng.
- Separator ngày theo timezone ứng dụng và HH:mm khi cùng ngày cách >=2giờ (ngưỡng triển khai ban đầu); không lặp mốc giống nhau sát nhau, tính cả ranh giới phân trang. Timestamp/receipt phải là dữ kiện server.
- Bộ chọn chia sẻ lấy cả LEGACY_30_DAY và DATED_RANGE từ Kho, preview/detail dùng cùng renderer chỉ đọc và đúng endExclusive/timezone/key ngày. Nutrition reference là domain riêng, chưa có selection chia sẻ tương ứng; không đưa ID đó vào API planner template.
- [Bản triển khai và bằng chứng theo lớp](../../07-development/gymstar-main-chat-qa-20261212.md) tách source/unit, HTTP/DB, Browser và native. Các ca Browser/native chưa chạy không thành PASS nhờ CI.

Cập nhật **03/12/2026** theo prototype owner đã chọn và các điều chỉnh trực tiếp của owner. Đây là điểm vào canonical cho nguồn hình ảnh/interaction; không phải báo cáo nghiệm thu hay nguồn cấp quyền nghiệp vụ.

## Thứ tự áp dụng và ranh giới

Tuân thủ instructions hệ thống/developer và chỉ dẫn trực tiếp hiện hành của owner theo thứ tự ưu tiên thực tế. Trong phạm vi repository:

- Prototype GymStar HTML được owner chọn, cùng các điều chỉnh owner đã chốt, là chuẩn visual/interaction cho bề mặt có coverage. Quyết định trực tiếp mới hơn của owner thay phần hình ảnh cũ tương ứng.
- [Core skill](../../../.agent/skills/digital-fitness-core/SKILL.md), business contracts và domain rules kiểm soát dữ liệu, quyền, lifecycle và persistence. Prototype không cấp authority, không thay contract.
- [Tokens](../design-tokens.md), [components](../component-specifications.md) và [navigation](../navigation-architecture.md) phải theo quyết định visual hiện hành. Token/component legacy lệch chuẩn là gap triển khai, không phải lý do quay về UI cũ.
- [SuperFit/Figma](superfit-reference.md) là lịch sử hoặc tham khảo bổ sung khi chưa có mẫu mới tương ứng; không ghi đè GymStar. Không bắt buộc mở Figma cho màn đã có HTML.
- Với mâu thuẫn thật về quyền/nghiệp vụ, nêu đúng actor, action và contract; tiếp tục phần không phụ thuộc. Không xin duyệt lại font/layout đã chốt.

Disabled theo quyền, unknown, loading/error/busy hoặc dữ liệu thật khác mock không tự động là lỗi visual.

## Xác định đúng source

Nguồn local đã kiểm:

`C:\VScode\CodePTIT\Đồ Án Tốt Nghiệp\fitness-home-prototype (1)`

Entry chính là `index.html`, bao gồm shell Student/Trainer qua `unified-role.js`. Nếu worktree ở nơi khác, tìm thư mục prototype owner bàn giao trong project parent hoặc vị trí được owner chỉ định, đối chiếu entry và import bên dưới. Nếu thiếu source, báo chính xác nguồn thiếu; không tự lấy một SuperFit/template khác làm bản thay thế.

Runtime tham khảo: http://localhost:18790/index.html. App QA hiện dùng http://localhost:18781/. URL chỉ là tiện ích, có thể không còn chạy hoặc có source khác; kiểm source/process trước khi dùng. Không sửa prototype hoặc chạy các `check*.cjs` có thể ghi vào thư mục đó.

Kiểm source tĩnh ngày 03/12/2026, 11:23 Bangkok: SHA256 của riêng `index.html` là
`8853021d53e97e02904dd87d82299e7552a15fccae58981bf8e555f9f16c0609`.
Hash này không chứng nhận toàn bộ dependency hay runtime. Không gán version mới cho package; tên GymStar3.10 là tên quyết định sản phẩm đã có.

### Import đã kiểm trực tiếp

`index.html` khai báo:

- CSS: `student-messenger.css`, `personal-planner.css`, `plan-library.css`, `unified-role.css`, `coach-application.css`.
- Scripts theo thứ tự: `assets/jspdf.umd.min.js`, `assets/pdf-fonts.js`, `inbody-report.js`, `home-dashboard.js`; sau script inline là `student-messenger.js`, `messenger-connections.js`, `plan-library.js`, `personal-planner.js`, `coach-planner.js`, `unified-role.js`, `coach-application.js`, `qa-demo-plans-20261202.js`.
- Các script trên dùng DOM/global chung và thứ tự load, không phải các module độc lập. `qa-demo-plans-20261202.js` là fixture demo đang được import, không phải dữ liệu production.

Entry phụ `coach-dashboard.html` import `coach-students.css`, `personal-planner.css`, `plan-library.css`, `coach-students.js`, `plan-library.js`, `coach-planner.js`. Có source riêng cho Home/calendar, inbox/học viên và builder; không vì vậy thay shell chung của entry chính bằng dashboard riêng.

Đã kiểm khai báo import, file tồn tại và presentation/helper liên quan; không coi đây là audit đầy đủ thư viện PDF/font bên thứ ba. Presence/handler trong source chỉ chứng minh coverage thiết kế tĩnh, không chứng minh Browser/native hoặc backend PASS. File còn nằm trong thư mục nhưng không được entry import không tự động là chuẩn hiện hành. Assets/PDF không mặc định có quyền sao chép vào app.

## Mapping coverage đã kiểm

| Bề mặt | Entry/selector và source liên quan | Phạm vi và giới hạn |
|---|---|---|
| Home | `index.html#home-page`, `home-dashboard.js`, CSS/JS inline | Hai metric cards, popup chart/calendar, timeline ăn/tập. Mock clock/completion/data không thành domain semantics. |
| Cá nhân hóa | `#personal-planner-page`, `personal-planner.css/js` | Calendar, editor ngày, thao tác ngày và proposal presentation; persistence/authority lấy từ API thật. |
| Kho | `plan-library.css/js`, các dialog/entry trong index | Browse/create/preview mẫu; không copy localStorage/rebase logic demo làm contract. |
| Tin nhắn | `#social-page`, `student-messenger.css/js`, `messenger-connections.js` | Inbox cards, thread/composer, dialog lịch/chỉ số, QR/contact/group presentation. Không suy có backend media/call/friendship chỉ vì mẫu có control. |
| Profile/body | `#student-profile-page`, CSS/JS inline index | Profile, social icons, body map/rulers; metric identity/unknown/ranges theo catalog thật. |
| InBody | `#advanced-profile-page`, form/schema inline index, `inbody-report.js`, PDF helper assets | Form và PDF visual. PDF font là luồng riêng; không suy measurement/report persistence hay đủ backend fields từ mock. |
| Hồ sơ HLV | `#coach-application-page`, `coach-application.css/js`; trainer-profile dialog trong index | Form/status/file-selection và profile presentation; submit/verification/eligibility dùng contract thật. |
| Trainer chung | `index.html` + `unified-role.js` + `coach-planner.js` | Shell chung, target bản thân/giáo án/học viên và proposal presentation; demo role switch không phải xác thực. |
| Trainer phụ | `coach-dashboard.html`, `coach-students.css/js`, builder helpers trên | Coverage một phần dashboard/calendar/inbox/builder. Không bao phủ toàn bộ TR-01..TR-12, attention/review/permission hoặc mọi state. |
| Admin | Không thấy entry Admin trong tập HTML/import đã kiểm | Dùng Admin product specs và shared design system, giữ mật độ desktop; ghi thiết kế bổ sung, không áp Student layout bằng suy đoán. |

Student/Trainer/Admin specs mô tả sản phẩm rộng hơn prototype. Không suy coverage từ tên file hoặc coi màn đã code là VERIFIED. [Screen inventory](../screen-inventory.md) và [traceability](traceability-matrix.md) tách yêu cầu, implementation và evidence.

## Quyết định visual hiện hành

- UI Web: `"Segoe UI", Arial, sans-serif`; native dùng font hệ thống (`System` trên iOS, `sans-serif` trên Android). Kiểm family/weight/italic thực tế, không còn quy tắc cấm chung `fontWeight/fontStyle` của baseline Be Vietnam Pro.
- PDF có thể giữ Be Vietnam Pro nhúng hoặc font PDF được cấu hình để đủ glyph. Không đổi PDF theo UI, không xóa asset/audit lịch sử chỉ vì thấy tên font cũ.
- Toàn app light theo owner, kể cả Chatbot/QR/modal/navigation; dark rules còn trong HTML/lịch sử không ghi đè quyết định này. Live camera giữ hình thật.
- Source có purple `#7055DB`, ink `#25223A`, muted `#777488`, border `#EEEDF3`, light handset canvas `#FAF9FD`; background desktop quanh handset khác canvas app. Semantic danger/success khác accent metric.
- Shell chính năm tab: Home → Cá nhân hóa → Chatbot → Tin nhắn → Cá nhân. Nội dung handset bounded, cards viền nhẹ/bo góc, sheet cuộn và footer tới được; giữ safe area, focus và touch target44px khi chuyển sang app.
- Composer thường một hàng: + / camera / album / microphone / ô nhập có emoji bên phải / like viền tím, nền trong suốt; có text chuyển gửi. Recording/preview mở có chủ ý, không bỏ control để ép một hàng.
- Preview/detail lịch chia sẻ dùng presentation ăn/tập Home và cùng snapshot renderer chỉ đọc: thứ tự giờ thật, unknown trung thực, không kéo editor/completion/current-time highlight vào.

### Extension cần ghi rõ

Media authenticated download/viewer/player, retry/session/revoke/loading/error; shared snapshot timeline theo Home; authority-aware proposal/confirmation; native accessibility/save/keyboard và Admin/Trainer ngoài bảng coverage là thiết kế bổ sung khi mẫu không vẽ đủ. Không gọi chúng là frame hoàn chỉnh của prototype. Gọi thoại/video/STT/reaction hoặc tự áp lịch nhận được không thuộc phạm vi sửa chat hiện tại.

Đối chiếu [token/code parity](../design-tokens.md#typography) của đúng checkout khi triển khai. Cập nhật hướng dẫn không tự sửa code/font hoặc chứng minh visual PASS; gap code không được dùng để bác quyết định hình ảnh mới.

## So sánh và evidence

Theo [workflow](../../../.agent/skills/digital-fitness-ui/references/implementation-workflow.md) và [checklist](../../../.agent/skills/digital-fitness-ui/references/review-checklist.md): mở đúng màn/state app và mẫu ở CSS360/390/430, ghi innerWidth/zoom thực; phân biệt khác dữ liệu với khác cấu trúc. Kiểm header/icon order/type/spacing/cards/composer/sheet/bottom nav/scroll/keyboard, loading/empty/error/permission/busy/revoked và focus.

Ghi source/commit/dirty delta, prototype entry/import/hash nếu dùng, runtime API/JAR/DB, actor/fixture, steps, ảnh và PASS/FAIL/NOT RUN theo layer. Geometry/unit/HTTP hoặc component render không thay Browser/native visual PASS. Không có capability/device hoặc bị policy/upload chặn thì ghi NOT RUN, không lách quyền. Không viết lại evidence cũ hay nâng NOT RUN thành VERIFIED bằng cập nhật tài liệu.

Liên quan: [nguyên tắc](../design-principles.md), [tokens](../design-tokens.md), [components](../component-specifications.md), [navigation](../navigation-architecture.md), [traceability](traceability-matrix.md), [checkpoint triển khai lịch sử](../../07-development/gymstar-v310-implementation.md).


### Điều chỉnh chat trực tiếp của owner — 03/12/2026
Áp dụng cho direct/group/coaching, thay hình ảnh chat cũ tương ứng:
- Header surface trắng/sáng, viền dưới mảnh; quay lại → avatar → tên đậm tối/quan hệ thật → ⓘ. Tên truncate, không dựng online. Bỏ nút gọi thoại/video và khoảng trống; không khôi phục header tím hoặc fade/gradient nền hội thoại.
- Bubble gửi tím GymStar, nhận surface sáng; media/snapshot sở hữu một lớp trình bày, không bọc khung tím lớn hoặc bubble kép. Ảnh giữ tỷ lệ. Metadata gửi/đọc chỉ từ server.
- Voice là pill inline, play/pause trái và tiến trình/thời lượng từ playback engine; không sheet chọn Phát/Tải âm thanh và không download voice. Không tự phát tin nhận, chỉ một player; retry chỉ GET, recheck quyền khi resume/replay, hủy request/resource/listener khi đổi thread/session. Bản ghi nháp vẫn nghe trước/gửi/hủy, không tự gửi sau dừng.
- Composer giữ +/camera/album/mic/field có emoji/like hoặc send trên một hàng, vùng chạm44px. Empty trở40px sau multiline/clear/send/code; tăng tới104px rồi cuộn bên trong. Kiểm CSS360/390/430, focus/disabled/draft/emoji.
- Shared snapshot vẫn read-only theo Home, giữ unknown/time/count/revoke. Riêng tên bữa14px/700; không đổi font PDF.
- Trong Tin nhắn → Bạn bè, học viên có thể kết bạn với nhiều HLV. Hai bên có thể tìm tên hoặc quét QR và chọn kết bạn. Chỉ mở trò chuyện riêng sau khi được chấp nhận. Kênh bạn bè tách khỏi kênh huấn luyện. Mỗi học viên chỉ có một HLV chính thức, kể cả khi tạm dừng.
- ⓘ mở “Chi tiết cuộc trò chuyện”: danh tính/quan hệ thật, profile chỉ khi route/quyền hiện có, nhóm có thành viên. Bốn danh mục Ảnh/Tin nhắn thoại/Lịch ăn & tập/Chỉ số cơ thể dùng metadata keyset20mục từ GET /chat-content/{channel}/{thread}/items, không tải lịch sử/binary để lọc. Chọn mục recheck quyền qua viewer/player/snapshot. Error che dữ liệu cũ; có empty/loading/retry/tải thêm; không suy count toàn bộ.
Implementation và test source không phải Browser/native acceptance. Native và các ca lịch sử NOT RUN chỉ đổi trạng thái khi có evidence mới.


### Recorder inline — bổ sung owner03/12/2026
Ghi âm trực tiếp thay composer bằng một hàng thùng rác / pill tím / gửi. Không modal “Ghi âm” hoặc nút “Bắt đầu ghi”. Tap bắt đầu ngay sau quyền; giữ350ms bắt đầu, thả kết thúc vào preview, không gửi. Click sau hold bị chặn; Enter/Space có thao tác tap tương đương. Pause/resume điều khiển recorder thật; ✓ kết thúc để nghe nháp, preview dùng player inline. Indicator/progress là thời lượng ghi thật, không waveform giả. Text draft bên ngoài recorder được giữ.
Quyền cấp muộn sau hold release phải dọn track và bỏ start. Pointer cancel/mất focus/background/thread/session/unmount dừng và dọn capture; native audio mode được tuần tự hóa giữa các phiên. Giới hạn120giây/10MiB, bản rỗng/quá ngắn bị chặn. Gửi lúc ghi kết thúc hợp lệ rồi upload một lần; retry giữ nguyên draft/commandKey; thành công trở composer, không mất text draft. Giữ private media/scanner/validation và player tin đã gửi không download voice.
Nghiệm thu riêng tap/hold/permission/release-pending/pause/resume/preview/send/retry/cancel/limit/thread/logout, CSS thực360/390/430 và microphone thật→recipient. Unit/audio tổng hợp không thay Browser microphone PASS; native chưa chạy ghi NOT RUN.

## GymStar · Unified account decision · 2026-12-12

The trainer dashboard is superseded by Trang chủ, Cá nhân hóa, ChatGiHiHi, Tin nhắn and Cá nhân. A single Home group icon opens Học viên của tôi. Professional status and editing belong with personal information. An eligible coach has no personal goal card. Keep the blue–lavender coach ring. A deferred personal profile cannot block authorized coaching. Self data belongs to the actor. Student data requires a current relationship, period and scope.

Admin assesses document content manually. Three valid independent uploads may share a checksum. Verification, coaching authority and accepting new students are separate. Confirmed appointments appear for both participants, independent of workout lifecycle. A weight drag has a single preview and release value at the needle. See the [implementation and QA record](../../07-development/gymstar-unified-1212.md) for limitations.

## GymStar · 13/12/2026 · Trải nghiệm cá nhân

Dùng màn học viên hiện hành làm chuẩn cho chức năng cá nhân của HLV. Ưu tiên cùng component, token và điều hướng. Chức năng huấn luyện mở rộng theo quyền, tách người thao tác và học viên trong truy vấn và lệnh ghi. Tránh duy trì hai giao diện cá nhân song song. Khi sửa thành phần dùng chung, đối chiếu hai tài khoản có dữ liệu ở cùng kích thước, cả màn con, sheet, thao tác, tải lại và quay về. Ghi riêng bằng chứng Browser và thiết bị. CI xanh chưa xác nhận giao diện. Không lấy SuperFit cũ ghi đè GymStar.

## GymStar v5.3 · Lịch cá nhân và huấn luyện

Chỉ mở yêu cầu AI tạo hoặc đổi lịch trong ChatGiHiHi. Giữ quyền xem đề xuất đã có. Hiển thị người nhận, nút quay lại và trạng thái kế hoạch trước khi cho phép xếp lịch. Phân biệt thiếu kế hoạch với thiếu quyền. Tách lịch cá nhân của HLV khỏi lịch học viên. Dùng bộ lọc nháp chung, thu gọn tiêu chí nâng cao và chỉ hiển thị tổng do API trả về. Xem danh mục trong docs/07-development/gymstar-v53.md.

## Ngữ cảnh và màn thấp (v5.6)

Từ hồ sơ học viên, giữ tên người nhận ở bước xác nhận. Khi quan hệ không còn hợp lệ, chặn thao tác và giải thích ngắn gọn. Danh sách dành cho tìm kiếm và chọn, màn tạo chỉ hiển thị trường cần nhập, màn xem trước tóm tắt thay đổi trước khi gửi. Tránh lặp trạng thái và mã hệ thống.

Ở màn thấp, nội dung dài phải cuộn được tới thao tác chính. Giữ chỉ số đang chọn trong tầm nhìn và cho phép xóa bộ lọc ngay từ trạng thái trống. Xác minh trên giao diện thật cả khi lỗi mạng hoặc thiếu quyền.

## GymStar v5.11 · Phạm vi huấn luyện

Quyết định của owner thay thế hướng dẫn cũ về điều hướng. Chi tiết học viên chỉ gồm Nhắn tin, Lịch tập, Đề xuất lịch tập, Tiến độ và số đo cùng thao tác vòng đời quan hệ. Giữ xác nhận khi tạm dừng hoặc kết thúc. Hai vai trò giữ lịch và Kho giáo án cá nhân. Từ 19/12/2026 đã gỡ hai màn nhật ký và API ghi tay. Đã gỡ ước tính bữa ăn và quản lý mục tiêu dinh dưỡng. Chatbot hỏi mục tiêu cho từng thực đơn. Giữ dữ liệu lịch sử, biểu đồ năng lượng và thực hiện buổi tập.

HLV xây dựng bài tập trong Cá nhân hóa và Kho giáo án. Dùng Đề xuất lịch tập để tạo, chỉnh sửa và gửi lịch. Không mở lại Chương trình tập luyện riêng, lịch hẹn, đề xuất lặp mới, trang thay đổi riêng, lịch sử quan hệ, đánh giá, kiến thức AI, tóm tắt AI hay chức năng quản lý nhật ký và mục tiêu của học viên. Giữ chatbot, dữ liệu lịch sử, quyền truy cập và yêu cầu giám sát. Kiểm tra liên kết cũ, thông báo, lịch qua ngày, trang thấp và trạng thái chờ khi rà giao diện.

## GymStar v5.12

Nguồn duy nhất là apps/mobile/assets/brand/gymstar-mark.png. GymStarLogo có mark, horizontal, stacked. Trên nền sáng dùng biểu tượng gốc với Gym #25223A và Star #7055DB, chữ đậm 700. Trên nền tím dùng màu trắng. Giới hạn ở xác thực, trang chủ, icon, splash, favicon và nhận diện Admin. Thẻ đề xuất mở bằng cả hàng. Chi tiết dùng mũi tên quay lại và chỉ giải thích múi giờ khi cần.

## GymStar v5.13

- Đặt icon quay lại trong header. Tránh nút Quay lại toàn chiều rộng ở đầu trang.
- Cho phép nhấn cả card. Tách thao tác nhanh thành nút ngang hàng, bỏ nút Xem chi tiết lặp lại.
- Ẩn heading rỗng. Hiển thị múi giờ khi cần phân biệt, tránh lặp metadata, tên giáo án và tên buổi.
- Dùng sheet ngắn cho phản hồi với một động từ như Chấp nhận. Tránh ghép hai lần xác nhận.
- Tạo mới, chỉnh sửa và đổi giờ dùng chung ScheduleTime. Kiểm tra qua ngày và giờ địa phương mơ hồ.
- Phân biệt bản đã cập nhật với bản rút cuối cùng và trạng thái đề xuất với hiệu lực từng buổi.
- Không phục hồi tính năng đã gỡ dựa vào tài liệu cũ hoặc API còn phục vụ dữ liệu lịch sử.

## GymStar v5.15

Kho giáo án dùng dấu cộng trên thanh tiêu đề và thẻ mở chi tiết. Hiển thị đầy đủ tên ở chi tiết. Nội dung cuộn độc lập với nút Lưu hoặc Áp dụng. Dùng lịch chung, phân biệt ngày bắt đầu với ngày tập đầu. Tên bài đã chọn được xuống dòng. Hiện số bộ lọc nhất quán và đường đặt lại khi rỗng. Dùng tiếng Việt cho nhãn, giữ nguyên dữ liệu người dùng.

## GymStar v5.16

- Student và Coach chỉ lọc bài tập theo nhóm cơ và thiết bị. Loại điều kiện cũ trước khi đếm, hiển thị và truy vấn. Không hiển thị độ khó hay bộ lọc nâng cao. Thẻ ưu tiên ảnh, tên, nhóm cơ và thiết bị. Hiển thị tổng kết quả chính xác, ẩn tiến trình phân trang kỹ thuật.
- Xem trước áp dụng phải dùng cùng mốc với dữ liệu ghi. Giữ ngày gốc, yêu cầu chọn lại nếu ngày không hợp lệ. Dịch từng ngày theo độ lệch so với đầu kỳ, gồm ngày nghỉ. Hiện phạm vi thay thế và ngày xung đột trước khi xác nhận.
- So sánh ngày nguồn, yêu cầu, PostgreSQL, API tháng, Trang chủ, Cá nhân hóa và chi tiết từng ngày. Kiểm riêng lịch qua năm, nháp ngoài phạm vi, tài khoản, vai trò và gửi lại cùng lệnh. Ghi rõ bằng chứng theo từng tầng.


## GymStar v5.17

Tách ngày khỏi tên học viên trong tiêu đề. Ưu tiên hiển thị tên bài tập khi thiếu ảnh. Với giáo án đã bắt đầu, phân biệt giữ lịch còn lại và dời lịch. Thước cân chỉ xem trước đến khi bấm Lưu số đo.


### Quyết định giao diện ngày 17/12/2026

Mẫu được duyệt **Lịch ngày và thư viện** (`lich-ngay-va-thu-vien.html`, bản `01a2793e-d883-7a40-8bed-2e47c4383665`) thay thế bố cục Cá nhân hóa trước đó. Hai khung minh họa hai ngữ cảnh tài khoản, mỗi phiên chỉ hiển thị một ngữ cảnh. Dùng thành phần React Native. Dữ liệu, múi giờ, quyền và thao tác ghi tuân theo hợp đồng hiện hành. Xem [đặc tả thành phần](../component-specifications.md).

## QR hai chiều · 18/12/2026

Mẫu `gymstar-loi-moi-qr.html` ngày 15/12 quyết định bố cục Sau quét → Đã gửi → Đã kết nối. Đảo vai trò cho chiều học viên chủ động. Cả hai có nút QR, Đã nhận và Đã gửi. Dữ liệu ví dụ, đồng hồ và bộ chuyển trạng thái của bản mẫu chỉ phục vụ đối chiếu. Dùng lịch Cá nhân hóa đầy đủ tại đích. [Quyết định tích hợp](../../07-development/gymstar-qr-connections.md).
