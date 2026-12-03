# Phân Tích Offline 15 Ảnh `plank` Bị Từ Chối Trong P2 Cohort 1 (`live-shared-stage1-high-20261202`)

> **Trạng thái:** Phân tích offline 100% từ artifact đã lưu và ảnh `fitness.v1i.coco/train/`. **Chưa** gọi API trả phí, **chưa** sửa policy sản phẩm (`C-text`), **chưa** đổi ground truth/ngưỡng, **chưa** mở `valid/` hoặc `test/`.  
> **Contact sheet mù (ẩn dự đoán/điểm số, ngoài repo & `~/.gemini`):**  
> - Trang 1 (`8` ảnh): `D:\Projects\external-dev-label-review-20261202\p2-cohort1-plank-15-review\plank-page-01-blind.png`  
> - Trang 2 (`7` ảnh): `D:\Projects\external-dev-label-review-20261202\p2-cohort1-plank-15-review\plank-page-02-blind.png`  
> - Dữ liệu chi tiết 15 ca: [plank-15-case-table.json](plank-15-case-table.json)

---

## 1. Đối chiếu toàn bộ 15 ca `plank` (Ground Truth, Stage 1, Top-3 B, Reconcile & Quan sát trực quan)

- **Prompt thực tế đã gửi:**
  - `A-v2` / `P2-stage1` (`promptAv2Sha256 = promptP2Stage1Sha256 = baa771de...3036`): dùng `IMAGE-001-tax-v2-proposed`, `PILOT_V2_RESPONSE_SCHEMA` (`aa056499...cca5`), `gpt-4o-mini-2024-07-18`, `detail=high`, `temperature=0.0`, `max_completion_tokens=300`.
  - `P2-stage2 Reconcile` (`promptP2ReconcileTemplateSha256 = 96666d83...9c82`): nhận `Stage-1 summary` + `IMAGE-001 top-3` + cảnh báo closed-set 22 lớp.
- **Tóm tắt định lượng trên 15 ca `plank`:**
  - **Stage 1 (`A-v2`):** **`15/15` ca đều trả `observed_exercise = "plank"`**, đồng thời **`15/15` trả `decision = "ABSTAIN_UNKNOWN"` (`predicted_label = null`, `top3 = []`, `output_tokens = 26` giống hệt nhau)** → `0/15` `PREDICT`, `0/15` `DEFER_AMBIGUOUS`.
  - **Classifier B (`IMAGE-001` replay):** **`8/15`** top-1 = `plank` (`0.5596–0.9997`), **`7/15`** top-1 = `push-up` (`0.6196–0.9974`, với `plank` ở hạng 2–3), đạt **`15/15` Top-3 hit**. Do Stage 1 trả `ABSTAIN_UNKNOWN` (`!= B.top1`), **cả 15/15 ca đi vào Stage 2 Reconcile**.
  - **Stage 2 (`Reconcile`):** **`15/15` ca tiếp tục ghi `observed_exercise = "plank"`**, **`14/15` trả `ABSTAIN_UNKNOWN`** và chỉ **`1/15` (`p2dev-062`) chuyển sang `DEFER_AMBIGUOUS`** (`0/15` được cứu thành `PREDICT: plank`).

| # | `case_id` | `source_group` | `image_sha256` (rút gọn) | GT (User xác nhận) | Stage 1 (`A-v2`) · `observed_exercise` | B Top-3 (`score`) | Stage 2 (`P2`) · `observed_exercise` | Đánh giá trực quan (góc & tay thấy được) |
|---:|---|---|---|---|---|---|---|---|
| 1 | `p2dev-003` | `fitcoco_src_0054` | `10e26503...401e` | `plank` | `ABSTAIN_UNKNOWN` · `"plank"` | **`plank` (0.9997)**, push-up (0.0003) | `ABSTAIN_UNKNOWN` · `"plank"` | Prone forearm plank; góc ngang phải; cẳng tay gần che 1 phần tay xa |
| 2 | `p2dev-008` | `fitcoco_src_0078` | `093cbf01...4ff5` | `plank` | `ABSTAIN_UNKNOWN` · `"plank"` | `push-up` (0.6196), russian twist (0.3102), `plank` (0.0687) | `ABSTAIN_UNKNOWN` · `"plank"` | Prone forearm plank; góc ngang trái nền tối; 2 tay chụm nhưng tối |
| 3 | `p2dev-010` | `fitcoco_src_0057` | `75936c0f...39f9` | `plank` | `ABSTAIN_UNKNOWN` · `"plank"` | **`plank` (0.8487)**, push-up (0.1499) | `ABSTAIN_UNKNOWN` · `"plank"` | Prone forearm plank; góc ngang trái; chỉ thấy rõ 1 cẳng tay gần |
| 4 | `p2dev-017` | `fitcoco_src_0072` | `c986090c...fa4a` | `plank` | `ABSTAIN_UNKNOWN` · `"plank"` | `push-up` (0.7115), hip thrust (0.1458), `plank` (0.0925) | `ABSTAIN_UNKNOWN` · `"plank"` | Prone forearm plank; góc chếch-ngang trái trên cao; thấy rõ cả 2 cẳng tay |
| 5 | `p2dev-030` | `fitcoco_src_0052` | `5c563f36...e3f0` | `plank` | `ABSTAIN_UNKNOWN` · `"plank"` | **`plank` (0.7332)**, push-up (0.2627) | `ABSTAIN_UNKNOWN` · `"plank"` | Prone forearm plank; góc ngang trái; thấy 1 cẳng tay + mép bàn tay kia |
| 6 | `p2dev-032` | `fitcoco_src_0069` | `7e73eefd...1375` | `plank` | `ABSTAIN_UNKNOWN` · `"plank"` | `push-up` (0.8670), hammer curl (0.1032), `plank` (0.0288) | `ABSTAIN_UNKNOWN` · `"plank"` | Prone forearm plank; góc ngang trái; tay gần che tay xa (chụm tay) |
| 7 | `p2dev-036` | `fitcoco_src_0065` | `b53bd44a...0fcf` | `plank` | `ABSTAIN_UNKNOWN` · `"plank"` | **`plank` (0.7701)**, push-up (0.2256) | `ABSTAIN_UNKNOWN` · `"plank"` | Prone forearm plank; góc ngang hơi chếch phải nền trắng; thấy 2 cẳng tay |
| 8 | `p2dev-037` | `fitcoco_src_0074` | `7fdba842...df13` | `plank` | `ABSTAIN_UNKNOWN` · `"plank"` | **`plank` (0.5596)**, push-up (0.3765) | `ABSTAIN_UNKNOWN` · `"plank"` | Prone forearm plank; góc ngang trái (watermark); chỉ thấy 1 cẳng tay gần |
| 9 | `p2dev-038` | `fitcoco_src_0058` | `81dda5bc...635b` | `plank` | `ABSTAIN_UNKNOWN` · `"plank"` | `push-up` (0.9852), `plank` (0.0148) | `ABSTAIN_UNKNOWN` · `"plank"` | Prone forearm plank; góc ngang phải; thấy rõ 2 nắm tay |
| 10 | `p2dev-041` | `fitcoco_src_0068` | `a37782ae...24d` | `plank` | `ABSTAIN_UNKNOWN` · `"plank"` | `push-up` (0.9974), `plank` (0.0022) | `ABSTAIN_UNKNOWN` · `"plank"` | Prone forearm plank; góc ngang trái; chỉ thấy rõ 1 cẳng tay gần |
| 11 | `p2dev-054` | `fitcoco_src_0055` | `96574e6c...9164` | `plank` | `ABSTAIN_UNKNOWN` · `"plank"` | **`plank` (0.7485)**, push-up (0.2419) | `ABSTAIN_UNKNOWN` · `"plank"` | Prone forearm plank; góc ngang phải; chỉ thấy rõ 1 cẳng tay gần |
| 12 | `p2dev-055` | `fitcoco_src_0060` | `65cae667...7322` | `plank` | `ABSTAIN_UNKNOWN` · `"plank"` | **`plank` (0.7898)**, push-up (0.2034) | `ABSTAIN_UNKNOWN` · `"plank"` | Prone forearm plank; góc ngang trái nền trắng; thấy 1 phần cả 2 tay |
| 13 | `p2dev-062` | `fitcoco_src_0079` | `86648add...85c0` | `plank` | `ABSTAIN_UNKNOWN` · `"plank"` | `push-up` (0.7184), `plank` (0.2632) | **`DEFER_AMBIGUOUS`** · `"plank"` | Prone forearm plank; góc chếch sau-trái; thấy rõ 2 cẳng tay, viền dưới cắt chữ |
| 14 | `p2dev-070` | `fitcoco_src_0056` | `83ea597c...0029` | `plank` | `ABSTAIN_UNKNOWN` · `"plank"` | **`plank` (0.8505)**, push-up (0.1308) | `ABSTAIN_UNKNOWN` · `"plank"` | Prone forearm plank; góc ngang trái nền trắng; chỉ thấy 1 cẳng tay gần |
| 15 | `p2dev-073` | `fitcoco_src_0051` | `d588d370...c6d5` | `plank` | `ABSTAIN_UNKNOWN` · `"plank"` | `push-up` (0.8411), `plank` (0.1496) | `ABSTAIN_UNKNOWN` · `"plank"` | Prone forearm plank; góc ngang trái; thấy 1 cẳng tay + tay chụm |

- **Đối chiếu phân bổ toàn cohort `75` ca (đã lưu):** `squat` đạt `14/15` `PREDICT` ở Stage 1 (`1` ca `ABSTAIN_UNKNOWN` có `observed_exercise = "squat with resistance band"`); `45/45` OOC đều trả `ABSTAIN_UNKNOWN` (`side plank`, `child pose`, `cobra pose`, `superman`). Riêng lớp `plank` có hiện tượng bất thường đồng loạt: **`15/15` ca ghi nhận `observed_exercise = "plank"` nhưng `decision = "ABSTAIN_UNKNOWN"`** (tuyên bố ngoài danh mục thay vì `PREDICT` hay `DEFER_AMBIGUOUS`).

---

## 2. Kiểm tra tính toàn vẹn Pipeline (Đã xác minh 15/15 PASS)

1. **Khớp bytes & hash ảnh:** Cả 15 ảnh `640×640` JPEG trên đĩa khớp `SHA-256` `15/15` với manifest; dựng lại payload qua `_execute_openai_vision_v2_call(..., transport=MockTransport)` xác nhận `base64.b64decode(...)` của trường `image_url.url` trả về **đúng từng byte** (`decoded_sha_eq_manifest = true` cho `15/15`, kích thước `17.807–58.410` bytes).
2. **Định dạng MIME, `detail=high` & token thực tế:** `detect_image_mime` trả `"image/jpeg"` (`data:image/jpeg;base64,...`) và `detail="high"` cho `15/15`. Khớp chéo với `attempts.jsonl` của live run: mọi request Stage 1 của 15 ảnh `plank` đều ghi **`input_tokens = 26.173`** (= `25.501` image tokens theo công thức `2833 + 4×5667` của ảnh `640×640` `detail=high` + `672` text/schema tokens) và mọi Stage 2 đều **`26.255–26.256`** input tokens; `allHttp200 = true`, `retryCount = 0`, `model = gpt-4o-mini-2024-07-18`.
3. **Tính toàn vẹn parser JSON:** Kiểm tra trực tiếp tại [exercise_image_benchmark.py](file:///D:/Projects/ai-integrated-personalized-online-fitness-coaching-system/tools/exercise_image_benchmark.py#L5412-L5503):
   - Nhánh `PREDICT` chấp nhận mọi chuỗi trong `CANONICAL_LABEL_SET` (có `"plank"`).
   - Thực tế trên 15 ca `plank`, JSON gốc do OpenAI trả về tự đặt `"decision": "ABSTAIN_UNKNOWN"`, `"predicted_label": null`, `"observed_exercise": "plank"` (parser không sửa hay ép từ chối bất kỳ ca nào; `a_eq_s1=true` và `d_eq_s2=true` cho cả 15 ca).
   - Lưu ý phụ về biểu diễn hash JSON trong `run-manifest.json` (`e62f83da...` compact `sort_keys=True`) vs `frozen-config-v2-reviewed.json` (`ab79f973...` file `taxonomy-v2.json` formatted): cùng nội dung dict `EXERCISE_TAXONOMY_V2` (`assert read("taxonomy-v2.json") == b.EXERCISE_TAXONOMY_V2` đã pass trong preflight `run-authorized-p2.py`).

---

## 3. Rà soát trực quan 15 ảnh

- **15/15 ảnh đều là `prone forearm plank` thật sự** (`0` `side plank`, `0` `high plank`, `0` `push-up`, `0` ảnh hỏng/không đọc được). Không đổi ground truth.
- **Đặc điểm chung quan sát được:**
  - Cả 15 ảnh chụp ở **góc ngang (side-view profile)** hoặc góc chếch-ngang, qua `Roboflow 640×640 Stretch + box brightness`.
  - Ở **10/15** ảnh (`003, 008, 010, 030, 032, 037, 041, 054, 070, 073`), góc chụp ngang khiến tay xa bị cẳng tay gần che khuất phần lớn hoặc hoàn toàn nên chỉ nhìn thấy rõ **1 cẳng tay** dù thân nằm sấp đối xứng rõ rệt; **5/15** ảnh (`017, 036, 038, 055, 062`) thấy được cả **2 cẳng tay / 2 nắm tay**.
  - Mức độ mơ hồ cho người xem: **THẤP** (`14/15` LOW, `1/15` `p2dev-008` LOW-MEDIUM do nền tối). Tuy nhiên nếu máy đọc theo chữ điều kiện `"symmetric"` và `"both forearms"`, góc ngang không cho thấy rõ tính đối xứng trái-phải hoặc cả hai cẳng tay ở đa số ảnh.

---

## 4. Rà soát Taxonomy / Prompt v2 & tối đa 2 giả thuyết sửa prompt (**CHƯA ĐƯỢC KIỂM CHỨNG**)

Đối chiếu trực tiếp câu chữ `_taxonomy_v2_boundary_text()` ([exercise_image_benchmark.py](file:///D:/Projects/ai-integrated-personalized-online-fitness-coaching-system/tools/exercise_image_benchmark.py#L5213-L5261)):

1. **Điều kiện quá khắt khe gắn vào định nghĩa `plank`:** Prompt viết: `'plank' ONLY covers prone symmetric planks on both forearms or straight arms facing the floor; lateral 'side plank' (on one forearm/hand) ... -> return UNKNOWN_OUT_OF_CATALOG.` Yêu cầu `"ONLY covers ... symmetric ... on both forearms"` vừa gộp **tiêu chí hình học lý tưởng ở góc trước/chếch** (`symmetric`, nhìn thấy đủ `both forearms`) vào điều kiện phân loại, vừa nối trực tiếp với lệnh trả `UNKNOWN_OUT_OF_CATALOG`. Với 10/15 ảnh góc ngang bị tự che một cánh tay (hoặc góc 2D không kiểm tra được tính đối xứng trái/phải), quy tắc này rất dễ loại ảnh hợp lệ khỏi nhãn `plank` và đẩy thẳng sang `ABSTAIN_UNKNOWN` ngay cả khi ảnh vẫn được nhận ra là `"plank"`.
2. **Chưa tách định nghĩa bài tập khỏi khả năng quan sát trong ảnh (`observability`) và nhầm giữa `ABSTAIN_UNKNOWN` với `DEFER_AMBIGUOUS`:**
   - Theo thiết kế, `ABSTAIN_UNKNOWN` chỉ dùng khi động tác **rõ ràng nằm ngoài 22 lớp** (như `side plank` tì nghiêng một bên hông), còn thiếu góc nhìn/bị che một phần tay (hoặc không phân biệt được `high plank` vs `push-up`) phải là `DEFER_AMBIGUOUS` (hoặc vẫn `PREDICT` `plank` nếu tư thế nằm sấp cẳng tay đã rõ ràng).
   - Ngoài ra, ở Stage 2 Reconcile (`build_p2_reconcile_template()`), cảnh báo `"high softmax on 'plank' or 'push-up' does NOT exclude an out-of-catalog variant such as 'side plank'"` kết hợp với đầu vào Stage 1 đang mang `decision=ABSTAIN_UNKNOWN` khiến Stage 2 vẫn giữ `ABSTAIN_UNKNOWN` trên `14/15` ca dù chính Stage 2 cũng ghi `observed_exercise = "plank"`.

### Tối đa 2 giả thuyết sửa prompt (**ghi rõ CHƯA ĐƯỢC KIỂM CHỨNG**):
- **Giả thuyết H1 (Tách điều kiện góc nhìn ngang khỏi định nghĩa `plank` & làm rõ `UNKNOWN` vs `DEFER` trong prompt Stage 1 / `A-v2`):**
  - Định nghĩa `plank` theo **tư thế thân nằm sấp (prone: ngực, bụng và mũi chân hướng xuống sàn, thân thẳng trên cẳng tay hoặc bàn tay)** — nêu rõ trong ảnh chụp **góc ngang (side-view)** tay phía xa có thể bị khuất sau tay gần và không cần nhìn thấy đồng thời cả hai tay mới gán `plank`. Chỉ trả `ABSTAIN_UNKNOWN` khi động tác rõ ràng là bài ngoài 22 lớp (như `side plank`: thân và hông xoay nghiêng sang một bên).
  - *Trạng thái:* **CHƯA ĐƯỢC KIỂM CHỨNG** (cần kiểm chứng cả recall `plank` lẫn khả năng không làm tăng OOC FAR trên `15` `side_plank`).
- **Giả thuyết H2 (Tinh chỉnh riêng Stage 2 Reconcile — chỉ thử tách biệt sau H1 nếu vẫn còn disagreement):**
  - Khi `Stage 1` (theo `H1`) vẫn bất định (`DEFER_AMBIGUOUS`) hoặc mâu thuẫn với `B`, nhắc rõ ở Reconcile rằng góc chụp ngang chỉ thấy 1 cẳng tay của tư thế **nằm sấp** (`prone`) vẫn là `plank` chứ không phải `side_plank` (chỉ từ chối `side_plank` khi hông/vai xoay nghiêng sang một bên).
  - *Trạng thái:* **CHƯA ĐƯỢC KIỂM CHỨNG**; không gộp thay đổi cả H1 và H2 trong cùng một lượt chạy thử đơn yếu tố.

---

## 5. Đề xuất thí nghiệm tối thiểu tiếp theo (chưa chạy — chuẩn bị dự toán riêng)

- **Nguyên tắc:**
  1. **Cùng ảnh, cùng model/config, chỉ thay đúng 1 yếu tố (H1 trước):** Chạy trên đúng `75` ảnh đã review của [unseen-train-holdaside-75-manifest-v2-reviewed.json](file:///D:/Projects/ai-integrated-personalized-online-fitness-coaching-system/reports/evaluation/exercise-image/p2-dev-experiment-20261202-v2-reviewed/unseen-train-holdaside-75-manifest-v2-reviewed.json), giữ nguyên `gpt-4o-mini-2024-07-18`, `detail=high`, `temperature=0.0`, `max_completion_tokens=300`, `PILOT_V2_RESPONSE_SCHEMA`; chỉ đổi đoạn định nghĩa `plank`/góc ngang theo H1 (`arm-a-v2.1`).
  2. **Bản chất dữ liệu:** Báo rõ đây là **phát triển lặp trên tập dev đã phân tích** (`Cohort 1`), **không** dùng làm kết luận holdout cuối cùng (cần tập độc lập mới như Cohort 2 `280` ảnh để xác nhận lại sau khi chốt dev).
  3. **Không so chéo với pilot 70 ảnh:** Tuyệt đối **không** so sánh độ chính xác giữa pilot 70 ảnh (`arm-a-v1`) và Cohort 1 (`75` ảnh) rồi quy mọi thay đổi cho prompt, vì hai tập khác nhau về ảnh, tỷ lệ OOC (`40` vs `45` với `15` `side_plank`), schema (`observed_exercise`) và mode chạy. Phép so hợp lệ là so **ghép cặp trên đúng cùng 75 ảnh Cohort 1** giữa `arm-a-v2` (đã lưu) và `arm-a-v2.1` (H1).
- **Dự toán ngân sách riêng (xin cấp tách biệt nếu duyệt chạy `A-v2.1` độc lập 1 bước trước):**
  - **Cỡ mẫu & request:** `75` calls danh định (`75` ảnh × 1 nhánh `A-v2.1` — không cần gọi lại `B` hay chạy ngay `Stage 2` trước khi xác nhận H1 cải thiện `Stage 1` mà giữ nguyên `OOC FAR`), hard cap có retry: **`90`** requests (`75 + 15`).
  - **`detail=high` (`640×640` → `25.501` img tok + `~690` text tok = `~26.191` in tok/call):**
    - Kỳ vọng thực tế (`75` calls, `~30` out tok): **`~$0.296 USD`**.
    - Trần cứng tại `90` calls (reserve `300` out tok/call): `$0.371 USD` → đề xuất cap riêng **`$0.50 USD`**.
  - **`detail=low` (tùy chọn rẻ hơn nếu test nhanh):** kỳ vọng `~$0.041 USD`, trần `$0.068 USD` → cap riêng **`$0.15 USD`**.
  - *(Nếu sau khi H1 đạt yêu cầu mới mở tiếp E2 chạy lại toàn vòng `SHARED_STAGE1_AS_A_V2` với Reconcile: áp dụng riêng cap `75–150` req / hard cap `173` / `$1.00 USD` cho vòng E2).*
