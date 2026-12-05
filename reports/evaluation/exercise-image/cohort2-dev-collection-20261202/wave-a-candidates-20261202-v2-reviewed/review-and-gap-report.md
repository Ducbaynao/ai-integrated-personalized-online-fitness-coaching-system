# Cohort 2 Dev Wave A (`v2-reviewed`) — Xác Nhận Nhãn & Bảng Thiếu Hụt

> **Trạng thái:** `USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER` (người dùng xác nhận ảnh, **chưa** có hai chuyên gia độc lập, **chưa** duyệt full taxonomy).  
> **Giới hạn nguồn & provenance:** Giữ toàn bộ `67/67` ca trong manifest; không loại ảnh theo kết quả model; **không** tuyên bố đã xác minh độc lập người/video hoặc không trùng tập train (`UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`).  
> **Manifest gốc (giữ nguyên):** `candidate-manifest-67-provisional.json` (`SHA-256: ad488fb7c46fa9afadc88a61ae14140c001d76e36fee5b3e161060720da6411e`)  
> **Manifest mới (`v2-reviewed`):** `cohort2-wave-a-manifest-v2-reviewed.json` (`SHA-256: 54e07039f00e5a0fb3bd56df79afe8c067f2c2aa5ae7ef464651fb9a0097116f`)  
> **CSV review gốc (lưu kèm bản sao):** `cohort2-wave-a-candidates-67-reviewed.csv` (`SHA-256: 0aea9620f9bb5fe6dfa6fbc7ddfc0b0efe2b20bec7813b733c1c863b94d67c36`)

## 1. Xác minh toàn vẹn & phân bổ nhãn sau review (`67/67` giữ nguyên)

- **Kiểm tra đĩa & manifest:** `67/67` `case_id` + `source_group` khớp manifest gốc; `67/67` ảnh trên đĩa khớp `SHA-256` (`0` mismatch).
- **Số lượng ứng viên đã review (`tổng = 67`):**
  - `plank`: **`13`**
  - `push-up`: **`16`**
  - `squat`: **`16`**
  - `OOC` (`OUT_OF_CATALOG`): **`22`** (`lunge=8`, `jumping_jacks=6`, `crunches=6`, `standing=1`, `superman=1`)
  - `AMBIGUOUS` / `UNREADABLE` (`ASK`): **`0`**

## 2. Lịch sử thay đổi nhãn (`3` thay đổi thực tế, `2` `EDIT_LABEL` không đổi nhãn)

| `case_id` | `source_group` | Quyết định UI | Nhãn cũ (`provisional`) | Nhãn mới (`v2-reviewed`) | Tính thay đổi thực tế |
|---|---|---|---|---|---|
| `c2cand-001` | `c2src_0849` | `EDIT_LABEL` | `plank` (`KNOWN_IN_CATALOG`) | **`OUT_OF_CATALOG:superman`** (`OUT_OF_CATALOG`) | **Có** |
| `c2cand-015` | `c2src_0956` | `EDIT_LABEL` | `plank` (`KNOWN_IN_CATALOG`) | **`push-up`** (`KNOWN_IN_CATALOG`) | **Có** |
| `c2cand-067` | `c2src_1011` | `EDIT_LABEL` | `OUT_OF_CATALOG:standing` (`OUT_OF_CATALOG`) | **`squat`** (`KNOWN_IN_CATALOG`) | **Có** |
| `c2cand-003` | `c2src_0856` | `EDIT_LABEL` | `plank` (`KNOWN_IN_CATALOG`) | `plank` (`KNOWN_IN_CATALOG`) | Không (nhãn giữ nguyên) |
| `c2cand-039` | `c2src_0986` | `EDIT_LABEL` | `squat` (`KNOWN_IN_CATALOG`) | `squat` (`KNOWN_IN_CATALOG`) | Không (nhãn giữ nguyên) |

## 3. Thiếu hụt theo mục tiêu Cohort 2 Dev (`19` lớp Known thiếu + `side_plank` + `ASK`)

- **`OUT_OF_CATALOG:side_plank`:** hiện có **`0` / `15`** → **còn thiếu `15` nhóm nguồn**.
- **`AMBIGUOUS` / `UNREADABLE` (`ASK`):** hiện có **`0` / `20`** → **còn thiếu `20` nhóm nguồn**.
- **19 lớp Known còn thiếu (`0` nhóm đã review, cần `10` nhóm/lớp = `190` nhóm nguồn):**

| # | Lớp Known còn thiếu | Đã review | Mục tiêu Cohort 2 Dev | Cần bổ sung |
|---:|---|---:|---:|---:|
| 1 | `barbell biceps curl` | 0 | 10 | **10** |
| 2 | `bench press` | 0 | 10 | **10** |
| 3 | `chest fly machine` | 0 | 10 | **10** |
| 4 | `deadlift` | 0 | 10 | **10** |
| 5 | `decline bench press` | 0 | 10 | **10** |
| 6 | `hammer curl` | 0 | 10 | **10** |
| 7 | `hip thrust` | 0 | 10 | **10** |
| 8 | `incline bench press` | 0 | 10 | **10** |
| 9 | `lat pulldown` | 0 | 10 | **10** |
| 10 | `lateral raise` | 0 | 10 | **10** |
| 11 | `leg extension` | 0 | 10 | **10** |
| 12 | `leg raises` | 0 | 10 | **10** |
| 13 | `pull up` | 0 | 10 | **10** |
| 14 | `romanian deadlift` | 0 | 10 | **10** |
| 15 | `russian twist` | 0 | 10 | **10** |
| 16 | `shoulder press` | 0 | 10 | **10** |
| 17 | `t bar row` | 0 | 10 | **10** |
| 18 | `tricep dips` | 0 | 10 | **10** |
| 19 | `tricep pushdown` | 0 | 10 | **10** |
