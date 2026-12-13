# Scoring 4.1 và E2.1 · QA

Chỉ ghép sau khi quyết định gọi. B gọi một lần mỗi ca. A, D không gọi. C, E, E2, E2.1 tái sử dụng phản hồi cùng digest nếu trigger, không đưa vào nhánh khác. Trên 20 snapshot, A/B/C/D/E/E2/E2.1 đề nghị 0/20/11/0/11/9/11 lượt tương ứng. E2.1 xét lại hai lượt có tín hiệu quay lại tập. Đã ưu tiên tham chiếu tiếp tục giáo án đang tạo trước từ tạo. Không tự chọn ID. Với pending chỉ mô phỏng, không xác minh draft thật.

Trước merge ghi beforeAsk. Sau merge loại trường lỗi, giữ slot độc lập, đánh dấu xung đột, xét lại target, domain, intent và yêu cầu hỏi. Test CREATE có căn cứ chuyển cờ hỏi từ có sang không, thêm hai trường. Giờ mâu thuẫn bị loại và yêu cầu hỏi. Không sinh văn bản câu hỏi. repeatRisk là tín hiệu rà soát dựa trên nhãn sau chấm. Không có phản hồi thật để kết luận cải thiện, lỗi do Luna hoặc độ trễ. Chưa tích hợp Backend QA hoặc Mobile.

Điểm direct, normalized và derived dùng cùng nhãn sidecar V4, tách alias và topic suy ra. Đơn vị là tập slot theo mapping cũ. TP giao, FN thiếu, FP gồm ngoài nhãn và dự đoán sai bị loại trước projection. Trường ngoài nhãn có evidence vẫn tính FP theo nhãn đóng, được tách riêng ở B/C khi dùng model. Phân loại hallucinated chỉ khi có bằng chứng mạnh về giá trị không có trong câu, chẳng hạn giờ bịa. Các loại chưa xác định tính unsupported, không kết luận model bịa. Phủ định, thứ và availability có điểm riêng. Không dùng nhãn để merge. Trường dẫn xuất không nhận điểm direct. Tín hiệu mâu thuẫn ở merge được giữ riêng.

Ví dụ giả có HOME, 3/week và tự thêm 18:00 cho TP=2 FP=1 FN=0, precision 66,67%, recall 100%, F1 80%, không PASS. Khi câu có 18h nhưng nhãn thiếu, FP vẫn 1, unlabelledEvidenced=1 và hallucinated=0.

export41.summary tính micro từ tổng TP/FP/FN, macro trung bình các ca có mẫu số xác định, ghi số ca đóng góp từng chỉ số. Accuracy là cặp số đúng và số nhãn có thể chấm. Ask FP là hỏi thừa, FN là bỏ hỏi. Coverage tính trên nhóm, điểm loại các ca thiếu context. Common là giao có thể chấm của bảy chiến lược. Không so sánh độ chính xác khi khác mẫu số. Offline chưa có mẫu số chung vì B chưa chạy.
