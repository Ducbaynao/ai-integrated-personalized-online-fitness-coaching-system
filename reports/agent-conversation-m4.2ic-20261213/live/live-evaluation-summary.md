# cv13-m42ic · STOPPED · CV-13 IN_REVIEW

Phê duyệt đúng manifest 7ea4dcf25962f7c0c83b39b5d54941905a19d4e5c76d6411ac53f88ec88f49c2, runner 6c57e7f90c9c9dfe9efadd81bb0ba81cf8e31bcefe399cb26671a1043c0668ac và JAR 16253e1a38377854e18e646e32fcb48580192f5c745763e3d52e84a053de2d4d. Preflight PASS. Cửa sổ nhập ẩn được kiểm bằng khóa giả, chỉ thay giao diện nhập. Ledger live duy nhất đã sealed và có session.stop.

|Chỉ tiêu|Bằng chứng|
|---|---|
|Tổng|20 case tổng hợp|
|Bắt đầu|IB01, count hoàn tất, generation unknown_usage|
|Chưa chạy live|IB02–IB20, 19 case|
|Generation hoàn tất, đủ điều kiện, PARTIAL, conflict|0 được lưu ở từng nhóm. Không biết nội dung IB01|
|A/C offline|20/20 mỗi arm|
|Giao A/B/C/D|0, không thể so sánh model|
|Ledger SHA256 trước và sau replay|a2e9e368fb782c6cdf8b809bae9406b6362fb13814e1f231d1881321c06557fd|

Chưa có bằng chứng Luna tốt hay kém hơn. C cải thiện quyết định hỏi lại 11/20 → 15/20 so với A trên dữ liệu offline nhưng vẫn không gọi semantic. Không có bằng chứng hoạt động trên thiết bị. Không retry, mở thêm phiên, ghi nghiệp vụ hoặc dùng holdout.

[Bằng chứng đã lọc](evidence.json) · [20 tình huống](live-case-matrix.md) · [So sánh](live-strategy-comparison.md) · [Ngữ cảnh](context-understanding-results.md) · [Lỗi](semantic-error-analysis.md) · [Merge](merge-and-routing-analysis.md) · [Trải nghiệm](user-experience-assessment.md) · [Chi phí](live-cost-and-latency.md) · [Kiến trúc](architecture-recommendation.md) · [Mobile](mobile-next-step.md) · [Bàn giao](next-implementation-handoff.md)

