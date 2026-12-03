# Đề xuất Policy kết hợp IMAGE-001 + LLM Vision từ dữ liệu Dev (`fitness.v1i.coco/train`)

> **Trạng thái:** **ĐỀ XUẤT CHỈ ĐỂ THIẾT KẾ — KHÔNG TỰ ÁP DỤNG VÀO AGENT.**  
> **Cơ sở dữ liệu:** Tập `dev` tạm thời (`TRAIN_SPLIT_ONLY`, `1 reviewer`), chỉ gồm **`2/22` bài known (`plank`, `squat`)** và **`4` nhóm out-of-catalog (`side_plank`, `superman`, `child_pose`, `cobra_pose`)** từ Roboflow (`640x640 Stretch` + box brightness). **Chưa đủ để chọn ngưỡng production cho toàn bộ 22 lớp.**

---

## 1. Kết luận cốt lõi từ phân tích thực nghiệm

1. **Softmax cao hoàn toàn KHÔNG chứng minh ảnh thuộc danh mục (`OUT_OF_CATALOG` tràn ngưỡng nặng):**
   - `known_correct` (`n=19`): `top1_score` p50 = `0.8487`, `margin` p50 = `0.6988`.
   - `known_wrong` (`n=51`): `top1_score` p50 = `0.7184` (p90 = `0.9537`, max = `0.9974`), `margin` p50 = `0.5446`.
   - `unknown (OOC)` (`n=147`): `top1_score` p50 = **`0.8319`** (p90 = **`0.9880`**, max = **`0.9997`**), `margin` p50 = **`0.7037`**.
   - Ngay cả tại ngưỡng gắt (`top1_min=0.90`, `margin_min=0.40`), `56 / 147` (`38,1%`) ảnh ngoài danh mục vẫn lọt ngưỡng, trong khi coverage của `known` tụt xuống `21,4%`.
2. **Domain shift làm giảm mạnh độ tin cậy Top-1 của `IMAGE-001` ngoài tập Kaggle gốc:**
   - Trên `fitness.v1i.coco`, `IMAGE-001` đạt `19/30` (`63,3%`) cho `plank` (`29/30` trong Top-3) và **`0/41` (`0,0%`) cho `squat` bodyweight bị stretch** (nhầm sang `push-up`, `russian twist`, v.v.), trái ngược với `90,9%` trên pilot nội bộ Kaggle (`D` trước đó cũng sửa được lỗi ngoài Top-3 khi LLM được xem ảnh trực tiếp).
3. **Hệ quả kiến trúc:** **`IMAGE-001` softmax đơn lẻ KHÔNG thể làm cổng chấp nhận/từ chối OOC tự trị.** LLM Vision (hoặc bộ detector out-of-distribution riêng trên embedding/logit chưa chuẩn hóa) là lớp kiểm chứng bắt buộc cho `C-vision` / `D`.

---

## 2. Đề xuất Policy 3 tầng (Ứng viên — Hỏi lại — Chuyển LLM Vision)

Thay vì dùng ngưỡng softmax để "kết luận chắc chắn thuộc danh mục", đề xuất kiến trúc **Candidate-or-Escalate** trên luồng conversation của agent (chỉ triển khai ở pha sau khi `IMG-02` duyệt chuyển từ `C-text` sang `C-vision` / `D`):

| Tầng quyết định | Điều kiện kích hoạt dự kiến | Hành động hệ thống & UI | Lý do / căn cứ từ dữ liệu dev + pilot |
|---|---|---|---|
| **Tầng 1: Trả ứng viên nhanh có cảnh báo (Candidate-only, KHÔNG khẳng định OOC=False)** | Chưa được phép auto-accept làm ground truth; chỉ hiển thị **Top-3 ứng viên kèm disclaimer** khi feature ở chế độ tiết kiệm/chờ duyệt **hoặc** khi đã qua kiểm chứng LLM Vision (Tầng 3) và LLM xác nhận khớp ảnh.<br>*(Nếu muốn nhánh nhẹ không gọi LLM với rủi ro cao hơn ở tương lai, chỉ xét trên nhóm lớp đã có calibration riêng trên ảnh thật không stretch — hiện CHƯA đạt).* | Trả `INFORMATION` kèm Top-3 ứng viên (`scoreType=uncalibrated_softmax`), yêu cầu học viên xác nhận nhãn nếu dùng cho tham chiếu; **không** tự ghi nhận hoàn thành buổi tập hay map ID giả. | `plank` trong dev đạt `29/30` (`96,7%`) trong Top-3 nhưng chỉ `19/30` Top-1 (`10` ca đứng ở top-2/3 sau `push-up`); pilot nội bộ cho thấy `IMAGE-001` Top-3 hỗ trợ tốt nếu có LLM kiểm chéo. |
| **Tầng 2: Chuyển sang LLM Vision (`D` — Vision + Top-3 ứng viên)** | **Mặc định khuyến nghị cho mọi lượt có ảnh khi `C-vision` được phê duyệt**, hoặc tối thiểu **bắt buộc escalate** khi rơi vào một trong các điều kiện:<br>1) `top1_score < 0.85` hoặc `margin < 0.40`;<br>2) Top-1 thuộc nhóm lớp dễ hút nhầm OOC/bodyweight (`push-up`, `russian twist`, `plank`);<br>3) Ảnh có tỷ lệ khung hình/ánh sáng lạ hoặc nghi ngờ khác domain gym barbell/machine gốc. | Gọi LLM Vision kèm **cùng bytes ảnh + Top-3 ứng viên `IMAGE-001`** với prompt kiểu **Arm D**: cho phép LLM **chọn ngoài Top-3**, chọn `OUT_OF_CATALOG` (`UNKNOWN`), hoặc chuyển sang **Hỏi lại (`ASK`)**. | Ở pilot nội bộ `N=66`, `D` đạt selective accuracy **`93,4%`** và sửa được cả ca đúng ngoài Top-3 (`tricep pushdown`). Trên dev OOC, ngưỡng softmax `0.85` vẫn để lọt `44,2%` ca OOC (`Child's Pose`, `Cobra`, `Sideplank`, `Superman`), nên LLM xem ảnh trực tiếp là tuyến chặn duy nhất có cơ sở thị giác. |
| **Tầng 3: Hỏi lại (`CLARIFICATION_REQUIRED` / `ASK` hoặc `UNKNOWN`)** | Khi:<br>1) `D` (LLM Vision) trả `DEFER_AMBIGUOUS` (nhiều người như `squat44`, collage `squat53`, góc che khuất/mờ, hoặc `plank` vs `push-up` tĩnh khó phân biệt);<br>2) `D` trả `ABSTAIN_UNKNOWN` (bài Yoga/Calisthenics ngoài 22 nhãn như `Sideplank`, `Superman`, `Child's Pose`, `Cobra`). | Trả `CLARIFICATION_REQUIRED` hỏi học viên xác nhận góc chụp/tên bài hoặc đề nghị gửi ảnh rõ 1 người, **hoặc** thông báo bài tập có thể nằm ngoài danh mục 22 bài hỗ trợ hiện tại (`UNKNOWN`) — **không ép đoán**. | Trong pilot `D` đã chủ động `DEFER_AMBIGUOUS` `5` ca giúp giảm đoán sai; trong dev có ảnh 2 người, ảnh ghép 2 góc, ảnh minh họa/chữ (`47` nhóm cần review). |

---

## 3. Khoảng trống dữ liệu cần bổ sung trước khi freeze ngưỡng cho 22 bài

1. **Xác nhận từ người dùng + reviewer độc lập thứ 2** cho **47 nhóm `NEEDS_USER_CONFIRMATION`** (đặc biệt **21 nhóm `object`**: `16` `plank006..048` + `5` Cobra Pose) theo `review-checklist.csv` và contact sheets.
2. **Độ phủ Known cho 20 lớp còn thiếu:** tập `fitness.v1i.coco` chỉ có `plank` và `squat`. Cần dữ liệu độc lập cho 20 bài còn lại, đặc biệt các cặp dễ nhầm (`bench press` / `incline` / `decline`, `deadlift` / `romanian deadlift`, `barbell biceps curl` / `hammer curl`, `lat pulldown` / `pull up`, `chest fly machine` / `tricep pushdown`).
3. **Ảnh thực tế không qua Roboflow stretch (`640x640`) và box-brightness tint:** cần ảnh chụp thật từ camera điện thoại dọc/ngang giữ nguyên EXIF và tỷ lệ gốc để kiểm chứng riêng sự sụt giảm `squat` (`0/40` trên ảnh stretch vs `87,2%` trên tập nội bộ).
4. **Mẫu Out-of-Catalog gần domain gym tạ/máy hơn:** `Sideplank`, `Superman`, `Child's Pose`, `Cobra` chủ yếu là bài thảm không tạ; cần bổ sung OOC có tạ/máy (vd `dumbbell fly`, `lunges`, `leg press`, `kettlebell swing`, `cable row`) và ảnh không phải tập luyện / nhiều người / che khuất.
