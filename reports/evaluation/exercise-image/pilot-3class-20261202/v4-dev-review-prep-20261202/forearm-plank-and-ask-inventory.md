# Kiểm Kê `forearm plank` và `ASK` Còn Thiếu cho `v4-dev` (`0` Paid API)

> **Phạm vi:** chỉ đọc `train/` và các manifest đã mở; chưa mở `valid/`/`test/`, **chưa tự tải ảnh ngoài**, **không yêu cầu bắt buộc chuyên gia**.

## 1. Khoảng trống `forearm plank`

- **`forearm plank` thực tế trong `v3-dev`:** **`0`** (nếu áp dụng đề xuất `v4-dev`, chỉ còn `1` `p3ask-001` là `high plank` có nhãn chữ, cộng `2` ca `c2cand-002/014` đang chờ quyết định #4).
- **Mục tiêu tối thiểu đề xuất cho `v4-dev`:** **`12`** ảnh `forearm plank` rõ (chống 2 cẳng tay úp sấp, đa góc trước/chéo/ngang).
- **Nguồn đã có sẵn trên đĩa (`PREV/train` từ `unseen75` + `ext70`, đã user-reviewed = `plank`):** tìm thấy **`30`** ảnh (`0` trùng SHA-256 với `v3-dev`); sau lọc chặt `SHA-256` + `dHash <= 6` còn **`28`** ảnh sạch (bỏ `2` near-duplicate). *Lưu ý:* đây là nguồn dev từng dùng ở Cohort 1, **chỉ dùng cho `v4-dev`, không dùng cho Verification Holdout**.
- **Nguồn `D2/train/plank` chưa dùng tới:** còn **`98`** nhóm sạch chưa đưa vào `v3-dev`. Tuy nhiên do mẫu Wave A cho thấy `9/14` ảnh `D2/plank` lẫn side_plank/yoga/handstand, bất kỳ bổ sung nào từ `98` nhóm này đều **cần xem ảnh & lọc trực tiếp** trước khi nhận.

## 2. Khoảng trống `ASK` (`AMBIGUOUS` / `UNREADABLE`)

- **`ASK` hiện có trong `v3-dev`:** **`0`** (`askTotal=0`).
- **Dự kiến nếu duyệt các ca đề xuất chuyển `ASK` trong `v4-dev`:** ~**`12`** ca (gồm `p3ask-004, 008, 010, 014, 023, 024`, cùng các ca cân nhắc `c2cand-002, 014, 041, 043, 044, p3ask-002`).
- **Cần bổ sung thêm để đạt `15–20` `ASK`:** thêm **`3–8`** ảnh `ASK` thật (chưa tự tải ảnh ngoài; ưu tiên ảnh tự chụp/thu thập vào `D:\Projects\cohort2-dev-collection-20261202\ambiguous-unreadable\`).

### Danh sách bổ sung đề xuất (không yêu cầu bắt buộc chuyên gia)

| Hạng mục | Số lượng bổ sung | Hướng dẫn chuẩn bị |
|---|---:|---|
| `motion_blur_or_low_light` | 2-4 | Ảnh tự chụp bằng điện thoại trong điều kiện thiếu sáng/chuyển động nhẹ hoặc lọc ngưỡng mờ/tối từ phần chưa dùng của D1/D2/PREV train (lưu ngoài Git tại D:\Projects\cohort2-dev-collection-20261202\ambiguous-unreadable\). |
| `heavy_occlusion` | 2-3 | Chụp góc bị bàn tập/tạ/đồ vật che khớp khuỷu/vai/hông-gối (>50% khớp chính bị khuất). |
| `extreme_crop_or_distant` | 2-3 | Crop mất chi/khớp chính hoặc quay xa phòng rộng. |
| `multi_person_conflicting` | 2 | Ảnh có >=2 người tập các bài khác nhau trong cùng khung hình (không có khung chọn người chính). |
