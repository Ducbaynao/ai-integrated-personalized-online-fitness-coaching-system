# IMG-10 E2E & IMG-07 Real Infrastructure Evidence (`img10-e2e-20261201`)

## 1. Môi trường & Thành phần Thật vs Fixture

- **PostgreSQL 18 + pgvector:** `pgvector/pgvector:pg18` cô lập (`127.0.0.1:15439`, DB `img10_e2e`, schema Flyway `V1..V70`). **THẬT.**
- **MinIO (S3-compatible):** `cgr.dev/chainguard/minio:latest` (`minio RELEASE.2026-11-23T00-10-37Z`, `127.0.0.1:19000`, bucket riêng `img10-exercise-images`). **THẬT.**
- **ClamAV `clamd`:** `clamav/clamav:latest` (`daily.cld` 28198, `main.cvd` 63, `bytecode.cvd` 339, 3.628.220 chữ ký, `127.0.0.1:13310`). **THẬT.**
  - Từ chối mã độc được kiểm chứng an toàn bằng chuỗi chuẩn vô hại `Eicar-Test-Signature` qua `zINSTREAM` và chữ ký `.ndb` tổng hợp tạm thời nhúng trong PNG hợp lệ (`400 MALWARE_DETECTED`), không dùng malware thật.
  - Scanner không khả dụng được kiểm chứng bằng `docker pause` trên `clamd` (`503 SCANNER_UNAVAILABLE`).
- **Spring Boot Backend:** `services/backend/target/backend-0.0.1-SNAPSHOT.jar`, Java `21.0.12.1`, cổng `18180`, profile `dev`, `AI_AGENT_PROPOSALS_ENABLED=false`, `AI_EXERCISE_IMAGE_ENABLED=true` (và kiểm riêng bản `false`). **THẬT.**
- **FastAPI AI Service + IMAGE-001:** `services/ai-service/.venv` kết hợp runtime `D:\Projects\image-001-inference-env\Lib\site-packages`, `uvicorn app.main:app --host 127.0.0.1 --port 18100 --workers 1`, `exercise_image_max_concurrency=2`, `exercise_image_max_queue_size=8`. **THẬT cho IMAGE-001 CPU** (`C:\Users\Admin\Downloads\IMAGE-001_model_bundle`, `best_model.pt` SHA-256 `d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507`, version `IMAGE-001`).
- **Agent Orchestration LLM:** `F01_PROVIDER=simulated`, `F01_MOCK_ENABLED=true`, `OPENAI_API_KEY=""`. **FIXTURE ĐỊNH TÍNH** (0 gọi OpenAI/Cohere trả phí).
- **Mobile Runtime:** `apps/mobile` qua Expo Metro (`localhost:8081`, `adb reverse`) trên **Android Emulator `Pixel_8` (API 36, x86_64, Expo Go SDK 57 `57.0.9`)**. Tài khoản synthetic: `img10-student-1@synthetic.fit.local`, `img10-student-2@synthetic.fit.local`, `img10-trainer-1@synthetic.fit.local`. **EMULATOR THẬT** (chưa kiểm trên điện thoại vật lý USB).
- **Proxy độ trễ testbed (chỉ cho Cancel & In-flight Delete):** `tools/mobile-readonly-uat/delay_proxy.py` trên `127.0.0.1:18101` thêm độ trễ có kiểm soát vào `POST /internal/v1/agent/turns`. **FIXTURE TESTBED.**

## 2. Ma trận kết quả

| Nhóm / Ca kiểm thử | Trạng thái | Ghi chú & Bằng chứng |
|---|---|---|
| Upload JPEG (`images (2).jpg`) → `clamd` `CLEAN` → MinIO → đọc & khớp SHA-256 (`86a076f4...7e519`, 50.034 bytes) | `PASS` | `infra_backend_e2e_report.json` (`MINIO_CLAMD_JPEG_UPLOAD`) |
| Upload PNG hợp lệ → `clamd` `CLEAN` → MinIO → khớp SHA-256 (`261a6190...`) | `PASS` | `infra_backend_e2e_report.json` (`MINIO_CLAMD_PNG_UPLOAD`) |
| `clamd` từ chối EICAR (`zINSTREAM`) + upload PNG mang chuỗi test tổng hợp → `400 MALWARE_DETECTED`, 0 ghi MinIO/DB | `PASS` | `infra_backend_e2e_report.json` (`REAL_CLAMD_SCAN_REJECTION`) |
| `clamd` không khả dụng (`docker pause`) → fail-closed `503 SCANNER_UNAVAILABLE`, 0 ghi MinIO/DB | `PASS` | `infra_backend_e2e_report.json` (`CLAMD_UNAVAILABLE_FAIL_CLOSED`) |
| Từ chối MIME giả (HEIC giả JPEG → `400`), từ chối Trainer upload (`403`) | `PASS` | `infra_backend_e2e_report.json` (`UPLOAD_VALIDATION_AND_TRAINER_DENY`) |
| E2E Conversation `mediaId` → MinIO bytes → FastAPI `IMAGE-001` CPU (`bench press` 0.784 / `squat` 0.092 / `incline bench press` 0.080), replay 200, conflict 409, text-only 200 | `PASS` | `infra_backend_e2e_report.json` (`E2E_CONVERSATION_AND_IMAGE001_CPU`). Ảnh `images (2).jpg` quan sát trực quan là bài **squat** (top-2), còn model xếp top-1 `bench press` |
| Quyền & lifecycle: cross-user (`403`), bad internal key (`401`), terminal run (`403`), cross-actor internal (`403`), unbound media (`403`), deleted media (`403`), non-CLEAN media (`403`), cancelled run (`403`) | `PASS` | `infra_backend_e2e_report.json` (`AUTH_AND_LIFECYCLE_GUARDS`) |
| Xóa ảnh trong lúc xử lý (`deleted_at = now()` khi đang có delay 3s) → `status=FAILED`, `resultType=BLOCKED`, không rò dự đoán vào history | `PASS` | `inflight_delete_report.json` (`historyLeakedPrediction=false`) |
| Mobile Emulator (`Pixel_8`): chọn ảnh, xem trước, bỏ ảnh, đổi ảnh (`183.png` → `182.jpg`), gửi, hiển thị ứng viên & disclaimer `uncalibrated_softmax` | `PASS` | `screenshots/05-picker.png`, `06-preview-first.png`, `07-preview-swapped.png`, `08b-recognition-result.png` |
| Mobile Emulator (`Pixel_8`): hội thoại text-only cùng luồng & phục hồi từ `Lịch sử` | `PASS` | `screenshots/09-text-only-turn.png`, `10-history-list.png`, `11-history-recovered.png` |
| Mobile Emulator (`Pixel_8`): mất mạng (`Không thể kết nối mạng...`) giữ ảnh/prompt & gửi lại; hủy giữa chừng (`Đã hủy lượt hỏi đáp hiện tại.`) giữ DB `CANCELLED` | `PASS` | `screenshots/12-network-error.png`, `13-inflight-loading.png`, `14b-cancelled-fixed.png` |
| Mobile Emulator (`Pixel_8`): đăng xuất & đổi sang `img10-student-2` không thấy hội thoại/ảnh Student 1 | `PASS` | `screenshots/16-switch-account-student2.png` |
| Mobile Emulator (`Pixel_8`): `AI_EXERCISE_IMAGE_ENABLED=false` chặn gửi ảnh (`Tính năng nhận diện ảnh hiện đang tắt...`) nhưng bỏ ảnh vẫn hỏi đáp văn bản + citation bình thường | `PASS` | `screenshots/17-feature-off-blocked-photo.png`, `18-feature-off-text-ok.png` |
| Concurrency & tải CPU ngắn trên FastAPI `--workers 1` (`PID=824`): Burst 6 (6/6 recognized, wall 1317.7 ms), Burst 14 (10/14 recognized + 4/14 queue overflow `INSUFFICIENT_DATA`), Seq 20 warm (p50 320.9 ms, p95 534.6 ms), RSS `201.24 → 208.68 MB` | `PASS (short load)` | `concurrency_cpu_load_report.json` |
| Kiểm thử trên điện thoại Android/iOS vật lý qua USB | `NOT_RUN` | Chưa có thiết bị vật lý gắn `adb` |
| Soak test nhiều giờ / đa worker FastAPI | `NOT_RUN` | Chỉ chạy tải ngắn có giới hạn (`G-IMG1`/`IMG-T02` load dài hạn còn mở) |

## 3. Lỗi đã phát hiện và khắc phục trong phiên

1. **Mobile SDK 57 đọc `file://` (`apps/mobile/src/services/aiAgentApi.ts`):** `fetch(params.fileUri)` thất bại trên Android Expo Go (`Không thể đọc ảnh đã chọn`). Sửa sang `File` từ `expo-file-system` trên native (`localFile.bytes()`) và giữ `fetch` cho Web, cập nhật test trong `apps/mobile/src/__tests__/aiAgentApi.test.ts`.
2. **Hủy lượt Mobile (`apps/mobile/src/features/ai-knowledge/AiAgentConversationScreen.tsx`):** `expo/fetch` abort trên Android ném lỗi không khớp `err instanceof Error && err.name === 'AbortError'`, khiến UI hiện `"Không thể xử lý yêu cầu lúc này"` dù `controller.signal.aborted === true`. Bổ sung kiểm tra `controller.signal.aborted` và `'name' in err`.
3. **Simulated agent ưu tiên nhầm `search_knowledge` (`services/ai-service/app/agent/model_adapter.py`):** Câu hỏi gợi ý `"Đây là bài tập gì trong ảnh?"` chứa từ `"tập"`, khiến `SimulatedAgentModelAdapter` gọi thêm `search_knowledge` và ưu tiên trả WHO thay vì `recognize_exercise_image` khi tri thức ACTIVE tồn tại. Chặn gọi `search_knowledge` sau `recognize_exercise_image` và ưu tiên trả `image_obs` trước `search_obs`; thêm test hồi quy ở `services/ai-service/tests/test_exercise_image_tool.py`.

## 4. Blocker sản phẩm còn giữ nguyên

- Chính sách TTL/retention cho media `AI_EXERCISE_IMAGE` (ngoài xóa tài khoản `V50`) chưa chốt → giữ `IMG-07` ở `IN_REVIEW`, chặn rollout production.
- Benchmark có ground truth (`IMG-02`, `IMG-05`, `IMG-06`), kiểm trên thiết bị vật lý, soak test bộ nhớ dài hạn và tất cả gate `G-IMG0..4` giữ nguyên chưa đóng.
