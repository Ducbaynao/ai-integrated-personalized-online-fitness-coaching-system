# Phân Tích Offline Kết Quả Pilot A / B / C — `live-abc-gpt41mini-20261202` (`N = 105`, `0` Paid API Mới)

> **Nguồn chứng cứ gốc (giữ nguyên toàn vẹn, không chỉnh sửa):**  
> - Kết quả chạy: [reviewed-results.md](../live-abc-gpt41mini-20261202/reviewed-results.md) · [summary.json](../live-abc-gpt41mini-20261202/summary.json) · [verification.json](../live-abc-gpt41mini-20261202/verification.json) · [a_predictions.jsonl](../live-abc-gpt41mini-20261202/a_predictions.jsonl) · [c_predictions.jsonl](../live-abc-gpt41mini-20261202/c_predictions.jsonl)  
> - Baseline CPU B: [offline-baseline-image001-v3/summary.json](../offline-baseline-image001-v3/summary.json) · [predictions.jsonl](../offline-baseline-image001-v3/predictions.jsonl)  
> - Cấu hình & schema đã đóng băng: [frozen-runner-config.json](../frozen-abc-runner/frozen-runner-config.json) · [Taxonomy 3 bài](../../../../docs/08-ai/exercise-image-label-taxonomy-3class-pilot.md)  
> - Bảng dữ liệu từng ca đi kèm: [case-analysis-table.csv](case-analysis-table.csv) · [case-analysis-table.json](case-analysis-table.json)  
> - **Contact sheets ảnh gốc ngoài Git:** `D:\Projects\cohort2-dev-collection-20261202\live-abc-error-analysis-20261202\` (`sheet-01`..`sheet-05`)  
> - **Ràng buộc:** `0` API call mới, không train lại, không mở `valid/`/`test/`, không sửa policy sản phẩm; **`G-IMG0..4` giữ OPEN**.

---

## 1. Tóm tắt phát hiện chính từ kiểm tra trực quan ảnh thật & đầu ra A / B / C

Trên **`live-abc-gpt41mini-20261202`** (`gpt-4.1-mini-2025-04-14`, `detail=high`, `N = 105`: `66` Known / `39` OOC / `0` ASK):
- **Arm A:** `33/66 (50.00%)` Known (`plank 0/14`, `push-up 20/23`, `squat 13/29`), `0/39` OOC FA.
- **Arm B (`IMAGE-001` CPU v3):** `10/66 (15.15%)` Known (`plank 0/14`, `push-up 10/23`, `squat 0/29`), `22/39 (56.41%)` OOC FA (`side_plank 11/15`).
- **Arm C (`C-vision`):** `36/66 (54.55%)` Known (`plank 0/14`, `push-up 22/23`, `squat 14/29`), `0/39` OOC FA (`+4.55 pp` vs A: sửa đúng `4`, làm sai `1`, `2` đổi vẫn sai).

Kiểm tra trực quan **toàn bộ `14/14` ảnh `plank`**, **`15/15` ảnh `squat` C sai** (đối chiếu với `14` ca `squat` C đúng), **`4` ca C sửa đúng**, **`1` ca C làm sai**, **`2` ca C đổi vẫn sai**, và **`1` ca `push-up` sai còn lại** cho thấy **4 sự thật cốt lõi**:

1. **`plank = 0/14` trước hết là sự cố tạp chất dữ liệu & thiếu `forearm plank` chuẩn (`11/14` nhãn/biên giới + `2/14` vùng xám tĩnh + `1/14` lỗi prompt):**
   - Trong `14` ca mang nhãn `plank`, **`0/14` ảnh là `forearm plank` chuẩn**.
   - Tới **`9/14` ảnh nhìn bằng mắt rõ ràng KHÔNG PHẢI `prone plank`**: **`4` ca là `side_plank` (`c2cand-004, 007, 008, 012`)**, **`2` ca yoga (`c2cand-005` Upward Plank / Purvottanasana, `c2cand-011` tư thế yoga nằm úp/kéo giãn)**, **`2` ca trồng chuối / cân bằng tay dọc (`c2cand-006, c2cand-013`)**, **`1` ca `bird-dog` (`c2cand-009`)**. Ở tất cả `9/9` ca này, cả `A` và `C` đều mô tả đúng bản chất và từ chối sang `OUT_OF_SCOPE`!
   - **`2/14` ca** ở biên giới taxonomy chưa chốt (`c2cand-003`: **`reverse plank` ngửa mặt** dù CSV có cờ `EDIT_LABEL` nhưng giữ `plank`; `c2cand-010`: **`wall plank / wall push-up`**).
   - **`2/14` ca (`c2cand-002`, `c2cand-014`)** là thế nằm sấp chống thẳng tay ở vùng xám tĩnh `high plank` vs `top of push-up` (cả A lẫn B ra `push-up` → **consensus skip**, cần 2 chuyên gia chốt quy chuẩn).
   - **Chỉ duy nhất `1/14` ca (`p3ask-001`) là ảnh `high plank` rõ ràng** (tr diagram Verywell ghi thẳng `"PLANK POSE"`), và **bị prompt từ chối nhầm**: Stage-2 `C` literally trích luật rút gọn sai trong prompt C rằng *"considered OUT_OF_SCOPE as per the rule that only side-profile prone planks belong to 'plank'"*.

2. **`15` ca `squat` C sai tách rõ thành lỗi Prompt/Schema (`4` ca rõ 100%) vs ảnh yếu/mờ/xoay/tĩnh mơ hồ (`9` ca) vs tác động tiêu cực từ Reconcile/B (`2` ca chính + `p3ask-004`):**
   - **Lỗi Prompt/Schema chắc chắn (`4` ca ảnh squat rõ nét):** `c2cand-038` (`deep squat`), `c2cand-040` (`wide stance / plié / sumo squat` — taxonomy đã cho phép nhưng Prompt A & C bỏ sót cụm này), `p3ask-013` (C tự bịa luật `"squat without weights"` vì Prompt C quên nhắc dumbbell/barbell squat), và **`c2cand-042` — lỗi thứ tự trường JSON Schema**: trong `out_of_scope_detail`, cả A & C viết nguyên văn *"Therefore, the correct decision is SUPPORTED with predicted_label squat"*, nhưng do `"decision"` nằm đầu [PILOT_3CLASS_RESPONSE_SCHEMA](../../../../tools/pilot_3class.py#L1885-L1925) nên model đã lỡ xuất `"OUT_OF_SCOPE"` trước khi tự sửa trong phần giải thích!
   - **Ảnh yếu / thiếu bằng chứng / frame đứng / xoay 90° (`9` ca):** `c2cand-031` (frame đứng thẳng hoàn toàn, không gập gối/hông), `c2cand-041` (ảnh xoay 90° có mini-band giống tư thế nằm/ngồi nâng chân, cần reviewer kiểm lại), `c2cand-043` & `c2cand-044` (góc tĩnh cầm 2 tạ hai bên đùi — giao thoa thị giác giữa `dumbbell squat` và `dumbbell deadlift`), `p3ask-004` (motion blur; C sửa A từ `OUT_OF_SCOPE` sang `ASK` nhưng chưa dám chốt `squat`), `p3ask-008` (camera xa trên cao, trông như ngồi sàn), `p3ask-010` (nhỏ/tối/gập gối nông — vùng chưa chốt `quarter squat`), `p3ask-023` (xoay 90° nhỏ mờ), `p3ask-024` (xoay 90° tối, xa, gần như đứng thẳng).

3. **Bằng chứng về giá trị riêng của `IMAGE-001 B` trong `4` ca C sửa đúng vs `1` ca C làm sai (`+ 1` ca C kéo `ASK` thành `OUT_OF_SCOPE`):**
   - Trong toàn bộ **`33` ca Known mà `A` sai**, **`B` chỉ đoán đúng đúng `1/33` ca (`c2cand-023`)**, sai **`32/33` ca**!
   - Trong **`4` ca C sửa đúng A**: **`3/4` ca (`c2cand-015`, `c2cand-067`, `p3ask-011`) có B đoán SAI hoàn toàn** (`tricep dips`, `deadlift`, `leg extension`), tức C tự sửa nhờ **lượt LLM thứ 2 / prompt Stage 2**, KHÔNG nhờ thông tin đúng từ `IMAGE-001`. Chỉ **`1/4` ca (`c2cand-023`)** B đoán đúng `push-up (0.9995)` trên ảnh vùng xám tĩnh `high plank vs top-of-push-up`, nhưng ca này lại bị **confounded** với việc Prompt C bỏ câu ép `high plank vs top-of-push-up => ASK`.
   - Ngược lại, ở **`p3ask-014`** (ảnh `squat` tối đen mà A xử lý `ASK` chuẩn), **`B` đoán sai `russian twist (0.9395)` và kéo C từ `ASK` sang `OUT_OF_SCOPE` với `observed_exercise = "russian twist"`**! Và ở **`p3ask-002`** (ca duy nhất C làm sai so với A: `squat -> ASK`), bất đồng từ `B = t bar row (0.6157)` kích hoạt Stage 2 làm C dao động sang `ASK`.

---

## 2. Phân loại nguyên nhân có bằng chứng (Tổng hợp 30 ca C sai + 4 ca C sửa đúng)

> Ký hiệu nguyên nhân theo 5 nhóm yêu cầu (**không ép ca mờ/nhiều yếu tố vào 1 kết luận giả**; các ca đa yếu tố hoặc cần kiểm tra chéo ghi rõ `secondary_causes` và `confidence`):  
> - `LABEL_OR_TAXONOMY_INCONSISTENCY`: Nhãn nguồn/review hoặc taxonomy chưa nhất quán.  
> - `STATIC_IMAGE_INSUFFICIENT_EVIDENCE`: Ảnh tĩnh thiếu bằng chứng phân biệt (mờ, tối, xa, xoay 90°, tĩnh không có nhịp).  
> - `PROMPT_FALSE_REJECTION`: Prompt hoặc thứ tự JSON schema khiến LLM từ chối nhầm bài được hỗ trợ.  
> - `IMAGE001_MISLEADING_SUGGESTION`: `IMAGE-001` (`B`) đưa gợi ý top-1/top-3 sai hoặc kéo lệch Reconcile.  
> - `RECONCILE_FIX_OR_MISS`: Cơ chế Reconcile (consensus skip sai / lượt 2 sửa đúng / lượt 2 làm hỏng hoặc bỏ lỡ).

| Tập con | Tổng | `LABEL_OR_TAXONOMY` (chính) | `STATIC_INSUFFICIENT` (chính) | `PROMPT_FALSE_REJECTION` (chính) | `IMAGE001_MISLEADING` (chính) | `RECONCILE_FIX_OR_MISS` (chính) | Ca ghi `UNCERTAIN` |
|---|---:|---:|---:|---:|---:|---:|---:|
| **`plank` (14/14 C sai)** | **14** | **13** (`9` sai rõ ràng + `2` biên giới + `2` vùng xám high-plank/push-up) | 0 (là yếu tố phụ trên `2` ca high-plank) | **1** (`p3ask-001`) | 0 (phụ trên `5` ca: B ra `push-up`/`pull up`) | 0 (phụ trên `2` ca skip `c2cand-002, 014`) | **2** (`c2cand-002, 014`) |
| **`squat` C sai (15/29)** | **15** | **2** (`c2cand-031`, `c2cand-041`) | **7** (`c2cand-043, 044`, `p3ask-004, 008, 010, 023, 024`) | **4** (`c2cand-038, 040, 042`, `p3ask-013`) | **1** (`p3ask-014`) | **1** (`p3ask-002`: C phá A) | **6** (`c2cand-041, 043, 044`, `p3ask-008, 010, 024`) |
| **`push-up` C sai (1/23)** | **1** | **1** (`p3ask-021`: `wall push-up` mở ở §4.2) | 0 | 0 | 0 | 0 | 0 |
| **`paired C sửa đúng A`** | **4** | 0 | 0 | 0 | 0 | **4** (`3/4` B sai; `1/4` confounded B đúng `c2cand-023`) | **1** (`c2cand-023`) |

---

## 3. Bảng phân tích từng ảnh — Toàn bộ `14` ca `plank` (`0/14` đúng)

Contact sheet ảnh gốc: `D:\Projects\cohort2-dev-collection-20261202\live-abc-error-analysis-20261202\sheet-01-plank-14-all-c-wrong.png`

| `case_id` | Ảnh / URI nguồn | `A` (`decision`/`label`, `obs`) | `B` (`scope`, `top1(score)`) | `C` (`skip?`, `decision`/`label`, `obs`) | Quan sát ảnh thực tế | Nguyên nhân chính (+ phụ / độ chắc chắn) |
|---|---|---|---|---|---|---|
| `c2cand-002` | `D2/...00000137` | `SUPPORTED/push-up`, `obs='push-up'` | `SUPPORTED`, `push-up (0.9337)` | **SKIP**, `SUPPORTED/push-up`, `obs='push-up'` | Nằm sấp chống 2 bàn tay thẳng trên sàn (`high plank` vs `top of push-up`) | `LABEL_OR_TAXONOMY_INCONSISTENCY` (+ `STATIC_INSUFFICIENT`, `RECONCILE_SKIP`; **UNCERTAIN — cần 2 chuyên gia chốt §4.1**) |
| `c2cand-003` | `D2/...00000149` (`EDIT_LABEL` giữ `plank`) | `OUT_OF_SCOPE`, `obs='reverse plank (body facing upward...)'` | `SUPPORTED`, `push-up (0.9960)` | `C-S2`, `OUT_OF_SCOPE`, `obs='reverse plank...'` | **Ngửa người** hướng bụng lên trần, tay chống sau lưng (`reverse plank`, không phải prone plank) | `LABEL_OR_TAXONOMY_INCONSISTENCY` (+ `IMAGE001_MISLEADING`; **CONFIDENT**) |
| `c2cand-004` | `D2/...00000150` (`AGREE`) | `OUT_OF_SCOPE`, `obs='side plank'` | `SUPPORTED`, `push-up (0.9458)` | `C-S2`, `OUT_OF_SCOPE`, `obs='side plank'` | **Side plank quỳ gối** nghiêng người trên 1 cẳng tay, tay trên giơ thẳng | `LABEL_OR_TAXONOMY_INCONSISTENCY` (ảnh thật là `side_plank`, + `IMAGE001_MISLEADING`; **CONFIDENT**) |
| `c2cand-005` | `D2/...00000172` (`AGREE`) | `OUT_OF_SCOPE`, `obs='upward plank pose (Purvottanasana)'` | `OUT_OF_SCOPE`, `leg raises (0.9918)` | `C-S2`, `OUT_OF_SCOPE`, `obs='upward plank pose (Purvottanasana)'` | Poster yoga xoay 90° ghi rõ **`PURVOTTANASANA - UPWARD PLANK POSE`** (ngửa người) | `LABEL_OR_TAXONOMY_INCONSISTENCY` (yoga OOC bị nguồn D2 gán `plank`; **CONFIDENT**) |
| `c2cand-006` | `D2/...00000192` (`AGREE`) | `OUT_OF_SCOPE`, `obs='handstand or vertical arm balance'` | `OUT_OF_SCOPE`, `hammer curl (0.9641)` | `C-S2`, `OUT_OF_SCOPE`, `obs='handstand or vertical arm balance'` | **Trồng chuối / cân bằng tay/đầu thẳng đứng**, hoàn toàn không phải plank | `LABEL_OR_TAXONOMY_INCONSISTENCY` (**CONFIDENT**) |
| `c2cand-007` | `D2/...00000214` (`AGREE`) | `OUT_OF_SCOPE`, `obs='side plank'` | `SUPPORTED`, `push-up (0.7989)` | `C-S2`, `OUT_OF_SCOPE`, `obs='side plank'` | **Side plank** nghiêng người trụ 1 cẳng tay/bàn tay, tay kia giơ lên trần | `LABEL_OR_TAXONOMY_INCONSISTENCY` (ảnh thật là `side_plank`, + `IMAGE001_MISLEADING`; **CONFIDENT**) |
| `c2cand-008` | `D2/...00000250` (`AGREE`) | `OUT_OF_SCOPE`, `obs='side plank'` | `SUPPORTED`, `push-up (0.9462)` | `C-S2`, `OUT_OF_SCOPE`, `obs='side plank'` | **Full side plank** trên 1 bàn tay thẳng, xoay hông nghiêng 90° | `LABEL_OR_TAXONOMY_INCONSISTENCY` (ảnh thật là `side_plank`, + `IMAGE001_MISLEADING`; **CONFIDENT**) |
| `c2cand-009` | `D2/...00000267` (`AGREE`) | `OUT_OF_SCOPE`, `obs='balancing on one hand and one knee...'` | `SUPPORTED`, `push-up (0.7002)` | `C-S2`, `OUT_OF_SCOPE`, `obs='balancing on one hand and one knee...'` | Động tác **`bird-dog`** (chống 1 tay + 1 gối, duỗi tay/chân đối diện) | `LABEL_OR_TAXONOMY_INCONSISTENCY` (+ `IMAGE001_MISLEADING`; **CONFIDENT**) |
| `c2cand-010` | `D2/...00000277` (`AGREE`) | `OUT_OF_SCOPE`, `obs='wall push-up or wall plank variation'` | `SUPPORTED`, `push-up (0.6564)` | `C-S2`, `OUT_OF_SCOPE`, `obs='wall push-up or wall plank variation'` | Đứng chống 2 tay vào tường (ảnh ghi `Yoga Poses Asana`; `wall plank/wall push-up`) | `LABEL_OR_TAXONOMY_INCONSISTENCY` (biến thể tường không thuộc floor-prone plank; **CONFIDENT**) |
| `c2cand-011` | `D2/...00000279` (`AGREE`) | `OUT_OF_SCOPE`, `obs='yoga pose or stretching'` | `OUT_OF_SCOPE`, `leg raises (0.9850)` | `C-S2`, `OUT_OF_SCOPE`, `obs='yoga pose or stretching'` | Tư thế yoga nằm úp nâng chân và tay ra sau (`locust/bow stretch`), không phải plank | `LABEL_OR_TAXONOMY_INCONSISTENCY` (**CONFIDENT**) |
| `c2cand-012` | `D2/...00000323` (`AGREE`) | `OUT_OF_SCOPE`, `obs='side plank variation with leg lift'` | `OUT_OF_SCOPE`, `pull up (0.8792)` | `C-S2`, `OUT_OF_SCOPE`, `obs='side plank variation with leg lift'` | Ảnh xoay 90° đang tập **`side plank` giơ 1 chân** | `LABEL_OR_TAXONOMY_INCONSISTENCY` (ảnh thật là `side_plank`; **CONFIDENT**) |
| `c2cand-013` | `D2/...00000329` (`AGREE`) | `OUT_OF_SCOPE`, `obs='handstand or wall-supported inverted pose'` | `OUT_OF_SCOPE`, `pull up (0.7054)` | `C-S2`, `OUT_OF_SCOPE`, `obs='handstand or wall-supported inverted pose'` | Đồ họa `F.S.P.Y`: chống tay thẳng, chân tựa vuông góc vào tường (`wall L-handstand`) | `LABEL_OR_TAXONOMY_INCONSISTENCY` (**CONFIDENT**) |
| `c2cand-014` | `D2/...00000342` (`AGREE`) | `SUPPORTED/push-up`, `obs='push-up'` | `SUPPORTED`, `push-up (0.9980)` | **SKIP**, `SUPPORTED/push-up`, `obs='push-up'` | Nằm sấp chống 2 bàn tay thẳng trên thảm biển (`high plank` vs `top of push-up`) | `LABEL_OR_TAXONOMY_INCONSISTENCY` (+ `STATIC_INSUFFICIENT`, `RECONCILE_SKIP`; **UNCERTAIN — cần 2 chuyên gia chốt §4.1**) |
| **`p3ask-001`** | `D2/...00000360` (`EDIT_LABEL->plank`) | `OUT_OF_SCOPE`, `obs='plank pose with straight arms'` | `SUPPORTED`, `push-up (0.9471)` | `C-S2`, `OUT_OF_SCOPE`, `obs='plank pose with straight arms'` | Hình minh họa Verywell ghi rõ chữ **`PLANK POSE`** (góc ngang `prone high plank` tay thẳng) | **`PROMPT_FALSE_REJECTION`** (+ `IMAGE001_MISLEADING`; C trích đúng câu prompt C bị rút gọn sai *"only side-profile prone planks..."*; **CONFIDENT**) |

---

## 4. Bảng phân tích từng ảnh — Toàn bộ `15` ca `squat` C nhận sai (và đối chiếu với `14` ca C đúng)

Contact sheets ngoài Git: `sheet-02-squat-c-wrong-part1.png`, `sheet-03-squat-c-wrong-part2.png` (và đối chiếu `sheet-05-squat-c-right-14-reference.png`).  
*Ghi chú đối chiếu nhanh với `14` ca `squat` C đúng:* trong `14` ca C đúng (`c2cand-032..037, 039, 045, 067, p3ask-007, 009, 011, 019, 020`), không ca nào là `deep squat` ép khuỷu (`038`), `wide/plié` chính diện trên thảm (`040`), cầm cặp 2 tạ đơn hai bên đùi (`043, 044, p3ask-013`), đứng thẳng (`031`), hay bị mờ/tối/nhỏ quá mức (`p3ask-004, 008, 010, 014, 023, 024`); ngoại lệ đáng chú ý là `c2cand-042` bị lỗi thứ tự JSON schema dù ảnh rất rõ.

| `case_id` | Ảnh / URI nguồn | `A` (`decision`/`label`, `obs`) | `B` (`scope`, `top1(score)`) | `C` (`decision`/`label`, `obs` + lý do) | Quan sát ảnh thực tế | Nguyên nhân chính (+ phụ / độ chắc chắn) |
|---|---|---|---|---|---|---|
| `c2cand-031` | `D1/squat/041_png` | `OUT_OF_SCOPE`, `obs='standing idle'` | `OUT_OF_SCOPE`, `t bar row (0.7654)` | `OUT_OF_SCOPE`, `obs='standing idle'` | Nam đứng thẳng hoàn toàn trước giá, gối chưa gập, giữ vật nhỏ trước ngực | `LABEL_OR_TAXONOMY_INCONSISTENCY` (+ `STATIC_INSUFFICIENT`; **CONFIDENT**) |
| `c2cand-038` | `D1/squat/v2-2f90077` | `OUT_OF_SCOPE`, `obs='deep squat with elbows pressing knees outward'` | `OUT_OF_SCOPE`, `lat pulldown (0.8339)` | `OUT_OF_SCOPE`, `obs='deep squat with elbows pressing knees outward'` | Nam ngồi xổm sâu hết biên độ trong gym, hai chân trụ sàn gập hông-gối rõ | **`PROMPT_FALSE_REJECTION`** (Prompt thiếu biến thể `deep squat`; **CONFIDENT**) |
| `c2cand-040` | `D2/233_jpg` | `OUT_OF_SCOPE`, `obs='wide stance squat or plié squat'` | `SUPPORTED`, `push-up (0.4326)` | `OUT_OF_SCOPE`, `obs='wide stance squat or plié squat'` | Nữ ngồi xổm chân mở rộng (`sumo/plié squat`) đúng định nghĩa taxonomy §2 | **`PROMPT_FALSE_REJECTION`** (Prompt A/C bỏ sót `sumo/wide-stance squat`; **CONFIDENT**) |
| `c2cand-041` | `D2/355_jpg` | `OUT_OF_SCOPE`, `obs='seated or floating pose with resistance band'` | `OUT_OF_SCOPE`, `pull up (0.4605)` | `OUT_OF_SCOPE`, `obs='seated or floating pose with resistance band'` | Ảnh **xoay ngang 90°**, đeo dây kháng lực đùi trong tư thế dễ nhầm nằm/ngồi nâng chân | `LABEL_OR_TAXONOMY_INCONSISTENCY` (+ `STATIC_INSUFFICIENT`; **UNCERTAIN — cần reviewer xác nhận**) |
| `c2cand-042` | `D2/3_jpg` | `OUT_OF_SCOPE`, `obs='woman performing a squat...'` (**`out_of_scope_detail` tự viết `"Therefore... in-scope as squat"`**) | `SUPPORTED`, `push-up (0.9272)` | `OUT_OF_SCOPE`, `obs='woman performing a squat...'` (**`out_of_scope_detail` tự viết `"Therefore, the correct decision is SUPPORTED with predicted_label squat"`**) | Ảnh xoay ngang 90° thể hiện **rất rõ nữ đang thực hiện bilateral squat** | **`PROMPT_FALSE_REJECTION` (Schema ordering defect)** — sinh `decision` trước phần suy luận nên bị kẹt `"OUT_OF_SCOPE"`; **CONFIDENT** |
| `c2cand-043` | `D2/dumbbell-squat-1000x1000` | `OUT_OF_SCOPE`, `obs='dumbbell deadlift or similar hip hinge...'` | `OUT_OF_SCOPE`, `lateral raise (0.8800)` | `OUT_OF_SCOPE`, `obs='dumbbell deadlift or similar hip hinge...'` | Hình minh họa cầm 2 tạ đơn hai bên đùi, gập gối vừa & nghiêng thân trước | `STATIC_IMAGE_INSUFFICIENT_EVIDENCE` (+ `PROMPT_FALSE_REJECTION`, `LABEL_OR_TAXONOMY`; **UNCERTAIN — giao thoa thị giác dumbbell squat vs RDL**) |
| `c2cand-044` | `D2/ezgif-com-webp-to-jpg-1` | `OUT_OF_SCOPE`, `obs='dumbbell deadlift or similar weightlifting...'` | `OUT_OF_SCOPE`, `lateral raise (0.9779)` | `OUT_OF_SCOPE`, `obs='dumbbell deadlift or similar weightlifting...'` | Nam chụp chính diện cầm 2 tạ đơn hai bên đùi, gối hơi gập | `STATIC_IMAGE_INSUFFICIENT_EVIDENCE` (+ `PROMPT_FALSE_REJECTION`, `LABEL_OR_TAXONOMY`; **UNCERTAIN — giao thoa chính diện với deadlift**) |
| **`p3ask-002`** | `D2/000004-frame-at-0m3s` | **`SUPPORTED/squat`**, `obs='bilateral hip-and-knee flexion...'` | `OUT_OF_SCOPE`, `t bar row (0.6157)` | **`ASK`**, `obs='low squat-like position, too blurry...'` | Frame gym rộng hơi mờ nhẹ nhưng dáng ngồi xổm hai chân mở khá rõ | **`RECONCILE_FIX_OR_MISS`** (**C làm sai A**: B đoán `t bar row` kích hoạt Stage 2 làm C dao động sang `ASK`; **CONFIDENT**) |
| `p3ask-004` | `D2/2_jpg` | `OUT_OF_SCOPE`, `obs='squatting position... too blurry'` | `SUPPORTED`, `push-up (0.6920)` | `ASK`, `obs='squatting position... too blurry'` | Video frame chuyển động bị motion blur nhưng vẫn thấy tư thế squat thấp | `STATIC_IMAGE_INSUFFICIENT_EVIDENCE` (+ `PROMPT_FALSE_REJECTION` ở A khi dùng OOC cho mờ; **CONFIDENT**) |
| `p3ask-008` | `D2/000052-frame-at-0m1s` | `OUT_OF_SCOPE`, `obs='person sitting on the floor...'` | `OUT_OF_SCOPE`, `t bar row (0.5130)` | `OUT_OF_SCOPE`, `obs='person sitting on the floor...'` | Camera góc rất cao & xa trong gym đông người, nhân vật góc phải dưới trông như ngồi sát sàn | `STATIC_IMAGE_INSUFFICIENT_EVIDENCE` (+ `LABEL_OR_TAXONOMY`; **UNCERTAIN — khó thấy rõ trên frame tĩnh**) |
| `p3ask-010` | `D2/000063-frame-at-0m2s` | `OUT_OF_SCOPE`, `obs='person standing with bent knees...'` | `OUT_OF_SCOPE`, `tricep dips (0.4074)` | `OUT_OF_SCOPE`, `obs='person standing with bent knees...'` | Cảnh xa tối, người nhỏ bên phải gối gập nhẹ (`quarter squat` / chuyển thế) | `STATIC_IMAGE_INSUFFICIENT_EVIDENCE` (+ `LABEL_OR_TAXONOMY` §4.4; **UNCERTAIN**) |
| `p3ask-013` | `D2/000024-frame-at-0m3s` | `OUT_OF_SCOPE`, `obs='holding dumbbells in squatting position'` | `SUPPORTED`, `push-up (0.7904)` | `OUT_OF_SCOPE`, `why='weighted squat with dumbbells... squat without weights'` | Phòng tối vừa nhưng thấy **rõ tư thế hạ sâu hông-gối cầm 2 tạ đơn squat** | **`PROMPT_FALSE_REJECTION`** (Prompt C thiếu biến thể tạ nên tự bịa `"squat without weights"`; **CONFIDENT**) |
| `p3ask-014` | `D2/000054-frame-at-0m2s` | **`ASK`**, `obs='unknown'` (rất tối, hợp lý) | `OUT_OF_SCOPE`, **`russian twist (0.9395)`** | `OUT_OF_SCOPE`, **`obs='russian twist'`** | Frame cực kỳ thiếu sáng/đen sẫm, chỉ thấy mờ bóng người gập gối bên phải | **`IMAGE001_MISLEADING_SUGGESTION`** (+ `STATIC_INSUFFICIENT`, `RECONCILE_FIX_OR_MISS`: **B kéo Stage 2 ảo giác `"russian twist"` làm hỏng quyết định `ASK` đúng của A!**; **CONFIDENT**) |
| `p3ask-023` | `D2/000080-frame-at-0m3s` | `OUT_OF_SCOPE`, `obs='squatting position... not clearly squat'` | `OUT_OF_SCOPE`, `leg extension (0.3066)` | `OUT_OF_SCOPE`, `obs='squatting position... could be a lunge'` | Ảnh xoay ngang 90°, người nhỏ mờ góc trên trái đang hạ thấp | `STATIC_IMAGE_INSUFFICIENT_EVIDENCE` (**CONFIDENT**) |
| `p3ask-024` | `D2/000081-frame-at-0m3s` | `OUT_OF_SCOPE`, `obs='standing idle or non-exercise pose'` | `OUT_OF_SCOPE`, `russian twist (0.7183)` | `OUT_OF_SCOPE`, `obs='standing idle or non-exercise pose'` | Ảnh xoay ngang 90°, rất tối và xa, nhân vật cầm tạ gần như đứng thẳng | `STATIC_IMAGE_INSUFFICIENT_EVIDENCE` (+ `LABEL_OR_TAXONOMY` nếu trúng frame đứng nghỉ; **UNCERTAIN**) |

---

## 5. Kiểm tra riêng `4` ca `C` sửa đúng, `1` ca `C` làm sai, `2` ca `C` đổi vẫn sai & `1` ca `push-up` sai

Contact sheet ngoài Git: `D:\Projects\cohort2-dev-collection-20261202\live-abc-error-analysis-20261202\sheet-04-paired-c-vs-a-and-pushup-wrong.png`

| `case_id` (`GT`) | Kết quả `A -> C` | Đầu ra `B` (`IMAGE-001`) | Bằng chứng B có đóng góp sửa đúng hay không? | Kết luận |
|---|---|---|---|---|
| **`c2cand-015`** (`push-up`) | `OUT_OF_SCOPE` → **`SUPPORTED/push-up`** (**C sửa đúng**) | `OUT_OF_SCOPE`: **`tricep dips (0.8185)`** (top3 không có `push-up`) | **KHÔNG nhờ B.** A đã thấy `obs='push-up'` nhưng tự từ chối vì ghi `"collage"` (từ có trong Prompt A). Lượt 2 dùng Prompt C không có từ `"collage"` nên chọn đúng `push-up`. | **Hiệu ứng LLM lượt 2 / Prompt C**, không phải nhờ `IMAGE-001`. |
| **`c2cand-023`** (`push-up`) | `ASK` → **`SUPPORTED/push-up`** (**C sửa đúng**) | `SUPPORTED`: **`push-up (0.9995)`** (trùng GT!) | **CHƯA TÁCH ĐƯỢC (CONFOUNDED).** Đây là ca **duy nhất** B đoán đúng `push-up`, nhưng đồng thời Prompt C đã **bỏ câu ép `"high plank vs top-of-push-up => ASK"`** của Prompt A; mặt khác ảnh tay duỗi thẳng ở đỉnh vốn thuộc vùng xám tĩnh **chưa 2 chuyên gia chốt (§4.1)**. | Cần phép thử đối chứng `A2` (2 lượt không có B) & chốt chuyên gia. |
| **`c2cand-067`** (`squat`) | `OUT_OF_SCOPE` → **`SUPPORTED/squat`** (**C sửa đúng**) | `OUT_OF_SCOPE`: **`deadlift (0.5782)`** (top3 không có `squat`) | **KHÔNG nhờ B.** A nhận đúng `'barbell front squat'` nhưng tự mâu thuẫn thành `OUT_OF_SCOPE`; lượt 2 sửa về `SUPPORTED/squat`. | **Biến thiên LLM lượt 2**, không phải nhờ `IMAGE-001`. |
| **`p3ask-011`** (`squat`) | `ASK` → **`SUPPORTED/squat`** (**C sửa đúng**) | `OUT_OF_SCOPE`: **`leg extension (0.7014)`** (top3 không có `squat`) | **KHÔNG nhờ B.** A chọn `ASK` vì ảnh mờ; lượt 2 nhìn rõ gối/hông hạ thấp → `SUPPORTED/squat`. | **Biến thiên LLM lượt 2 / Prompt C**, không phải nhờ `IMAGE-001`. |
| **`p3ask-002`** (`squat`) | **`SUPPORTED/squat`** → **`ASK`** (**C làm sai A**) | `OUT_OF_SCOPE`: **`t bar row (0.6157)`** | Bất đồng `A` vs `B` kích hoạt Stage 2; nhìn lại frame hơi mờ kèm tín hiệu `B=t bar row` khiến C mất tự tin và hạ về `ASK`. | **Reconcile làm rơi `1` ca đúng của A.** |
| **`p3ask-004`** (`squat`) | `OUT_OF_SCOPE` → `ASK` (đổi vẫn sai vs GT) | `SUPPORTED`: `push-up (0.6920)` | A viết `'too blurry'` nhưng đặt nhầm nhãn `OUT_OF_SCOPE`; Stage 2 chỉnh lại thành `ASK` (đúng logic mơ hồ hơn nhưng vẫn miss `squat`). | Sửa ranh giới `OOC -> ASK`; chưa chốt được `squat`. |
| **`p3ask-014`** (`squat`) | `ASK` → `OUT_OF_SCOPE` (đổi **tệ đi**) | `OUT_OF_SCOPE`: **`russian twist (0.9395)`** | A đã trả `ASK` hợp lý vì ảnh quá tối; Stage 2 **bị `B` kéo ảo giác lặp lại y hệt `obs='russian twist'`** → `OUT_OF_SCOPE`. | **Bằng chứng rõ nhất B gây hại cho Stage 2.** |
| **`p3ask-021`** (`push-up`) | `OUT_OF_SCOPE` → `OUT_OF_SCOPE` (**1 ca push-up sai**) | `OUT_OF_SCOPE`: `tricep dips (0.4399)` | Cả A & C đều nhận ra **`wall push-up`** nhưng từ chối vì tài liệu taxonomy §4.2 chưa chốt `wall push-up` có thuộc `push-up` sản phẩm không. | Chờ 2 chuyên gia chốt §4.2. |

---

## 6. Đề xuất thay đổi nhỏ nhất & Thiết kế phép thử tiếp theo (Chưa chạy API trả phí)

### A. Thay đổi nhỏ nhất (chỉ giải quyết đúng các lỗi có bằng chứng ở trên)
1. **Làm sạch bộ `dev` trước khi tốn chi phí gọi API mới (`pilot-3class-manifest-v4-dev`, giữ nguyên `v1/v2/v3`):**
   - Review lại `9` ca mislabeled trong nhóm `plank` (`c2cand-004, 007, 008, 012` → `OUT_OF_SCOPE:side_plank`; `c2cand-005, 006, 009, 011, 013` → `OUT_OF_SCOPE:<pose>`), và kiểm tra lại `c2cand-031`, `c2cand-041` ở nhóm `squat`.
   - Bổ sung **10–15 `forearm plank` thật** (từ nguồn hợp lệ đã review hoặc thu thập ngoài Git, không đụng `valid/`/`test/`) và **`15–20` ảnh `ASK` thật** để đo thực chất recall `plank` và `askCorrectDeferRate`.
   - Đưa **4 ranh giới mở** qua 2 chuyên gia thể hình (`§4` của taxonomy): `reverse plank` / `wall plank`, `wall push-up` (`p3ask-021`), `static high plank` vs `top of push-up` (`c2cand-002, 014, 023`), và `dumbbell squat` góc chính diện vs `deadlift` (`c2cand-043, 044`).
2. **Sửa tối thiểu Prompt & Schema thành phiên bản `v2` (`exercise_image_3class_pilot_v2_prediction`, `arm-a-3class-v2`, `arm-c-3class-vision-reconcile-v2`) — KHÔNG ghi đè cấu hình `v1` đã đóng băng:**
   - **(1) Đảo thứ tự JSON Schema (sửa `c2cand-042`):** Đặt `"observed_exercise"` và `"reasoning_brief"` **lên trước** `"decision"` và `"predicted_label"` trong `properties`/`required` để model suy luận xong mới xuất quyết định.
   - **(2) Đồng bộ định nghĩa `plank` ở cả Prompt A & Prompt C (sửa `p3ask-001`):** Ghi rõ `plank` bao gồm **cả `forearm plank` lẫn `static straight-arm high plank` úp sấp**, ở mọi góc camera (trước/chéo/ngang `45°–90°`), và chỉ loại **`side plank` (xoay nghiêng hông trên 1 tay/cẳng tay)** hoặc tư thế ngửa/trồng chuối.
   - **(3) Đồng bộ định nghĩa `squat` ở cả Prompt A & Prompt C (sửa `c2cand-038, 040, p3ask-013`):** Ghi rõ `squat` gồm **`bodyweight squat`, `deep squat`, `wide-stance/sumo/plié squat`, `dumbbell/goblet squat`, `barbell back/front squat`**.
   - **(4) Guard Prompt Stage 2 chống ảo giác từ `B` (sửa `p3ask-014` & `p3ask-002`):** Cấm chuyển ảnh thiếu sáng/mờ (`ASK`) sang `OUT_OF_SCOPE` chỉ theo nhãn `IMAGE-001`, và khẳng định ảnh gốc luôn có quyền ưu tiên hơn `uncalibrated_softmax` của `B`.

### B. Thiết kế phép thử đối chứng tiếp theo (Tách tác dụng riêng của `IMAGE-001`)
Do **`3/4` ca C sửa đúng có B đoán sai**, bất kỳ phép thử kế tiếp nào **BẮT BUỘC phải có nhánh đối chứng LLM 2 lượt KHÔNG thấy kết quả `IMAGE-001` (`Arm A2`)**:

- **4 nhánh so sánh trên cùng `pilot-3class-manifest-v4-dev` (chỉ chạy khi được duyệt ngân sách mới):**
  1. **`Arm A` (`Stage 1` dùng chung):** LLM Vision lượt 1 (`v2` prompt/schema), lưu 1 lần làm đầu vào dùng chung cho cả `A`, `A2`, `C` (**không gọi trùng lượt 1**).
  2. **`Arm B`:** `IMAGE-001` CPU local (`0` LLM calls).
  3. **`Arm A2` (Đối chứng LLM 2 lượt KHÔNG thấy B):** Kích hoạt trên **cùng tập con bất đồng mà C chạy Stage 2** (hoặc mọi ca `Stage 1 != SUPPORTED` + kiểm tra 2 lượt không B) — nhận **ảnh gốc + `Stage-1 summary` + cùng câu nhắc verify của Stage 2 NHƯNG XÓA HOÀN TOÀN đầu ra `IMAGE-001`** (`no top3, no b_scope_mapping`).
  4. **`Arm C` (`C-vision` CÓ B):** Kích hoạt trên cùng tập con bất đồng, dùng Prompt `v2` có kèm `IMAGE-001`.
- **Phép so sánh quyết định:**
  - `A2 - A`: đo hiệu ứng thuần của việc cho LLM nhìn ảnh lần 2.
  - **`C - A2` (tác dụng thuần của `IMAGE-001`):** hai nhánh **cùng số lượt nhìn ảnh, cùng Stage 1, cùng prompt nền**, chỉ khác nhau mỗi tín hiệu `B`. Nếu `C - A2 <= 0` hoặc khoảng tin cậy 95% theo `source_group` không vượt ngưỡng rõ rệt, kết luận không đủ bằng chứng giữ `IMAGE-001` cũ trong vòng Reconcile tốn thêm ~`+1.85s/ảnh` và gần gấp đôi chi phí token.

---

## 7. Danh sách Artifact Đã Lưu & Toàn Vẹn Cấu Hình Cũ

- Báo cáo này: [offline-error-analysis-report.md](offline-error-analysis-report.md)
- Bảng phân tích từng ảnh (CSV/JSON): [case-analysis-table.csv](case-analysis-table.csv) · [case-analysis-table.json](case-analysis-table.json)
- 5 Contact sheets ngoài Git (`D:\Projects\cohort2-dev-collection-20261202\live-abc-error-analysis-20261202\`):
  - `sheet-01-plank-14-all-c-wrong.png` (`14` ca `plank`)
  - `sheet-02-squat-c-wrong-part1.png` (`8` ca `squat` C sai đầu)
  - `sheet-03-squat-c-wrong-part2.png` (`7` ca `squat` C sai sau)
  - `sheet-04-paired-c-vs-a-and-pushup-wrong.png` (`7` ca `C != A` + `1` ca `push-up` C sai `p3ask-021`)
  - `sheet-05-squat-c-right-14-reference.png` (`14` ca `squat` C đúng để đối chiếu)
- Không chỉnh sửa bất kỳ file nào trong [live-abc-gpt41mini-20261202](../live-abc-gpt41mini-20261202/), [frozen-abc-runner](../frozen-abc-runner/), hay [frozen-abc-protocol](../frozen-abc-protocol/).
