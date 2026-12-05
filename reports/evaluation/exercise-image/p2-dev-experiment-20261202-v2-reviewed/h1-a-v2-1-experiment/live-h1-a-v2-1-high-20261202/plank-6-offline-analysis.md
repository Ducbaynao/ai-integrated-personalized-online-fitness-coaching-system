# Phân Tích Offline 6 Ảnh `plank` Còn Bị H1 `A-v2.1` Từ Chối (`live-h1-a-v2-1-high-20261202`)

> **Trạng thái:** Phân tích offline 100% từ ảnh gốc `fitness.v1i.coco/train/` và artifact đã lưu. **Không** gọi API trả phí, **không** train lại, **không** mở `valid/` hoặc `test/`, **không** sửa ground truth, **không** sửa prompt hay policy sản phẩm (`C-text`), **không** commit/push/deploy.  
> **Cấu hình ứng viên giữ nguyên:** `H1` (`arm-a-v2.1-h1`, `promptAv21Sha256 = 3cf624a5e6800765169f44ae3028c5ba2924e92edc56082c7f80ce2ab96fbb6e`) giữ làm cấu hình ứng viên đã freeze từ dev; **không tiếp tục chỉnh prompt** để khớp 6 ảnh này.  
> **Contact sheet ngoài repo (không lưu ảnh vào Git):**  
> - Diagnostic contact sheet (đủ ảnh, góc quay, che khuất, đối chiếu A-v2/H1/B): `D:\Projects\external-dev-label-review-20261202\h1-plank-6-rejected-review\h1-plank-6-diagnostic-contact-sheet.png`  
> - Blind review sheet (ẩn toàn bộ dự đoán & ground truth để reviewer độc lập đối chiếu): `D:\Projects\external-dev-label-review-20261202\h1-plank-6-rejected-review\h1-plank-6-blind-review-sheet.png`  
> - Bảng dữ liệu máy đọc: [plank-6-case-table.json](plank-6-case-table.json) · Báo cáo H1: [reviewed-results.md](reviewed-results.md) · Verification H1: [verification.json](verification.json)

---

## 1. Đối chiếu ảnh, nhãn đã review, `observed_exercise` và `decision` (`A-v2` vs `H1 A-v2.1` vs `B` vs `P2`)

Trong vòng `H1` (`live-h1-a-v2-1-high-20261202`, `75` ảnh Cohort 1 `v2-reviewed`, `gpt-4o-mini-2024-07-18`, `detail=high`, `temperature=0.0`), `plank` tăng từ `0/15` (`A-v2`) lên **`9/15` (`60,0%`)** (`9` ca sửa đúng: `p2dev-003, 017, 030, 032, 038, 041, 062, 070, 073`; `0` ca bị phá; `0/15` `side_plank` false acceptance; `0/30` OOC khác false acceptance; `squat` giữ `14/15`, còn `p2dev-047` với `observed_exercise = "squat with resistance band"`).

Còn đúng **6/15 ca `plank`** tiếp tục bị `H1 A-v2.1` từ chối: `p2dev-008`, `p2dev-010`, `p2dev-036`, `p2dev-037`, `p2dev-054`, `p2dev-055`.

| # | `case_id` | `source_group` | `image_sha256` (rút gọn) | Nhãn đã review (`v2-reviewed`) | `A-v2` (Stage 1 cũ): `decision` / `label` / `observed_exercise` | `H1 A-v2.1`: `decision` / `label` / `observed_exercise` (`out_tok`, `latency_ms`) | `B` (`IMAGE-001` replay) Top-2 | `P2` (Stage 2 cũ) |
|---:|---|---|---|---|---|---|---|---|
| 1 | `p2dev-008` | `fitcoco_src_0078` | `093cbf01...4ff5` | `plank` (`KNOWN_IN_CATALOG`, `AGREE`) | `ABSTAIN_UNKNOWN` / `null` / `"plank"` | `ABSTAIN_UNKNOWN` / `null` / `"plank"` (`26`, `1779.3 ms`) | `push-up` (`0.6196`), `russian twist` (`0.3102`), `plank` #3 (`0.0687`) | `ABSTAIN_UNKNOWN` (`"plank"`) |
| 2 | `p2dev-010` | `fitcoco_src_0057` | `75936c0f...39f9` | `plank` (`KNOWN_IN_CATALOG`, `AGREE`) | `ABSTAIN_UNKNOWN` / `null` / `"plank"` | `ABSTAIN_UNKNOWN` / `null` / `"plank"` (`26`, `1476.3 ms`) | **`plank` (`0.8487`)**, `push-up` (`0.1499`) | `ABSTAIN_UNKNOWN` (`"plank"`) |
| 3 | `p2dev-036` | `fitcoco_src_0065` | `b53bd44a...0fcf` | `plank` (`KNOWN_IN_CATALOG`, `AGREE`) | `ABSTAIN_UNKNOWN` / `null` / `"plank"` | `ABSTAIN_UNKNOWN` / `null` / `"plank"` (`26`, `1375.2 ms`) | **`plank` (`0.7701`)**, `push-up` (`0.2256`) | `ABSTAIN_UNKNOWN` (`"plank"`) |
| 4 | `p2dev-037` | `fitcoco_src_0074` | `7fdba842...df13` | `plank` (`KNOWN_IN_CATALOG`, `AGREE`) | `ABSTAIN_UNKNOWN` / `null` / `"plank"` | `ABSTAIN_UNKNOWN` / `null` / `"plank"` (`26`, `1519.9 ms`) | **`plank` (`0.5596`)**, `push-up` (`0.3765`) | `ABSTAIN_UNKNOWN` (`"plank"`) |
| 5 | `p2dev-054` | `fitcoco_src_0055` | `96574e6c...9164` | `plank` (`KNOWN_IN_CATALOG`, `AGREE`) | `ABSTAIN_UNKNOWN` / `null` / `"plank"` | `ABSTAIN_UNKNOWN` / `null` / `"plank"` (`26`, `1861.7 ms`) | **`plank` (`0.7485`)**, `push-up` (`0.2419`) | `ABSTAIN_UNKNOWN` (`"plank"`) |
| 6 | `p2dev-055` | `fitcoco_src_0060` | `65cae667...7322` | `plank` (`KNOWN_IN_CATALOG`, `AGREE`) | `ABSTAIN_UNKNOWN` / `null` / `"plank"` | `ABSTAIN_UNKNOWN` / `null` / `"plank"` (`26`, `1841.2 ms`) | **`plank` (`0.7898`)**, `push-up` (`0.2034`) | `ABSTAIN_UNKNOWN` (`"plank"`) |

**Điểm dữ liệu quan sát được (chỉ mô tả dữ kiện đo được):**
- Cả **6/6** ca đều có `input_tokens = 26243`, `output_tokens = 26`, `http_status = 200`, `response_model = gpt-4o-mini-2024-07-18`, `decision_kind = ABSTAIN_UNKNOWN`, `predicted_label = null`, và **`observed_exercise = "plank"`** ở cả `A-v2` lẫn `H1 A-v2.1` (`0/6` chuyển sang `DEFER_AMBIGUOUS`/`ASK`).
- Về phía `IMAGE-001` replay (`B`): **5/6** ca (`p2dev-010, 036, 037, 054, 055`) có `B.top1 = "plank"` (`0.5596–0.8487`); chỉ `p2dev-008` có `B.top1 = "push-up"` (`0.6196`) và `plank` đứng hạng 3 (`0.0687`).
- Khi đối chiếu tổng thể 15 ca `plank` (xem thêm [plank-15-case-table.json](../../live-shared-stage1-high-20261202/plank-15-case-table.json)): cả nhóm 9 ca H1 sửa đúng lẫn nhóm 6 ca H1 còn từ chối đều có các ảnh chụp góc ngang thấy 2 tay (`017, 038, 062` trong nhóm sửa được vs `008, 036, 037, 055` trong nhóm bị từ chối) và các ảnh góc ngang bị che 1 phần tay xa (`003, 030, 032, 041, 070, 073` trong nhóm sửa được vs `010, 054` trong nhóm bị từ chối).

---

## 2. Bảng kiểm tra trực quan: góc quay, che khuất và khả năng phân biệt `plank` với động tác khác

Kiểm tra trực tiếp cả 6 ảnh `640×640` JPEG (đối chiếu SHA-256 khớp 6/6 với manifest `dcd7cbd9...1156`) và trên 2 contact sheet:
- `D:\Projects\external-dev-label-review-20261202\h1-plank-6-rejected-review\h1-plank-6-diagnostic-contact-sheet.png`
- `D:\Projects\external-dev-label-review-20261202\h1-plank-6-rejected-review\h1-plank-6-blind-review-sheet.png`

| `case_id` | Góc quay quan sát | Mức độ che khuất / ánh sáng / artifact | Khả năng phân biệt với `side_plank`, `push-up`, yoga (`child_pose` / `cobra_pose` / `superman`) | Kết luận bằng chứng trực quan & khuyến nghị xác nhận |
|---|---|---|---|---|
| `p2dev-008` | Góc ngang bên trái, hơi chếch nhẹ phía trước (`side_profile_left_slight_front_obliquity`) | **Thấy rõ cả 2 nắm tay và 2 cẳng tay** đặt trên sàn; **ánh sáng studio tối (`low-key`)** + đồ tập đen trên nền xám tối làm đường viền lưng/hông giảm tương phản; có **khung chữ nhật sáng Roboflow** khá gắt bao quanh thân | **Phân biệt được rõ `prone forearm plank`:** thân nằm sấp, mặt nhìn xuống, 2 cẳng tay chống sàn song song về phía trước, 2 mũi chân chống sàn; không xoay hông nghiêng như `side_plank`, không chống bàn tay thẳng/gập đẩy như `push-up`. Mức mơ hồ người xem: `LOW-MEDIUM` do nền tối/box | **Đủ bằng chứng là `plank`** (nhưng là **ca ưu tiên reviewer thứ 2 xác nhận lại** về ngưỡng chất lượng ánh sáng tối & box artifact khi làm quy chuẩn gán nhãn) |
| `p2dev-010` | Góc ngang bên trái ngang sàn (`side_profile_left_floor_level`) | **Thấy toàn bộ cẳng tay gần và phần bàn tay + đoạn trước cẳng tay xa**; thấy cả 2 bàn chân trần chống mũi chân; nền trắng/sàn gỗ sáng rõ; có `640×640 stretch` + hộp sáng nhẹ | **Phân biệt rất rõ `prone forearm plank`:** ngực/bụng hướng sàn, thân thẳng, tì cẳng tay trên sàn gỗ; không thể nhầm `side_plank`, `push-up` hay yoga | **Đủ bằng chứng là `plank`** (`LOW` ambiguity; không có dấu hiệu sai nhãn) |
| `p2dev-036` | Góc ngang bên phải hơi chếch phía trước (`side_oblique_right_slight_front`) | **Không bị che khuất tay:** nhìn thấy rõ **cả 2 cẳng tay và 2 nắm tay tách rời nhau** + cả 2 giày; nền trắng hoàn toàn; bị kéo giãn dọc nhẹ (`640×640 stretch`) | **Phân biệt hoàn toàn rõ `prone forearm plank`:** hai cánh tay/vai mở tự nhiên ở tư thế sấp, thân thẳng, đầu cúi nhìn sàn; khác hẳn `side_plank` và `push-up` | **Đủ bằng chứng là `plank`** (`LOW` ambiguity; không có dấu hiệu sai nhãn) |
| `p2dev-037` | Góc ngang bên trái hơi chếch từ trên (`side_profile_left_slight_elevated`) | **Thấy cẳng tay gần đầy đủ + nắm tay/cẳng tay phía xa** phía trước + cả 2 giày xanh; nền trắng trên thảm xanh; có **watermark** (`bomb01.com`, `© BRIGHTSIDE`) + hộp sáng nhẹ | **Phân biệt rất rõ `prone forearm plank`:** thân nằm sấp đối xứng trên thảm, tì 2 cẳng tay; không xoay nghiêng như `side_plank`, không chống bàn tay như `push-up` | **Đủ bằng chứng là `plank`** (`LOW` ambiguity; lưu ý artifact watermark/stretch của nguồn cũ) |
| `p2dev-054` | Góc ngang bên phải vuông góc gần tuyệt đối (`strict_90deg_side_profile_right`) | **Che khuất nặng tay xa và chân xa:** cẳng tay/vai gần che gần hết cánh tay xa (chỉ ló nhẹ phần ngón/nắm tay xa phía trước bàn tay gần); có **khung chữ nhật sáng Roboflow** rất rõ + logo `INTO SPORT` | **Phân biệt được `prone forearm plank`:** ngực/mặt hướng thẳng xuống thảm, vai gần vuông góc sàn, khuỷu tay 90° tì cẳng tay trên thảm, thân không xoay hông/vai sang ngang như `side_plank`, không chống bàn tay như `push-up` | **Đủ bằng chứng là `plank`** (nhưng là **ca ưu tiên reviewer thứ 2 xác nhận lại** về quy tắc `strict 1-arm occlusion`: ảnh profile 90° che gần hết tay xa có được giữ `KNOWN` hay tách `ASK` nếu có biến thể dễ nhầm) |
| `p2dev-055` | Góc ngang bên trái hơi chếch nhẹ (`side_profile_left_slight_obliquity`) | **Thấy rõ cẳng tay gần và phần lớn cẳng tay/nắm tay phía xa** + cả 2 bàn chân trần trên thảm tím; nền trắng; có khung sáng Roboflow trên thảm + `640×640 stretch` | **Phân biệt rất rõ `prone forearm plank`:** tư thế nằm sấp cẳng tay hoàn chỉnh, tách rõ 2 tay và 2 chân; không nhầm sang `side_plank` hay `push-up` | **Đủ bằng chứng là `plank`** (`LOW` ambiguity; không có dấu hiệu sai nhãn) |

---

## 3. Ràng buộc phương pháp luận & giữ nguyên cấu hình ứng viên `H1`

1. **Không tự đổi ground truth:** Cả 6 ảnh đều là `prone forearm plank` thật sự (`0/6` bị nhầm từ `side_plank`, `push-up`, hay yoga). Nhãn `plank` (`KNOWN_IN_CATALOG`) được giữ nguyên; chỉ ghi nhận provenance hiện tại của Cohort 1 là `USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER` (chưa phải 2 chuyên gia độc lập).
2. **Không suy diễn nguyên nhân nội tại của LLM:** Báo cáo chỉ ghi nhận tương quan quan sát được (`6/6` cùng có `observed_exercise = "plank"` nhưng `decision = "ABSTAIN_UNKNOWN"`, mặc dù `4/6` nhìn thấy rõ cả 2 tay/cẳng tay như `p2dev-036, 055, 010, 037` và dù `H1` đã chấp nhận `9` ảnh plank tương tự). Không kết luận suy nghĩ bên trong mô hình và không quy 100% khác biệt `A-v2 → A-v2.1` cho prompt vì hai lần gọi riêng ở `temperature=0.0` vẫn có run-to-run variance.
3. **Giữ `H1` là cấu hình ứng viên — dừng chỉnh prompt trên Cohort 1:** `arm-a-v2.1-h1` (`promptAv21Sha256 = 3cf624a5...bb6e`) được giữ nguyên làm **cấu hình ứng viên đóng băng từ dev**. Không sửa thêm chữ trong prompt để khớp 6 ảnh còn lại nhằm tránh overfit Cohort 1 (`fitness.v1i.coco/train/` vốn chỉ có `2/22` lớp known và bị `640×640 Stretch` + box brightness). Không chạy `H2`, không mở `valid/`/`test/`, không đổi policy sản phẩm (`C-text`).

---

## 4. Tóm tắt phân loại: đủ bằng chứng vs cần reviewer xác nhận lại

- **Đủ bằng chứng trực quan là `plank` (`6/6` ca):** Tất cả 6 ảnh đều thể hiện rõ tư thế `prone forearm plank`, phân biệt được với `side_plank`, `push-up`, `child_pose`, `cobra_pose` và `superman` — trong đó **`4/6` ca rõ nét nhất (`p2dev-010`, `p2dev-036`, `p2dev-037`, `p2dev-055`)** nhìn thấy cả 2 tay/cẳng tay và nền/độ tương phản đủ rõ, không có cản trở nhận diện đáng kể.
- **Ưu tiên reviewer thứ 2 xác nhận lại về chất lượng/che khuất (`2/6` ca):**
  - `p2dev-008`: độ tương phản tối (`low-key`) + trang phục đen + khung chữ nhật sáng Roboflow cắt qua thân người.
  - `p2dev-054`: góc ngang 90° khiến cánh tay gần che gần hoàn toàn cánh tay xa (chỉ ló nhẹ phần ngón tay xa) + khung sáng Roboflow.
  - *Mục đích xác nhận lại:* Không phải vì nghi ngờ sai nhãn (`ground_truth` vẫn là `plank`), mà để reviewer độc lập chốt **ranh giới `evaluability` (`KNOWN` vs `AMBIGUOUS_DEFER`)** cho ảnh thiếu sáng hoặc che khuất 1 tay hoàn toàn trước khi áp dụng làm chuẩn gán nhãn cho tập kiểm chứng mới.
- **Lưu ý provenance toàn cohort:** Cả 6 ca (và 75 ca Cohort 1) đều mới là `AI review + user confirmation`; không cần đầu tư review lại toàn bộ Cohort 1 để làm holdout vì Cohort 1 không thể dùng thay tập kiểm chứng mới 22 lớp đa nguồn.

---

## 5. Kế hoạch thu thập tập kiểm chứng mới (độc lập nguồn, đủ 22 lớp, có OOC gần danh mục và ca `ASK`)

Mở rộng từ spec nền [new-multi-source-dev-collection-spec.json](../../../p2-dev-experiment-20261202/new-multi-source-dev-collection-spec.json) và [roadmap](../../../../../docs/08-ai/exercise-image-recognition-roadmap.md), chia thành **2 tập tách biệt hoàn toàn**:

| Tập dữ liệu | Mục đích & quyền chỉnh sửa | Tổng cỡ mẫu mục tiêu | Known (đủ 22 lớp) | Out-of-Catalog (`ABSTAIN_UNKNOWN`) | Mờ / Che khuất cần `ASK` (`DEFER_AMBIGUOUS`) |
|---|---|---:|---|---|---|
| **Tập Dev mở rộng (Cohort 2 — Multi-source Dev)** | Hiệu chuẩn ngưỡng `B`, kiểm chứng `H1` trên đủ 22 lớp & quyết định nhánh `A` / `B` / `C-text` / `C-vision` | **280** | **220** (`10` ảnh/nhãn × `22` lớp) | **40** (`15` `side_plank` đa góc + `25` bài gym gần danh mục) | **20** (mờ, che khuất nặng, cắt khung, nhiều người, không thấy góc ghế) |
| **Tập Kiểm chứng chính thức (Frozen Verification Holdout)** | Niêm phong, chạy **1 lần duy nhất** sau khi freeze toàn bộ prompt/model/ngưỡng; không chỉnh sau khi xem | **540** *(hoặc chốt lại độ rộng CI từ Dev Cohort 2 trước khi mở)* | **440** (`20` ảnh/nhãn × `22` lớp; tối thiểu `>= 10` `source_group` độc lập/lớp) | **60** (`20` `side_plank` đa góc + `40` bài gym gần danh mục + idle gym) | **40** (phân bố đủ các kiểu thiếu bằng chứng `ASK`) |

### 5.1. Yêu cầu thu thập Known (bao phủ đủ 22 bài, nhiều người và góc chụp)

Phủ đủ **22 nhãn chuẩn** trong `labels.json`, **tỷ lệ ảnh điện thoại tự nhiên** (`3:4`, `4:3`, `9:16`, `16:9`, tuyệt đối **không** dùng ảnh đã qua `Roboflow 640×640 Stretch` hoặc box brightness):
1. **Nhóm thân dưới / hinge (`5` lớp):** `squat` (bắt buộc có cả bodyweight squat, goblet/dumbbell squat và barbell back/front squat), `deadlift` (conventional/sumo, tạ đặt sàn hoặc gối gập sâu), `romanian deadlift` (gối gần thẳng, hip hinge, tạ lơ lửng), `hip thrust` (lưng tựa ghế), `leg extension` (máy đá đùi).
2. **Nhóm đẩy thân trên (`7` lớp):** `bench press` (ghế phẳng ~0°), `incline bench press` (ghế dốc lên ~15–45°), `decline bench press` (ghế dốc xuống), `push-up`, `shoulder press` (barbell/dumbbell/machine), `tricep dips` (xà kép/ghế), `tricep pushdown` (cáp/thanh/dây). *(Lưu ý: `bench press` / `incline` / `decline` ở tập `KNOWN` phải nhìn rõ độ nghiêng lưng ghế; ảnh chụp chính diện che mất độ nghiêng ghế chuyển sang nhóm `ASK`)*.
3. **Nhóm kéo / ngực máy / tay (`7` lớp):** `lat pulldown`, `pull up`, `t bar row`, `chest fly machine` (chỉ máy pec-deck), `barbell biceps curl` (thanh thẳng/EZ lòng bàn tay ngửa), `hammer curl` (tạ đơn neutral grip), `lateral raise`.
4. **Nhóm core / sàn (`3` lớp):** `plank` (bao phủ cả forearm plank và static high plank; **bắt buộc có đủ 3 nhóm góc**: chính diện/chếch trước thấy 2 tay, chếch 45°, và góc ngang trái/phải che 1 phần tay xa), `leg raises` (hanging và lying), `russian twist`.
5. **Đa dạng bắt buộc mỗi lớp:** tối thiểu nhiều người tập khác nhau (nam/nữ, trang phục sáng/tối), đa dạng bối cảnh (phòng gym thương mại, home gym, studio), nhiều mức ánh sáng thực tế (đủ sáng & ánh sáng gym hơi tối nhưng còn đọc rõ động tác).

### 5.2. Yêu cầu thu thập `OUT_OF_CATALOG` (`side_plank` + bài gym gần danh mục)

1. **`OUT_OF_CATALOG:side_plank`:** tì cẳng tay hoặc bàn tay thẳng, nghiêng trái/phải, tay trên chống hông hoặc giơ thẳng lên, góc chính diện và góc chếch.
2. **Các bài gym gần 22 danh mục (`gym_near_variants`):**
   - Gần `squat`: `lunges`, `bulgarian split squat`, `leg press`, `wall sit`.
   - Gần `chest fly machine` / `bench press`: `dumbbell fly`, `cable fly`, `floor press`, `machine chest press` *(lưu ý chốt specialist quy ước `machine chest press` trước khi gán nhãn)*.
   - Gần `deadlift` / `hip thrust`: `kettlebell swing`, `good morning`, `glute bridge` (nằm sàn không tựa ghế), `back extension`.
   - Gần `barbell biceps curl` / `hammer curl`: `dumbbell supinated curl`, `cable curl`, `preacher curl`.
   - Gần `pull up` / `lat pulldown` / `t bar row`: `chin-up`, `seated cable row`, `bent-over dumbbell/barbell row`, `inverted row`.
   - Gần `plank` / core: `child_pose`, `cobra_pose`, `superman`, `bicycle crunch`, `mountain climber`.
   - Gym không tập luyện (`idle / equipment_only`): máy tạ trống, người đứng cầm điện thoại/uống nước không vào tư thế tập.

### 5.3. Yêu cầu thu thập ảnh mờ / che khuất cần `ASK` (`AMBIGUOUS_OR_UNREADABLE`)

- **Góc thiếu bằng chứng phân biệt:** ảnh `bench press` chụp thẳng từ đầu/chân không thấy độ nghiêng lưng ghế; ảnh chống hai bàn tay thẳng không rõ là static high plank hay đang hạ `push-up`; ảnh biceps curl khuất grip/thanh tạ.
- **Che khuất nặng (`heavy occlusion`):** tạ, trụ rack, người đi ngang hoặc thiết bị che mất khớp gối/hông/tay quyết định.
- **Mờ chuyển động / thiếu sáng nặng / quá xa (`motion blur / severe low light`):** vẫn thấy có người tập nhưng không xác định chắc chắn động tác.
- **Cắt khung hình (`extreme crop`):** chỉ thấy một phần thân người.
- **Nhiều người tập khác bài (`multi-person conflicting`):** không xác định được chủ thể cần nhận diện.

### 5.4. Quy tắc tách người / video / nguồn & quy trình gán nhãn

1. **Định danh nguồn bắt buộc:** Mọi ảnh phải có `person_id` (ẩn danh), `source_platform`/`origin`, `video_or_session_id`, `source_group = <origin>_<person_id>_<session_id>`, và `consent_reference` hợp lệ (tuyệt đối không lưu ảnh/raw URI/danh tính vào Git repo).
2. **Không dùng lại dữ liệu cũ & không mở `valid/`/`test/`:**
   - Tập Dev Cohort 2 và tập Verification Holdout mới phải **disjoint 100%** với `fitness.v1i.coco` (`train`/`valid`/`test`) và `IMAGE-001` (`train`/`validation`/`test_set`), không mở `fitness.v1i.coco/valid|test`.
3. **Tách cứng giữa Dev và Tập kiểm chứng:**
   - **Tách theo `person_id` & `source_group`:** một người tập, một video gốc, hoặc một buổi chụp/nguồn chỉ được nằm trong **đúng 1 split** (`Cohort 2 Dev` HOẶC `Verification Holdout`).
   - **Kiểm tra trùng lặp tự động trước khi freeze:** kiểm exact `image_sha256` (`0` trùng) và perceptual hash (`dHash` + `flip-dHash`, ngưỡng Hamming `<= 6` giống `tools/prepare_fitness_coco_dev.py`) để phát hiện frame cắt từ cùng video hoặc ảnh lật gương xuyên split.
4. **Gán nhãn mù 2 chuyên gia độc lập + trọng tài:** Hai người có chuyên môn bài tập thể hình gán nhãn độc lập trên sheet mù (`ground_truth`, `evaluability`, `slice_tags`), ẩn toàn bộ kết quả `IMAGE-001` và LLM; bất đồng được trọng tài phân xử trước khi freeze manifest. Đồng thời chốt phiên bản taxonomy 22 lớp chính thức (nâng cấp từ `IMAGE-001-tax-v2-proposed`).

---

## 6. Đề xuất tiêu chí chất lượng, độ trễ và chi phí cần chốt trước đánh giá mới

> **Lưu ý trạng thái:** Mọi ngưỡng dưới đây là **đề xuất để chủ dự án / owner phê duyệt và freeze trước khi chạy Cohort 2 / Holdout**. Gate `G-IMG0..4` tiếp tục giữ **`OPEN`**.  
> **Cảnh báo vòng đời model:** `gpt-4o-mini-2024-07-18` đang ở trạng thái deprecated (lịch shutdown `14/01/2027` đã ghi trong tracker). Cần chốt exact model snapshot thay thế (hoặc xác nhận snapshot đánh giá) trước khi freeze benchmark mới.

### 6.1. Tiêu chí chất lượng (Quality Gates — đo trên Frozen Verification Holdout)

| Hạng mục chỉ số | Định nghĩa & mẫu số | Ngưỡng đề xuất cần chốt | Căn cứ tham chiếu hiện tại |
|---|---|---|---|
| **1. Known Top-1 Accuracy** | Đúng nhãn / toàn bộ `KNOWN` (`ASK`/`UNKNOWN`/lỗi/timeout tính không đúng) | **Primary:** so sánh ghép cặp **ứng viên tích hợp (hoặc `A-v2.1` vs `C`)**; nếu tích hợp classifier thì `C − A ≥ +3,0 điểm %` với **cận dưới cluster bootstrap CI 95% > 0**; đồng thời kiểm soát sàn tuyệt đối Known Top-1 trên 22 lớp **≥ 80,0%** *(trình duyệt chốt mức sàn cụ thể trên Dev Cohort 2)* | H1 trên 2 lớp dev mới đạt `76,67%` (`23/30`); roadmap đã đề xuất `C − A ≥ +3 pp`, `CI95 low > 0` |
| **2. Macro F1 (22 lớp)** | Trung bình F1 đủ 22 lớp (abstain tính FN) | **Không giảm** so với baseline `A` (hoặc `≥ 0,75` nếu xét standalone); **không có lớp nào có recall < 50%** (kiểm tra riêng các cụm dễ nhầm: `plank`, `push-up`, `squat`, `deadlift`/`romanian deadlift`, `bench`/`incline`/`decline`) | Cohort 1 chỉ phủ 2/22 lớp (`plank 0,750`, `squat 0,966`, 20 lớp còn lại `0`) nên bắt buộc chốt ngưỡng 22 lớp trước holdout |
| **3. OOC False Acceptance Rate (FAR)** | Số ca `OUT_OF_CATALOG` bị gán nhãn known (`PREDICT`) / tổng `OUT_OF_CATALOG` (lỗi vận hành báo riêng, không tính từ chối) | **Tổng OOC FAR ≤ 5,0%** (ưu tiên mục tiêu **≤ 3,0%**) và **riêng `side_plank` OOC FAR ≤ 5,0%** (mục tiêu `0` hoặc tối đa `1/20`) | `A-v2` và `H1 A-v2.1` đạt `0/45` (`0%`); `D-v1` từng đạt `5/40` (`12,5%`, tất cả là `side_plank → plank`) |
| **4. Ambiguous Correct Defer Rate (`ASK`)** | Số ca `AMBIGUOUS_OR_UNREADABLE` được trả `DEFER_AMBIGUOUS` (`ASK`) / tổng ca `AMBIGUOUS_OR_UNREADABLE` | **≥ 70,0%** đúng `ASK` (và **≤ 5,0%** ca mờ/che khuất bị ép đoán sai thành `PREDICT` known) | `H1` trên Cohort 1 ghi nhận `0/75` `DEFER_AMBIGUOUS` (`52/52` đều là `ABSTAIN_UNKNOWN`) — cần tập `AMBIGUOUS` thật để kiểm tra năng lực `ASK` |
| **5. Known Wrong-Label Rate (trong số `PREDICT`)** | Số ca `KNOWN` bị `PREDICT` sai sang nhãn khác / tổng `KNOWN` (bổ sung cho `selective accuracy` & `coverage`) | **Known Wrong-Label ≤ 5,0%** (tương ứng **selective accuracy ≥ 93–95%** tại **coverage ≥ 80%**; không dùng `100% selective accuracy` làm đại diện khi `coverage` thấp) | `H1` đạt `0/30` sai nhãn (`selective acc 100%`) nhưng `coverage` chỉ `76,67%` (`plank 60%`) |
| **6. Tính toàn vẹn & độ tin cậy vận hành** | Tỷ lệ schema hợp lệ, `0` lỗi crash/missing, retry đúng policy | **Schema valid ≥ 99,5%**, `missing cases = 0`, `invalid/parse error ≤ 0,5%`, `0` lỗi làm giả `exerciseId` hoặc ghi dữ liệu nghiệp vụ | `H1` đạt `75/75` HTTP `200`, `0` retry/timeout/invalid |

### 6.2. Tiêu chí độ trễ (Latency Gates — tách HTTP model/provider và Mobile E2E)

| Thành phần đo | Mục tiêu đề xuất cần chốt | Căn cứ đo thực tế trong repo |
|---|---|---|
| **Local `IMAGE-001` CPU inference (`ExerciseImageAdapter`)** | **p50 ≤ 35 ms**, **p95 ≤ 100 ms** (warm); queue wait + inference timeout guard `5s + 10s` như `config.py` | `INTERNAL_TEST_REPLAY` (`2.775` ảnh CPU): p50 `20,16 ms`, p95 `34,54 ms` |
| **LLM Vision HTTP call (1 bước, tương ứng nhánh `A-v2.1` / `C-vision` 1 lượt)** | **p50 ≤ 2.000 ms**, **p95 ≤ 3.500 ms**, timeout cứng ở `openai_overall_timeout_seconds = 22.0 s` | `H1` (`detail=high`, `75` ca): p50 **`1.712,33 ms`**, p95 **`2.551,75 ms`**, max `3.630,31 ms` |
| **Multi-step Reconcile (nếu mở lại nhánh 2 bước `P2`)** | **p95 ≤ 5.000 ms** tổng HTTP (hoặc **không chấp nhận 2 bước tuần tự** nếu `p95 > 5.000 ms` không bù được bằng gain chất lượng rõ rệt) | `P2` live (`75` ca bất đồng 100%): p50 **`3.604,80 ms`**, p95 **`4.737,47 ms`** |
| **E2E Backend + Media + ClamAV + FastAPI (từ nhận ảnh đến trả conversation turn)** | **p50 ≤ 3.500 ms**, **p95 ≤ 6.000 ms** (warm), không vượt `read-timeout-ms = 25.000 ms` của Spring (`application.yml`) | `IMG-10` (không gọi OpenAI thật): Seq 20 p50 `320,9 ms`; Burst 6 p50 `1.197,6 ms` |

### 6.3. Tiêu chí chi phí & trần ngân sách (Cost Gates — tính theo `usage` + mọi retry, chưa gộp compute local)

| Hạng mục | Đề xuất chốt trước đánh giá mới | Căn cứ đo thực tế trong repo |
|---|---|---|
| **Chi phí / case vận hành mục tiêu (`detail=high` vs `detail=low`)** | Chốt ngưỡng **`≤ $0,0045 / ảnh`** nếu dùng `detail=high` (hoặc **`≤ $0,0010 / ảnh`** nếu `detail=low` đạt ngưỡng chất lượng trên Cohort 2); với nhánh kết hợp 2 bước chỉ chấp nhận chi phí tăng thêm (`incremental cost`) nếu đạt ngưỡng quality gain đã chốt | `H1` (`detail=high`, `gpt-4o-mini-2024-07-18`): **`$0,003958 / ảnh`** (`$0,296859 / 75`). `P2` (gọi 2 lượt trên 100% ca): `$0,007922 / ảnh` (`$0,594172 / 75`). Ước tính `detail=low`: `~$0,00055 / ảnh` |
| **So sánh `detail=low` vs `detail=high` trên Cohort 2 trước khi chạy Holdout** | Chạy A/B nội bộ **trên Cohort 2 Dev** trước khi mở Holdout để kiểm tra xem `detail=low` có giữ được `plank` / `bench angle` recall hay bắt buộc `detail=high` | Có thể giảm ~85% chi phí token ảnh (`25.501` xuống `2.833` img tok/call cho `640×640`) nếu không làm tụt recall biên |
| **Cap ngân sách riêng cho các vòng đánh giá mới (không kế thừa dư cũ)** | - **Cohort 2 Dev (`280` ảnh):** cap riêng theo số nhánh duyệt (nếu 1 nhánh `A-v2.1` `detail=high` ~`$1,11` kỳ vọng → cap **`$1,50 USD`**; nếu chạy `A` + `C` ~`$2,25`–`$3,10` → cap **`$3,50–$4,25 USD`**)<br>- **Verification Holdout (`540` ảnh):** chỉ cấp ngân sách sau khi `Cohort 2` đạt và tiêu chí chốt xong (~`$2,15` cho 1 nhánh `detail=high`, hoặc **`$5,50–$7,50 USD`** cho thí nghiệm ghép cặp `A` + `C` có dự phòng retry) | Theo chính sách `NONE_SEPARATE_BUDGET_REQUIRED` và `PersistentBudgetLedger` (đếm mọi retry, đối soát Billing sau run) |

---

## 7. Bước tiếp đề xuất (giữ `G-IMG0..4` OPEN)

1. Reviewer thứ 2 đối chiếu nhanh **blind review sheet** (`h1-plank-6-blind-review-sheet.png`), đặc biệt xác nhận quy ước `evaluability` cho `p2dev-008` (nền tối/box) và `p2dev-054` (góc 90° che 1 tay) làm tài liệu mẫu hướng dẫn gán nhãn cho tập mới.
2. Chốt với owner/reviewer các tham số `G-IMG0` còn mở: model snapshot vision thay thế/chính thức, `detail=low|high`, ngưỡng quality/latency/cost ở Mục 6, và định nghĩa `C-text` vs `C-vision`.
3. Triển khai thu thập **Cohort 2 Multi-source Dev (`280` ảnh)** trước, kiểm tra hash/dHash disjointness và dual-specialist labeling, rồi mới đánh giá `H1` (`A-v2.1`) và các nhánh ứng viên trước khi mở bất kỳ vòng `Frozen Verification Holdout` nào.
