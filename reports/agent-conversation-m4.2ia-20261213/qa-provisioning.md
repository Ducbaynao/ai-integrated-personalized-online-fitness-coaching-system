# Cấp dữ liệu thử

runtime.py khởi tạo pgvector:pg18 bằng --pull=never và --rm, user qa_owner DB chat_qa cùng nonce ngẫu nhiên trước Flyway. QaMain xác minh marker, profile và loopback trước bootstrap. Không dùng role dev. Bảng public.qa_actor và public.qa_preview là fixture tạm, không phải migration sản phẩm.

Student A và B có role STUDENT. Trainer QA được seed VERIFIED. HS256 nội bộ 10 phút, không lưu token. Script tự ký cho actor tổng hợp, chưa kiểm giao diện đăng nhập. Bộ kiểm quyền dùng quan hệ B và Trainer, cấp WORKOUT_PLAN và WORKOUT_HISTORY, thu hồi riêng rồi cấp grant mới trước khi thử kết thúc quan hệ. Tài khoản A có ba bản nháp trong từng chat, hai giảm cân 14/28 ngày và tăng cơ 21 ngày, các ID buổi s3, s24, s77 xen ngày nghỉ. Fixture tổng hợp rút gọn dùng bốn ngày minh họa và metadata thời lượng. Không chạy generator hay lưu vào kho thật.
