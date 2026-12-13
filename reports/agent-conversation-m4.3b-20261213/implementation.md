# M4.3B · ChatGiHiHi · 13/12/2026

CV-13 IN_REVIEW. Đường chính đã qua kiểm thử API. Device UAT NOT RUN. Chưa đủ điều kiện nghiệm thu toàn bộ offline.

- Spring QA thêm src/qa-b với QaPlans, QaApplyGuard. QaMain đăng ký extension và mở đúng route. QaPreview ghi kết quả sau kiểm tra phiên, nguồn, turn và phiên bản.
- QA launcher dùng build_id.py --plans, runtime.py, mobile_qa.py, usb_metro.py và wifi_bridge.py. plans_smoke.py cùng mobile_plans.cjs kiểm tra candidate riêng.
- Mobile dùng StudentChatbotTabScreen, QaPlanner, agentQa, apiClient, plannerLibraryApi, PlannerLibrary và agentQaScreen.test.tsx. AgentQaRoot tiếp tục cấp học viên tổng hợp.
- Dùng lại PostgreSQL QA, service MonthlyPlanner và giao diện lịch. Không thay schema dev, cấu hình production hay ledger cũ.

Xem [kết quả](end-to-end-results.md), [ma trận](conversation-test-matrix.md) và [phạm vi còn thiếu](next-implementation-handoff.md).

## Cập nhật sau bàn giao M4.3B

Ngày 13/12/2026, chủ dự án xác nhận đã kiểm tra trên điện thoại và chạy tốt. Ghi nhận PASS cho phần đã thử trên M4.3B offline. Chưa có kết quả riêng từng ca A–R. CV-13 IN_REVIEW. Chưa phê duyệt chạy provider thật cho M4.3B.
