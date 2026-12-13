# Kết quả kiểm chứng ngày 13/12/2026

## M4.3B đối chứng

JAR b90f7b55dffd chạy riêng qua mobile_qa.py --integration. Xem services/backend/target/43c-B3.log. Hai lượt đầu dừng vì tên semantic của fake C trùng tên B. Đã tách namespace rồi chạy lại toàn bộ, không đổi expected cũ. Đây là mức API trừ khi ghi riêng.

| Ca | Kết quả | Kiểm tra |
|---|---|---|
| A | PASS | Nhiều lượt, biến thể đồng ý, 35 ngày, 20 buổi, 90 phút, tạ 5 kg, nghỉ thứ tư |
| B | PASS | Một câu đủ dữ kiện đến xác nhận |
| C | PASS | Kết hợp 14 ngày khi đủ thông tin |
| D | PASS | Thực đơn chay 9 ngày dạng số và chữ |
| E | PASS | Chỉ buổi đầu sang 19h |
| F | PASS | Sáng ngày 3 lúc 07:30 |
| G | PASS | Thêm trứng, bỏ sữa chua, giữ yến mạch |
| H | PASS | 4 xuống 3 buổi mỗi tuần |
| I | PASS | Hỏi whey, quay lại nháp |
| J | PARTIAL | Tách chat, sửa 06:00 rồi 06:30. Không hỗ trợ nhiều nháp một chat |
| K | PASS | Save lặp, PUT sửa tay rồi đọc lại |
| L | PASS API | Dịch 1 ngày xung đột, dịch 7 ngày, replay, đọc tháng 12 và tháng 1 |
| M | PASS API | Hủy khi đang chờ catalog |
| N | PASS API | Mất phản hồi, gửi lại cùng mã không tạo trùng |
| O | PASS API | Hết hạn, vé mới và restart |
| P | PARTIAL B | Save và PUT cũ bị chặn. C bổ sung hai lệnh cùng version, lệnh sau nhận 409 |
| Q | PASS mẫu | Phủ định, đính chính, chưa cho phép tạo |
| R | PARTIAL | Adapter, API và Jest. Chưa nghiệm thu liên tục trên điện thoại |

## M4.3C

* services/backend/target/43c-final.log, ia-run-b173d41a6f. python -X utf8 services/backend/qa/mobile_qa.py --blocks --integration. PostgreSQL pgvector 18 tạm, chat_qa, nonce khớp. IB01 đúng WORKOUT 35 ngày, 3 buổi, ở nhà, hỏi ngày bắt đầu rồi dụng cụ. IB02 dùng adapter Mobile, thực đơn chay chín ngày tới, đồng ý rồi sửa giờ. Thử thêm “ăn thuần thực vật”, loại trừ chuối và đọc chéo chủ.
* PASS 7 ngày tập tại nhà không tạ 4 buổi, 7 ngày chay 21 bữa, 14 ngày gồm 8 buổi và 42 bữa. 35 ngày qua 5 khối tập và 5 khối ăn, 20 buổi, nghỉ thứ tư. Chỉnh công tác tuần hai, 45 phút không tạ, so sánh nguyên cấu trúc ngày của 4 tuần ngoài phạm vi.
* PASS trả job dưới 5 giây, tổng xử lý 2 khối ăn trên 15 giây. Hủy và thu hồi giữa generation sau khi thấy stage trong SQLite, có usage nhưng không ghi đè checkpoint. Restart Spring đọc lại cùng dữ liệu không tăng số request. Thiếu ngày trả PROVIDER_422, giữ nguyên bản trước. Chưa thử kill cứng JVM giữa commit và ghi DONE trên điện thoại.
* PASS riêng 43c-manual.log, ia-run-23c560cbe6, cũng đưa vào mobile_plans.cjs --blocks. Adapter TypeScript thật với binding native thay thế, chuyển cổng sang loopback. Lưu 9 ngày, sửa tay tiêu đề ngày đầu bằng PUT, chat sửa bữa sáng ngày 4, so toàn bộ ngày khác, Save, đọc lại Kho, Apply và GET tháng đích giữ 07:30 ngày 3 và 08:15 ngày 4. Không coi đây là kết quả render Dashboard hoặc Cá nhân hóa trên thiết bị.
* Backend Maven offline UTC với Testcontainers, 43c-mvn-final.log. BUILD SUCCESS, 68 test, 66 qua, 2 ca có điều kiện không chạy vì thiếu qa.context.test và hybrid.export. Nhóm ContextBoundaryTest, HybridPlanTest, SemanticEditsTest, SemanticRoutingTest, AgentTimeContextTest, MonthlyPlannerApplyEndToEndIntegrationTest, MonthlyPlannerIntegrationTest, PlanRangeGenerationServiceTest, AiWorkflowDraftServiceTest, AgentWorkflowRouterTest.
* AI Service Python 3.12, AI_TEST_MODE true và provider fake. python -m ruff check . sạch. pytest chọn test_plan_provider, test_context_qa, test_conversation_qa, test_ib_context, test_semantic_independent, test_time_context. 116 qua, 2 cảnh báo. Kiểm lỗi ID lạ, món ngoài tập, thiếu ngày, JSON hỏng, cắt output ở tầng client, không tính tất cả là E2E. Chuyển TEMP sang thư mục riêng sau lỗi quyền ghi pytest mặc định.
* npm run test:contracts qua 22. npm run validate:contracts qua OpenAPI, 14 schema và 52 fixture. Jest --runInBand nhóm chat, agentQa, planner, navigation, timeline, mealEditor qua 190 test thuộc 32 suite. npm run typecheck:mobile qua, npm run lint:mobile 0 lỗi, 31 cảnh báo. Không chạy holdout hoặc toàn bộ CI.
* Wi-Fi -Blocks -Smoke ia-run-482ab76897 qua Android Metro bundle 20.149.614 byte, QR, phiên, logout, FastAPI restart, gửi qua /jobs và đọc lịch sử. Không phải APK phát hành. Chưa quét QR bằng điện thoại C, chưa đo ngắt Wi-Fi vật lý hay khóa màn hình.
