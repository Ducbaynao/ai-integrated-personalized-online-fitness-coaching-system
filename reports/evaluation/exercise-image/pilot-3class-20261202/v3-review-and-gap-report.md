# Pilot 3 Bài — Kết Quả Áp Dụng Review Ứng Viên `ASK` (`v3-dev`)

> **Manifest mới (`v3-dev`):** `pilot-3class-manifest-v3-dev.json` (`SHA-256: 78f5e36b5c764603faf3d165797a74ec9e3a976147c3889db2b15133a4e7ba53`)  
> **Manifest `v2-dev` gốc (giữ nguyên):** `pilot-3class-manifest-v2-dev.json` (`SHA-256: 27d318d4608db1c3d3520fade45e6a6bcc108298728312c3fb787b7527aff2eb`)  
> **CSV review gốc (lưu kèm bản sao):** `pilot-3class-ask-reviewed.csv` (`SHA-256: 0e15a46c1f2fd45df64eae17c1c384524c6e36af37ba2045698c81af42584ff6`)  
> **Cảnh báo bắt buộc:** Tập **`v3-dev` hiện có `ASK = 0`** vì 23/24 ca giữ lại đều được xác nhận sang `SUPPORTED`/`OUT_OF_SCOPE` và `p3ask-012` bị loại (`include=NO`). **Không được kết luận khả năng hỏi lại (`ASK`) đã đạt; đây là `dev`, không phải `Verification Holdout`.**

## 1. Xác minh toàn vẹn & chống trùng lặp sau gộp

- **Số dòng CSV đối chiếu:** `24/24` (`included = 23`, `excluded = 1` [`p3ask-012`]).
- **Kiểm tra hash trên đĩa:** `24/24` ảnh khớp `SHA-256`.
- **Kiểm tra trùng sau gộp (`105` ca):** `duplicateImageSha256 = 0`, `duplicateSourceGroups = 0`.

## 2. Bảng số lượng `pilot-3class-manifest-v3-dev.json` (`105` ảnh `dev`)

| Nhóm / Lớp | `v2-dev` | Bổ sung từ 23 ca `YES` | `v3-dev` cuối | Ghi chú |
|---|---:|---:|---:|---|
| `plank` (`SUPPORTED`) | 13 | +1 | **14** | `p3ask-001` |
| `push-up` (`SUPPORTED`) | 16 | +7 | **23** | `p3ask-006, 015, 016, 017, 018, 021, 022` |
| `squat` (`SUPPORTED`) | 16 | +13 | **29** | `13` ca mới |
| `OUT_OF_SCOPE` | 37 | +2 | **39** | `+lunge` (`p3ask-003`), `+crunches` (`p3ask-005`) |
| **`ASK`** (`AMBIGUOUS`/`UNREADABLE`) | 0 | **0** | **0** | **`p3ask-012` (`UNCERTAIN`) bị loại theo `include=NO`** |
| **Tổng cộng (`SUPPORTED`+`OOS`+`ASK`)** | **82** | **+23** | **105** | `1` ca loại (`p3ask-012`) lưu riêng ở `excludedCases` |

## 3. Lịch sử thay đổi 24 ca ứng viên

| `case_id` | `source_group` | Nhãn provisional | Quyết định CSV | Kết quả áp dụng (`v3-dev`) | `include` |
|---|---|---|---|---|---|
| `p3ask-001` | `asksrc_001_00000360_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `plank` | **YES** |
| `p3ask-002` | `asksrc_002_000004-frame-at-0m3s_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `squat` | **YES** |
| `p3ask-003` | `asksrc_003_1-32_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | OUT_OF_SCOPE: `OUT_OF_SCOPE:lunge` | **YES** |
| `p3ask-004` | `asksrc_004_2_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `squat` | **YES** |
| `p3ask-005` | `asksrc_005_crunches-16432605673x2_j` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | OUT_OF_SCOPE: `OUT_OF_SCOPE:crunches` | **YES** |
| `p3ask-006` | `asksrc_006_youtube-159_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `push-up` | **YES** |
| `p3ask-007` | `asksrc_007_000026-frame-at-0m2s_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `squat` | **YES** |
| `p3ask-008` | `asksrc_008_000052-frame-at-0m1s_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `squat` | **YES** |
| `p3ask-009` | `asksrc_009_000055-frame-at-0m2s_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `squat` | **YES** |
| `p3ask-010` | `asksrc_010_000063-frame-at-0m2s_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `squat` | **YES** |
| `p3ask-011` | `asksrc_011_000067-frame-at-0m7s_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `squat` | **YES** |
| `p3ask-012` | `asksrc_012_000078-frame-at-0m3s_jpg` | `AMBIGUOUS:needs_ask_review` | `UNCERTAIN` | EXCLUDED (`AMBIGUOUS:reviewer_uncertain`) | **NO** |
| `p3ask-013` | `asksrc_013_000024-frame-at-0m3s_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `squat` | **YES** |
| `p3ask-014` | `asksrc_014_000054-frame-at-0m2s_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `squat` | **YES** |
| `p3ask-015` | `asksrc_015_frame_0006_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `push-up` | **YES** |
| `p3ask-016` | `asksrc_016_frame_0009_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `push-up` | **YES** |
| `p3ask-017` | `asksrc_017_frame_0010_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `push-up` | **YES** |
| `p3ask-018` | `asksrc_018_frame_0019_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `push-up` | **YES** |
| `p3ask-019` | `asksrc_019_-_20241017134118_png_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `squat` | **YES** |
| `p3ask-020` | `asksrc_020_-_20241017134250_png_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `squat` | **YES** |
| `p3ask-021` | `asksrc_021_youtube-336_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `push-up` | **YES** |
| `p3ask-022` | `asksrc_022_youtube-638_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `push-up` | **YES** |
| `p3ask-023` | `asksrc_023_000080-frame-at-0m3s_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `squat` | **YES** |
| `p3ask-024` | `asksrc_024_000081-frame-at-0m3s_jpg` | `AMBIGUOUS:needs_ask_review` | `EDIT_LABEL` | SUPPORTED: `squat` | **YES** |
