# Điều tra IB01 · UNKNOWN

[Hồ sơ live cũ](../agent-conversation-m4.2ic-20261213/live/live-evaluation-summary.md) và JSON đã lọc cho thấy count hoàn tất với 805 token trong 1.844 ms. Dòng generation không có ms hoặc result, sau seal có state unknown_usage. Không có bằng chứng byte đã đến OpenAI. Chỉ băm file ledger, không kết nối SQLite lịch sử.

## Đường đi trong runner I-C

1. runner_ic kiểm manifest và TTY, xác nhận, grant 20 phút, tạo journal mới. Journal.send khóa reservation theo thứ tự, trừ 3.248.000 nano-USD ngay tại count. Lỗi trước in_flight thường để lại reserved hoặc stopped, không giải thích riêng trạng thái quan sát được.
2. Dưới khóa gửi, SQLite commit in_flight **trước** grant.consume. Thu hồi, timeout, digest sai, crash, lỗi tạo HTTP client hoặc mạng có thể xảy ra trước khi gửi.
3. responses_ic.post từ chối HTTP khác 200, kể cả schema bị từ chối, không giữ status. Lỗi đọc, timeout giữa stream, quá 65.536 byte, JSON lỗi hoặc trùng key đều có thể dừng.
4. response kiểm provider, incomplete, model và tier trước usage. Snapshot khác chuỗi khóa, tier khác default, thiếu usage, lệch count dù chỉ một, tổng sai, output ngoài hạn đều bị từ chối. Reasoning riêng được bỏ qua, không phải bằng chứng lỗi. Nhiều message, tool, refusal, empty hay content sai bị chặn.
5. JSON structured hoặc DTO không hợp lệ có nhánh CONTRACT_FAIL trả được usage nếu commit thành công. Field conflict có nhánh PARTIAL. Hai nhánh này tự chúng không giải thích UNKNOWN_USAGE. Ngược lại, exception do domain, scope, evidence, identifier hoặc lỗi khác trong decode có thể làm mất usage cũ.
6. Sau decode còn kiểm marker, hạn và ghi kết quả. Crash trước commit, transaction lỗi hoặc phản hồi muộn đều có thể để nguyên in_flight. Seal chuyển dòng đó thành unknown_usage. Không thể truy ngược một nguyên nhân duy nhất từ trạng thái cuối.

Giữ nguyên khoản dự phòng 0,003248 USD. Không sửa kết luận hay kết quả lịch sử.
