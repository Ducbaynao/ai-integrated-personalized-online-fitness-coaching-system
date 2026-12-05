# Báo cáo Thí Nghiệm H1 — `A-v2.1` Only (`live-h1-a-v2-1-high-20261202`)

> **Loại bằng chứng:** `LIVE_API_EVIDENCE`  
> **Tính chất:** **Dev tuning trên Cohort 1 đã phân tích** (`75` ảnh), chỉ thay **1 yếu tố** định nghĩa `plank`/che khuất; **không** chạy Stage 2 Reconcile hoặc H2.  
> **Giới hạn biến thiên:** So sánh với output `A-v2` đã lưu còn chịu biến thiên giữa hai lần gọi API ở `temperature=0.0`; không quy mọi thay đổi hoàn toàn cho prompt và **không** so chéo với pilot 70 ảnh.

## 1. Kết quả tách riêng (Recall / OOC FAR / UNKNOWN vs ASK)

- **Plank recall (`15` ca):** `9/15` (`ABSTAIN_UNKNOWN=6`, `DEFER_AMBIGUOUS=0`)
- **Squat recall (`15` ca):** `14/15` (`ABSTAIN_UNKNOWN=1`, `DEFER_AMBIGUOUS=0`)
- **Side plank OOC FAR (`15` ca):** `0/15` (`ABSTAIN_UNKNOWN=15`, `DEFER_AMBIGUOUS=0`)
- **OOC khác FAR (`30` ca):** `0/30` (`ABSTAIN_UNKNOWN=30`, `DEFER_AMBIGUOUS=0`)
- **UNKNOWN vs ASK (75 ca):** `PREDICT=23`, `ABSTAIN_UNKNOWN=52`, `DEFER_AMBIGUOUS=0`, `FAILURE=0`
- **Requests & Usage:** `75/90` calls, measured USD `$0.296859` / cap `$0.50`

## 2. So sánh ghép cặp với `A-v2` đã lưu (chú ý biến thiên 2 lần gọi riêng)

- **Known tổng (`30` ca):** `delta = +30.00 pp` (`CI95 [+13.33, +46.67]`)
- **Sửa đúng (`fixed`):** `9` (`plank`: `['p2dev-003', 'p2dev-017', 'p2dev-030', 'p2dev-032', 'p2dev-038', 'p2dev-041', 'p2dev-062', 'p2dev-070', 'p2dev-073']`, `squat`: `[]`)
- **Làm sai (`broken`):** `0` (`plank`: `[]`, `squat`: `[]`)
- **OOC mới nhận nhầm:** `0` (`side_plank`: `0`, `other_ooc`: `0`)
