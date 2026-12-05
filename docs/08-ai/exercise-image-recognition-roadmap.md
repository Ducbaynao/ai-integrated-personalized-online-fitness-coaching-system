# Roadmap nhận diện bài tập từ ảnh — LLM Vision (3 bài pilot)

> **Cập nhật kiến trúc (`03/12/2026` — Chủ dự án chốt):**
> - **Dừng thí nghiệm so sánh model và loại bỏ `IMAGE-001` khỏi đường chạy sản phẩm** (nhận diện, Reconcile và routing). Mã nguồn/kết quả benchmark `IMAGE-001` được giữ lại nguyên trạng làm tài liệu tham khảo lịch sử.
> - **Đường chạy sản phẩm hiện tại:** Dùng **một lượt LLM Vision mặc định** (`gpt-4.1-mini-2025-04-14`, `detail=high`, server-side `OPENAI_API_KEY`) trong [exercise_image_vision.py](../../services/ai-service/app/services/exercise_image_vision.py) cho **3 bài hỗ trợ (`SUPPORTED`: `plank`, `push-up`, `squat`)**, trả schema `SUPPORTED | OUT_OF_SCOPE | ASK` (không suy đoán khi thiếu bằng chứng).
> - **UX sau smoke (`03/12/2026`):** ASK dùng contract `CLARIFICATION_REQUIRED` hiện có để lưu/hiển thị câu hỏi gửi lại ảnh bằng tiếng Việt; SUPPORTED/OOC có câu trả lời tiếng Việt. Lỗi vận hành giữ `FAILED`, tách khỏi ASK. Đã kiểm thử offline bằng phản hồi smoke lưu sẵn, không thay model/prompt hay mở benchmark mới. Xem [tracker](../07-development/exercise-image-recognition-progress.md).

Ngày tạo: 01/12/2026 (UTC+7). Phiên bản: 0.3 (chuyển sang LLM Vision 1 lượt trên sản phẩm `03/12/2026`). Trạng thái: triển khai hoàn chỉnh offline; **chưa deploy / chưa mở gate release** (`G-IMG0..4` giữ **OPEN**).

> **Quyết định thu hẹp phạm vi giai đoạn đầu (`02/12/2026`):**
> - **Phạm vi sản phẩm pilot hiện tại (3 bài):** **`plank`**, **`push-up`**, **`squat`**. Mọi động tác nhận diện được ngoài 3 bài này là **`OUT_OF_SCOPE`**; ảnh thiếu bằng chứng phân biệt là **`ASK`**. Xem chuẩn định nghĩa & đối chiếu contract tại [taxonomy pilot 3 bài](exercise-image-label-taxonomy-3class-pilot.md).
> - **Phân biệt bắt buộc `3` nhãn sản phẩm vs `22` nhãn nội bộ của `IMAGE-001`:** trọng số `IMAGE-001` (`EfficientNet-B0`, `best_model.pt` SHA-256 `d03ac652...3507`) vẫn giữ nguyên **22 lớp nội bộ** (`labels.json` đóng băng, không train lại). Mọi dự đoán rơi vào 19 lớp nội bộ còn lại phải được ghi nhận rõ trong phân tích raw và xử lý theo policy scope 3 bài — **không** renormalize xác suất trên riêng 3 nhãn rồi ép chọn, và **không** coi việc từ chối một ảnh `plank`/`push-up`/`squat` thật là đúng.
> - **Mục tiêu 22 bài / 280 ảnh Dev & Wave B:** chuyển sang trạng thái **`DEFERRED`** (hoãn có lý do, giữ nguyên lịch sử và checklist để tham chiếu khi mở rộng sau pilot 3 bài; **không** xóa evidence cũ).

Theo dõi thực hiện và số liệu tại [tracker](../07-development/exercise-image-recognition-progress.md). Mục tiêu là đo xem model IMAGE-001 có giúp agent nhận diện bài tập chính xác hơn LLM nhận ảnh hay không; kết quả có thể tốt hơn, ngang bằng hoặc kém hơn. Không giả định trước mức tăng.

## 1. Phạm vi và căn cứ

- **Phạm vi pilot giai đoạn đầu (chủ dự án chốt 02/12/2026):** một ảnh đầu vào, hỗ trợ **3 bài trong phạm vi (`SUPPORTED`):** `plank`, `push-up`, `squat`; các bài khác (kể cả `side plank` và 19 nhãn khác của `IMAGE-001`) là `OUT_OF_SCOPE`; ảnh không đủ bằng chứng phân biệt là `ASK`. Mở rộng đủ 22 nhãn là giai đoạn sau (**`DEFERRED`**), không video, đếm rep, khoanh vùng, chấm kỹ thuật hoặc kết luận an toàn động tác.
- Bundle nguồn: `C:\Users\Admin\Downloads\IMAGE-001_model_bundle`; đây là đường dẫn máy phát triển, không phải đường dẫn triển khai.
- EfficientNet-B0; trọng số SHA-256 `d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507`.
- Chứng cứ đã đọc: `README.md`, `model_card.json`, `evaluation_limits.json`, `labels.json`, `preprocess.json`, `run_config.json`, `inference_example.py`, `image_pipeline.py`, `SHA256SUMS.json`. 10/10 file khớp hash trong phiên kiểm tra bundle; chưa chạy inference.
- Test nội bộ bundle: 2.579/2.775 đúng, accuracy 92,9369%, macro F1 0,926447. Đây là số được bundle báo cáo, chưa chạy lại; chưa xác minh tách người/video nguồn. Không dùng làm baseline so sánh với LLM trên tập ảnh khác.
- Softmax chưa hiệu chuẩn; model luôn chọn nhãn trong danh mục; unknown chưa được đánh giá. Một ảnh mới được người dùng xác nhận đúng không đủ xác lập khả năng tổng quát.

Đây là workstream bổ sung `IMG-*`, không tự gán F-ID mới hoặc coi nhận diện bài tập là F07 nhận diện thực phẩm. Liên quan nền tảng AG-M3/M4 (tool và conversation), module AI, Media, Exercise Catalog và Mobile. Trước triển khai cập nhật mapping scope/API và kiểm tra migration hiện tại; không sửa baseline D01–D08 hoặc đóng gate AG chỉ vì workstream này hoàn thành.

Tuân thủ [release scope](../00-project-overview/phase-2-release-scope.md), [data/authority matrix](phase-2-feature-data-authority-matrix.md), [implementation plan](../07-development/phase-2-implementation-plan.md), `AGENTS.md` và skill AI của repo.

## 2. Kiến trúc và quyền

```text
Mobile chọn/chụp ảnh → Spring Media upload/ownership → object storage
Conversation + mediaId → Spring AI Run/tool authorization
→ FastAPI model adapter (nạp model một lần/process)
→ ứng viên + giới hạn → agent → Spring validate/persist → Mobile
```

- Actor ban đầu: Student dùng ảnh của mình. Trainer/subject khác chỉ mở sau khi xác định scope chia sẻ ảnh và có kiểm thử quyền tương ứng; không mặc định quyền xem giáo án cho phép đọc ảnh.
- Backend kiểm tra actor/subject/run/conversation/media trên mỗi lần đọc; thu hồi quyền hoặc xóa ảnh phải chặn cả retry/readback. FastAPI không đọc tự do PostgreSQL và không nhận URL tùy ý do LLM sinh.
- Tool dự kiến `recognize_exercise_image(mediaId)`; tên/DTO là thiết kế, chưa phải executable contract. Gateway cấp media reference có thời hạn qua cơ chế nội bộ sau kiểm tra quyền. Xác định cơ chế tải ảnh không mở SSRF hoặc lộ signed URL.
- Model adapter giữ nguyên EXIF transpose, RGB, resize giữ tỷ lệ + pad 224, normalize ImageNet và thứ tự labels. Kiểm hash lúc nạp; không train/download trọng số lúc nhận request.
- Output dự kiến: model version/hash, image reference/hash được bảo vệ, top3 `{label, score}`, `scoreType=uncalibrated_softmax`, trạng thái và limitations. Tách lỗi vận hành khỏi không đủ thông tin; không ngầm trả simulated khi model lỗi.
- Ánh xạ nhãn sang catalog ACTIVE có version; nhãn chưa map vẫn là ứng viên, không tự tạo exercise ID. Kết quả là INFORMATION/clarification theo contract hiện hành, không PROPOSAL/ESTIMATE hay lệnh ghi Actual Workout.
- Student xác nhận nhãn chỉ là phản hồi nhận diện; không đồng nghĩa đã tập, đã hoàn thành hay cấp phép sửa kế hoạch. Không tự dùng phản hồi làm ground truth hoặc tự retrain.
- Feature flag mới dự kiến `AI_EXERCISE_IMAGE_ENABLED=false`, độc lập proposal flag. Chưa thêm config/code trong phiên lập kế hoạch.

## 3. Roadmap và tiêu chí hoàn thành

Owner/reviewer cụ thể ghi tại tracker/issue; không suy ra từ vai trò sản phẩm. Thứ tự là dependency, chưa cam kết lịch khi chưa có dataset/runtime.

| Mốc | Đầu việc | Đầu ra và điều kiện hoàn thành | Phụ thuộc |
|---|---|---|---|
| IMG-M0 | IMG-01 inventory; IMG-02 chốt protocol | Snapshot code/bundle; actor/scope; labels; benchmark manifest; LLM/version; ngân sách; tiêu chí đóng băng trước holdout | Không |
| IMG-M1 | IMG-03 runtime cô lập; IMG-04 adapter | Smoke CPU ảnh mới, preload, preprocessing parity, hash/load failure, dependency pin; không phá môi trường agent | IMG-01 |
| IMG-M2 | IMG-05 dataset; IMG-06 benchmark A/B/C | Dev evaluation, điều chỉnh trên dev; freeze prompt/model/policy; chạy holdout; paired metrics và error analysis | IMG-02,03,04 |
| IMG-M3 | IMG-07 Media/API; IMG-08 agent tool | Schema fixtures, ownership/run binding, timeout/retry/cancel; bật flag mới có tool; lịch sử giữ provenance | IMG-M1; protocol frozen |
| IMG-M4 | IMG-09 Mobile; IMG-10 E2E | Chọn ảnh, tiến trình/lỗi, top candidates, xác nhận; không gọi AI trực tiếp; kiểm thiết bị thật | IMG-M3; UI/mobile skills |
| IMG-M5 | IMG-11 regression; IMG-12 quyết định | Cùng code snapshot, quality/cost report, staging flag-off/rollback, review và quyết định phát hành | IMG-M2,M4 |

Có thể phát triển integration bằng fixture trong khi chờ dataset; fixture không chứng minh chất lượng nhận diện. Giữ read-only agent hoạt động khi tắt feature mới. Không tự commit/push/deploy hoặc gọi provider trả phí từ yêu cầu lập kế hoạch.

## 4. Thí nghiệm so sánh công bằng

“LLM thông thường” ở đây là **LLM đa phương thức nhận ảnh**, không phải LLM chỉ nhận văn bản. Chọn provider/model snapshot cụ thể tại IMG-02; không coi model hiện tại của agent có vision khi chưa kiểm tra.

| Nhánh | Đầu vào và xử lý | Điều cần trả lời |
|---|---|---|
| A — LLM-only | Ảnh + câu hỏi trung tính + danh sách 22 nhãn/UNKNOWN; không thấy output IMAGE-001 | Baseline nhận diện từ ảnh |
| B — IMAGE-001 | Cùng ảnh, preprocessing gốc, top3 từ EfficientNet; policy abstention chỉnh trên dev | Giá trị của classifier độc lập |
| C — Agent + IMAGE-001 | Cùng ảnh/câu hỏi/catalog và cùng LLM/prompt nền như A, thêm tool output B | Tác động khi áp dụng model trong agent |

A/C dùng cùng image bytes ở đầu vào, giới hạn ảnh/token và thiết lập model; B resize theo pipeline gốc là khác biệt kiến trúc cần ghi rõ. A cũng có quyền trả UNKNOWN/ASK; không ép A đoán khi C được từ chối. Prompt C chỉ thêm hướng dẫn dùng tool, không nhận ground truth. C phải khai báo có thực sự cho LLM nhìn ảnh hay chỉ đọc B; biến thể chỉ đọc B ghi nhánh `C-text`, không trộn vào C.

Tách phép đo model khỏi E2E: benchmark nhận diện gọi tool B trực tiếp theo policy cố định; benchmark agent dùng đường conversation thật, tính cả bỏ qua tool, không trả nhãn, lỗi upload/gateway. Không dùng lịch tập, tên file, EXIF mô tả hay lời học viên chứa đáp án để tăng điểm; ca có context hữu ích là thí nghiệm phụ riêng. Nếu bỏ thêm vision call ở C để tiết kiệm, báo riêng để tránh quy toàn bộ thay đổi cho classifier.

### Dataset và nhãn

- Đề xuất ban đầu: dev 10 ảnh/nhãn (220) + 60 ảnh unknown/khó xác định; holdout 20 ảnh/nhãn (440) + 100 ảnh unknown/khó xác định. Đây là mục tiêu thu thập, **hiện có 0 ảnh benchmark đã kiểm chứng**. Cỡ mẫu cuối và phân bố dựa trên pilot dev/độ rộng CI, chốt trước khi mở holdout.
- Dùng ảnh mới, có quyền xử lý; không tái dùng test nội bộ bundle làm holdout chính. Tách theo người, buổi quay và video nguồn; nhiều frame/biến đổi cùng ảnh thuộc một nhóm. Kiểm exact/perceptual duplicate và provenance với dữ liệu train nếu có manifest. Không có train manifest thì ghi contamination UNKNOWN; không tuyên bố test độc lập hoàn toàn.
- Bao phủ góc trước/nghiêng/bên, ánh sáng, che khuất, dụng cụ, background, chất lượng camera, bài dễ nhầm. Ghi các lát cắt; không dùng ảnh người nhiều lần như mẫu độc lập.
- Unknown gồm bài ngoài 22 nhãn, ảnh không tập, nhiều người/động tác không xác định. Tách `OUT_OF_CATALOG` khỏi `AMBIGUOUS/UNREADABLE`: ảnh không đủ bằng chứng không được ép nhãn.
- Hai người có hiểu biết bài tập gán nhãn độc lập, không thấy dự đoán; bất đồng được phân xử. Ghi nhãn, lý do, người review, source_group và label version. Nếu chỉ một người review thì đánh dấu provisional.
- Manifest riêng tư: `case_id, image_sha256, protected_uri, source_group, split, ground_truth, evaluability, slice_tags, consent_reference, label_version`. Không commit ảnh học viên, raw URI, danh tính hoặc signed URL vào report.
- Dev để chọn prompt, mapping, top1/margin và abstention threshold. Holdout niêm phong; không chỉnh model/prompt/threshold sau khi xem kết quả. Sau khi dùng holdout để sửa thì đó là dev cho phiên bản sau, phải có holdout mới. Không truy cập holdout cũ của AG-02.

### Chỉ số và cách tính

Đơn vị chính: một ảnh/case; mỗi case có prediction của cả A/B/C. Tập known đánh giá 22 nhãn, báo riêng unknown và ambiguous. Không gộp bộ benchmark cân bằng thành độ chính xác phản ánh traffic thực tế khi chưa biết phân bố traffic.

| Chỉ số | Định nghĩa / mẫu số |
|---|---|
| Primary: known top1 accuracy | Số case known có top1 đúng / toàn bộ case known đã ấn định; ASK/UNKNOWN, output lỗi, timeout tính không đúng |
| Macro F1 | Trung bình F1 trên đủ 22 lớp; abstain không xóa khỏi mẫu số, gây FN; lớp không có prediction F1=0 |
| Top3 hit rate | Known có nhãn đúng trong tối đa 3 ứng viên / toàn bộ known; nhãn trùng tính một, output thiếu/lỗi tính trượt |
| Per-class/slice | Precision, recall, F1, support và confusion matrix; ưu tiên cặp deadlift/RDL và bench variants |
| Unknown false acceptance | Unknown OUT_OF_CATALOG bị đưa ra nhãn known như kết luận / toàn bộ OUT_OF_CATALOG; lỗi vận hành báo riêng, không tính như từ chối thành công |
| Correct defer rate | Case ambiguous/unreadable được ASK/abstain có chủ đích / toàn bộ ambiguous/unreadable |
| Coverage / selective accuracy | Số case có kết luận known / tất cả case; trong số kết luận known, phần đúng theo ground truth. Báo kèm nhau; so tại coverage tương đương trên dev |
| Operational | Schema valid, timeout/error/cancel; p50/p95 latency inference và E2E riêng; RSS/CPU/GPU và cold/warm tách riêng |
| Cost | Tổng provider cost thực đo (mọi retry) / số case; local compute/GPU ghi riêng, không coi local miễn phí; UNKNOWN khi chưa có giá/usage |

Với cùng holdout known và accuracy dạng 0..1:

- Tăng điểm phần trăm của C so A: `100 × (Acc_C − Acc_A)`; tương tự B−A.
- Giảm lỗi tương đối: `100 × (Acc_C − Acc_A) / (1 − Acc_A)`; Acc_A=1 thì N/A. Không gọi đây là tăng accuracy tương đối.
- Ví dụ minh họa, **không phải kết quả**: A=80%, C=86% → +6 điểm phần trăm, giảm lỗi 30%.
- Báo paired counts: A sai/C đúng, A đúng/C sai, cả đúng, cả sai; tương tự B. Paired bootstrap 95% CI cho chênh lệch, resample theo source/person group khi có tương quan; seed, số lần lặp và group count phải ghi. Không dùng CI giả định mọi frame độc lập.
- Chọn C−A là so sánh primary trước test; B−A và per-slice là secondary/exploratory. Không chọn nhánh thắng sau test rồi coi là giả thuyết primary. Nếu CI bao gồm 0: chưa đủ bằng chứng cải thiện; CI hoàn toàn âm: bằng chứng giảm chất lượng.

Đề xuất tiêu chí chất lượng để review/chốt ở IMG-02: C−A ≥ +3 điểm phần trăm và cận dưới CI 95% >0; macro F1 không giảm; unknown false acceptance ≤5%. Đây là **ngưỡng đề xuất**, chưa phải yêu cầu đã được phê duyệt hoặc kết quả đo. Chốt thêm minimum precision/coverage, minimum per-class recall, latency p95, chi phí/case theo baseline dev; không để TBD khi chạy quyết định release. Nếu chỉ giảm chi phí/độ trễ thì báo lợi ích đó, không tuyên bố tăng độ chính xác.

### Tái lập và lưu evidence

Mỗi run lưu tại `reports/evaluation/exercise-image/<run-id>/` khi thực hiện (chưa tạo run giả):

- `run-manifest.json`: commit/dirty diff hash, UTC time, branch, bundle/model/labels/preprocess hashes, dependency lock, CPU/GPU, LLM snapshot, prompt hash, config/threshold, seed, dataset manifest hash và label version, arm, retry/deadline/concurrency, budget, người chạy/reviewer.
- `predictions.jsonl` riêng tư: run/case/arm/attempt, terminal status, final label hoặc ASK/UNKNOWN, top3, raw score type, latency, usage/cost, error; raw response giữ theo retention có kiểm soát. Output phải được validate/normalize bằng mapping đã freeze; label lạ là invalid, không sửa tay cho đúng.
- `summary.json`, `report.md`: denominator, exclusions trước run, missing cases, paired table, CI, per-class/confusion, slices, cost/latency, giới hạn. Output sai/lỗi không được âm thầm bỏ. Chạy lại lỗi theo retry policy đã freeze, giữ mọi attempt và tính tổng cost.
- Giữ test fixture miễn phí riêng với paid live eval; định danh provider/model/pricing snapshot khi chạy. Chưa gọi trả phí cho đến khi có ngân sách mới được cấp rõ ràng; không kế thừa số dư/eval cap từ workstream AG cũ.

## 5. Acceptance kỹ thuật bắt buộc

| Test ID | Kiểm chứng |
|---|---|
| IMG-T01 | Hash, label order, RGB/EXIF/pad/normalize đúng bundle; ảnh cố định có parity trong tolerance đã ghi |
| IMG-T02 | Load một lần/process; CPU smoke, batch/concurrency/memory; thiếu/hỏng model fail rõ, không download/train |
| IMG-T03 | Ảnh hỏng, MIME giả, pixel bomb, quá giới hạn, URL ngoài allowlist bị từ chối trước inference |
| IMG-T04 | Media người khác/cross-subject/cross-run, revoked/deleted/expired references và retry đều bị chặn |
| IMG-T05 | Output schema, score chưa hiệu chuẩn, UNKNOWN/ASK policy; nhãn chưa map catalog không thành ID giả |
| IMG-T06 | Tool allowlist, budget, timeout/cancel/idempotency và prompt injection trong ảnh/tool output; không ghi nghiệp vụ |
| IMG-T07 | Conversation history/readback đúng quyền, giữ model provenance; tắt flag không làm mất lịch sử |
| IMG-T08 | Mobile upload → agent → ứng viên/xác nhận; mất mạng/retry, switch account/logout; bằng chứng thiết bị thật |
| IMG-T09 | Benchmark ghép cặp A/B/C, metrics/exclusions/cost/CI tái lập; unknown/ambiguous tách riêng |
| IMG-T10 | Regression agent hiện tại, contract và Media; staging kill-switch/rollback; không bật proposal |

Map các IMG-T vào T01–T28 hiện có theo contract/quyền bị ảnh hưởng tại IMG-07; ID mới không thay thế kiểm thử nền. Chưa có test nào trong bảng được chạy cho tích hợp này.

## 6. Gate và quyết định

- G-IMG0: scope/actor, owner/reviewer, dataset, protocol/ngưỡng/ngân sách được ghi rõ.
- G-IMG1: runtime + preprocessing parity và IMG-T01..03 đạt.
- G-IMG2: dev + frozen holdout A/B/C đủ evidence; kết luận cải thiện/ngang bằng/giảm/chưa đủ bằng chứng.
- G-IMG3: IMG-T04..08 đạt, hợp đồng API và quyền được review.
- G-IMG4: IMG-T09..10 đạt, không blocker quyền/dữ liệu; quyết định rollout dựa trên quality/cost/latency thực đo.

Không đạt improvement gate: giữ feature off hoặc thử policy khác trên dev, không sửa số liệu/holdout để có kết quả đẹp. Phát hành thử nghiệm vì lý do khác cần ghi rõ giới hạn và quyết định riêng. Kiểm tra điều kiện sử dụng model/dataset trước triển khai: bundle khai báo `CC BY-NC-SA 4.0`, chưa xác minh phạm vi sử dụng/điều khoản nguồn trong phiên này.
