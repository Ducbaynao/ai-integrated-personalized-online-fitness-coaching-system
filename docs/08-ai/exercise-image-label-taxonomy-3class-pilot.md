# Taxonomy Pilot 3 Bài Nhận Diện Từ Ảnh (`IMAGE-001-3class-pilot-v1`)

- **Phiên bản:** `IMAGE-001-3class-pilot-v1` (`02/12/2026`, UTC+7)
- **Trạng thái:** **Tài liệu chuẩn hóa cho phạm vi pilot giai đoạn đầu (chỉ 3 bài); CHƯA có xác nhận độc lập của 2 chuyên gia thể hình (`PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` đối với các ranh giới chưa xác nhận) và CHƯA phải contract API đã triển khai.**
- **Tài liệu liên quan:** [Roadmap IMAGE-001](exercise-image-recognition-roadmap.md) · [Taxonomy 22 lớp v2 (DEFERRED mở rộng sau)](exercise-image-label-taxonomy-v2.md) · [Tracker tiến độ](../07-development/exercise-image-recognition-progress.md).

---

## 1. Phân biệt phạm vi sản phẩm pilot (`3` bài) vs `IMAGE-001` nội bộ (`22` nhãn)

1. **3 nhãn sản phẩm hỗ trợ trong giai đoạn đầu (`SUPPORTED`):** **`plank`**, **`push-up`**, **`squat`**.
2. **22 nhãn nội bộ của `IMAGE-001` (`best_model.pt`, SHA-256 `d03ac652...3507`):** giữ nguyên đóng băng kiến trúc EfficientNet-B0 22 lớp, preprocessing EXIF/RGB/pad-224/ImageNet và thứ tự `labels.json`; **không** train lại ở bước này.
3. **Quy tắc xử lý 19 nhãn nội bộ ngoài phạm vi của `IMAGE-001`:**
   - **Cấm** renormalize xác suất riêng trên 3 lớp `{plank, push-up, squat}` rồi ép chọn.
   - Ở lớp đánh giá/policy 3 bài: nếu `IMAGE-001` dự đoán `top1` là một trong 19 nhãn còn lại (ngoài `{plank, push-up, squat}`), ghi nhận đầy đủ cả nhãn gốc `raw_top1`/`raw_top3` và ánh xạ quyết định scope thành `OUT_OF_SCOPE` (không tự động ép sang 3 bài).
   - Khi ground truth của ảnh là `plank`, `push-up` hoặc `squat`, việc `IMAGE-001` dự đoán ra 19 nhãn ngoài phạm vi bị tính là **SAI / bỏ sót (`FN`)** — tuyệt đối **không** coi việc từ chối một ảnh `SUPPORTED` là đúng.

---

## 2. Định nghĩa 3 bài được hỗ trợ & quy tắc góc quay vs tư thế nghiêng người

| Nhãn (`SUPPORTED`) | Định nghĩa & biến thể được bao gồm | Loại trừ bắt buộc (`OUT_OF_SCOPE` hoặc bài khác) | Trạng thái xác nhận chuyên gia |
|---|---|---|---|
| **`plank`** | Cơ thể **nằm sấp (prone)**, vai/ngực/bụng/hông hướng xuống sàn, thân giữ tương đối thẳng trên **2 cẳng tay** (`forearm plank`) hoặc **2 bàn tay** (`static high plank` tĩnh rõ ràng). Cho phép biến thể thảm/phòng tập/ngoài trời hoặc kê gối nếu vẫn rõ thế prone giữ thân thẳng. | **`side plank`** (`OUT_OF_SCOPE`), **`push-up`** (khuỷu gập hoặc đang đẩy ngực rõ rệt), `cobra_pose`, `child_pose`, `superman`, `crunches`, `mountain climber`. | **Một phần xác nhận người dùng 70-pilot (`USER_CONFIRMED_BOUNDARY_ON_70_PILOT`)** phân biệt rõ prone `plank` vs `side_plank`/`yoga`; phần **`static high plank` vs đầu đẩy `push-up` & gối chạm sàn** **CHƯA 2 chuyên gia xác nhận**. |
| **`push-up`** | Cơ thể **nằm sấp (prone)** chống **2 bàn tay** trên sàn/bục, **khuỷu tay gập** hoặc thân đang ở **biên độ hạ/đẩy ngực** (bao gồm `standard push-up`, `incline/decline hands push-up`, `knee push-up` khi nhìn thấy rõ thân nghiêng và khuỷu gập/đẩy). | **`plank`** (`forearm plank` hoặc `static high plank` tĩnh), **`side plank`**, `tricep dips`, `bench press`, `cobra_pose`, `child_pose`, `superman`. | **Đề xuất pilot (`PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW`)**; mới xác nhận ở mức nhãn ảnh `Wave A` 1 người review (`push-up=16`), **chưa** chốt ranh giới `knee/wall push-up` và góc trên đỉnh `high plank` với 2 chuyên gia. |
| **`squat`** | Gập **đồng thời khớp hông và khớp gối trên hai chân cân bằng** đứng trên sàn; bao gồm **cả `bodyweight squat` (không tạ)**, **`goblet/dumbbell squat`**, **`barbell back/front squat`**, biến thể rộng/hẹp chân (`sumo/narrow squat`) khi hai bàn chân đều trụ sàn. | **`lunge` / `split squat`** (chân trước chân sau lệch trụ, `OUT_OF_SCOPE`), `leg press`, `wall sit` tựa lưng tường, `deadlift`, `romanian deadlift`, `standing` đứng thẳng chưa gập gối/hông. | **Một phần xác nhận người dùng (`USER_CONFIRMED_BOUNDARY_ON_70_PILOT`)** xác nhận `bodyweight squat` lẫn `weighted squat` đều thuộc `squat`; ngưỡng **độ sâu tối thiểu (`quarter squat` vs `standing`) & `wall sit`** **CHƯA 2 chuyên gia xác nhận**. |

### Quy tắc bắt buộc: Góc chụp ngang vs Tư thế nghiêng người (`Side Plank`)

- **Góc camera chụp ngang 45°–90° của tư thế `prone plank` / `push-up`:** khi mặt, ngực, bụng và hai mũi chân của người tập vẫn hướng **xuống sàn** (trục vai và trục hông nằm ngang úp sấp xuống mặt đất), dù góc máy ngang làm cẳng tay/vai xa bị thân trước che khuất một phần → đây **KHÔNG PHẢI** `side plank`. Nếu đủ thấy mặt trước thân úp sấp và khuỷu chống (hoặc gập đẩy), giữ đúng nhãn **`plank`** (hoặc **`push-up`**); chỉ chuyển **`ASK`** khi phần che khuất khiến không thể xác minh tư thế úp sấp hay không phân biệt được `static high plank` với `push-up`.
- **Tư thế nghiêng người (`OUT_OF_SCOPE:side_plank`):** toàn bộ thân và hông của người tập **xoay nghiêng ~90° sang một bên** (chỉ 1 bên hông/mép ngoài đùi hướng xuống sàn), trọng lượng cơ thể chỉ tì trên **1 cẳng tay hoặc 1 bàn tay** ở bên dưới, tay còn lại chống hông, đặt dọc thân hoặc giơ lên cao. Bất kể chụp từ phía trước hay bên hông, đây **bắt buộc** là **`OUT_OF_SCOPE:side_plank`**, tuyệt đối **không** gộp vào `plank`.

---

## 3. Ba trạng thái quyết định (`Vocabulary Thiết Kế`) & Đối chiếu Contract Hiện Hành

### A. Ba trạng thái quyết định trong thiết kế & đánh giá pilot

| Trạng thái (`Vocabulary Thiết Kế`) | Điều kiện áp dụng | Hành vi mong muốn ở benchmark & agent |
|---|---|---|
| **`SUPPORTED`** (`plank`, `push-up`, `squat`) | Ảnh nhìn đủ rõ người tập chính và bằng chứng hình ảnh khớp định nghĩa của **đúng 1** trong 3 bài (`plank`, `push-up`, `squat`). | Trả tên bài tập ứng viên trong 3 bài; **không** tự ghi workout log hoặc tạo `exerciseId` giả. |
| **`OUT_OF_SCOPE`** (`OUT_OF_SCOPE:<tên_bài_hoặc_nhóm>`) | Ảnh nhìn đủ rõ động tác/cảnh vật nhưng **không** thuộc 3 bài được hỗ trợ (ví dụ: `side_plank`, `lunge`, `jumping_jacks`, `crunches`, `standing`, `superman`, yoga, các bài tạ/máy thuộc 19 lớp còn lại của `IMAGE-001`, hoặc ảnh không phải tập luyện). | Từ chối xác định trong danh mục 3 bài (nêu rõ bài nằm ngoài phạm vi 3 bài hỗ trợ của pilot); **không** ép gán `plank`/`push-up`/`squat`. |
| **`ASK`** (`AMBIGUOUS:<lý_do>` hoặc `UNREADABLE:<lý_do>`) | Ảnh không đủ bằng chứng đáng tin cậy để khẳng định (`motion_blur_low_light`, `heavy_occlusion`, `high_plank_vs_pushup_unclear`, `extreme_crop`, `multi_person_conflicting`, `collage_multi_frame`). | Yêu cầu người dùng chụp/gửi lại ảnh rõ góc nhìn hơn (`CLARIFICATION_REQUIRED`); **không** đoán bừa và **không** quy là `OUT_OF_SCOPE` nếu có khả năng là bài tập trong phạm vi. |

> **Tách riêng lỗi vận hành (`OPERATIONAL_ERROR`):** `TIMEOUT`, `PROVIDER_ERROR`, `QUEUE_FULL`, `INVALID_IMAGE`, `INVALID_OUTPUT`, `CANCELLED` là trạng thái sự cố/hủy vận hành — **tuyệt đối không** tính là `OUT_OF_SCOPE` hay từ chối `ASK` thành công trong đánh giá.

### B. Đối chiếu với Contract & Runtime Hiện Hành (**Chưa sửa API ở bước này**)

Kiểm tra trực tiếp [agent-turn-response.schema.json](../../contracts/ai-schemas/agent-turn-response.schema.json), [openapi.yaml](../../contracts/openapi/openapi.yaml), [schemas.py](../../services/ai-service/app/agent/schemas.py), [loop.py](../../services/ai-service/app/agent/loop.py) và [model_adapter.py](../../services/ai-service/app/agent/model_adapter.py): **`SUPPORTED`**, **`OUT_OF_SCOPE`**, **`ASK`** **KHÔNG phải enum hiện có trong API**. Nếu giữ nguyên hành vi sản phẩm hiện tại, cần đối chiếu như sau:

| Vocabulary thiết kế (`Pilot 3-class`) | Contract hiện hành đã triển khai | Gap / Mã API đề xuất (chỉ khi chốt tích hợp sau này) |
|---|---|---|
| **`SUPPORTED`** (`plank` / `push-up` / `squat`) | `runStatus="SUCCEEDED"`, `resultType="INFORMATION"`, `answerBasis="EXERCISE_IMAGE_OBSERVED"`, `reasonCode="NONE"` | Cần bản ghi `exercise` thật trong catalog (hiện **0/22 nhãn** có bản ghi thật ngoài fixture `SYNTH_*`); hiện giữ ứng viên văn bản (`INFORMATION`), không tạo `exerciseId` giả và không ghi `ActualWorkout`. |
| **`OUT_OF_SCOPE`** | **Chưa có `reasonCode` hoặc `resultType` riêng** cho ngoài phạm vi 3 bài; `openapi.yaml` (d.7270–7271) & `AgentTurnResponse` (`schemas.py:93–95`) hiện cho `resultType: INFORMATION \| CLARIFICATION_REQUIRED \| PROPOSAL_DRAFT \| INSUFFICIENT_DATA \| BLOCKED` và `reasonCode: string`. | **`PROPOSED_CONTRACT_NOT_IMPLEMENTED`:** đề xuất dùng `runStatus="SUCCEEDED"` + `resultType="INFORMATION"` (hoặc `"INSUFFICIENT_DATA"` nếu chốt UI dạng từ chối có giải thích) kèm **`reasonCode="OUT_OF_SUPPORTED_SCOPE"`** (tách riêng `NO_RELEVANT_EVIDENCE` và lỗi hệ thống `PROVIDER_ERROR`/`TIMEOUT`) + `answerBasis="NONE"` (hoặc `"EXERCISE_IMAGE_OBSERVED"` khi giữ traceability không khẳng định nhãn), cập nhật đồng bộ `openapi.yaml` & `agent-turn-response.schema.json` trước khi code. |
| **`ASK`** (`AMBIGUOUS` / `UNREADABLE`) | **`runStatus="SUCCEEDED"`**, **`resultType="CLARIFICATION_REQUIRED"`**, **`reasonCode="CLARIFICATION_REQUIRED"`**, **`answerBasis="NONE"`**, kèm `clarificationQuestion != null` (`loop.py:115–118`). | Đã khớp khung contract hiện hành cho luồng hỏi lại người dùng; chỉ cần chuẩn hóa nội dung `clarificationQuestion` theo từng nguyên nhân (`high_plank_vs_pushup_unclear`, mờ/che khuất/nhiều người). |
| Lỗi hệ thống / quá tải / timeout | **`runStatus="FAILED"`**, **`resultType="INSUFFICIENT_DATA"`**, **`reasonCode="PROVIDER_ERROR" \| "TIMEOUT"`**, `stopReason="PROVIDER_ERROR" \| "TIMEOUT"` (`loop.py:59, 731, 767`). | Đã triển khai và kiểm chứng; giữ tách biệt hoàn toàn khỏi `OUT_OF_SCOPE` và `ASK`. |

---

## 4. Danh mục ranh giới chưa được chuyên gia xác nhận

1. **`static high plank` vs `top/mid push-up`** (khi nào một ảnh tĩnh tay duỗi thẳng được coi là `plank`, `push-up`, hay bắt buộc `ASK`).
2. **`push-up` biến thể** (`knee push-up`, `wall push-up`, `incline hands push-up`) có thuộc `push-up` trong sản phẩm hay không.
3. **`plank` góc ngang 90° che khuất tay xa hoặc mặc đồ tối/thiếu sáng** mức độ che bao nhiêu phần khớp vai/khuỷu thì phải chuyển sang `ASK`.
4. **`squat` độ sâu tối thiểu** (`quarter squat` / đầu động tác so với `OUT_OF_SCOPE:standing`) và `sumo squat`.
5. **Quy ước chọn người tập chính trong ảnh nhiều người** (`MULTI_BBOX_IDENTIFY_PRIMARY_SUBJECT` khi nhiều người tập cùng bài vs chuyển `ASK` khi khác bài hoặc chen khuất).
6. **Xác nhận nhãn Wave A (`67` ảnh):** mới ở mức **`USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER`** (1 người review), **chưa** có 2 chuyên gia độc lập + trọng tài (`independentDualSpecialistReviewCompleted=false`) và **`trainProvenanceStatus = UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`**.
