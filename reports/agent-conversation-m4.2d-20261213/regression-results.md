# Kết quả kiểm chứng · 13/12/2026

## Điều kiện

Maven -o -B, JVM UTC, Spring test trên PostgreSQL Testcontainers, các cổng ngẫu nhiên. AI dùng giả lập, FastAPI loopback và HTTPX mock. Không dùng key thật, không gọi model hay token count, không thay DB dev, không chạy bundle Mobile. Giữ nguyên ledger M4.2C.

## Đường QA

|Phạm vi|Bằng chứng|
|---|---|
|ASSIST với FastAPI, classifier cũ, midnightReplay, unit, export|10/10, m42d-last.log. Health hai service và OpenAPI 200. Shadow riêng 200, thiếu quyền 401, fingerprint không đổi.|
|HybridRace và semanticRevocation với HTTP mock, unit và export|11/11, m42d-race2.log. Gồm hủy, thu hồi, target mới và stale.|
|SHADOW|1/1, m42d-shadow.log. Phản hồi trước khi nhả latch.|
|M0, correction, midnightReplay, frozenChains, independent|6/6, m42d-baseline-final.log. Bổ sung nhiều đích 1/1 m42d-multiple-final.log.|
|Package candidate|126 đạt, 11 skipped theo cờ ở 13 lớp. m42d-candidate.log.|

Các dòng chạy riêng có phần trùng nhau, không cộng vào tổng. Log nằm dưới services/backend/target. Ba lượt Q1 → Q3 → Q2 dùng synthetic trong hybridProposal. GET draft sau Q1 có hai tạ 5 kg, EVENING và không có preferredTime. Q3 fingerprint không đổi gồm draft, planner, mục tiêu, hồ sơ và nhật ký. Q2 thay thiết bị đúng, retry không tăng revision. [Chi tiết](implementation.md).

## Regression có dữ liệu cố định

- [M0](baseline-results.json) 47/49 như trước, X8 thiếu session gốc, X10 không đủ hai draft. [Đối chứng X10](x10-supplement.json) có hai draft hỏi lại, giữ nguyên cả hai.
- [M2](holdout-results.json) 60/60. [M3 và M3.1](m3-replays.json) 30/30, ngắn 39/40, dài 40/40. Một mẫu ngắn đổi giờ buổi đầu rồi yêu cầu giảm hiệp của “bài đó”. Lượt cuối hỏi lại, lastUnchanged=true, scorer tính cả revision tăng ở lượt đổi giờ. Không sửa scorer.
- [M4.1 A và B](replay.json) mỗi nhóm 30/30 intent, 30/30 scope, 5/5 chuỗi, không gắn cờ mutation ngoài ý muốn. Đây là replay, không phải đánh giá mù.
- HTTP A–E và các test Backend của [ma trận C01–C16](../agent-conversation-m4.2a-20261212/acceptance-matrix-c01-c16.md) nằm trong AiPlanRangeAcceptIntegrationTest, PlanIntentTest và các lượt bật cờ. C01/C02 còn phân tách service với HTTP, C05 chạy correction riêng, C13 chạy qua nửa đêm, C16 qua A/B. Không tính kết quả Mobile lịch sử thành lần chạy mới.
- AI Service `python -m pytest` cuối 377 đạt, 1 skipped, 2 cảnh báo deprecation. Một lượt trước khi tải cao không quan sát thấy mock read ở test InBody, input deadline 10 ms và assertion tối đa 15 ms. Chạy riêng đạt rồi chạy lại toàn bộ đạt, chưa chứng minh nguyên nhân. Không sửa deadline. `python -m ruff check .` đạt.
- `npm run validate:contracts` đạt OpenAPI, 14 schema AI và 52 fixture. `git diff --check` đạt.
- NOT RUN cho Mobile Jest, TypeScript và lint vì không thay Mobile hay API công khai. Live v3, bộ 60 + 15 lượt, GitHub Actions và Device UAT NOT RUN.

## Backend theo lớp

Xem [bảng Surefire](backend-full-regression.md). Các nhóm m42d-all bắt đầu khi đang phát triển. Đóng gói chạy lại nhóm trực tiếp trên source cuối, không phải một lượt build sạch toàn repo.

Tổng cuối theo 288 lớp với 2613 test, 2597 đạt, 16 skipped, 0 failure và 0 error sau khi chạy lại. Nhóm 11 lúc đầu lỗi duy nhất V59BackupRestoreDrillIntegrationTest do Windows PowerShell không tìm thấy Get-FileHash. Chỉ đặt PSModulePath cho tiến trình kiểm thử trỏ tới WindowsPowerShell v1.0 Modules rồi chạy lại toàn lớp trên output cuối, đạt 1/1. Giữ nguyên script và báo cáo gốc. 11 nhóm khác đạt ngay. backend_results.py ưu tiên XML m42d-final, gồm lượt riêng V59. Các POM chỉ đổi build directory đã được lưu trong target, cần đặt lại tại services/backend với tên riêng khi tái hiện.
