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

- [ ] Compare the rendered Mobile surface with its [Student reference pattern](../SKILL.md#student-ui-references). Review the entire sheet for duplicate context, technical date inputs and permanent help text.
- [ ] Check library, preview and received detail with a dated workout crossing New Year. Verify the inclusive last day, no raw zone in date-only summaries, no meal-only hint on a workout and no repeated calendar legend. Keep required timezone context for scheduled instants.
- [ ] Check measurement sharing with an empty day, multiple readings, a day change and a failed load. Verify accessible selection, units, preview and explicit send.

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


### Recorder inline — bổ sung owner03/12/2026
Ghi âm trực tiếp thay composer bằng một hàng thùng rác / pill tím / gửi. Không modal “Ghi âm” hoặc nút “Bắt đầu ghi”. Tap bắt đầu ngay sau quyền; giữ350ms bắt đầu, thả kết thúc vào preview, không gửi. Click sau hold bị chặn; Enter/Space có thao tác tap tương đương. Pause/resume điều khiển recorder thật; ✓ kết thúc để nghe nháp, preview dùng player inline. Indicator/progress là thời lượng ghi thật, không waveform giả. Text draft bên ngoài recorder được giữ.
Quyền cấp muộn sau hold release phải dọn track và bỏ start. Pointer cancel/mất focus/background/thread/session/unmount dừng và dọn capture; native audio mode được tuần tự hóa giữa các phiên. Giới hạn120giây/10MiB, bản rỗng/quá ngắn bị chặn. Gửi lúc ghi kết thúc hợp lệ rồi upload một lần; retry giữ nguyên draft/commandKey; thành công trở composer, không mất text draft. Giữ private media/scanner/validation và player tin đã gửi không download voice.
Nghiệm thu riêng tap/hold/permission/release-pending/pause/resume/preview/send/retry/cancel/limit/thread/logout, CSS thực360/390/430 và microphone thật→recipient. Unit/audio tổng hợp không thay Browser microphone PASS; native chưa chạy ghi NOT RUN.

### Messaging review

- [ ] Inspect actual list and header sizes on Web and Expo Go. Check continuous blue ring, lavender only at upper right, no rainbow or seams, photo gap, initials and no coach ring for students. Verify backend eligibility across direct, coaching and read-only states.
- [ ] Exercise short and long sheets, low viewport and safe area. Reach the final item with actions visible, without nested scrolling. Confirm changing plan or date, retry and background refresh.
- [ ] Compare Vietnamese metric names in picker, preview, card and recipient detail with the shared catalog. Check accessible labels, unknown keys and recorded units/time. Record missing device evidence separately.

- [ ] One shared Home and Personal experience. Only Home has the student-management shortcut.
- [ ] Verify actor/subject separation, approval and suspension, and independent acceptance of new students.
- [ ] Compare the needle, preview, commit and stored weight. Check both timelines after appointment decisions.

## GymStar v5.4

- Dùng trang chủ, Cá nhân hóa, Tin nhắn và Học viên của tôi làm mẫu. Header căn trái, mũi tên có nhãn truy cập, vùng chạm ít nhất 44 × 44. Một hành động chính, nội dung cuộn độc lập với nút lưu.
- Đối chiếu giá trị lớn, ngày, điểm được chọn và độ đầy đủ. Không thay số liệu thiếu bằng 0 hay số ngày khác. Kiểm tra dấu phẩy thập phân, tên người nhận và tên bản chụp khi chia sẻ.
- Kiểm tra ảnh chụp trước và sau ở 360 × 780, 390 × 844, 430 × 932, 360 × 540, 360 × 400 và 1366 × 768. Thử bàn phím, thu hồi quyền, mất mạng, quay lại và thay đổi người xem. Ghi riêng kết quả trên thiết bị.

- [ ] 360×400 còn thấy kết quả đầu tiên. Một nút quay lại và một nút xác nhận. Kiểm tra ba ảnh riêng biệt trước khi gửi hồ sơ, chuyển học viên khi đang nhập lý do và ranh giới tháng nhuận.

## Kiểm tra trên bản đang chạy

- [ ] Xác minh đúng phiên bản. Ghi riêng kết quả Browser và Expo Go, kể cả màn chưa chạy.
- [ ] Ở 360×400 và 360×540, cuộn tới trường cuối và nút lưu khi bàn phím mở.
- [ ] Chỉ số đang chọn dễ tìm. Khi đổi bộ lọc vẫn giữ lựa chọn, có thể xóa lọc khi không có kết quả.
- [ ] Thử dữ liệu trống, lỗi tải, thiếu quyền, đổi học viên và quay lại. Không lộ enum hoặc lặp metadata.
- [ ] Kiểm tra danh sách, tạo mới và xem trước ở 360, 390, 430 và desktop.

## v5.7

- [ ] Chọn ngày cuối năm, chọn tuần 2, sửa thủ công, xem trước và quay lại đúng học viên.
- [ ] Kiểm tra tháng trống, trang tiếp theo, lịch cũ và quyền vừa bị thu hồi. Không có vòng điều hướng.
- [ ] Từ kho cá nhân sang chat, kiểm tra lại người nhận, tài nguyên, bản nháp và xác nhận gửi.
- [ ] Kiểm tra màn thấp khi thiếu ảnh, mở lọc, mở bàn phím, soạn và xem trước. Không lẫn lịch sử.
- [ ] Ghi riêng bằng chứng Browser từng viewport, thiết bị thật và kiểm thử tự động.

## GymStar v5.9
- Giữ màn đối phương mở khi thử mỗi quyết định. Đo đến khi badge, chi tiết và hành động cùng đúng. Kiểm tra cả sau lỗi mạng.
- Mở một ngày có lịch, so nội dung với dấu trên tháng. Chi tiết không bị sheet che. Back giữ ngày và bản nháp. Không thêm buổi đã xác nhận vào dữ liệu chỉnh sửa.
- Kiểm tra kích thước thực tế từng tab, không suy từ cấu hình viewport của tab khác.

## GymStar v5.11 · Phạm vi huấn luyện

Quyết định của owner thay thế hướng dẫn cũ về điều hướng. Chi tiết học viên chỉ gồm Nhắn tin, Lịch tập, Đề xuất lịch tập, Tiến độ và số đo cùng thao tác vòng đời quan hệ. Giữ xác nhận khi tạm dừng hoặc kết thúc. Hai vai trò giữ lịch, nhật ký và Kho giáo án cá nhân.

HLV xây dựng bài tập trong Cá nhân hóa và Kho giáo án. Dùng Đề xuất lịch tập để tạo, chỉnh sửa và gửi lịch. Không mở lại Chương trình tập luyện riêng, lịch hẹn, đề xuất lặp mới, trang thay đổi riêng, lịch sử quan hệ, đánh giá, kiến thức AI, tóm tắt AI hay chức năng quản lý nhật ký và mục tiêu của học viên. Giữ chatbot, dữ liệu lịch sử, quyền truy cập và yêu cầu giám sát. Kiểm tra liên kết cũ, thông báo, lịch qua ngày, trang thấp và trạng thái chờ khi rà giao diện.

## GymStar v5.12

- [ ] Kiểm tra logo sáng và trắng, chiều cao 400 px, nút quay lại dạng biểu tượng, chạm cả thẻ, trạng thái giám sát, giờ qua ngày, không lặp múi giờ hay thông tin kỹ thuật.
- [ ] Tạo và sửa dùng chung trình soạn. Mở lại sau khi gửi, kiểm tra quyền và buổi thực tế ở cả hai vai trò. Không phục hồi các màn đã gỡ.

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

- [ ] Tìm không dấu, xóa từ khóa, trở về đúng vị trí. Không lặp tiêu đề và nút lớn trên thẻ.
- [ ] Footer cố định, lỗi đầu tiên nhìn thấy, bàn phím không che thao tác ở 360×400. Tên bài dài đọc được.
- [ ] Số điều kiện khớp giữa các nơi. Khi không có kết quả vẫn sửa và đặt lại được.
- [ ] Ghi rõ ngày bắt đầu và buổi đầu nếu khác nhau. Ngôn ngữ tiếng Việt tự nhiên, giữ nguyên nội dung người dùng, tránh mã nội bộ.
- [ ] Kiểm riêng ảnh giao diện và luồng ghi, quyền từng vai trò. Không đưa lại tính năng đã loại bỏ.

## GymStar v5.16

- Student và Coach chỉ lọc bài tập theo nhóm cơ và thiết bị. Loại điều kiện cũ trước khi đếm, hiển thị và truy vấn. Không hiển thị độ khó hay bộ lọc nâng cao. Thẻ ưu tiên ảnh, tên, nhóm cơ và thiết bị. Hiển thị tổng kết quả chính xác, ẩn tiến trình phân trang kỹ thuật.
- Xem trước áp dụng phải dùng cùng mốc với dữ liệu ghi. Giữ ngày gốc, yêu cầu chọn lại nếu ngày không hợp lệ. Dịch từng ngày theo độ lệch so với đầu kỳ, gồm ngày nghỉ. Hiện phạm vi thay thế và ngày xung đột trước khi xác nhận.
- So sánh ngày nguồn, yêu cầu, PostgreSQL, API tháng, Trang chủ, Cá nhân hóa và chi tiết từng ngày. Kiểm riêng lịch qua năm, nháp ngoài phạm vi, tài khoản, vai trò và gửi lại cùng lệnh. Ghi rõ bằng chứng theo từng tầng.


## GymStar v5.17

- [ ] Tách ngày khỏi tên học viên trong tiêu đề. Ưu tiên hiển thị tên bài tập khi thiếu ảnh. Với giáo án đã bắt đầu, phân biệt giữ lịch còn lại và dời lịch. Thước cân chỉ xem trước đến khi bấm Lưu số đo.
