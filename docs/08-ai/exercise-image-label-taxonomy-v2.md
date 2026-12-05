# Taxonomy Nhãn Nhận Diện Bài Tập Từ Ảnh (`IMAGE-001-tax-v2-proposed`)

- **Phiên bản:** `IMAGE-001-tax-v2-proposed` (Ngày soạn: `02/12/2026`)
- **Trạng thái:** **ĐỀ XUẤT THỬ NGHIỆM DEV — KHÔNG PHẢI TAXONOMY SẢN PHẨM ĐÃ PHÊ DUYỆT HOẶC ĐỦ 22 LỚP DUAL-REVIEW.**
- **Tài liệu liên quan:** [roadmap](../08-ai/exercise-image-recognition-roadmap.md) · [phân tích 5 ca OOC](../reports/evaluation/exercise-image/external-dev-pilot-20261202-v2-reviewed/ooc-false-acceptance-analysis-20261202/ooc-5-cases-analysis.md) · [tracker](../07-development/exercise-image-recognition-progress.md).

---

## 1. Phân biệt rõ nguồn gốc & mức độ xác nhận của từng quy ước

| Mức xác nhận | Phạm vi áp dụng | Bằng chứng hiện có | Ghi chú bắt buộc |
|---|---|---|---|
| **Định nghĩa đã được người dùng xác nhận trên tập `v2-reviewed` (`USER_CONFIRMED_BOUNDARY_ON_70_PILOT`)** | `plank` (15 ca), `squat` (15 ca), `OUT_OF_CATALOG:side_plank` (10 ca), `OUT_OF_CATALOG:child_pose` (10 ca), `OUT_OF_CATALOG:cobra_pose` (10 ca), `OUT_OF_CATALOG:superman` (10 ca) | `70/70` `AGREE` tại [review-and-authorization-receipt.json](../../reports/evaluation/exercise-image/external-dev-pilot-20261202-v2-reviewed/review-and-authorization-receipt.json) (CSV SHA `fed01453...bf891`) | Là xác nhận `AI review + user confirmation`; **không** xác lập hai chuyên gia độc lập. Xác nhận ranh giới: forearm/high prone **`plank`** thuộc danh mục; **`side_plank`**, **`child_pose`**, **`cobra_pose`**, **`superman`** là `OUT_OF_CATALOG`, **không** gộp vào `plank` hay `push-up`. Với `squat`, cả bodyweight squat lẫn weighted squat đều giữ nhãn `squat`. |
| **Quy ước đề xuất cho thí nghiệm dev (`PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW`)** | 20 lớp còn lại trong 22 nhãn bundle + ranh giới các bài tạ/máy/thảm dễ nhầm + quy tắc `UNKNOWN_OUT_OF_CATALOG` vs `AMBIGUOUS_DEFER` | Đối chiếu mã nguồn `IMAGE-001`, kết quả `internal-pilot-20261201` và phân tích 5 ca OOC | **Chưa** có dữ liệu `external-dev` phủ đủ 20 lớp này và **chưa** được 2 chuyên gia độc lập phê duyệt; dùng thống nhất giữa baseline `A-v2` và `P2` trong thí nghiệm `dev` sắp tới. |

---

## 2. Quy tắc phân định ranh giới `plank` / `side plank` và các cụm dễ nhầm

### A. Cụm chống sàn / core (`plank` vs `push-up` vs OOC)

| Nhãn chuẩn / Trạng thái | Nguồn xác nhận | Định nghĩa nhận diện hình ảnh | Loại trừ bắt buộc (KHÔNG được gán vào nhãn này) |
|---|---|---|---|
| **`plank`** (`KNOWN_IN_CATALOG`) | Đã xác nhận trên `v2-reviewed` (cùng nguồn `train/`) | Cơ thể **nằm sấp (prone)**, đối xứng hai bên qua trục cột sống, mặt hướng xuống sàn, giữ thân thẳng trên **hai cẳng tay** (forearm plank) hoặc **hai bàn tay** (high plank tĩnh). | **KHÔNG** gồm **`side plank`** (nằm nghiêng 1 tay/cẳng tay), **KHÔNG** gồm **`push-up`** (khuỷu tay gập hạ ngực rõ rệt hoặc đang đẩy lên/xuống), `cobra pose`, `child's pose`, `superman`. |
| **`push-up`** (`KNOWN_IN_CATALOG`) | `PROPOSED_DEV_ONLY` | Nằm sấp (prone), hai bàn tay chống sàn, khuỷu tay gập hoặc thân ở biên độ đẩy/hạ ngực. | Không gộp **forearm plank**, **high plank tĩnh hoàn toàn** (nếu không rõ tĩnh vs đẩy → ưu tiên `AMBIGUOUS_DEFER`), **side plank**, hoặc yoga **cobra/child's pose**. |
| **`OUT_OF_CATALOG:side_plank`** | Đã xác nhận trên `v2-reviewed` | Cơ thể **nghiêng sang một bên**, chỉ tì bằng **một** cẳng tay hoặc **một** bàn tay, hông xoay ngang (tay còn lại chống hông hoặc giơ thẳng lên). | Bắt buộc trả **`UNKNOWN_OUT_OF_CATALOG`**, tuyệt đối **không** gán `plank` dù `IMAGE-001` gợi ý `plank`. |
| **`OUT_OF_CATALOG:child_pose` / `cobra_pose` / `superman`** | Đã xác nhận trên `v2-reviewed` | Tư thế yoga Child's Pose (gối gập ngồi gót, gập thân), Cobra/Upward Dog (hông chạm/sát sàn, ưỡn ngực ngẩng đầu), Superman (nằm sấp nhấc tay chân khỏi sàn). | Bắt buộc trả **`UNKNOWN_OUT_OF_CATALOG`**. |

### B. Các cụm 22 nhãn còn lại dễ nhầm (`PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW`)

| Cụm | Nhãn trong 22 lớp | Điểm phân biệt chính | Ngoài danh mục gần nhất (`UNKNOWN_OUT_OF_CATALOG`) |
|---|---|---|---|
| **Squat** | `squat` *(đã xác nhận gồm cả bodyweight squat trên `v2-reviewed`)* | Hạ hông gập gối hai chân song song/mở nhẹ, cả bodyweight squat, goblet/dumbbell squat, hoặc barbell back/front squat. | `lunges`, `split squat`, `leg press`, `wall sit` |
| **Bench press (3 góc ghế)** | `bench press` / `incline bench press` / `decline bench press` | Dựa theo **độ nghiêng lưng ghế** so với mặt sàn: phẳng (`~0°`) → `bench press`; dốc đầu cao (`~15–45°`) → `incline bench press`; dốc đầu thấp → `decline bench press`. Nếu góc camera trực diện không thấy độ nghiêng ghế → **`AMBIGUOUS_DEFER` (`ASK`)**. | `floor press`, `chest dip`, `dumbbell/machine chest press` *(lưu ý: nếu dụng cụ là máy ngồi đẩy ngực khác tạ đòn/tạ đơn ghế, cân nhắc `UNKNOWN` trừ khi specialist chốt gộp)* |
| **Hinge** | `deadlift` vs `romanian deadlift` | `deadlift` (conventional/sumo): tạ đặt sàn hoặc gối gập sâu ngang đùi dưới; `romanian deadlift`: gối gần thẳng/gập nhẹ, hông đẩy sau, tạ giữ lơ lửng giữa đùi–ống chân. | `kettlebell swing`, `good morning`, `back extension` |
| **Biceps curl** | `barbell biceps curl` vs `hammer curl` | `barbell biceps curl`: cầm thanh đòn (thẳng/EZ) lòng bàn tay ngửa (supinated); `hammer curl`: cầm tạ đơn lòng bàn tay hướng vào nhau (neutral grip). | `dumbbell supinated curl`, `cable curl`, `preacher curl` *(nếu thiếu bằng chứng loại thanh/grip → `ASK` hoặc `UNKNOWN` theo xác nhận specialist)* |
| **Vertical pull** | `lat pulldown` vs `pull up` | `lat pulldown`: ngồi ghế kéo thanh cáp từ trên xuống; `pull up`: treo toàn thân kéo người lên xà đơn. | `chin-up` (cần chốt quy ước), `inverted row` |
| **Chest fly / Tricep** | `chest fly machine` vs `tricep dips` vs `tricep pushdown` | `chest fly machine`: ngồi máy pec deck/ép ngực; `tricep pushdown`: đứng kéo cáp/thanh xuống duỗi khuỷu; `tricep dips`: chống xà kép/ghế hạ thân gập khuỷu. | `dumbbell fly`, `cable fly` (nếu không phải máy pec deck → `UNKNOWN_OUT_OF_CATALOG`), `overhead tricep extension` |
| **Các lớp còn lại** | `hip thrust`, `lateral raise`, `leg extension`, `leg raises`, `russian twist`, `shoulder press`, `t bar row` | `hip thrust` (lưng tựa ghế đẩy hông); `lateral raise` (giang tay ngang); `leg extension` (ngồi máy đá đùi trước); `leg raises` (nằm/treo nâng thẳng chân); `russian twist` (ngồi xoay thân); `shoulder press` (đẩy vai qua đầu); `t bar row` (kéo thanh T-bar/landmine). | `glute bridge` (nằm sàn không tựa ghế), `bent-over barbell/dumbbell row`, `seated cable row`, `crunch`, `front raise` |

---

## 3. Quy tắc quyết định `PREDICT` vs `UNKNOWN_OUT_OF_CATALOG` vs `AMBIGUOUS_DEFER`

1. **`PREDICT` (một trong 22 nhãn chuẩn):** Chỉ chọn khi ảnh nhìn rõ động tác, người tập chính xác định được và bài tập khớp định nghĩa chuẩn của đúng 1 nhãn trong 22 lớp. **Cấm ép gán biến thể ngoài danh mục vào nhãn gần nhất** (ví dụ: `side plank` tuyệt đối không gán `plank`).
2. **`UNKNOWN_OUT_OF_CATALOG` (`ABSTAIN_UNKNOWN`):** Dùng khi động tác rõ ràng nhưng **không** nằm trong 22 lớp (kể cả biến thể gần như `side plank`, yoga `child's pose` / `cobra pose` / `superman`, `lunges`, `dumbbell fly`, hoặc ảnh không phải tập luyện).
3. **`AMBIGUOUS_DEFER` (`ASK`):** Dùng khi động tác **có thể** thuộc 22 lớp nhưng ảnh thiếu bằng chứng phân biệt (bị che khuất, quá mờ, cắt khung hình, có nhiều người tập khác bài, ảnh ghép nhiều góc, hoặc góc chụp không thấy độ nghiêng ghế giữa `bench press` / `incline` / `decline`).
4. **Quy tắc riêng khi nhận gợi ý `IMAGE-001` ở bước Reconcile (P2):** `IMAGE-001` là bộ phân loại **closed-set 22 lớp** luôn ép chọn 1 nhãn trong 22 lớp và **không có lớp `UNKNOWN`**. Do đó điểm softmax cao trên `plank` hoặc `push-up` **không phải bằng chứng** loại trừ `OUT_OF_CATALOG`.
