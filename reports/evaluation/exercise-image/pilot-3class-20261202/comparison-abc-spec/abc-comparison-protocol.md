# Kế Hoạch So Sánh A / B / C & Tập Kiểm Chứng Mới — Pilot 3 Bài (`Chưa Chạy Trả Phí`)

> **Trạng thái:** `SPEC_ONLY_NO_PAID_API_EXECUTED` | **Manifest:** `pilot-3class-manifest-v1.json` (`SHA-256: b97c841860bada66b5e9d8162dda8db87bc8e42190b8c267bbc62a9bdddfd0d8`)  
> **Ràng buộc:** A, B, C dùng chung taxonomy [`IMAGE-001-3class-pilot-v1`](../../../docs/08-ai/exercise-image-label-taxonomy-3class-pilot.md), cùng tập ảnh và quyền trả `SUPPORTED` / `OUT_OF_SCOPE` / `ASK`.

## 1. Định nghĩa 3 nhánh so sánh (cùng hệ quy chiếu)

| Nhánh | Mô hình & đầu vào | Có nhìn ảnh gốc? | Có thấy output `IMAGE-001`? | Ghi chú hạch toán |
|---|---|---:|---:|---|
| **A — `LLM Vision` độc lập** | Vision LLM + prompt trung tính 3 bài (`SUPPORTED`/`OUT_OF_SCOPE`/`ASK`) | **Có** | Không | `1` LLM call / ảnh; baseline nhận diện độc lập |
| **B — `IMAGE-001` (scope 3 bài)** | `IMAGE-001` CPU (22 lớp gốc → ngoài-3-bài sang `OUT_OF_SCOPE`; chưa đặt threshold) | **Có** (`pad-224`) | Có (tự thân) | `0` paid LLM call; không renormalize 3 lớp; ngoài-19 trên ảnh known tính là **sai** |
| **C — `C-hybrid_vision_reconcile` (`C-vision`)** | **Bước 1:** `IMAGE-001` CPU trả `top3` + cảnh báo closed-set 22 lớp. **Bước 2:** Vision LLM nhận **đồng thời ảnh gốc + output Bước 1** | **Có** *(nhấn mạnh: khác `C-text` trong code hiện tại)* | **Có** | **Cộng tổng 2 bước:** `latency = Bước 1 + Bước 2 (gồm retry)`, `cost = USD Bước 2 (gồm retry)` + hạch toán riêng `sửa đúng của B` vs `làm sai ca B đúng` |

## 2. Đề xuất tập kiểm chứng mới độc lập (`Verification Holdout`, chưa thu thập/mở)

- **Tối thiểu `180` ảnh mới đa nguồn** (`plank >= 35`, `push-up >= 35`, `squat >= 35`, `OUT_OF_SCOPE >= 50` gồm tối thiểu `20` `side_plank` + `30` bài gần danh mục như `lunge`, `crunches`, `deadlift`/`bench press`, `ASK >= 25`).
- Tách hoàn toàn theo `person_code`, `source_group`, video và `dHash <= 6` khỏi `Wave A` & dữ liệu Roboflow; giữ tỷ lệ khung hình tự nhiên (không stretch 640×640); gán nhãn mù bởi **2 chuyên gia độc lập + trọng tài**.

## 3. Tiêu chí chấp nhận đề xuất (cần chốt trước khi chạy trả phí / mở holdout)

1. `Known Top-1 Accuracy` & `3-class Macro F1`: kiểm định paired `C - A` với cluster bootstrap 95% CI theo `person_code`/`source_group`.
2. `OOC False Acceptance Rate <= 5%` (đo riêng `side_plank` nhận nhầm vào `plank`).
3. `ASK Correct Defer Rate` đo trên tập `ASK` thực tế mà không làm tụt coverage ảnh rõ.
4. `Timeout / Invalid Output <= 1%` (luôn tính trong mẫu số).
5. `p95 E2E latency` và `USD/ảnh` (tính cả 2 bước + retry) nằm trong trần chủ dự án duyệt; chọn LLM snapshot mới còn vòng đời dài (thay `gpt-4o-mini-2024-07-18`).

## 4. Đề xuất bước tích hợp tiếp theo (khi giữ nguyên `AI_EXERCISE_IMAGE_ENABLED=false`)

1. Thu bổ sung tối thiểu `side_plank` + `ASK` trên `dev` và khóa protocol/model/ngân sách trước khi thu holdout 3 bài.
2. Thực thi pilot/holdout so sánh A / B / C (ghi rõ kết quả thực đo trước mọi quyết định).
3. Nếu đạt gate mới: (a) bổ sung 3 bài thật vào Exercise Catalog (hiện `0/22` khớp), (b) chốt và đồng bộ `reasonCode="OUT_OF_SUPPORTED_SCOPE"` (nếu tách với `INFORMATION`/`CLARIFICATION_REQUIRED`), (c) triển khai `C-vision` nếu giữ nhánh C, và (d) hoàn thiện chính sách retention/TTL media (`IMG-07`).
