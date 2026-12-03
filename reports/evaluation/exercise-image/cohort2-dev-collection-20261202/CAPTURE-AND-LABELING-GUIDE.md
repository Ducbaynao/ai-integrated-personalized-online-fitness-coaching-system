# Hướng Dẫn Chụp & Gán Nhãn Cohort 2 Dev (`IMAGE-001-tax-v2-proposed`)

> **Phạm vi:** Hướng dẫn thu thập **Cohort 2 Dev** (`280` ảnh mục tiêu: `220` Known 22 lớp + `40` OOC + `20` Ambiguous/Unreadable). **Chưa** thu thập hoặc mở **Verification Holdout**.  
> **Quy tắc bất biến:** **Không** dùng dự đoán `IMAGE-001` hoặc `H1` làm ground truth; **không** đưa tên thật/email/SĐT/link cá nhân vào manifest/report công khai; giữ `H1` và `IMAGE-001` nguyên trạng.

---

## 1. Phân biệt rõ mức xác nhận ranh giới theo taxonomy hiện tại

| Ký hiệu trạng thái | Ý nghĩa | Lớp áp dụng hiện tại |
|---|---|---|
| `USER_CONFIRMED_BOUNDARY_ON_70_PILOT` | Ranh giới đã được user confirm trên pilot 70 ảnh (`AI review + user confirmation`, **chưa phải 2 chuyên gia độc lập**) | `plank`, `squat`, `OUT_OF_CATALOG:side_plank`, `child_pose`, `cobra_pose`, `superman` |
| `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` | **CHƯA ĐƯỢC CHUYÊN GIA XÁC NHẬN** — đề xuất dev cần 2 chuyên gia thể hình rà soát & chốt trước khi đóng băng | **20 lớp Known còn lại** + toàn bộ cặp biến thể gym gần danh mục (`dumbbell/cable fly`, `lunges`, `glute bridge`, `chin-up`, `machine chest press`, `dumbbell curl`, ...) |

---

## 2. Quy chuẩn chụp / chọn ảnh & chống rò rỉ đáp án

1. **Định dạng & tỷ lệ tự nhiên:** JPEG hoặc PNG `<= 10 MB`, giữ tỷ lệ gốc điện thoại (`3:4`, `4:3`, `9:16`, `16:9`). **Cấm** `640×640 Stretch` hoặc dán khung sáng nhân tạo kiểu Roboflow.
2. **Độ đa dạng bắt buộc:** nhiều người tập (`person_code` ẩn danh riêng), nhiều góc (chính diện, chếch 45°, ngang trái/phải, hơi cao), bối cảnh gym thực tế & tại nhà, trang phục sáng/tối.
3. **Không lộ đáp án:** tên file không cần giữ tên bài tập làm gợi ý cho model; loại bỏ ảnh có chữ/caption/watermark in tên bài tập.
4. **Quyền xử lý (`consent_reference`) & ẩn danh:** mọi `person_code` phải có dòng tương ứng trong `private-metadata/person-consent-registry.csv` (lưu **ngoài Git**). Manifest và report chỉ ghi `person_code` ẩn danh (`P001`, `P002`, ...) và mã `consent_reference`, tuyệt đối không ghi tên thật/tài khoản.
5. **Nhóm nguồn (`source_group`) đi cùng nhau:** nhiều frame từ cùng video hoặc cùng buổi chụp hoặc cặp ảnh lật gương (`dHash <= 6`) phải dùng chung `source_group` và **bắt buộc đi cùng nhau** khi chia tập (`dev` vs `holdout`).

---

## 3. Bảng ranh giới 22 lớp Known & đánh dấu mức xác nhận chuyên gia

| # | Thư mục / Nhãn chuẩn | Đợt | Trạng thái xác nhận ranh giới | Định nghĩa & điểm phân biệt | Loại trừ bắt buộc |
|---:|---|---|---|---|---|
| 1 | `known/barbell-biceps-curl/` (`barbell biceps curl`) | WAVE_2 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Cuốn tay trước bằng thanh đòn thẳng hoặc thanh EZ với lòng bàn tay ngửa (supinated). | hammer curl; dumbbell supinated curl / cable curl / preacher curl (cần specialist chốt ranh giới OOC). |
| 2 | `known/bench-press/` (`bench press`) | WAVE_2 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Đẩy ngực trên ghế phẳng (~0 độ) thấy rõ lưng ghế phẳng. | incline/decline bench press; floor press / machine chest press (cần specialist chốt OOC hay gộp); góc che độ nghiêng ghế -> ASK. |
| 3 | `known/chest-fly-machine/` (`chest fly machine`) | WAVE_2 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Ngồi máy ép ngực (pec-deck / machine fly). | dumbbell fly, cable fly (OOC). |
| 4 | `known/deadlift/` (`deadlift`) | WAVE_2 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Conventional hoặc sumo deadlift: tạ đặt sàn hoặc gối gập sâu ngang đùi dưới/ống chân dưới. | romanian deadlift (RDL), kettlebell swing, good morning. |
| 5 | `known/decline-bench-press/` (`decline bench press`) | WAVE_2 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Đẩy ngực trên ghế dốc đầu xuống thấp hơn hông, thấy rõ độ dốc. | flat bench press; góc che độ nghiêng -> ASK. |
| 6 | `known/hammer-curl/` (`hammer curl`) | WAVE_2 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Cuốn tay trước bằng tạ đơn cầm trung tính (lòng bàn tay hướng vào thân/nhau). | barbell biceps curl, dumbbell supinated curl. |
| 7 | `known/hip-thrust/` (`hip thrust`) | WAVE_3 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Lưng trên tựa ghế đẩy hông lên (thường có thanh đòn/tạ đặt hông). | glute bridge nằm sàn không tựa ghế (OOC). |
| 8 | `known/incline-bench-press/` (`incline bench press`) | WAVE_2 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Đẩy ngực trên ghế dốc lên (~15-45 độ) nhìn rõ độ dốc lưng ghế. | flat bench press, shoulder press ngồi thẳng ~90 độ; góc che độ nghiêng -> ASK. |
| 9 | `known/lat-pulldown/` (`lat pulldown`) | WAVE_2 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Ngồi máy kéo cáp xô từ trên xuống. | pull up, seated cable row. |
| 10 | `known/lateral-raise/` (`lateral raise`) | WAVE_3 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Nâng tạ giang hai tay ngang vai. | front raise (OOC), shoulder press. |
| 11 | `known/leg-extension/` (`leg extension`) | WAVE_3 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Ngồi máy đá duỗi gối tập đùi trước. | leg curl, leg press (OOC). |
| 12 | `known/leg-raises/` (`leg raises`) | WAVE_3 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Treo xà/tựa cẳng tay hoặc nằm sàn nâng thẳng hai chân (specialist chốt phạm vi hanging vs lying). | crunch, russian twist. |
| 13 | `known/plank/` (`plank`) | WAVE_1 | ✅ `USER_CONFIRMED (70-pilot)` | Cơ thể nằm sấp (prone), mặt/ngực/bụng/mũi chân hướng xuống sàn, thân thẳng giữ tĩnh trên 2 cẳng tay (forearm) hoặc 2 bàn tay (static high plank); gồm cả góc ngang che khuất một phần tay xa. | side plank (OOC), push-up (khuỷu gập/đẩy), cobra pose, child pose, superman. |
| 14 | `known/pull-up/` (`pull up`) | WAVE_2 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Treo toàn thân trên xà đơn kéo người lên (overhand/pronated; chin-up supinated cần specialist chốt quy ước). | lat pulldown, inverted row. |
| 15 | `known/push-up/` (`push-up`) | WAVE_1 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Nằm sấp chống 2 bàn tay, khuỷu tay gập hoặc đang ở biên độ hạ/đẩy ngực rõ rệt. | forearm plank, static high plank rõ; nếu static high plank vs push-up không phân biệt được -> AMBIGUOUS (ASK). |
| 16 | `known/romanian-deadlift/` (`romanian deadlift`) | WAVE_2 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Hip hinge với gối gần thẳng/gập rất nhẹ, hông đẩy sau, tạ giữ lơ lửng giữa đùi và ống chân. | conventional/sumo deadlift, good morning. |
| 17 | `known/russian-twist/` (`russian twist`) | WAVE_3 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Ngồi giữ thân ngả sau xoay thân hai bên (có hoặc không tạ). | bicycle crunch (OOC), sit-up. |
| 18 | `known/shoulder-press/` (`shoulder press`) | WAVE_3 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Đẩy tạ qua đầu theo phương thẳng đứng (barbell/dumbbell/machine, ngồi tựa thẳng hoặc đứng). | incline bench press, lateral raise. |
| 19 | `known/squat/` (`squat`) | WAVE_1 | ✅ `USER_CONFIRMED (70-pilot)` | Gập hông/gối hai chân cân bằng; gồm bodyweight squat, goblet/dumbbell squat và barbell back/front squat. | lunges, split squat, leg press, wall sit (OOC). |
| 20 | `known/t-bar-row/` (`t bar row`) | WAVE_3 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Kéo thanh T-bar hoặc landmine gắn một đầu. | bent-over barbell/dumbbell row, seated cable row (OOC). |
| 21 | `known/tricep-dips/` (`tricep dips`) | WAVE_2 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Chống tay trên xà kép hoặc mép ghế hạ thân gập khuỷu. | tricep pushdown, push-up. |
| 22 | `known/tricep-pushdown/` (`tricep pushdown`) | WAVE_2 | ⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)** | Đứng kéo thanh/dây cáp từ trên xuống duỗi khuỷu tay sau. | tricep dips, overhead tricep extension (OOC), lat pulldown. |

---

## 4. Quy chuẩn Out-of-Catalog (`OUT_OF_CATALOG`) & `ASK` (`AMBIGUOUS` / `UNREADABLE`)

### A. `OUT_OF_CATALOG` (`ooc/`, mục tiêu `40` ảnh)
- **Bắt buộc `side_plank` (`ooc/side-plank/`, mục tiêu `15`):** thân & hông xoay nghiêng sang một bên tì trên 1 cẳng tay hoặc 1 bàn tay. Tuyệt đối **không** gộp vào `plank`.
- **Các bài gym gần 22 danh mục (`ooc/gym-near-variants/`, mục tiêu `25`):** `lunges / split squat`, `leg press / wall sit`, `dumbbell / cable fly`, `floor / machine chest press`, `kettlebell swing / good morning`, `glute bridge / back extension`, `dumbbell / cable / preacher curl`, `chin-up / inverted row`, `seated cable / bent-over row`, `bicycle crunch / mountain climber`. Lưu ý các ranh giới `machine chest press`, `chin-up`, `dumbbell supinated curl` đang là ⚠️ **`PROPOSED_DEV_ONLY — CHƯA CHUYÊN GIA XÁC NHẬN`**.

### B. `AMBIGUOUS` / `UNREADABLE` cần `ASK` (`ambiguous-unreadable/`, mục tiêu `20` ảnh)
- Chỉ xếp vào nhóm này khi động tác **có thể** là bài tập trong hoặc gần danh mục nhưng **thiếu bằng chứng hình ảnh** để khẳng định: `motion-blur-low-light` (4), `heavy-occlusion` (4), `hidden-bench-angle` (3 — ảnh chính diện không thấy độ nghiêng ghế bench), `high-plank-vs-pushup-unclear` (3), `extreme-crop` (2), `multi-person-conflicting` (2), `collage-multi-frame` (2).

---

## 5. Quy trình gán nhãn mù 2 chuyên gia & chính sách provenance `UNKNOWN`

1. Dùng giao diện offline `review/cohort2-intake-review-ui.html` (hoặc CSV mẫu) **ẩn toàn bộ dự đoán `IMAGE-001` và `H1`**.
2. **Reviewer 1** và **Reviewer 2** (hai người am hiểu thể hình độc lập) chọn `evaluability` + `ground_truth`; mọi ca bất đồng phải qua **Adjudicator (trọng tài)** và ghi rõ lý do.
3. **Kiểm tra nguồn train & khai báo provenance:** khi `scan-intake` không có manifest ảnh gốc của tập train `IMAGE-001`, hệ thống tự động gán `train_provenance_status = "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST"`. **Không được tuyên bố đã loại hết trùng nguồn** nếu chưa đối chiếu được với toàn bộ dữ liệu train.
