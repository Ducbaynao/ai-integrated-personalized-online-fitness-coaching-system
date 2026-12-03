# Báo cáo Thí Nghiệm H1 — `A-v2.1` Only (`dryrun-offline`)

> **Loại bằng chứng:** `OFFLINE_MOCK_DRYRUN_NOT_MODEL_QUALITY`  
> **Tính chất:** **Dev tuning trên Cohort 1 đã phân tích** (`75` ảnh), chỉ thay **1 yếu tố** định nghĩa `plank`/che khuất; **không** chạy Stage 2 Reconcile hoặc H2.  
> **Giới hạn biến thiên:** So sánh với output `A-v2` đã lưu còn chịu biến thiên giữa hai lần gọi API ở `temperature=0.0`; không quy mọi thay đổi hoàn toàn cho prompt và **không** so chéo với pilot 70 ảnh.

## 1. Kết quả tách riêng (Recall / OOC FAR / UNKNOWN vs ASK)

- **Plank recall (`15` ca):** `0/15` (`ABSTAIN_UNKNOWN=0`, `DEFER_AMBIGUOUS=0`)
- **Squat recall (`15` ca):** `0/15` (`ABSTAIN_UNKNOWN=0`, `DEFER_AMBIGUOUS=0`)
- **Side plank OOC FAR (`15` ca):** `0/15` (`ABSTAIN_UNKNOWN=15`, `DEFER_AMBIGUOUS=0`)
- **OOC khác FAR (`30` ca):** `0/30` (`ABSTAIN_UNKNOWN=30`, `DEFER_AMBIGUOUS=0`)
- **UNKNOWN vs ASK (75 ca):** `PREDICT=30`, `ABSTAIN_UNKNOWN=45`, `DEFER_AMBIGUOUS=0`, `FAILURE=0`
- **Requests & Usage:** `75/90` calls, measured USD `$0.000000` / cap `$0.50`

## 2. So sánh ghép cặp với `A-v2` đã lưu (chú ý biến thiên 2 lần gọi riêng)

- **Known tổng (`30` ca):** `delta = -46.67 pp` (`CI95 [-63.33, -30.00]`)
- **Sửa đúng (`fixed`):** `0` (`plank`: `[]`, `squat`: `[]`)
- **Làm sai (`broken`):** `14` (`plank`: `[]`, `squat`: `['p2dev-002', 'p2dev-006', 'p2dev-012', 'p2dev-013', 'p2dev-014', 'p2dev-015', 'p2dev-022', 'p2dev-029', 'p2dev-031', 'p2dev-034', 'p2dev-044', 'p2dev-053', 'p2dev-060', 'p2dev-061']`)
- **OOC mới nhận nhầm:** `0` (`side_plank`: `0`, `other_ooc`: `0`)
