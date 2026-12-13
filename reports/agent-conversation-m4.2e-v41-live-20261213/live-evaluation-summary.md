# M4.2E · CV-13 IN_REVIEW · 13/12/2026

Phiên B EVALUATION_ONLY kết thúc tại generation QA45 HTTP 400. Không retry. 16 count và 16 generation, trong đó 15 completed chấm từng trường. 9 PARTIAL, 3 SEMANTIC_CONFLICT, 3 CONTEXT_INSUFFICIENT, 1 STOP, 4 NOT_RUN. 15/16 generation có dữ liệu dùng được cho đánh giá, 15/20 trên manifest, 12/20 đủ ngữ cảnh chung. Không có PASS toàn ca. Không cho phép nghiệp vụ, không kiểm chứng thiết bị.

## Phân nhóm lịch sử

- QA02/10/01 đã gửi V4, đều PARTIAL ở 4.1. V4.1 giữ được next_week, light, maintenance, ba tối sau giờ làm. Không so với phản hồi thô cũ vì không còn.
- QA04/18 đã gửi Recovery B nhưng chưa gửi V4. Một conflict, một partial. Năm ca trên là pilot đã biết.
- 15 ca chưa từng gửi trước phiên này có 10 phản hồi, một lỗi HTTP và 4 chưa chạy. Trong 10 phản hồi có 7 ca đủ context. 17 ca chưa gửi V4 gồm 15 ca này và QA04/18. Đây không phải benchmark blind.
- Bốn ca thiếu context là nhóm giao. QA28, QA31 và QA32 chỉ quan sát, QA45 lỗi HTTP.

## Diễn giải

E2.1 tăng từ 4 lên 10 slot khớp, trong khi Luna độc lập có 14. E2.1 được lợi từ lọc nhưng bỏ sót ordinal và chỉnh món. Cần tách hiểu lời người dùng khỏi quyền thực hiện thay đổi. Không đủ bằng chứng cho ASSIST Backend QA hay Device UAT.

- [architecture-recommendation](architecture-recommendation.md)
- [cost-and-latency](cost-and-latency.md)
- [field-level-analysis](field-level-analysis.md)
- [live-case-matrix](live-case-matrix.md)
- [merge-regression-analysis](merge-regression-analysis.md)
- [root-cause-analysis](root-cause-analysis.md)
- [routing-analysis](routing-analysis.md)
- [strategy-comparison](strategy-comparison.md)
- [Bằng chứng](sealed-v41.json) · [SHA256](ledger.sha256) · [Bàn giao](next-implementation-handoff.md)
