# Pilot A/B/C — 105 ảnh v3-dev, 02/12/2026

Đã hoàn thành đúng một vòng với `gpt-4.1-mini-2025-04-14`, `detail=high`. Stage 1 dùng chung làm A; B tái sử dụng kết quả CPU đã xác minh hash; C chạy Reconcile theo routing đã đóng băng. Không mở valid/test, đổi model hoặc sửa policy sản phẩm.

## Kết quả

| Chỉ số | A: LLM Vision | B: IMAGE-001 CPU đã lưu | C: Reconcile |
|---|---:|---:|---:|
| Đúng trên 66 ảnh thuộc 3 bài | 33/66 (50,00%) | 10/66 (15,15%) | 36/66 (54,55%) |
| Plank | 0/14 | 0/14 | 0/14 |
| Push-up | 20/23 | 10/23 | 22/23 |
| Squat | 13/29 | 0/29 | 14/29 |
| Nhận nhầm ảnh ngoài phạm vi | 0/39 | 22/39 | 0/39 |
| Nhận nhầm side plank | 0/15 | 11/15 | 0/15 |
| Coverage trên 66 ảnh | 53,03% | 51,52% | 57,58% |
| Độ chính xác trên ảnh đã trả nhãn hỗ trợ | 94,29% | 29,41% | 94,74% |
| Macro F1 gồm false positive từ OOC | 0,502646 | 0,101010 | 0,529111 |

C tăng **4,55 điểm phần trăm**, tương ứng thêm ròng **3/66** ca đúng. Sửa đúng 4 ca: `c2cand-015`, `c2cand-023`, `c2cand-067`, `p3ask-011`. Làm sai 1 ca: `p3ask-002` (squat → ASK). Hai ca đổi quyết định nhưng vẫn sai: `p3ask-004`, `p3ask-014`. Không có ca OOC bị C sửa sai hoặc sửa đúng vì A đã đúng 39/39.

Đây là so sánh toàn bộ pipeline C với A. Vì C có thêm một lượt LLM, chưa thể quy toàn bộ mức tăng cho classifier B; cần đối chứng lượt LLM thứ hai không có B nếu muốn tách tác dụng riêng của B. Không gọi thêm API trong công việc này.

## Request, chi phí và độ trễ

- Stage 1: **105** request; Reconcile: **94**; bỏ qua nhờ đồng thuận: **11**; tổng **199/242** request inference, **0 retry**, **0 timeout/lỗi HTTP/output không hợp lệ**. B không gọi LLM.
- Chi phí tính trực tiếp từ tổng token, chưa làm tròn từng request: A **0,0685704 USD**; Reconcile tăng thêm **0,0598768 USD**; tổng **0,1284472/0,50 USD**. Ledger gốc ghi **0,128438 USD** do làm tròn từng request tới 6 chữ số thập phân; giữ nguyên chứng cứ gốc. Chưa đối soát hóa đơn nhà cung cấp.
- Có thêm **2 GET /v1/models** không gửi ảnh, không tính token; nếu tính mọi HTTP request tới OpenAI là **201**, vẫn dưới 242.
- Thời gian trung bình A **2,136 giây**, C **3,983 giây**, tăng **1,847 giây/ảnh**. p95 A **2,967 giây**, C **5,558 giây**; p95 của phần thời gian tăng thêm **2,707 giây**. Không cộng thời gian replay CPU B; đây không phải phép đo end-to-end sản phẩm.

## Preflight và đóng băng

GET snapshot trả **200**, đúng ID; tất cả 199 phản hồi cũng được kiểm tra đúng snapshot. Đã xác minh hash 105 ảnh, manifest, runner, prompt, schema và kết quả B; tất cả ảnh 640×640. Công thức hiện hành: patch 32px, nhân 1,62, làm tròn lên → **648 token ảnh/ảnh**, khoảng **0,0002592 USD** riêng phần ảnh. Giá mỗi triệu token: input **0,40**, cached input **0,10**, output **1,60 USD**. Dự toán trước chạy **0,227238 USD/242 request** gồm dự phòng token văn bản và đầu ra.

Nguồn chính thức đã kiểm tra: [model và giá](https://developers.openai.com/api/docs/models/gpt-4.1-mini), [token ảnh](https://developers.openai.com/api/docs/guides/images-vision). Trang model hiện đánh dấu **Deprecated**; không đổi model. Trường `estimate.lifecycleNote` kế thừa mô tả cũ “Active”; mô tả đã sửa ở cấp đầu của cấu hình đóng băng là căn cứ hiện hành. Không chỉnh chứng cứ sau chạy.

- Manifest SHA-256: `78f5e36b5c764603faf3d165797a74ec9e3a976147c3889db2b15133a4e7ba53`.
- Cấu hình đã pin trước gửi ảnh: [authorized-config.json](authorized-config.json), [hash cấu hình](authorized-config.sha256).
- [Preflight ngay trước chạy](execution-preflight.json), [summary](summary.json), [mọi request](attempts.jsonl), [kiểm tra độc lập và ca thay đổi](verification.json).
- Kiểm tra: 5 test pilot đạt; 2 test ngân sách/token/Stage 1 dùng chung đạt; ruff đạt cho wrapper và script kiểm chứng. Lần test đầu không collect được vì thiếu PIL trong môi trường service; chạy lại với thư viện môi trường inference đã có thì đạt, không cài thêm dependency.

## Quyết định sau pilot

Chưa đủ cơ sở đưa C vào sản phẩm. Plank **0/14** và squat **14/29** vẫn là khoảng trống lớn. Bước tiếp theo phù hợp là phân tích offline các ca plank/squat sai, đối chiếu ảnh, ground truth, mô tả `observed_exercise` và taxonomy/prompt hiện hành trước khi thiết kế thay đổi có phiên bản. Không tự chạy thêm vòng trả phí hoặc thay policy.

Tập này chỉ là **dev**, gồm 66 known và 39 OOC, không có mẫu ASK; chưa đo được khả năng defer trên ground-truth ASK. Chưa xác minh độc lập nguồn train, không phải holdout và không chứng minh mức cải thiện tổng quát hoặc đánh giá form/rep/video. `G-IMG0..4` giữ OPEN.
