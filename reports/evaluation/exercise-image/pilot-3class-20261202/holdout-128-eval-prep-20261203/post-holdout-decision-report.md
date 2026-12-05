# Báo Cáo Quyết Định Sau Holdout Đợt Đầu (`128` Ảnh R1 — `A2 v2.1` vs `C v2.1`)

> **Ngày:** `2026-12-03` · **Trạng thái cổng kiểm định (`G-IMG0..4`):** **CHƯA PHÊ DUYỆT RELEASE (`HOLD_FOR_DEV_AND_DUAL_REVIEW`)**.  
> **Bất biến đã giữ:** Không sửa ground truth của 128 ảnh holdout · Không sửa prompt theo kết quả holdout · Không gọi thêm API · Không mở `valid/`/`test/` · Không thay đổi policy sản phẩm.

---

## 1. Quyết định kiến trúc & phát hành

1. **Giữ `A2 v2.1` làm ứng viên ưu tiên, CHƯA phê duyệt release:**
   - Trong 4 nhánh trên Holdout `128` ảnh ([summary.json](../live-aba2c-v2_1-holdout128-gpt41mini-20261203/summary.json)), `A2 v2.1` đạt cao nhất: Known Top-1 **`63/72` (`87.50%`)**, `squat` **`30/30` (`100%`)**, `push-up` recall **`10/11` (`90.91%`)**, `OOC FA` **`0/56` (`0.00%`)**, `side_plank FA` **`0/15`**, `lunge FA` **`0/12`**.
   - Tuy nhiên **chưa đạt ngưỡng release** vì `plank` recall chỉ đạt **`23/31` (`74.19% < 26/31`)**, `push-up` F1 (incl. OOC/known FP) **`0.7692 < 0.850`**, và `Macro F1` **`0.8737 < 0.880`** (cộng thêm giới hạn chỉ có 1 reviewer `R1`, `11` mẫu `push-up`, `0` mẫu `ASK`).
2. **Không đưa đầu ra `IMAGE-001` (`B`) vào Reconcile (`C`):**
   - Hiệu ứng cô lập `C - A2` trên Holdout `128` ảnh là **âm**: Known **`-1.39 pp`** (`62/72` vs `63/72`), Macro F1 **`-0.0108`** (`0.8629` vs `0.8737`), **`0` ca sửa đúng**, **`1` ca làm sai** (`holdout-cand-0067`: `squat` bị `C` kéo thành `OUT_OF_SCOPE`), và tốn thêm `+$0.007944 USD`. Vì chưa chứng minh được lợi ích, không đưa đầu ra `IMAGE-001` vào prompt Reconcile.
3. **Làm rõ vai trò hiện tại của `B` (`IMAGE-001`) trong `A2`:**
   - **`A2` hiện vẫn phụ thuộc vào `B` ở bước routing** (`Stage1.SUPPORTED == B.SUPPORTED` bỏ qua Stage 2 — đã tiết kiệm `16/128` lượt gọi Stage 2 trong vòng holdout này).
   - Vì vậy **`A2 v2.1` chưa phải phương án bỏ `IMAGE-001` hoàn toàn**. Muốn tách bỏ `B` hoàn toàn ở bước sau cần đánh giá riêng phương án routing không dùng `B` (ví dụ `Stage 1` chạy thẳng hoặc gate confidence riêng) trên tập `dev`.

---

## 2. Đối chiếu ảnh & taxonomy của `9` ca `A2` sai (`8 plank + 1 push-up`) — giữ nguyên GT

*(Đối chiếu trực tiếp ảnh sau chuẩn hóa EXIF, output `Stage 1`, `A2` và quy tắc taxonomy v2 đã chốt — **không tự sửa ground truth**.)*

| Case ID | GT R1 (giữ nguyên) | `A2` dự đoán | Phân nhóm nguyên nhân | Quan sát trực tiếp trên ảnh & đối chiếu taxonomy |
|---|---|---|---|---|
| `holdout-cand-0009` | `SUPPORTED:plank` | `SUPPORTED:push-up` | **Lỗi nhận diện** | Người đàn ông mặc áo đỏ tỳ cẳng tay/nắm tay trên gờ đá; `A2` ảo giác là chống bàn tay gập khuỷu hạ ngực (`push-up`). |
| `holdout-cand-0024` | `SUPPORTED:plank` | `SUPPORTED:push-up` | **Ảnh thiếu bằng chứng** *(kèm lỗi `A2` suy diễn)* | Ảnh đơn tĩnh chống tay thẳng (`extended elbows`) — không phân biệt được `high plank` vs `top of push-up`; `A2` suy diễn sai thành "elbows visibly bent" thay vì `ASK`. |
| `holdout-cand-0026` | `SUPPORTED:plank` | `SUPPORTED:push-up` | **Ảnh thiếu bằng chứng** *(kèm lỗi `A2` suy diễn)* | Góc chụp chính diện tay duỗi thẳng hoàn toàn trên sàn; `A2` suy diễn sai là "elbows slightly bent, lowering phase". |
| `holdout-cand-0027` | `SUPPORTED:plank` | `SUPPORTED:push-up` | **Ảnh thiếu bằng chứng** *(kèm lỗi `A2` suy diễn)* | Khung hình chống tay thẳng trên thảm xanh; không có dấu hiệu gập khuỷu nhưng `A2` vẫn suy diễn thành `push-up`. |
| `holdout-cand-0029` | `SUPPORTED:push-up` | `ASK` | **Ảnh thiếu bằng chứng** | Ảnh đơn tĩnh tay duỗi thẳng ở đỉnh động tác trên sàn đen. Lý giải của `A2` (*thiếu dấu hiệu gập khuỷu / pha đẩy để tách `high plank` vs `top of push-up`*) khớp đúng quy tắc `ASK` của taxonomy. |
| `holdout-cand-0025` | `SUPPORTED:plank` | `SUPPORTED:push-up` | **Nhãn có tranh chấp** | Ảnh quỳ gối nâng cẳng chân, hai tay chống rộng (`knee push-up` / biến thể quỳ) trích từ video có chữ `NILAI 55 / 00:27`; nhãn R1 là `plank`, `A2` nhận là `knee push-up`. |
| `holdout-w2-0006` | `SUPPORTED:plank` | `OUT_OF_SCOPE` | **Nhãn có tranh chấp** | Tư thế yoga giữ chân nghiêng thân một tay (`Vasisthasana` bind). Taxonomy Wave 1 đã chốt `side_plank = OUT_OF_SCOPE`, `A2` bám đúng rule loại trừ `side_plank`, nhưng R1 Wave 2 gắn `plank`. |
| `holdout-w2-0010` | `SUPPORTED:plank` | `OUT_OF_SCOPE` | **Nhãn có tranh chấp** | Tư thế yoga nghiêng thân một tay co một chân (`Vasisthasana` variation). Cùng mâu thuẫn ranh giới `side_plank = OUT_OF_SCOPE` vs `plank`. |
| `holdout-w2-0012` | `SUPPORTED:plank` | `OUT_OF_SCOPE` | **Nhãn có tranh chấp** | Tư thế co gối lên sát khuỷu tay (`mountain climber` / `knee-to-elbow plank`). Chưa được quy ước rõ trong taxonomy 3 lớp thuộc `plank` hay `OUT_OF_SCOPE`. |

- **Tổng kết `9` ca:** **`1` lỗi nhận diện thuần túy** (`0009`), **`4` ảnh thiếu bằng chứng** (`0024`, `0026`, `0027`, `0029` — trong đó `0024/0026/0027` còn bộc lộ xu hướng `A2` suy diễn quá tay thành "khuỷu tay hơi gập"), và **`4` nhãn có tranh chấp với ranh giới taxonomy** (`0025`, `w2-0006`, `w2-0010`, `w2-0012`).

---

## 3. Đề xuất một bước cải tiến tiếp theo trên `dev` (chống rò rỉ Holdout)

- **Nguyên tắc bắt buộc:** Tuyệt đối **không chỉnh prompt rồi dùng lại bộ 128 ảnh holdout này làm bằng chứng độc lập**. Holdout sau khi đã soi lỗi phải được xem là đã chạm (`tainted for independent confirmation` nếu sửa prompt dựa trên nó); mọi xác nhận độc lập sau khi sửa prompt bắt buộc phải chạy trên **tập holdout mới** (hoặc bổ sung dữ liệu độc lập mới đã qua `R1 + R2`).
- **Một bước cải tiến tập trung đề xuất trên `dev` (`prompt v2.2-dev` + kiểm soát `ASK`):**
  - Rà soát và làm rõ ở `Stage 2` (`A2`) quy tắc **chứng cứ hình học của khuỷu tay & điểm tỳ**:
    1. Không được kết luận `push-up` chỉ vì tư thế úp chống tay khi khuỷu tay duỗi thẳng (`extended elbows`) hoặc không có pha hạ ngực rõ ràng; nếu thiếu bằng chứng động học giữa `high plank` và `top of push-up` trên ảnh tĩnh đơn lẻ, phải trả **`ASK`** thay vì đoán `push-up` (nhắm trực tiếp vào lỗi suy diễn ở `0024/0026/0027` và phân biệt rõ `forearm/incline plank` như `0009`).
  - Song song trước khi mở vòng holdout độc lập tiếp theo: thực hiện **review độc lập thứ hai (`R2` / `ADJUDICATOR`)** để chốt các ca tranh chấp (`knee push-up`, `Vasisthasana`/`side_plank`, `mountain climber`), và thu thập thêm ảnh `push-up` (`>= 19`) + `ASK` từ nguồn ngoài độc lập mới.
