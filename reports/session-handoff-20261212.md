# Bàn giao session — 12/12/2026 (UTC+7)

## Đọc trước khi tiếp tục

- Repo: `D:/Projects/ai-integrated-personalized-online-fitness-coaching-system`.
- Remote: `Ducbaynao/ai-integrated-personalized-online-fitness-coaching-system`.
- Nhánh kiểm tra khi bàn giao: `feat/fitness-agent-upgrade`.
- HEAD: `39f92a0329619e1351b9155304a6897b85d60145` (`ưert`). Trước đó: `bf44bf3` (`cvvx`), `eeb4bc5` (nâng cấp workflow agent).
- Working tree sạch trước khi tạo tài liệu này. Tài liệu bàn giao mới sẽ là untracked; không stage/commit/push trong lượt này.
- Đọc `AGENTS.md`, `.agent/skills/digital-fitness-core/SKILL.md` và skill component trước khi sửa. Giữ nguyên các thay đổi phát sinh sau checkpoint; không reset/clean/checkout để quay về snapshot.
- Người dùng thường yêu cầu viết prompt cho agent khác; phân biệt yêu cầu viết prompt với yêu cầu trực tiếp triển khai. Không tự Git write/deploy/migrate DB dev.

## Ưu tiên tiếp theo: kiểm chứng CI PR #224 sau bản sửa Backend

Lượt CI cuối được session này trực tiếp đọc là run `48853380613`, head `bf44bf3`, Backend job `150224574498`:

- AI Service, Client Mobile, Client Admin Web, Contracts & Docs, Database Migrations: PASS.
- Backend: 2.491 tests, 8 failures, 4 errors, 5 skipped.
- Log cũ: `services/backend/target/pr224-latest-backend.log` (ignored; có thể mất khi clean target).

**HEAD mới `39f92a0` đã có bản sửa. Không mặc định các lỗi cũ vẫn tồn tại.**
Đọc tài liệu mới: `docs/07-development/pr224-backend-ci-fixes.md`.

Theo tài liệu đã commit (session này đọc báo cáo, chưa tự chạy lại):

- Tái hiện trước sửa ở UTC: 48 tests, 8 failures, 4 errors.
- Focused + regression: 56 tests PASS.
- Toàn bộ Backend local: **2.490 tests, 0 failures, 0 errors, 5 skipped, BUILD SUCCESS**, 27:14 phút.
- Log: `D:/Projects/pr224-backend-before.log`, `pr224-backend-focused.log`, `pr224-backend-all.log`.
- Môi trường test Java 21, JVM UTC, Python riêng `D:/Projects/pr224-ci-python/Scripts/python.exe`; Testcontainers, provider offline, không sửa DB dev.
- Chênh số test với CI merge snapshot đã giải thích trong tài liệu: CI có thêm 2 case Admin, bản sửa thêm 1 case transaction guard. Không suy là có test bị xóa.
- Các sửa gồm: fixture TimeContext dùng cùng Instant/ZoneId; test transaction/source lock; đồng bộ workflow catalog mới; giữ provenance auto/alias khi revalidation; catch riêng access/account revocation để không lộ late answer; Python test executable override.

Bước làm tiếp:

1. Đọc lại Git status/HEAD và PR head thực tế.
2. Kiểm tra CI mới nhất đúng head sau sửa, không dùng lại job cũ để kết luận.
3. Nếu Backend vẫn fail, tải log mới, xác định test/stacktrace mới trước khi sửa.
4. Không tuyên bố GitHub CI PASS chỉ dựa vào báo cáo local. Không chạy lại 27 phút test nếu chưa có thay đổi hoặc lý do mới.

## Các quyết định sản phẩm đã chốt

- AI chỉ đề xuất; người dùng quyết định lưu. Lưu vào kho khác với Apply; không tự thay lịch đang dùng.
- “Giáo án” là tên gọi chung cho lịch tập và thực đơn: **một Kho giáo án, một trải nghiệm**, không tách kho/tab thực đơn riêng. Một giáo án có thể chỉ bài tập, chỉ bữa ăn hoặc cả hai.
- Thẻ chat chỉ cần Xem chi tiết và Lưu giáo án; sau lưu Đã lưu, không có Xem trong kho/Mở trong kho, không tự chuyển màn.
- Xem chi tiết: popup lịch, icon đóng; chọn ngày sổ nội dung ngay bên dưới. Bữa ăn dùng timeline giờ bên trái, đường tím, thẻ viền vàng/nhãn Bữa ăn, tên bữa/món/khẩu phần/kcal nếu có. Chế độ xem không thêm/xóa/lưu kế hoạch.
- Giờ fallback theo bữa chỉ là gợi ý, không ghi thành giờ lịch. Missing dinh dưỡng không thành 0.
- Thư viện thực phẩm và thư viện bài tập chỉ tham khảo. **Danh mục thực phẩm rỗng không được chặn sinh thực đơn.** Món ngoài danh mục giữ CUSTOM_REFERENCE/tên/khẩu phần; không tự publish vào catalog hoặc bịa ID.
- Hiện món chưa đối chiếu giữ computedNutrients=null, UNVERIFIED, có thể lưu tham khảo theo WF-27b; không đánh dấu fullyValidated. Chưa triển khai dinh dưỡng AI ước tính riêng.
- Thu thập dị ứng/hạn chế/sở thích bằng chat, bỏ form dài. Không biết dị ứng phải hỏi ngắn, không tự coi không có. Không nêu ngày trong yêu cầu thực đơn mặc định 3 ngày từ TimeContext.localToday. Yêu cầu đổi món tiếp tục draft đúng revision và regenerate, không chỉ revalidate menu cũ.
- Không tự thay strategic Nutrition Target, Food Log, Measurement hoặc active workout khi người dùng chỉ lưu tham khảo.
- Người dùng đã yêu cầu dùng provider thật để UAT. Các automated regression vẫn phải pin mock/offline; không để .env live làm test trả phí.

## Trạng thái triển khai và bằng chứng cần đọc

Các sửa thư viện thống nhất đã có trong source hiện tại; không coi chúng còn là việc chưa triển khai chỉ vì lời chat cũ:

1. `reports/unified-planner-library-20261212/handoff.md` — quyết định và triển khai mới nhất về một Kho giáo án, adapter đọc hai domain vào model/view chung, bỏ nút mở kho ở chat, timeline chung. Đọc trước báo cáo cũ bên dưới.
2. `reports/meal-library-save-fix-20261212/handoff.md` — checkpoint trước khi owner yêu cầu thống nhất hoàn toàn; có section/link riêng là hành vi cũ đã bị thay thế.
3. `docs/08-ai/agent-workflow-extension-contracts.md` — contracts, owner overrides ở mục 12.x.
4. `docs/07-development/agent-workflow-extension-progress.md` và acceptance/roadmap cùng thư mục — có nhiều checkpoint lịch sử; phần 28/32 kỹ thuật không đồng nghĩa release/UAT hoàn tất.

Core files liên quan:

- Mobile: `src/services/plannerLibraryApi.ts`, `src/features/daily-diary/components/PlannerLibrary.tsx`, `PlannerDaySummary.tsx`, `src/features/chatbot/InlineWorkflowCard.tsx`, `WorkflowDraftPreviewSheet.tsx`, `MealPlanDayTimeline.tsx`.
- Backend: `AiAgentConversationService`, `AgentWorkflowRouter`, `MealPlanChatPreferences`, `NutritionMealPlanService`, `AiWorkflowCommandService`, `NutritionMealPlanAcceptHandler`.
- FastAPI: `app/services/nutrition_meal_plan_proposer.py`.

Live synthetic nutrition test đã trực tiếp chạy trong session trước:

- OpenAI `gpt-4o-mini-2024-07-18`, catalog rỗng, 1 call, retry 0, output cap 2500.
- PROPOSED: 3 ngày, 25 items, tất cả catalogKey=null; input 770/output 1383/total 2153 tokens.
- Không ghi vào tài khoản/DB domain. Evidence `reports/agent-nutrition-empty-catalog-20261211/`.
- Đây không chứng minh chất lượng dinh dưỡng hoặc PASS trên điện thoại; không chạy paid call lại chỉ để kiểm UI lưu/đọc.

## UAT đã được owner xác nhận và phần chưa xác nhận

- Apply giáo án A → B trên điện thoại: owner xác nhận hoạt động; chỉ một active plan và lịch hiện tại cập nhật đúng trong kịch bản đã test.
- InBody đọc được nhiều chỉ số hơn: owner ghi nhận PASS kịch bản đó. Không mở rộng thành toàn bộ OCR/WF-29/AT-31 PASS.
- Owner đã từng xác nhận lịch tập đề xuất lưu được vào kho.
- UI timeline thực đơn và một kho thống nhất mới: cần đọc báo cáo checkpoint mới nhất; không tự ghi Device UAT PASS khi chưa có owner xác nhận.
- Không đánh dấu toàn bộ đợt nâng cấp hoàn tất dựa trên unit tests.

## Điều tra giao diện Dev A và máy đối chiếu — chỉ đọc

Được kiểm trước khi HEAD đổi sang `39f92a0`:

- Dev A thực tế ở feature `eeb4bc5`, không phải main. GitHub main lúc kiểm: `61d2cb4122cf15aae7c3bdf38611396273901365`.
- So sánh tree GitHub thấy **58 file khác nhau** giữa feature eeb4bc5 và main trong Mobile/packages/root config scope; gồm chatbot, lịch, kho, InBody. Không có bằng chứng merge main làm mất UI.
- Máy đối chiếu khai báo checkout `C:/VScode/CodePTIT/Đồ Án Tốt Nghiệp/qa-main-current`, main 61d2cb4, backend 18080, Metro dự kiến 18081, DB demo `report_demo_20261209_171244` port15486. Đây là thông tin do người dùng chuyển, không phải trực tiếp truy cập máy đó.
- Dev A Node24.14.1/npm11.11.0, cài Expo58.1.0/Router58.0.33/React19.3.0/RN0.88.1/RNWeb0.21.4, khớp lockfile.
- Manifest Android trực tiếp xác nhận projectRoot của checkout Dev A/apps/mobile, SDK58.0.0, routerRoot src/app, hostUri `192.168.1.9:8081`.
- Metro PID34860/port8081, lệnh `expo start --go --lan --port 8081 --max-workers 1 --clear` đã tồn tại trước điều tra. Không restart/xóa cache trong lượt đó.
- Backend PID52416/8080 chạy `target/backend-meal-library-fix.jar --spring.flyway.enabled=false`; JAR không có git/build metadata để chứng minh SHA runtime. PID có thể đổi, phải kiểm lại.
- Container PostgreSQL port5433; DB digital_fitness schemaV91 đã đọc. Cấu hình JAR default DB này, nhưng không khẳng định binding runtime chỉ từ default.
- .env Mobile ghi IP cũ192.168.81.3 và .env.local10.114.139.107. Manifest LAN là192.168.1.9; không suy API thực gọi từ .env. Báo cáo meal-library mới hơn từng xác nhận bundle API192.168.1.9:8080; kiểm lại khi cần.
- Không truy cập được browser host hoặc điện thoại để xác nhận active user/capability/route/viewport/screenshots/network. Bundle probe timeout. Cache chưa xác định, không đổ lỗi cache hoặc tự đăng xuất/xóa storage.
- File attachment người dùng tham chiếu: `C:/Users/Admin/.codex/attachments/574c0f1e-dd7f-4a20-b5b2-5ed30fce1cdb/Pasted text.txt`.

## Runtime và công cụ

- IP Wi-Fi thay đổi thường xuyên; không tái sử dụng URL cũ mà không kiểm manifest/interface.
- Helper scripts trong `services/backend/target/` là ignored, có thể mất. Không chạy script restart/preflight mù: xem nội dung trước; một số preflight mint dev token và dùng request budget0.
- GitHub CLI gh không có. Có thể đọc GitHub REST qua credential Git giữ trong RAM; không in credential, token, header hoặc signed redirect URL.
- Khi tải Actions logs qua redirect: bỏ Authorization ở host đích (helper `read-pr224-ci.py` có SafeRedirect). Không fetch/checkout để xem remote nếu chỉ cần API tree/ls-remote.
- Các health/read-only probes không phải bằng chứng UI trên điện thoại đã nhận build mới.

## Lưu ý tab IDE

IDE báo mở `reports/planning-only-proposal-20261211/removed-functions-and-tables.txt`, nhưng Test-Path tại repo hiện tại trả false. Không suy nội dung hoặc phục hồi/xóa gì từ tên tab. Nếu task mới phụ thuộc file đó, tìm checkout/path thật hoặc yêu cầu chủ dự án cung cấp nội dung.

## Câu khởi động session mới

“Đọc reports/session-handoff-20261212.md và AGENTS.md. Kiểm tra Git status/HEAD hiện tại; không làm lại phần đã xong. Ưu tiên xác minh CI mới nhất PR #224 sau commit 39f92a0; báo kết quả theo đúng head và xử lý lỗi mới nếu có. Giữ các quyết định một Kho giáo án, popup lịch/timeline và AI chỉ đề xuất. Không Git write/deploy/migrate DB dev hoặc gọi model trả phí khi chỉ kiểm CI/UI.”
