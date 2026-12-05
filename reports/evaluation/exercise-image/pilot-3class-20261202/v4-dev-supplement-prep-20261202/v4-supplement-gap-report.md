# Chuẩn Bị Đợt Bổ Sung Cho `v4-dev` — Hoàn Toàn Offline (`0` Paid API)

> **v4 Manifest giữ nguyên:** `pilot-3class-manifest-v4-dev.json` (`N = 105`, SHA `88f327a15726cc5364adc8de6bb9479d5323b691ccab330ec4ac35a1c838c593`)  
> **Batch SHA-256:** `cc368ce7ff82f667d16477d1d62e62f6442955175ce807272c39e8893a43b267` | **`proposalStatus = PROPOSED_BY_AGENT_NOT_CONFIRMED_GT`**

## 1. Tổng hợp ứng viên đã kiểm tra trực quan & lọc trùng

- **Ứng viên `forearm plank` rõ, đa góc từ `PREV/train`:** **`18`** ca (vượt ngưỡng tối thiểu `12` ngay cả khi người dùng lọc lại; gồm 4 chính diện/xiên trước, 5 chéo 45–60°, 9 ngang 90° đa bối cảnh). Tất cả đều được kiểm tra trực tiếp từng ảnh.
- **Ứng viên `ASK` thật từ `D2/train` (`10` ca) & `D1/train` (`1` ca):** **`11`** ca (mờ/tối nặng, cắt/che khuất, xoay/lộn ngược thiếu tham chiếu, ghép 2 bài xung đột, và ảnh tĩnh `high plank` vs `top of push-up`). **Không** lấy ảnh khó mà vẫn rõ bài.
- **Kiểm trùng `SHA-256` & gần trùng `dHash`:** `0` trùng `SHA-256`, `0` trùng `source_group`, `0` trùng cụm video với `v4`; `min_dhash_to_v4 = 10` (`> 6`), `min_dhash_internal = 11` (`> 6`).
- **Nguồn, quyền sử dụng & lịch sử đã dùng:**
  - `PREV/train` (`18` ca `forearm plank`): `ROBOFLOW_CC_BY_4_0_FITNESS_V1I_COCO_TRAIN_ORIGIN_UNVERIFIED`, `trainProvenanceStatus = UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`; từng dùng trong Cohort 1 (`unseen75`/`ext70`) — **CHỈ DÙNG CHO `dev`, KHÔNG DÙNG CHO HOLDOUT**.
  - `D2/train` (`10` ca `ASK`) & `D1/train` (`1` ca `ASK`): `ROBOFLOW_CC_BY_4_0_*_TRAIN_ORIGIN_UNVERIFIED`, `trainProvenanceStatus = UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`; chưa từng chạy trong pilot A/B/C (`v1..v4`).

## 2. Báo cáo phần ảnh CÒN THIẾU (cần chủ dự án bổ sung thêm)

- **Mục tiêu `ASK` bổ sung:** `14–19` ảnh để đạt `15–20` `ASK` (hiện `v4` có `1` `ASK`).
- **Sau khi quét sạch các nguồn `train/` được phép dùng mà không ép ảnh rõ:** mới thu được **`11`** ứng viên `ASK` chân thật; thư mục thu thập ngoài Git `ambiguous-unreadable/` hiện có **`0`** ảnh.
- **Số ảnh `ASK` CÒN THIẾU ngay cả khi giữ cả 11 ứng viên này:** **`3–8` ảnh `ASK` mới** (nếu người dùng loại bớt ở bước review thì cộng thêm đúng số đã loại).

| Loại ảnh `ASK` cần bổ sung thêm | Số lượng đề xuất | Đặc tả trực quan cần chụp / cung cấp |
|---|---:|---|
| `heavy_occlusion` | **2–4** | Bài `plank` / `push-up` / `squat` bị tạ, bục tập, người khác hoặc vật dụng che >= 50% khớp vai/khuỷu hoặc hông/gối. |
| `motion_blur_or_low_light` | **1–2** | Ảnh `plank` hoặc `push-up` rung chuyển động rõ rệt hoặc rất thiếu sáng (không phải nền đen tường tối nhưng người rõ). |
| `multi_person_conflicting` | **0–2** | Ảnh >= 2 người cạnh nhau tập các bài khác nhau mà không có khung chỉ định người tập chính. |

## 3. Giao diện review mù

- Mở trình duyệt kiểm tra trực quan: `D:\Projects\cohort2-dev-collection-20261202\pilot-3class-v4-supplement-review\review-ui.html` (ẩn toàn bộ dự đoán A/B/C, cho xác nhận nhãn `SUPPORTED / OUT_OF_SCOPE / ASK` hoặc `LOẠI (NO)` và xuất `pilot-3class-v4-supplement-reviewed.csv`).
