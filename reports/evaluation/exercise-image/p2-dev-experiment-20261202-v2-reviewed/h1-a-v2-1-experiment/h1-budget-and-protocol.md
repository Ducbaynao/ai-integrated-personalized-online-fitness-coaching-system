# Thí Nghiệm H1 — `A-v2.1` Only (Đóng Băng Chờ Duyệt Ngân Sách)

> **Trạng thái:** `FROZEN_H1_SINGLE_FACTOR_AWAITING_APPROVAL_LIVE_OFF` (**CHƯA** gọi API trả phí)  
> **Bản chất:** **Dev tuning** đơn yếu tố trên `75` ảnh Cohort 1 đã phân tích (`valid/` & `test/` vẫn đóng; không chạy Reconcile hoặc H2; không sửa policy sản phẩm).

## 1. Diff chính xác giữa `A-v2` và `A-v2.1` (chỉ sửa đúng quy tắc `plank`/che khuất)

```diff
--- prompt-a-v2 (frozen baseline)
+++ prompt-a-v2-1 (H1 single-factor plank/occlusion edit)
@@ -5,6 +5,6 @@
 IMAGE-001-tax-v2-proposed.
 Boundary rules:
-'plank' ONLY covers prone symmetric planks on both forearms or straight arms facing the floor;
-lateral 'side plank' (on one forearm/hand), yoga 'child pose', 'cobra pose', and 'superman' are OUTSIDE the 22 classes -> return UNKNOWN_OUT_OF_CATALOG.
+'plank' covers prone planks where the chest, abdomen, and toes face down toward the floor with a straight body held on forearms or hands—including side-profile views where the far arm is occluded by the near arm (do not require both arms to be separately visible);
+lateral 'side plank' (torso/hips rotated sideways onto one forearm/hand), yoga 'child pose', 'cobra pose', and 'superman' are OUTSIDE the 22 classes -> return UNKNOWN_OUT_OF_CATALOG (use DEFER_AMBIGUOUS rather than ABSTAIN_UNKNOWN only if occlusion prevents telling prone plank from side plank or push-up).
 'push-up' requires bent elbows or pressing/lowering posture (if static high-plank vs push-up is unclear -> AMBIGUOUS_DEFER).
 'squat' covers bodyweight, goblet/dumbbell, and barbell squats (lunges/leg press -> UNKNOWN_OUT_OF_CATALOG).
```

## 2. Hash đóng băng (`frozen-config-h1-a-v2-1.json`)

| Thành phần | SHA-256 |
|---|---|
| `unseen-train-holdaside-75-manifest-v2-reviewed.json` (`75` ảnh) | `dcd7cbd9e1da48ad4d18335c8fd527644cd020f1599b284e43d1abfb79221156` |
| `p2_stage1_predictions.jsonl` (`A-v2` đã lưu làm đối chứng) | `41266449ad59538a014029b3447e9e692e75916d37e7e85bfcc47af118b0f913` |
| `prompt_a_v2` | `baa771dec14af58940c4e6eb07657fd30dd711fa073fbf64742576ce02303036` |
| **`prompt_a_v2_1` (H1)** | `3cf624a5e6800765169f44ae3028c5ba2924e92edc56082c7f80ce2ab96fbb6e` |
| `system_prompt` | `287663f7f7ed5442e0ee94cca55256639c9a4b3be7d4df7ef13b2cb32891d448` |
| `response_schema_v2` | `aa0564998e3aea0f76f6bd103c6cd65a9617d411067ba4089c07dfe61ff4cca5` |

## 3. Dự toán riêng & Giới hạn runner (`gpt-4o-mini-2024-07-18`, `detail=high`)

- **Số request:** `75` danh định (`A-v2.1` only), hard cap **`90`** (`+15` retry allowance).
- **Chi phí (`detail=high`, `in_tok≈26.191`, `$0.15/1M` in, `$0.60/1M` out):** kỳ vọng **`~$0.2960 USD`**, trần cứng tại `90` req reserve `$0.3713 USD` → **Hard cap runner: `$0.50 USD`**.
- **Lệnh dry-run offline (0 API):** `services\ai-service\.venv\Scripts\python.exe tools\exercise_image_benchmark.py h1-a-v2-1-dry-run --manifest reports\evaluation\exercise-image\p2-dev-experiment-20261202-v2-reviewed\unseen-train-holdaside-75-manifest-v2-reviewed.json --images-root "C:\Users\Admin\Downloads\fitness.v1i.coco\train" --baseline-predictions reports\evaluation\exercise-image\p2-dev-experiment-20261202-v2-reviewed\live-shared-stage1-high-20261202\p2_stage1_predictions.jsonl --output-root reports\evaluation\exercise-image\p2-dev-experiment-20261202-v2-reviewed\h1-a-v2-1-experiment --run-id dryrun-offline`
- **Lệnh preflight (live OFF mặc định):** `services\ai-service\.venv\Scripts\python.exe reports\evaluation\exercise-image\p2-dev-experiment-20261202-v2-reviewed\h1-a-v2-1-experiment\run-h1-a-v2-1.py`
- **Lệnh chạy live (CHỈ chạy sau khi bạn duyệt ngân sách `$0.50`):** `services\ai-service\.venv\Scripts\python.exe reports\evaluation\exercise-image\p2-dev-experiment-20261202-v2-reviewed\h1-a-v2-1-experiment\run-h1-a-v2-1.py --execute`

## 4. Ràng buộc diễn giải kết quả

1. Báo cáo tách riêng recall `plank` (`15`), recall `squat` (`15`), FAR `side_plank` (`15`), FAR OOC khác (`30`), `UNKNOWN` vs `ASK`, và số ca sửa đúng / làm sai so với `A-v2` đã lưu.
2. Đây là **dev tuning**; đối chiếu giữa lần chạy mới `A-v2.1` và output cũ `A-v2` còn chịu biến thiên giữa hai lần gọi riêng ở `temperature=0.0` (không quy mọi thay đổi hoàn toàn cho prompt).
3. **Không** so sánh độ chính xác giữa pilot 70 ảnh và Cohort 1 (`75` ảnh); phân biệt rõ bằng chứng `MockTransport`/dry-run offline với bằng chứng live API.
