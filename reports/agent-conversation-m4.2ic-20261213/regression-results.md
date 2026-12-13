# Regression local

|Phạm vi|Kết quả|
|---|---|
|AI Service venv, AI_TEST_MODE=true, F01/F02 simulated|python -m ruff check . đạt. python -m pytest -q -p no:cacheprovider đạt 518, bỏ qua 1, 2 cảnh báo Starlette|
|pytest tests/test_ic.py tests/test_ic_dispatch.py qa_ic_candidate.py|11/11, có kiểm JAR nên chỉ chạy bộ candidate khi đủ artifact. Có test trùng với pytest chính, không cộng hai số.|
|Backend UTC Maven offline Testcontainers|M0 124 gồm 16 skip, 0 lỗi. G 4/4. H 7/7 gồm đối chứng preview X8/X10.|
|JAR QA|17 kiểm target. 8 chuỗi A–H, hai Spring, hai semantic worker, PostgreSQL QA, fake HTTP, phiên, cancel, restart và lỗi provider đạt|
|Mobile Jest runInBand|aiAgentApi, aiAgentConversation, chatbotWave6 đạt 39/39. Không build Mobile.|
|npm run validate:contracts, test:contracts, validate:openapi|14 schema, 52 fixture, 22/22 và Redocly đạt|

[Chấm lại M0](baseline-comparison.md) 47 đạt, X8 chưa có buổi để đổi giờ, X10 chỉ có một draft nên bị chặn. Không thay đổi so với M4.1. Không phải kết quả CI toàn repo.

Các lần đầu phát hiện mất 14 ngày, encoding Java stdout trên Windows và tranh khóa khi kiểm dispatch. Đã sửa và chạy lại. Tranh quota cuối đạt thêm ba lần độc lập. [Chi tiết](global-stop-verification.md). Log trong services/backend/target gồm ic-regression2.log, ic-unit-final.log, ic-{m0,g,h,mobile,final,final-integration}.log. Đối chiếu [final](final.txt), [integration](integration.txt), [offline](offline.json).

Git status --short từ 83 lên 87 dòng do có nhiều thay đổi trước, thư mục mới được gom. Thêm reports I-C, qa_ic_candidate.py, tests/test_ic.py và tests/test_ic_dispatch.py. Các module *_ic.py, Replay.java, sessions.py, QaSession.java, QaMain.java, QaPreview.java, QaDialogue.java nằm trong các thư mục QA hiện có. Cập nhật roadmap, plan, progress. git diff --check exit 0 với cảnh báo LF/CRLF. Không stage hoặc commit.
