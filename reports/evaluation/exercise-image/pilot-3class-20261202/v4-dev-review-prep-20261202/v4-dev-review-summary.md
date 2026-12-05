# Chuẩn Bị Bộ Review `v4-dev` Hoàn Toàn Offline (`0` Paid API)

> **v3 Manifest:** `pilot-3class-manifest-v3-dev.json` (`N = 105`, SHA `78f5e36b5c764603faf3d165797a74ec9e3a976147c3889db2b15133a4e7ba53`)  
> **Proposals SHA-256:** `6f0721fcc384987f5615b33bc7bc714ea5a1d3992cc2a78d0eeee918dfd1be69` | **`proposalStatus = PROPOSED_FOR_OWNER_REVIEW_NOT_CONFIRMED_GT`**

## 1. Thành phần đã chuẩn bị

- **Giao diện review mù ngoài Git:** `D:\Projects\cohort2-dev-collection-20261202\pilot-3class-v4-review\review-ui.html` (`35` ảnh có dấu hiệu sai nhãn / thiếu bằng chứng / ranh giới taxonomy, **ẩn toàn bộ dự đoán AI A/B/C**, chọn trực tiếp `SUPPORTED / OUT_OF_SCOPE / ASK` và 4 quyết định taxonomy của chủ dự án).
- **Bản đề xuất chỉnh nhãn riêng (`35` ca, giữ `70` ca còn lại của `v3` nguyên trạng):** `v4-dev-label-proposals.json` & `v4-dev-label-proposals.csv`.
- **Kiểm kê & danh sách bổ sung `forearm plank` & `ASK`:** `forearm-plank-and-ask-inventory.md` & `.json` (`30` `PREV/train` plank đã review với `28` ca qua `dHash>6`; `98` nhóm `D2/train/plank` còn dư cần lọc mắt; thiếu `3–8` `ASK` bổ sung để đạt `15–20`).
- **Bản nháp Prompt/Schema `v2` & Protocol `A/B/A2/C`:** `prompt-schema-v2-and-aba2c-protocol.md` & `.json` (nhất quán Stage 1 / A2 / C; chưa thay cấu hình `v1`).

## 2. Bốn quyết định taxonomy cần chủ dự án chốt

- **`reverse_plank`** (ca `c2cand-003`): khuyến nghị `OUT_OF_SCOPE:reverse_plank` — Taxonomy hiện hành định nghĩa plank là nằm sấp hướng mặt/ngực/bụng xuống sàn; reverse plank chưa được liệt kê tường minh.
- **`wall_plank`** (ca `c2cand-010`): khuyến nghị `OUT_OF_SCOPE:wall_plank` — Hiện taxonomy quy định plank là tư thế nằm sấp hướng xuống mặt đất.
- **`wall_push_up`** (ca `p3ask-021`): khuyến nghị `OUT_OF_SCOPE:wall_push_up` — Thuộc danh sách biên giới §4.2 cần chủ dự án chốt để đồng nhất dữ liệu và prompt.
- **`static_high_plank_vs_top_pushup`** (ca `c2cand-002, c2cand-014, c2cand-023, c2cand-016, c2cand-019, c2cand-020, c2cand-021, p3ask-001, p3ask-017, p3ask-022`): khuyến nghị `PER_IMAGE_ASK_WHEN_INDISTINGUISHABLE` — Trên ảnh tĩnh đơn khung hình, đỉnh push-up khi khóa khuỷu trùng hình học với high plank; c2cand-002/014 đang gắn plank trong khi c2cand-016/019/020/021/023/p3ask-017 đang gắn push-up.
