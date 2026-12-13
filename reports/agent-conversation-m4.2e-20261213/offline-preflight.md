# Preflight · LIVE NOT RUN

14/14 pytest tại test_preflight.py. 20 case × hai HTTP giả. Fixture UNKNOWN cố định, không lấy đáp án. Kiểm tra nội dung input và schema từng case, allowlist trường, không lẫn lượt trước, thứ tự, bốn lane, digest, mức giữ chỗ 56780 micro USD giả lập. Chặn reservation lặp, case 21 và restart khi có ledger. Marker stop, cap, thiếu usage, model sai, count lệch, schema thừa, phủ định mâu thuẫn, tool, redirect, timeout và 429 đều dừng. Kiểm tra hash bốn DB và bốn marker cũ trước và sau. Test sửa bản DB giả để kiểm guard toàn vẹn. Không tạo ledger live.

Runner dùng SQLite trong thư mục QA riêng, transaction giữ chỗ trước gửi. Khi kết thúc khóa bằng marker và SHA256 toàn DB. Không phục hồi tự động nếu chết giữa lượt. Không import writer hoặc gọi DB nghiệp vụ. Kiểm thử an toàn với DB riêng ở regression-results.md. Không dùng mock để báo accuracy.
