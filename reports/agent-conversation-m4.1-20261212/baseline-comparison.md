# Đối chiếu các tập cố định

|Bộ|Kết quả candidate|Giới hạn|
|---|---|---|
|M0|47/49 PASS, X8 FAIL, X10 BLOCKED|95 lượt, 13 lần sinh tập, 5 lần ăn, 1 retrieval, 0 semantic. SHA và trạng thái từng ca khớp M3.1.|
|X10 bổ sung|PASS|Hai draft thật cùng phiên, hỏi lại, snapshot không đổi. Không thay điểm gốc.|
|M2|60/60|Parser|
|M3|30/30|Parser|
|M3.1 ngắn|39/40|Lượt một đổi giờ hợp lệ, lượt hai hỏi lại và không ghi. Scorer so cả chuỗi với ban đầu nên vẫn FAIL.|
|M3.1 dài|40/40 trên DB riêng|Chạy gộp 33/40, giữ cả hai bộ quan sát.|
|A lần đầu|29/30 intent, 30/30 scope, thời gian 5/5|Đích 5/5, mutation 3/5, clarification 4/5. Hai cờ sai do so key=value với JSON.|
|A development và A candidate cô lập|30/30 intent và scope, 5/5 giờ, 5/5 chuỗi mỗi lượt|Chạy gộp A candidate có 4/5 setup và mutation. Không ghi ngoài ý định.|
|B lần đầu sau khóa JAR|30/30 intent và scope, 4/4 giờ, 5/5 chuỗi|Không replay B. Không chỉnh code theo B. Cùng người soạn hai tập.|

Ba phương thức independentEdits, longEdits và frozenChains đều seed Row bằng UUID mới. Chạy gộp trong cùng Spring context tạo nhiều đích trùng tên. A ca thứ ba thêm Row rồi đổi số lần bị hỏi lại. Trên DB riêng cùng bytecode và fixture, A và chuỗi dài đều qua. Cần chạy riêng từng phương thức khi tái hiện. Giữ kết quả chung tại m3-replays.json và independent-evaluation-results.json.

Các lần chạy tách biệt. Số generator trong tập A/B chỉ tính sau khởi tạo. Không có request semantic trong các tập này. Không suy ra độ chính xác provider thật. Xem score.py, evaluation.py, baseline-results.json và x10-supplement.json.
