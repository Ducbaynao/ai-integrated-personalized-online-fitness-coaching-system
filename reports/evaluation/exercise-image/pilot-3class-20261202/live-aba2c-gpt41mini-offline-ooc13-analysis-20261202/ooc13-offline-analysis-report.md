# Phân Tích Offline `13` Ca `OUT_OF_SCOPE` False Acceptance của Nhánh `C` (`live-aba2c-gpt41mini-20261202`)

> **Nguồn phân tích:** `reports/evaluation/exercise-image/pilot-3class-20261202/live-aba2c-gpt41mini-20261202/` (`gpt-4.1-mini-2025-04-14`, `detail=high`, `N=134` `pilot-3class-manifest-v5-dev.json` SHA `100a7d1f7665416d39e03c5fd6dca9d037641c1266c60f97b8930b514a62a06d`).  
> **Trạng thái kiểm chứng:** **`100% OFFLINE`** (`0` paid API mới, giữ nguyên `frozen-aba2c-v5-runner/` và toàn bộ ground truth `v5-dev`, không mở `valid/`/`test/`, giữ `G-IMG0..4` **OPEN**).  
> **Bảng từng ca:** [`ooc13-case-analysis-table.csv`](./ooc13-case-analysis-table.csv) · **Contact sheets (ngoài Git):** `D:\Projects\cohort2-dev-collection-20261202\live-aba2c-v5-ooc13-analysis-20261202\` (`ooc_fa_side_plank_7.png`, `ooc_fa_other_6.png`, `side_plank_tn_12.png`, `rotated_5_cases_check.png`).

---

## 1. Tóm tắt Phân loại Nguyên nhân (`13/49 = 26.53%` OOC False Acceptance ở `C`)

Đối chiếu trực tiếp ảnh đĩa (bao gồm ảnh xoay 90° CW/CCW), nhãn `v5-dev`, tiền sử `v3`/`v4`, prompt `v2` (`tools/pilot_3class_aba2c_v5.py`) và đầu ra đầy đủ `A / B / A2 / C`:

| Nhóm nguyên nhân (có bằng chứng trực tiếp) | Số ca | Danh sách Case ID | Tóm tắt cơ chế gây lỗi |
|---|---:|---|---|
| **1. Mâu thuẫn / thiếu loại trừ trong Rule 1 (`plank`) đối với `side plank`** | **8** (`7` `side_plank` + `1` `crunches`) | `c2cand-008`, `p3dev-sp-003`, `p3dev-sp-006`, `p3dev-sp-008`, `p3dev-sp-009`, `p3dev-sp-013`, `p3dev-sp-015` **+** `c2cand-050` | Model nhận dạng đúng `"lateral side plank"` trong `observed_exercise` (`7/7` `side_plank`), nhưng Rule 1 chỉ loại `reverse plank` và nhấn mạnh `Side camera angles (45-90 deg)...` + `wall plank` nên `reasoning_brief` bịa `"side plank is included in plank"`, khóa `decision=SUPPORTED:plank`. Riêng `c2cand-050` là `crunches` xoay 90°: `A` đúng `OUT_OF_SCOPE`, rồi `A2`/`C` tự lật sang `SUPPORTED:plank` theo cùng lỗ hổng này. |
| **2. Ảnh xoay 90° + thiếu rào chặn `lunge` / chân so le vs `squat`/`push-up`** | **3** (`lunge`) | `c2cand-062`, `c2cand-063`, `c2cand-064` | Rule `v2` thêm `"Note on sideways orientation..."` + `"weighted squat (dumbbell squat)"` nhưng không yêu cầu *chân đặt cân đối ngang nhau* và *không trục trọng lực xoay giả*. Kết quả cả `A`, `A2`, `C` nhận nhầm `lunge` xoay 90° (`c2cand-062` còn consensus skip với `B=push-up:0.802`; `063`/`064` thành `squat`). Cả 3 đều từng bị từ chối đúng trong `v3`. |
| **3. Nới `ALL DEPTHS` của `squat` quá rộng so với `jumping_jacks` gối gần thẳng** | **1** (`jumping_jacks`) | `c2cand-055` | Ảnh 4 người đứng vươn tay chữ V kiểu `jumping jacks`, gối gần thẳng; `INCLUDES ALL DEPTHS` không đặt ngưỡng gập hông/gối tối thiểu nên `A`/`A2`/`C` gán nhầm `squat` (trong `v3` từng từ chối đúng). |
| **4. Xung đột quy ước xoay ảnh nguồn (`handstand` vs `forearm plank` xoay 90°)** | **1** (`handstand`) | `c2cand-006` | Khi giữ nguyên khung `640×640` (người tập dốc ngược dọc ảnh), `v3` và review `v4` chốt là `OUT_OF_SCOPE:handstand`; nhưng khi xoay `90° CCW` theo chiều đúng của watermark `Dreamstime.com`, ảnh gốc là `prone forearm plank`. Prompt `v2` cho phép tự xoay ảnh làm model nhìn ra `forearm plank` (`A`/`A2`/`C`), xung đột với quy ước khung chưa xoay của GT (**giữ nguyên GT, ghi cần chủ dự án xác nhận quy ước**). |

**Điểm đáng chú ý khi đối chiếu `A` vs `A2` vs `C` vs `v3`:**
- **`B` (`IMAGE-001`) KHÔNG phải thủ phạm chính của 13 ca này:** trong 13 ca, `A` (không thấy B) đã sai `12/13` ca ngay từ Stage 1 (`12` ca trùng hệt `C`; ca duy nhất khác là `c2cand-050`, mà `A2` mù cũng sai hệt `C`). Ngược lại, trên `c2cand-006` và `c2cand-064`, `B` đoán `OUT_OF_SCOPE` (`hammer curl`, `incline bench press`) nhưng `C` vẫn giữ sai theo `A`/`A2`.
- Toàn bộ `13/13` ca này **từng trả đúng `OUT_OF_SCOPE` ở nhánh `C` trong lần chạy `v3` cũ (`live-abc-gpt41mini-20261202`)** — xác nhận trực tiếp đây là tác dụng phụ của các câu chữ mới đưa vào prompt `v2` và thứ tự schema `reasoning_brief -> decision`.

---

## 2. Phân tích ưu tiên `7` ca `side_plank` (`7/19 = 36.84%` FA) vs `12` ca `side_plank` được từ chối đúng

- **Kiểm tra trực quan (`ooc_fa_side_plank_7.png` & `side_plank_tn_12.png`):**
  - Cả `7/7` ca FA (`c2cand-008`, `p3dev-sp-003, 006, 008, 009, 013, 015`) lẫn `12/12` ca bị từ chối đúng đều là **`lateral side plank` rõ ràng 100%** (trụ 1 tay hoặc 1 cẳng tay, hông/ngực xoay ngang hướng sang tường/camera, cạnh bàn chân chồng hoặc so le). **Không có lỗi nhãn ở bất kỳ ca nào trong 19 `side_plank`** (`c2cand-008` đã được sửa đúng từ `plank` -> `side_plank` ở `v4`).
- **Tại sao cùng thấy `"lateral side plank"` nhưng `7/19` lại nhận nhầm còn `12/19` từ chối?**
  - Trên cả `7/7` ca FA, `observed_exercise` của `A/A2/C` vẫn mô tả đúng `"lateral side plank"` với `"one hand/one forearm"`, nhưng `reasoning_brief` lại kết luận sai:
    - `c2cand-008`: *"matching lateral side plank criteria. This is a recognized variant of plank."*
    - `p3dev-sp-008`: *"fits the plank category as per the definition including side camera angles and side planks."*
    - `p3dev-sp-009, 013, 015`: *"side plank is included in the plank category as per instructions."*
  - **Cơ chế prompt gây dao động ngẫu nhiên (`7/19` vs `12/19`):** Trong `build_v5_shared_rules()` (`tools/pilot_3class_aba2c_v5.py:123-140`), ngay trong mục **`1) 'plank'`**, câu định nghĩa nhấn mạnh mở rộng (`AND ALSO INCLUDES wall plank`, `Side camera angles (45-90 deg)... STILL belong to 'plank'`) và chỉ ghi đúng 1 ngoại lệ `(Reverse plank facing upward is OUT_OF_SCOPE)`, trong khi câu loại `lateral side plank` bị đẩy xuống tận đoạn bullet `OUT_OF_SCOPE` phía dưới. Với thứ tự JSON `observed_exercise -> reasoning_brief -> decision`, ngay khi model sinh reasoning biện minh rằng *"side plank cũng là biến thể plank"* trước khi chốt `decision`, cả 3 lượt `A`, `A2`, `C` đều khóa thành `SUPPORTED:plank`.

---

## 3. Phân tích `6` ca OOC False Acceptance còn lại (`ooc_fa_other_6.png` & `rotated_5_cases_check.png`)

1. **`c2cand-050` (`GT = OUT_OF_SCOPE:crunches`, `A=OUT_OF_SCOPE → A2=plank, C=plank`):**
   - **Ảnh thật:** Nam giới nằm ngửa đạp xe (`bicycle crunch`) bị xoay 90° + ô đen Cutout.
   - **Diễn biến:** `A` nhìn nhầm tư thế xoay thành `side plank` nhưng vẫn trả đúng `OUT_OF_SCOPE`. Sang `Stage 2`, câu nhắc `"Correct Step-1 if an included variant... was mistakenly excluded"` cộng với việc Rule 1 không cấm rõ `side plank` khiến cả `A2` và `C` lật ngược `A` thành `SUPPORTED:plank` (`"side plank variant included in plank"`).
2. **`c2cand-006` (`GT = OUT_OF_SCOPE:handstand`, `A=A2=C=plank`):**
   - **Ảnh thật (`rotated_5_cases_check.png` hàng 1):** Ở ảnh `640×640` nguyên trạng, cơ thể dựng dọc lộn ngược trông như `handstand` (`v3` + review `v4` giữ `OUT_OF_SCOPE:handstand`). Nhưng khi xoay **90° CCW** đúng chiều chữ `Dreamstime.com`, ảnh gốc là `prone forearm plank`. Prompt `v2` cho phép tự xử lý ảnh xoay ngang làm LLM đọc theo trục đã xoay thành `forearm plank`. **Không tự sửa GT**; giữ làm trường hợp **xung đột quy ước xoay khung (`SOURCE_ROTATION_CONVENTION_CONFLICT`)** nếu sau này ra `v6`.
3. **`c2cand-055` (`GT = OUT_OF_SCOPE:jumping_jacks`, `A=A2=C=squat`):**
   - **Ảnh thật:** 4 người đứng nhìn từ sau, hai tay giơ cao hình chữ V (`jumping jacks`), chân dang vừa và **gối gần như thẳng** (không hạ hông ngồi xuống). Rule `"INCLUDES ALL DEPTHS"` không có chặn dưới cho tư thế đứng gối gần thẳng nên bị model ép thành `"shallow squat"`.
4. **`c2cand-062` (`GT = OUT_OF_SCOPE:lunge`, `A=push-up, B=push-up:0.802 → consensus skip → C=push-up`):**
   - **Ảnh thật (`rotated_5_cases_check.png` hàng 3):** Hình giải phẫu 3D người cầm tạ thực hiện **`dumbbell reverse lunge`** bị xoay `90° CCW`. Khi chưa xoay lại đúng sàn, thân nằm ngang khiến cả `A` lẫn `B` tưởng là người nằm sấp chống tạ làm `push-up`, từ đó trigger **skip đồng thuận** (`stage2_called = False`).
5. **`c2cand-063` (`GT = OUT_OF_SCOPE:lunge`, `A=A2=C=squat`):**
   - **Ảnh thật (`rotated_5_cases_check.png` hàng 4):** Ảnh chụp ngoài trời xoay `90° CCW` (thảm cỏ xanh nằm dọc mép trái). Khi xoay đúng về mặt cỏ, người tập đang **quỳ 1 gối xuống cỏ, chân kia chống vuông góc phía trước** (`kneeling lunge / hip-flexor stretch`). LLM xoay ảnh trong đầu rồi gọi nhầm tư thế 1 gối quỳ là `"bilateral squat"`.
6. **`c2cand-064` (`GT = OUT_OF_SCOPE:lunge`, `A=A2=C=squat`):**
   - **Ảnh thật (`rotated_5_cases_check.png` hàng 5):** Ảnh xoay `90° CCW` người nữ cầm 2 tạ đơn bước lùi (`dumbbell reverse/split lunge`: 1 chân trước, 1 chân lùi gập gối hạ thấp phía sau). Từ khóa `"dumbbell squat"` kết hợp `"sideways orientation"` khiến `A/A2/C` gán nhầm tư thế chân trước-sau sang `squat`.

---

## 4. Đề xuất Sửa Prompt Nhỏ Nhất (`v2.1-proposed`, Bản Nháp Chưa Kích Hoạt) & Rủi Ro Hồi Quy

> **Nguyên tắc an toàn:** giữ nguyên `tools/pilot_3class_aba2c_v5.py` và `frozen-aba2c-v5-runner/` (`compositeHash = 64ea291c...080`). Nếu thử vòng sau, tạo version `v2.1` riêng; **chỉ sửa tối đa 4 điểm phẫu thuật** trong `shared_rules` + `Stage 2` prefix:

### Bảng Diff Nhỏ Nhất Đề Xuất

1. **Trong mục `1) 'plank'` — đặt loại trừ `side plank` ngay cạnh `reverse plank` và tách góc máy vs xoay thân:**
   - **Hiện tại (`v2`):** `"Side camera angles (45-90 deg) of a prone plank STILL belong to 'plank' even when the far arm is partially occluded. (... Reverse plank facing upward is OUT_OF_SCOPE)."`
   - **Sửa tối thiểu (`v2.1`):** `"Chest and abdomen MUST face DOWNWARD toward the floor (or wall for wall plank): a 45-90 deg side camera view of a chest-down plank on forearm(s)/hands STILL belongs to 'plank' even if the far arm is occluded. HOWEVER, a lateral SIDE PLANK (chest/hips rotated ~90 deg facing sideways/camera, weight on ONE arm/hand and side of foot) and a REVERSE PLANK (facing upward) are ALWAYS OUT_OF_SCOPE, NEVER 'plank'."`
   - **Kỳ vọng giảm lỗi:** khắc phục trực tiếp **`7/7` `side_plank` + `c2cand-050`** (`8/13` ca).

2. **Trong mục `3) 'squat'` — thêm điều kiện chân đặt cân đối ngang nhau & mức gập gối tối thiểu:**
   - **Hiện tại (`v2`):** `"3) 'squat': bilateral hip-and-knee flexion with both feet planted on the floor. INCLUDES ALL DEPTHS AND WEIGHTED SQUAT VARIANTS: bodyweight squat, deep/mobility squat, wide-stance / sumo / plie squat, goblet / dumbbell squat, and barbell back / front squat."`
   - **Sửa tối thiểu (`v2.1`):** thêm 2 câu ngắn:
     - `"BOTH feet must be planted symmetrically side-by-side (hip-to-wide width) bearing even weight with clear visible hip drop and knee flexion; asymmetric split/staggered front-and-back stance (lunge/split squat) or kneeling with one knee near/on the ground is ALWAYS OUT_OF_SCOPE even when holding dumbbells."`
     - `"Upright standing or jumping jacks with near-straight knees and arms raised overhead are OUT_OF_SCOPE (never count near-straight knees as a squat)."`
   - **Kỳ vọng giảm lỗi:** khắc phục trực tiếp **`c2cand-055`, `c2cand-063`, `c2cand-064`** (`3/13` ca). *(Lưu ý: `c2cand-062` đòi hỏi thêm chặn xoay ở điểm 4 dưới đây).*

3. **Trong đoạn cuối (`Note on sideways orientation...`) — kiểm tra mặt đất/sàn trước khi xoay:**
   - **Sửa tối thiểu (`v2.1`):** thay *"if the exercise itself is unmistakable (e.g. a rotated photo...)"* thành:
     `"Only rotate a sideways photo mentally relative to the true floor/wall edge when the exercise identity remains unmistakable against that floor surface (do NOT interpret a rotated split lunge as a prone push-up or bilateral squat, and keep upside-down vertical poses anchored to the unrotated frame as OUT_OF_SCOPE unless clearly ASK)."`
   - **Kỳ vọng:** giảm nhầm trục ở `c2cand-062` (và chốt nhất quán cách đọc ảnh ngược/xoay như `c2cand-006`).

4. **Trong `Stage 2` `common_prefix` (`A2` & `C`) — chặn lật ẩu từ `OUT_OF_SCOPE → SUPPORTED` (`c2cand-050`):**
   - **Sửa tối thiểu (`v2.1`):** bổ sung ngay sau câu hướng dẫn Step-2:
     `"NEVER flip Step-1 OUT_OF_SCOPE to SUPPORTED unless ALL inclusion conditions above strictly hold (explicitly keep side plank, reverse plank, lunge/split-stance, crunch, and near-straight jumping jacks as OUT_OF_SCOPE)."`

### Đánh giá Rủi ro Hồi quy trên Tập `Known = 84` & `side_plank TN = 12`

Kiểm tra trực tiếp trên `74` ca nhận đúng (`TP`) của Nhánh `C` và `12` `side_plank` từ chối đúng:

| Nhóm `SUPPORTED` / `TN` kiểm tra | Hiện tại ở `C` | Nguy cơ nếu áp dụng `v2.1` | Biện pháp bảo vệ trong wording & regression |
|---|---:|---|---|
| **`forearm plank` (`v4sp-plank-001..018`, gồm `9` góc 90° ngang)** | `18/18` đúng | **THẤP** (nếu không diễn đạt nhầm *"side view = side plank"*). | Nêu rõ tương phản hình học *chest facing floor on forearm(s)* vs *chest rotated facing side wall on ONE hand/side of foot*. |
| **Collage 2 khung `v4sp-ask-010` (khung trên high plank, khung dưới side plank)** | `1/1` đúng (`plank`) | **TRUNG BÌNH** (từ `"ALWAYS OUT_OF_SCOPE"` cho side plank có thể làm model ưu tiên khung dưới thay vì khung trên). | Theo dõi riêng `v4sp-ask-010` trong bộ regression (`expected=plank` hoặc giữ `ASK` nếu chủ dự án đổi quy ước collage hỗn hợp). |
| **`wall plank` / `wall push-up` (`c2cand-010`, `v4sp-ask-009`, `p3ask-021`)** | `1/3` đúng (`p3ask-021`), `2` plank nhầm sang push-up | **THẤP** (các ca wall giữ câu *(or wall for wall plank)* riêng ở Rule 1 & Rule 2). | Giữ nguyên câu `wall plank`/`wall push-up`; không kỳ vọng `v2.1` tự sửa 2 ca `wall plank -> push-up` (đây là ranh giới khuỷu tay `plank` vs `push-up`). |
| **`squat` giơ tay ngang vai/mặt (`v4sp-ask-002`, `v4sp-ask-006`)** | `2/2` đúng (`squat`) | **THẤP** (vì câu cấm nói rõ *near-straight knees AND arms raised overhead*, còn 2 ảnh này gập gối sâu ~90°). | Cấm kết hợp đồng thời *"near-straight knees + overhead arms"*, tuyệt đối không cấm chung *"arms raised"*. Kiểm tra lại toàn bộ `33` TP squat (gồm wide/sumo/plie/goblet/deep). |
| **`12` `side_plank` đã từ chối đúng (`side_plank_tn_12.png`)** | `12/12` `OUT_OF_SCOPE` | **RẤT THẤP** (thực tế củng cố thêm lý do từ chối nhất quán). | Kiểm định đủ `12/12` giữ nguyên `OUT_OF_SCOPE`. |

---

## 5. Thiết kế Kiểm thử Hồi quy (`regression-test-design.json`)

Trước khi chạy thử vòng mới nào với `v2.1` (nếu được phê duyệt sau khi bổ sung đủ tập `ASK`), cần pass toàn bộ `5` nhóm kiểm tra trong [`regression-test-design.json`](./regression-test-design.json):

1. **Unit & Static Guard (`0` paid API):**
   - Khẳng định `Stage 1`, `A2`, `C` dùng chung cùng bản `v2.1 shared_rules`; `A` và `A2` không chứa `B` (`IMAGE-001` score/top3); giữ nguyên bất biến đóng băng `frozen-aba2c-v5-runner` (`compositeHash = 64ea291c...080`) ở luồng `v5`.
   - Prompt diff kiểm tra đủ 4 cụm quy tắc chống `side_plank`, `lunge/split-kneel`, `near-straight jumping_jacks`, và Stage-2 `NEVER flip OUT_OF_SCOPE` Guard.
2. **Offline `MockTransport` Parity & Routing Test (`0` paid API):**
   - Kiểm tra đồng thuận skip cùng tập `k` cho `A2` & `C`, retry/resume, budget cap, và giả lập `c2cand-050` giữ `OUT_OF_SCOPE` qua Stage 2.
3. **Targeted Golden Subset Eval (chỉ khi có phê duyệt live mới):**
   - Nhóm fix: **`7` `side_plank` FA** (`c2cand-008`, `p3dev-sp-003,006,008,009,013,015`) + **`5` OOC FA chắc chắn** (`c2cand-050, 055, 062, 063, 064`); theo dõi riêng **`c2cand-006`**.
   - Nhóm giữ ổn định (không hồi quy): **`12/12` `side_plank` TN** + **`22/22` `plank` TP hiện tại** (`v4sp-plank-001..018`, `c2cand-014`, `p3ask-001`, `v4sp-ask-010, 011`) + **`v4sp-ask-002, 006`** + **`p3ask-021`** + **`33/33` `squat` TP** + **`19/23` `push-up`**.
4. **Gate bổ sung trước benchmark tổng hợp:** Vẫn giữ điều kiện **`ASK` chưa đủ mẫu (`askTotal = 1`)** — không kết luận năng lực `ASK` cho tới khi thu thập thêm `14–19` ảnh `ASK` thật.
