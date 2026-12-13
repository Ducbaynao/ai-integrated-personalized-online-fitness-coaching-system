# cv13-v3

Q1 lịch sử dùng prompt v1. Q2 và Q3 dùng cv13-v2, có kiểm tra schema nhưng vẫn lọt phủ định tổng không đồng nhất và nhầm thứ với ordinal. Không đổi dữ liệu hay phiên bản lịch sử.

POST /internal/v1/workflows/intent/interpret chỉ đăng ký ở FastAPI qa, dùng internal service key và provider giả được inject. Không có provider trả 503. Request strict gồm version, message tối đa 600 ký tự, pending và domain. Không nhận thuộc tính ID. Envelope dùng JSON Schema strict, không khai báo tool.

Proposal mở rộng Analysis với version, explicitAction, planWeekOrdinal và availability gồm weekday, relativeWeek, status, evidence. Giữ slots cho preferredTimeWindow, targetReference, sessionOrdinal, dayOrdinal. Bộ kiểm tra dùng lại validate v2, chặn key trùng, sai evidence, negated không nhất quán, thứ hoặc tuần sai, trạng thái trái bằng chứng, trùng cặp và ordinal thiếu từ chỉ đơn vị. Có giới hạn 16 KiB và 14 nhóm. explicitAction không cấp quyền.

Java giới hạn 32 KiB, kiểm tra version, scope PLAN, không correction, không thiếu thông tin, không ordinal tuần hay availability khi xét CREATE. Chỉ dùng các slot có kiểu, bằng chứng và giá trị phù hợp. Adapter không chuyển toàn bộ output cho command. V3 chưa gọi model, chưa xác nhận khả năng tương thích schema với provider thật.

negated cấp câu có nghĩa là có ít nhất một phủ định liên quan, kể cả slot phủ định. Nếu slot bị phủ định mà cờ tổng false, validator v3 loại response mâu thuẫn. Không áp cờ tổng cho mọi slot. Parser vẫn giữ thiết bị bị loại ở Q2. Bản ghi lịch sử v2 được chấm nguyên trạng.
