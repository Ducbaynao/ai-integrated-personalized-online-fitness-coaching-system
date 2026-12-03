# Danh Sách Ảnh Cần Bổ Sung Tối Thiểu Cho Pilot 3 Bài (`plank`, `push-up`, `squat`)

- **Manifest hiện tại:** `pilot-3class-manifest-v1.json` (`SHA-256: b97c841860bada66b5e9d8162dda8db87bc8e42190b8c267bbc62a9bdddfd0d8`)
- **Đã có (`67` ảnh `dev`, giữ nguyên):** `plank=13`, `push-up=16`, `squat=16`, `OUT_OF_SCOPE=22` (`lunge=8, jumping_jacks=6, crunches=6, standing=1, superman=1`), `ASK=0`.
- **Hoãn (`DEFERRED`):** không bắt buộc thu đủ 19 bài khác hoặc bộ 280 ảnh 22 lớp cho pilot 3 bài.

## Thiếu bắt buộc tối thiểu ngay trên `dev`

1. **`OUT_OF_SCOPE:side_plank`: `0` -> cần bổ sung tối thiểu `15` nhóm nguồn** (nghiêng trái/phải, chống cẳng tay & bàn tay thẳng, góc chính diện & chếch).
2. **`ASK` (`AMBIGUOUS` / `UNREADABLE`): `0` -> cần bổ sung tối thiểu `15`–`20` ảnh** (ví dụ `high_plank_vs_pushup_unclear`: `4`, `heavy_occlusion`: `4`, `motion_blur_low_light`: `3–4`, `extreme_crop`: `2`, `multi_person_conflicting`: `2`).

## Bổ sung bắt buộc trước khi đánh giá Holdout / nghiệm thu

3. **Tập kiểm chứng mới đa nguồn (`Verification Holdout`, tỷ lệ khung hình điện thoại tự nhiên, có `person_code` + `consent_reference`, tách nguồn với Roboflow `train/` và gán nhãn mù 2 chuyên gia độc lập):**
   - Đề xuất tối thiểu **`>= 180` ảnh**: `plank >= 35`, `push-up >= 35`, `squat >= 35`, `OUT_OF_SCOPE >= 50` (trong đó `side_plank >= 20` + `30` bài gần/ngoài phạm vi 3 bài), `ASK >= 25`.
