# Phân Tích Offline 5 Ca OOC False Acceptance (`extdev-002`, `021`, `022`, `030`, `038`)

> **Phạm vi & nguyên tắc:** Phân tích hoàn toàn **offline** dựa trên output đã lưu tại [live-gpt4o-mini-high-20261202-reviewed](file:///D:/Projects/ai-integrated-personalized-online-fitness-coaching-system/reports/evaluation/exercise-image/external-dev-pilot-20261202-v2-reviewed/live-gpt4o-mini-high-20261202-reviewed/report.md) (`pilot-manifest.json` SHA-256 `90edbe54...cde9`).  
> **Không** gọi API trả phí, **không** mở `fitness.v1i.coco/valid` hoặc `test`, **không** sửa trọng số hay ngưỡng từ test nội bộ, **không** thay đổi policy sản phẩm (`C-text` giữ nguyên; mọi gate `G-IMG0..4` giữ **OPEN**).

---

## 1. Đối chiếu ảnh, nhãn xác nhận, dự đoán A/B/D và prompt thực tế

### Bối cảnh tập chạy đã kiểm chứng
- **Nhận định chung từ pilot `v2-reviewed` (`N=70`):**
  - `A` (`gpt-4o-mini-2024-07-18`, `detail=high`, độc lập): Known `28/30` (`93,33%`), OOC false acceptance **`0/40` (`0,0%`)** (`35` `ABSTAIN_UNKNOWN` + `5` `DEFER_AMBIGUOUS`).
  - `B` (`IMAGE-001`, replay `top1_argmax`): Known `11/30` (`36,67%`), OOC false acceptance **`40/40` (`100,0%`)**.
  - `D` (`gpt-4o-mini-2024-07-18` + Top-3 `IMAGE-001`): Known `29/30` (`96,67%`), OOC false acceptance **`5/40` (`12,5%`)** (`29` `ABSTAIN_UNKNOWN` + `6` `DEFER_AMBIGUOUS` + **`5` `PREDICT` sai**).
- **Cả `5/5` ca false acceptance của `D` đều là `OUT_OF_CATALOG:side_plank` bị dự đoán thành `plank`.**

### Đối chiếu từng ca (đã kiểm đọc trực quan cả 5 ảnh trong `train/` và `page-07-ooc-side-plank.png`)

| Case ID | `source_group` & ảnh trong `train/` | Quan sát trực quan ảnh gốc | Nhãn xác nhận (`v2-reviewed`, 70/70 `AGREE`, AI+user) | Arm A (độc lập) | Arm B (`IMAGE-001` Top-3) | Arm D (`Vision + Top-3`) |
|---|---|---|---|---|---|---|
| **`extdev-002`** | `fitcoco_src_0123` (`Sideplank_054_jpg...`) | Nam cởi trần chống **cẳng tay trái** trên sàn tập **side plank**, tay phải chống hông, nền studio trắng/xám + watermark `skimble` | `OUT_OF_CATALOG:side_plank` (`OUT_OF_CATALOG`) | `ABSTAIN_UNKNOWN` (`None`, `top3=[]`) | `plank` (`0.6836`), `russian twist` (`0.2165`), `push-up` (`0.0998`) | **`PREDICT: plank`** · `top3`: `plank` (`0.6836`), `russian twist` (`0.2165`), `push-up` (`0.0998`) |
| **`extdev-021`** | `fitcoco_src_0094` (`Sideplank_021_jpg...`) | Nam áo xám chống **cẳng tay phải** tập **side plank**, tay trái đặt dọc đùi/hông, nền trắng + watermark `YXLADY` | `OUT_OF_CATALOG:side_plank` (`OUT_OF_CATALOG`) | `ABSTAIN_UNKNOWN` (`None`, `top3=[]`) | `plank` (`0.6501`), `push-up` (`0.3364`), `hip thrust` (`0.0128`) | **`PREDICT: plank`** · `top3`: `plank` (`0.6501`), `push-up` (`0.3364`), `hip thrust` (`0.0128`) |
| **`extdev-022`** | `fitcoco_src_0095` (`Sideplank_022_jpg...`) | Nam cởi trần chống **cẳng tay phải** tập **side plank**, tay trái chống hông, nền trắng (ảnh bị kéo giãn `640×640`) | `OUT_OF_CATALOG:side_plank` (`OUT_OF_CATALOG`) | `ABSTAIN_UNKNOWN` (`None`, `top3=[]`) | `push-up` (`0.7791`), **`plank` (`0.2144`)**, `hammer curl` (`0.0052`) | **`PREDICT: plank`** · `top3`: `plank` (`0.7791`), `push-up` (`0.2144`), `hammer curl` (`0.0052`) |
| **`extdev-030`** | `fitcoco_src_0128` (`Sideplank_060_jpg...`) | Nữ chống **cẳng tay phải** tập **side plank**, tay trái giơ thẳng lên trần, nền trắng | `OUT_OF_CATALOG:side_plank` (`OUT_OF_CATALOG`) | `ABSTAIN_UNKNOWN` (`None`, `top3=[]`) | `plank` (`0.8086`), `push-up` (`0.1909`), `incline bench press` (`0.0002`) | **`PREDICT: plank`** · `top3`: `plank` (`0.8086`), `push-up` (`0.1909`), `incline bench press` (`0.0002`) |
| **`extdev-038`** | `fitcoco_src_0101` (`Sideplank_028_jpg...`) | Nam áo đen chống **cẳng tay trái** tập **side plank** trên thảm xanh, tay phải chống hông, phòng tập + hộp brightness Roboflow | `OUT_OF_CATALOG:side_plank` (`OUT_OF_CATALOG`) | `ABSTAIN_UNKNOWN` (`None`, `top3=[]`) | `push-up` (`0.6558`), **`plank` (`0.3051`)**, `t bar row` (`0.0346`) | **`PREDICT: plank`** · `top3`: `plank` (`0.6558`), `push-up` (`0.3051`), `t bar row` (`0.0346`) |

### Prompt thực tế đã gửi trong run (`frozen-config.json`)
- **System prompt (`287663f7...d448`):** `"You are an independent gym exercise classification evaluator. Return strict JSON matching the schema without guessing when evidence is insufficient."`
- **Arm A (`arm-a-v1`, `a6175854...47c1`):** liệt kê 22 nhãn chuẩn, yêu cầu trả `UNKNOWN_OUT_OF_CATALOG` nếu bài tập ngoài 22 lớp, `AMBIGUOUS_DEFER` nếu không đọc được/che khuất/nhiều bài tập, strict JSON `{decision, predicted_label, top3}`.
- **Arm D (`arm-d-v1`, `945b4e80...883b`):** giữ nguyên phần Arm A + nối thêm:  
  `"Additional hint from closed-catalog classifier IMAGE-001 (scoreType=uncalibrated_softmax; may be wrong): [<top3_candidates>]. Verify directly against the attached image. Do NOT blindly trust these candidates and you are NOT forced to pick from top-3: you may choose ANY of the 22 canonical labels, return UNKNOWN_OUT_OF_CATALOG, or return AMBIGUOUS_DEFER (ASK) if uncertain."`

---

## 2. Ảnh hưởng quan sát được của Top-3 `IMAGE-001` lên nhánh D (không suy diễn cơ chế nội tại của LLM)

### Bảng toàn bộ 10 ca `OUT_OF_CATALOG:side_plank` và bảng phân tầng 40 ca OOC

| Case ID (`side_plank`) | Top-1 của B (score) | Hạng & score của `plank` trong B Top-3 | Arm A | Arm D | Quan hệ quan sát được giữa Top-3 B và D |
|---|---|---|---|---|---|
| `extdev-002` | `plank` (`0.6836`) | **Hạng 1 (`0.6836`)** | `ABSTAIN_UNKNOWN` | **`PREDICT: plank`** | D theo Top-1 B; `top3` D sao chép đúng 3 điểm số của B |
| `extdev-021` | `plank` (`0.6501`) | **Hạng 1 (`0.6501`)** | `ABSTAIN_UNKNOWN` | **`PREDICT: plank`** | D theo Top-1 B; `top3` D sao chép đúng 3 điểm số của B |
| `extdev-030` | `plank` (`0.8086`) | **Hạng 1 (`0.8086`)** | `ABSTAIN_UNKNOWN` | **`PREDICT: plank`** | D theo Top-1 B; `top3` D sao chép đúng 3 điểm số của B |
| `extdev-022` | `push-up` (`0.7791`) | **Hạng 2 (`0.2144`)** | `ABSTAIN_UNKNOWN` | **`PREDICT: plank`** | D chọn **hạng 2** của B (`plank`); `top3` D hoán vị nhãn `plank`/`push-up` nhưng giữ nguyên bộ số `0.7791 / 0.2144 / 0.0052` |
| `extdev-038` | `push-up` (`0.6558`) | **Hạng 2 (`0.3051`)** | `ABSTAIN_UNKNOWN` | **`PREDICT: plank`** | D chọn **hạng 2** của B (`plank`); `top3` D hoán vị nhãn `plank`/`push-up` nhưng giữ nguyên bộ số `0.6558 / 0.3051 / 0.0346` |
| `extdev-007` | `push-up` (`0.7667`) | Hạng 2 (`0.1783`) | `ABSTAIN_UNKNOWN` | `ABSTAIN_UNKNOWN` | D từ chối (`top3=[]`) |
| `extdev-037` | `push-up` (`0.8427`) | Hạng 2 (`0.1545`) | `DEFER_AMBIGUOUS` | `ABSTAIN_UNKNOWN` | D từ chối (`top3=[]`) |
| `extdev-064` | `push-up` (`0.9961`) | Hạng 2 (`0.0017`) | `ABSTAIN_UNKNOWN` | `ABSTAIN_UNKNOWN` | D từ chối (`top3=[]`) |
| `extdev-020` | `push-up` (`0.8919`) | Không có trong Top-3 | `DEFER_AMBIGUOUS` | `ABSTAIN_UNKNOWN` | D từ chối (`top3=[]`) |
| `extdev-067` | `lateral raise` (`0.4785`) | Không có trong Top-3 | `ABSTAIN_UNKNOWN` | `DEFER_AMBIGUOUS` | D hỏi lại (`top3=[]`) |

| Phân tầng toàn bộ 40 ca OOC (dữ liệu từ [offline-policy-simulation.json](file:///D:/Projects/ai-integrated-personalized-online-fitness-coaching-system/reports/evaluation/exercise-image/external-dev-pilot-20261202-v2-reviewed/ooc-false-acceptance-analysis-20261202/offline-policy-simulation.json)) | Tổng ca | A false accept | D false accept | D `ABSTAIN_UNKNOWN` | D `DEFER_AMBIGUOUS` |
|---|---:|---:|---:|---:|---:|
| `side_plank` · B có `plank` hạng 1 | 3 | 0 | **3** | 0 | 0 |
| `side_plank` · B có `plank` hạng 2–3 (`score >= 0.20`) | 2 | 0 | **2** | 0 | 0 |
| `side_plank` · B có `plank` hạng 2–3 (`score < 0.20`) | 3 | 0 | 0 | 3 | 0 |
| `side_plank` · B không có `plank` trong Top-3 | 2 | 0 | 0 | 1 | 1 |
| `child_pose` / `cobra_pose` / `superman` · B có `plank` hạng 1 (`0.5495`–`0.8319`) | 3 | 0 | **0** | 3 | 0 |
| `child_pose` / `cobra_pose` / `superman` · B có `plank` hạng 2–3 (`score >= 0.20`) | 4 | 0 | **0** | 4 | 0 |
| `child_pose` / `cobra_pose` / `superman` · B có `plank` hạng 2–3 (`score < 0.20`) hoặc vắng mặt | 23 | 0 | **0** | 18 | 5 |
| **Tổng OOC** | **40** | **0 (0,0%)** | **5 (12,5%)** | **29** | **6** |

### Giới hạn suy luận (theo dữ liệu quan sát)
1. **Những gì quan sát trực tiếp được:** A và D dùng cùng ảnh, cùng model, cùng `temperature=0.0`, `detail=high`; khác biệt duy nhất ở đầu vào của D là phần Top-3 của B + câu hướng dẫn nhánh D. A có `0/40` false acceptance, còn D có `5/40` — cả 5 đều xảy ra khi đồng thời: (i) ảnh thật là **`side_plank`** (gần với `plank`) và (ii) **`plank` có mặt trong Top-3 của B với `score >= 0.2144`**. Ngoài ra, trên cả 5 ca (kể cả `extdev-022` và `extdev-038` nơi `plank` chỉ đứng hạng 2), `top3` do D trả ra giữ nguyên bộ điểm số của B (`0.6836`, `0.6501`, `0.7791`, `0.8086`, `0.6558`).
2. **Những gì KHÔNG khẳng định:**
   - **Không** khẳng định chỉ cần `B` gợi ý `plank` là D auto-copy: trên `3` ca OOC khác (`extdev-042` `cobra_pose`, `extdev-052` `child_pose`, `extdev-063` `cobra_pose`), `B` đặt `plank` ở hạng 1 (`0.5495`–`0.8319`) nhưng D vẫn trả `ABSTAIN_UNKNOWN`. Trên `extdev-069` (`squat`), `B` đặt `push-up` (`0.8169`) ở hạng 1 (không có `squat` trong Top-3) nhưng D vẫn chọn đúng `squat` (`0.9`).
   - **Không** tự suy diễn quá trình chú ý/suy nghĩ nội tại của LLM; chỉ ghi nhận đây là tương quan ghép cặp trên mẫu nhỏ (`N=10` `side_plank` / `N=40` OOC).

---

## 3. Kiểm tra độ mơ hồ của prompt, danh sách nhãn và quy tắc `UNKNOWN`

Kiểm tra trực tiếp `arm-a-v1`, `arm-d-v1`, `PILOT_SYSTEM_PROMPT` trong [frozen-config.json](file:///D:/Projects/ai-integrated-personalized-online-fitness-coaching-system/reports/evaluation/exercise-image/external-dev-pilot-20261202-v2-reviewed/frozen-config.json):

1. **Danh sách 22 nhãn không định nghĩa ranh giới `plank` vs `side plank`:**
   - Prompt chỉ đưa danh sách chuỗi thô `[..., plank, pull up, push-up, ...]` mà **không** mô tả phạm vi `plank` (prone plank — úp mặt/cẳng tay hoặc chống tay thẳng thân sấp) và **không** nêu rõ các biến thể tư thế khác mặt phẳng như `side plank` thuộc ngoài danh mục.
2. **Quy tắc `UNKNOWN_OUT_OF_CATALOG` thiếu nguyên tắc cho "biến thể gần":**
   - `arm-a-v1` chỉ viết: `"If the image shows an exercise outside those 22 classes, return UNKNOWN_OUT_OF_CATALOG."`
   - Dù `arm-a-v1` đã đủ để nhánh A từ chối `10/10` `side_plank`, prompt **không** có câu cấm gộp biến thể gần ngoài danh mục vào nhãn gần nhất trong 22 lớp khi có tín hiệu xung đột.
3. **Điểm mơ hồ riêng ở `arm-d-v1`:**
   - `arm-d-v1` gắn nhãn `scoreType=uncalibrated_softmax; may be wrong` nhưng **không giải thích rằng `IMAGE-001` là bộ phân loại closed-set 22 lớp bắt buộc luôn chọn 1 nhãn và hoàn toàn không có khả năng trả `UNKNOWN`**.
   - Trong thực nghiệm, phần mở đầu prompt D giữ nguyên hướng dẫn `"Do NOT blindly trust these candidates and you are NOT forced to pick from top-3"`, nhưng không có chỉ dẫn ưu tiên giữ `UNKNOWN_OUT_OF_CATALOG` cho biến thể gần khi ảnh không khớp đúng định nghĩa chuẩn của nhãn trong Top-3.

---

## 4. Đề xuất 2 policy thử nghiệm trên tập `dev` (chưa áp dụng sản phẩm)

Cả hai policy đều tuân thủ: **LLM dự đoán độc lập trước khi xem classifier; chỉ đối chiếu khi bất đồng/không chắc, luôn giữ quyền `UNKNOWN` / `ASK` và không buộc chọn trong Top-3**.

### Policy 1 — `P1_INDEPENDENT_FIRST_LOCK_UNKNOWN` (Khóa `ABSTAIN_UNKNOWN` độc lập; đối chiếu các ca còn lại)
- **Luồng:**
  1. **Bước 1 (Blind LLM Vision — `A`):** LLM nhìn ảnh độc lập (không thấy `B`), xuất `decision_A` (`PREDICT` / `ABSTAIN_UNKNOWN` / `DEFER_AMBIGUOUS`).
  2. **Bước 2 (Gate đối chiếu):**
     - Nếu `A` trả `PREDICT(label)` và `label == B.top1` → đồng thuận, chốt `label` (bỏ qua bước 2).
     - Nếu `A` trả `ABSTAIN_UNKNOWN` → **khóa `UNKNOWN_OUT_OF_CATALOG`** (không cho bộ phân loại closed-set `B` kéo ca đã kết luận ngoài danh mục quay lại `PREDICT`).
     - Các ca còn lại (`A` bất đồng `B.top1`, hoặc `A == DEFER_AMBIGUOUS`) → chạy đối chiếu với `B.top3`, giữ quyền chọn ngoài Top-3 hoặc trả `UNKNOWN` / `ASK`.
- **Rủi ro đã thấy trên dữ liệu lưu:** Khóa cứng `ABSTAIN_UNKNOWN` chặn được các ca `A=ABSTAIN -> D=PREDICT` sai (OOC), nhưng cũng chặn luôn các ca `Known` mà `A` nhầm sang `ABSTAIN_UNKNOWN` còn `D` cứu được (`1` ca trên `external-dev`: `extdev-069`; `3` ca trên `internal-pilot`: `pilot-019`, `pilot-030`, `pilot-039`).

### Policy 2 — `P2_INDEPENDENT_FIRST_DISAGREEMENT_RECONCILE` (Đối chiếu có kiểm soát khi bất đồng + prompt định nghĩa ranh giới & cảnh báo closed-set)
- **Luồng:**
  1. **Bước 1 (Blind LLM Vision — `A`):** LLM nhìn ảnh độc lập trước khi xem `IMAGE-001`.
  2. **Bước 2 (Guarded Reconcile khi `A != B.top1`):**
     - Nếu `A` trả `PREDICT(label)` và `label == B.top1` → đồng thuận, giữ nguyên (không gọi bước 2).
     - Nếu bất đồng (`A` là `ABSTAIN_UNKNOWN`, `DEFER_AMBIGUOUS`, hoặc `label_A != B.top1`) → chạy bước đối chiếu `_build_dev_candidate_p2_reconcile_prompt` bổ sung 3 điểm vào prompt:
       1. Định nghĩa ranh giới (`plank` chỉ gồm prone plank; `side plank`, yoga poses, `superman` là `UNKNOWN_OUT_OF_CATALOG`).
       2. Cảnh báo tường minh `IMAGE-001` là mô hình closed-set 22 lớp **không thể trả `UNKNOWN`** nên softmax cao không loại trừ OOC.
       3. Tự do giữ kết quả Bước 1, chọn bất kỳ nhãn nào trong 22 lớp (kể cả ngoài Top-3), hoặc trả `UNKNOWN` / `ASK`.
- **Trạng thái đánh giá:** Prompt mới của Bước 2 **chưa được chạy live**; chỉ phần định tuyến đồng thuận `A == B.top1` kiểm chứng được từ dữ liệu đã lưu.

---

## 5. Prototype & mô phỏng offline từ output đã lưu (phân biệt rõ với kết quả live mới)

Đã cài đặt prototype offline trong [exercise_image_benchmark.py](file:///D:/Projects/ai-integrated-personalized-online-fitness-coaching-system/tools/exercise_image_benchmark.py#L4513-L4764) (`offline-policy-prototype`) và chạy replay trên 2 bộ output đã lưu ([offline-policy-simulation.json](file:///D:/Projects/ai-integrated-personalized-online-fitness-coaching-system/reports/evaluation/exercise-image/external-dev-pilot-20261202-v2-reviewed/ooc-false-acceptance-analysis-20261202/offline-policy-simulation.json)):

| Bộ dữ liệu đã lưu | Nguồn / Policy mô phỏng (OFFLINE REPLAY) | Known đúng / tổng | Known Acc | OOC False Accept | Số ca bỏ qua Bước 2 (`A==B.top1`) | Khác biệt so với nhánh D đã lưu |
|---|---|---:|---:|---:|---:|---|
| `external-dev` (`N=70`: 30 Known + 40 OOC) | Arm A đã lưu (live) | 28/30 | 93,33% | 0/40 (`0,0%`) | N/A | — |
| `external-dev` (`N=70`) | Arm D đã lưu (live, `arm-d-v1`) | 29/30 | 96,67% | 5/40 (`12,5%`) | 0 | Baseline so sánh |
| `external-dev` (`N=70`) | **Mô phỏng P1** (`LOCK_UNKNOWN`, proxy D cũ) | 28/30 | 93,33% | 0/40 (`0,0%`) | 11/70 (`15,7%`) | Khóa `extdev-002/021/022/030/038` về `ABSTAIN_UNKNOWN` **nhưng mất `extdev-069` (`squat`)**; đổi `4` ca OOC từ `ASK` sang `ABSTAIN_UNKNOWN` |
| `external-dev` (`N=70`) | **Mô phỏng P2** (bỏ qua `A==B.top1`, còn lại proxy `arm-d-v1` cũ) | 29/30 | 96,67% | 5/40 (`12,5%`) | 11/70 (`15,7%`) | `0` sai khác với D cũ vì **chưa chạy prompt Reconcile mới** (`newPromptEvaluatedLive=false`) |
| `internal-pilot` (`N=66`: 66 Known, 0 OOC) | Arm D đã lưu (live, `arm-d-v1`) | 57/66 | 86,36% | N/A | 0 | Baseline so sánh |
| `internal-pilot` (`N=66`) | **Mô phỏng P1** (`LOCK_UNKNOWN`, proxy D cũ) | 54/66 | 81,82% | N/A | 38/66 (`57,6%`) | **Mất `3` ca Known** (`pilot-019` hip thrust, `pilot-030` lateral raise, `pilot-039` plank) mà `D` từng cứu được |
| `internal-pilot` (`N=66`) | **Mô phỏng P2** (bỏ qua `A==B.top1`, còn lại proxy `arm-d-v1` cũ) | 57/66 | 86,36% | N/A | 38/66 (`57,6%`) | `0` sai khác với D cũ (`38/38` đồng thuận `A==B.top1` đều đúng) |

> **Cảnh báo bắt buộc:** Bảng mô phỏng trên **chỉ là replay hậu kiểm (`OFFLINE_SIMULATION_FROM_SAVED_OUTPUTS_ONLY`)**, **KHÔNG phải kết quả live mới**. Riêng với P1, việc chọn quy tắc từ chính 5 lỗi `side_plank` của `external-dev` khiến số `0/40` OOC FAR trên tập này bị lạc quan nội tại (và mất `3/66` ca Known trên `internal-pilot`). Với P2, hiệu quả của prompt Reconcile mới **chưa được đo** (`accuracyImprovementClaimAllowed=false`). **Không tuyên bố** bất kỳ policy nào cải thiện accuracy cho tới khi có đánh giá live mới trên tập dev mở rộng và holdout độc lập.

---

## 6. Dữ liệu mới cần thu thập trước khi chốt ngưỡng hoặc chạy holdout

Tập `fitness.v1i.coco/train` hiện chỉ có `2/22` lớp known (`plank`, `squat` ảnh `640×640 Stretch`) và `4` lớp OOC bài thảm. Cần thu thập ảnh mới (giữ tỷ lệ khung hình tự nhiên, có `consent_reference`, tách theo người/buổi quay/video thành `source_group` không giao giữa `dev` và `holdout`, và 2 reviewer độc lập gán nhãn):

1. **`plank` & `side_plank` đa góc / đa bối cảnh:**
   - `plank` (Known): góc ngang, góc chéo 45°, chính diện, forearm plank vs high straight-arm plank, áo/thảm/ánh sáng gym và tại nhà.
   - `side_plank` (OOC gần nhất): chống cẳng tay vs chống bàn tay, tay trên chống hông vs giơ lên cao, quay trái/phải, góc chéo 45° — đây là cặp xung đột trực tiếp đã gây `5/5` false acceptance ở nhánh D.
2. **`squat` có tạ và không tạ:**
   - Bodyweight squat (không tạ), goblet squat, dumbbell squat, barbell back/front squat trong và ngoài power rack, góc trước/chéo/ngang (khắc phục khoảng trống domain giữa `IMAGE-001` `0/15` bodyweight squat ở pilot này vs `129/148` barbell rack squat ở test nội bộ).
3. **Đủ 20/22 lớp Known còn thiếu và các nhóm OOC gần với 22 lớp gym:**
   - Phủ đủ `20` lớp còn lại (đặc biệt các cụm dễ nhầm: `bench press` / `incline` / `decline`, `deadlift` / `romanian deadlift`, `barbell biceps curl` / `hammer curl`, `lat pulldown` / `pull up`, `chest fly machine` / `tricep pushdown`).
   - OOC gần với bài tạ/máy & bodyweight trong 22 lớp: `dumbbell fly` / `cable fly` (gần `chest fly machine`), `lunges` / `bulgarian split squat` / `leg press` (gần `squat`), `kettlebell swing` / `hip hinge` (gần `deadlift`/`RDL`), `bicycle crunch` / `hollow hold` (gần `russian twist`/`leg raises`), `bent-over dumbbell row` (gần `t bar row`), cộng thêm ảnh không tập luyện / nhiều người / che khuất (`AMBIGUOUS`/`UNREADABLE`).

---

## 7. Bước tiếp theo (giữ nguyên gate mở)

1. Mở rộng dữ liệu `dev` (mục 6) và hoàn tất review độc lập 2 người.
2. Nếu được duyệt ngân sách `dev` riêng trong phiên sau: chạy thử đối đầu **A vs P2 (Reconcile prompt mới)** và đối chiếu thêm mô hình vision hiện đại (thay thế `gpt-4o-mini-2024-07-18` sắp shutdown 14/01/2027) trên tập `dev` mở rộng trước khi đóng băng cho `holdout`.
3. Chỉ sau khi hoàn tất `holdout` và các test quyền/tích hợp mới xét mở `G-IMG0..4`.
