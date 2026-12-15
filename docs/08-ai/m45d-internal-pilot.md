# M4.5D · Pilot nội bộ dùng dữ liệu đã xuất bản

Phạm vi là một Student SELF_DIRECTED trên DB Pilot riêng, F01 đọc tri thức (P2-M2/F09), F02 tạo đề xuất 7 ngày (P2-M3) và sửa giờ trong bản nháp (P2-M4). Chỉ Student quyết định lưu và áp lịch. Spring kiểm tra quyền và revision. Không tự áp, không mở thực đơn, ảnh, PT hay lịch bên ngoài Pilot. Đối chiếu T01–T06 về quyền và chuyển trạng thái, T07–T09 về dữ liệu thiếu và lịch sử. CV-13 vẫn IN_REVIEW.

## Nội dung và giới hạn

- Nguồn cục bộ digital_fitness trên loopback 5433 luôn chỉ đọc. Công cụ lấy catalog TAMADU đang hoạt động có biến thể hoạt động, dụng cụ và nhóm cơ. Dữ liệu trình diễn SYNTH, PILOT và các mục không đủ siêu dữ liệu không nằm trong danh sách lấy.
- Chỉ lấy bản tiếng Việt WHO-PA-SB-2020 và NIDDK-WEIGHT-FACTORS-2023 đã ACTIVE, có bằng chứng và lần duyệt hiệu lực APPROVED khớp SHA-256 nội dung, người xuất bản, trạng thái kỹ thuật và chỉ mục đầy đủ. Giữ mã phiên bản, đoạn và vector đã lập chỉ mục. Giữ UUID tham chiếu người duyệt và xuất bản dưới dạng tài khoản bị vô hiệu hóa, không có mật khẩu hoặc quyền. Không lấy bảng tài khoản, email, chat, hồ sơ hay lịch sử tập từ nguồn.
- Dữ liệu đích là bản sao chọn lọc, không phải luồng xuất bản. Không kích hoạt DRAFT. Kiểm tra lại dấu vân tay trước mỗi lần mở. Khi có thay đổi nguồn trong phiên, dừng phiên. Khi lệch, dựng DB nội dung mới và đối chiếu riêng lịch sử cũ trước khi chuyển. Không tự ghi đè hoặc reset DB đang dùng.
- Chỉ khi cả hai cờ internal-pilot và lexical-only cùng bật, Spring dùng tìm kiếm toàn văn không dấu theo nhóm từ khóa, yêu cầu ít nhất hai từ có nghĩa và tất cả từ giữ lại cùng xuất hiện. Xếp hạng bằng ts_rank_cd. Kiểm tra allowlist và chỉ mục đã sẵn sàng theo V42, không so vector giả với vector thật. Không gọi embedding API. Câu dài, diễn đạt đồng nghĩa hoặc chủ đề ngoài 9 tài liệu có thể trả thiếu căn cứ.
- Câu đổi giờ cần đúng một buổi định danh, một thao tác và một giờ. Câu phủ định, nhiều đích hoặc nhiều giờ phải giữ nguyên dữ liệu. Kiểm tra cả ngày nghỉ, khoảng cách giữa bài, xung đột và bản cũ.
- Các kiểm tra dùng Student thử. Đánh giá chất lượng cá nhân hóa cần hồ sơ và lịch sử do người thử cung cấp hợp lệ. Giữ trạng thái thiếu dữ liệu khi không có lịch sử.

## Vận hành

Python 3.12 và psycopg 3 cho công cụ vận hành. PostgreSQL 18 pgvector trên 127.0.0.1:15495 với DB fitness_pilot_d, user fitness_pilot. Chạy Flyway của Backend hiện tại trên DB riêng trước khi nạp lần đầu. Không sử dụng DB nguồn làm đích. Cấp PILOT_SOURCE_PASSWORD và PILOT_DB_PASSWORD qua môi trường riêng của tiến trình điều phối. Không đưa bí mật vào repo.

1. Chỉ DB mới trống mới dùng `python tools/pilot/snapshot.py --initialize`. Những lần sau dùng `python tools/pilot/snapshot.py` để đối chiếu. Tài khoản Student cần được cấp riêng trong môi trường Pilot, SELF_DIRECTED, có vai trò và onboarding hợp lệ.
2. Chạy `python tools/pilot/run_d.py <student-uuid>` để kiểm tra. Mặc định không mở máy chủ và không cấp quyền sử dụng model.
3. Sau khi có phê duyệt mới cho D, build JAR tại services/backend/target, cấp PILOT_JWT_SECRET riêng tối thiểu 32 ký tự, PILOT_AI_PYTHON là đường dẫn Python trong venv của AI Service và PILOT_LUNA_KEY từ nơi giữ bí mật. Thư mục phiên mới nằm ngoài repo, chỉ người vận hành truy cập. Giữ mẫu approval.json của M4.5C, thay scope bằng M4.5D-internal, tasks bằng {"knowledge":2,"workout":2}, maxMicros bằng 16000. Student khớp UUID, tối đa 1800 giây, retries bằng 0. Không tái sử dụng bất kỳ quyền, sổ hoặc khóa phiên cũ nào.
4. Chạy `python tools/pilot/run_d.py <student-uuid> --session <private-directory>`. Tiến trình kiểm tra nội dung trước khi mở Spring 18841 và một worker 18842 trên loopback. Không tự tạo approval. Nếu cần điện thoại, theo docs/07-development/metro-qa.md và chỉ chuyển tiếp API Mobile qua Spring trên mạng được duyệt. Không chuyển tiếp PostgreSQL, AI, internal hoặc admin.
5. Dừng bằng tệp rỗng internal.db.stop trong thư mục phiên. Tiến trình kết thúc khi hết hạn. Giữ marker consumed, sổ riêng và DB. Khi dừng Docker dùng stop, không xóa container. Đọc attempts.actual và quota.spent riêng. Không tự thử lại, gia hạn hoặc chuyển hạn mức.
6. Để hoàn tác, dừng hai tiến trình riêng và bỏ cờ Pilot, giữ dữ liệu cũ. Việc tắt lexical-only đưa truy xuất về cấu hình thông thường, phải xác minh model space trước khi dùng.

## Kiểm chứng sau khi được duyệt

Hai câu hỏi có nguồn về giấc ngủ và hành vi ít vận động, thêm kiểm tra thiếu nguồn ngoại tuyến. Hai giáo án tại nhà 3 × 45 và 4 × 77, có tạ đơn, nghỉ thứ Năm, không có hạn chế theo xác nhận người thử. Soát cường độ, thời lượng, đa dạng, bài phù hợp thiết bị và trích dẫn trước khi kết luận. Lưu và áp riêng khi Student đồng ý. Kiểm tra lại sau đăng nhập, sang ngày và sau khởi động lại. Thời lượng khai báo không chứng minh đã tập đủ thời gian.

Dự toán 2 câu trả lời với 2.000 token vào và 200 ra mỗi câu, 2 giáo án với 1.500 vào và 2.000 ra mỗi lần. Tính bảo thủ 0,125 USD mỗi triệu token đầu vào và 0,50 USD mỗi triệu token đầu ra, khoảng 0,003075 USD. Trần giữ chỗ 15.588 micro-USD. Giới hạn ứng dụng 16.000 micro-USD. Không bao gồm thuế hoặc phụ phí. Cần đối chiếu lại [bảng giá Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) khi đổi phiên.
