# Dừng liên tiến trình

Marker chặn lượt chờ, sau đó stop lấy cùng khóa ghi .mutex để seal. Thứ tự hiệu lực theo khóa, không theo lúc người vận hành bấm. Lượt đã qua cổng có thể ra mạng trước khi stop lấy được khóa. Không thể thu hồi byte đã gửi. Kiểm lại marker và hạn khi nhận, không dùng phản hồi muộn. Thời gian chặn I/O có thể kéo dài đến timeout.

tests/test_ic_dispatch.py dùng Windows spawn, HTTP server loopback và SQLite tạm. Kiểm crash trước dispatch, sau headers, sau server nhận đủ, trước lưu kết quả. Hai process tranh generation cuối, chỉ một thành công. Kiểm stop khi chờ khóa trước generation, trùng, khóa DB, digest lệch, hết hạn, phản hồi muộn và từ chối tạo lại. Bản test đầu dùng writer để quan sát, gây tranh khóa với chính worker. Polling bằng SELECT vẫn có thể tranh khóa khi commit. Đã chuyển sang Event của process con ngay sau commit, kiểm đủ hai dòng rồi mới đặt marker, giữ assertion. Sau giữ chỗ, worker có tối đa một giây chờ transaction cạnh tranh nhả khóa SQLite, không retry HTTP.

Test cũng phát hiện COMMIT của chính barrier rỗng cần nâng khóa khi có worker chờ. Fixture giải phóng barrier bằng rollback sau khi đặt marker. Không thay trạng thái ledger hoặc nới timeout. Kiểm đủ cả hai dòng trước khi thả.
