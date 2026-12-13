# Đối chiếu chiến lược

A parser, B Luna, C Hybrid SHADOW, D Hybrid context.

Tập chung 0/20. 

| Arm | Đủ điều kiện | Trigger/20 | Exact toàn arm | Đúng loại đích |
|---|---|---|---|---|
| parser | 20 | 0 | 0 | 8 |
| hybrid | 20 | 0 | 0 | 8 |

## Giao A/C · 20 ID offline

| Metric | A | C |
|---|---|---|
| clarificationPrecision | 0.0 | 0.6666667 |
| clarificationRecall | 0.0 | 0.75 |
| clarify | 0.55 | 0.75 |
| complete | N/A (n=0) | N/A (n=0) |
| correction | 0.3333333 | 0.3333333 |
| costUsd | 0 (n=20) | 0 (n=20) |
| destination | 0.0 | 0.0 |
| domain | 0.6 | 0.6 |
| extraSlots | 2 | 1 |
| hallucinated | N/A (n=0) | N/A (n=0) |
| intent | 0.35 | 0.35 |
| latencyMs | 2.39485 (n=20) | 5.046795 (n=20) |
| lost | 19 | 19 |
| needSemantic | 0.25 | 0.25 |
| negation | 1.0 | 1.0 |
| operation | 0.1 | 0.1 |
| retained | 0.0 | 0.0 |
| scope | 0.4 | 0.4 |
| slotF1 | 0.5531915 | 0.5652174 |
| slotPrecision | 0.8666667 | 0.9285714 |
| slotRecall | 0.40625 | 0.40625 |
| source | 0.0 | 0.0 |
| trigger | 0 (n=20) | 0 (n=20) |
| unnecessary | 1 | 3 |
| unsafe | 0.4 (n=20) | 0.15 (n=20) |
| unsupported | 0.1 (n=20) | 0.05 (n=20) |
| Loại đích | 8/20 | 8/20 |

Tỷ lệ theo thang 0–1. lost và extraSlots là số slot. Target chỉ đối chiếu loại theo scope. Chi phí từ upperNano chỉ là cận trên. Độ đầy đủ chỉ xét có câu hỏi ở D khi gold yêu cầu. Các mẫu số riêng theo trường nằm trong JSON evidence. Không cộng tiền B với D.

B và D không có case hợp lệ. Mọi metric chất lượng, latency và chi phí generation đều N/A. Trigger trong JSON của B và D là nhu cầu định tuyến dự kiến 20/20, không phải số lần đã gửi. Không chấm vắng output thành 0 điểm.

Intent 7/20, domain 12/20, operation 2/20, scope và loại đích 8/20 ở cả A/C. Phủ định 2/2 theo cờ, correction 1/3, nguồn và đích đều 0/1, retention 0/3. Slot đúng 13/32. A dự đoán 15, C dự đoán 14. C hỏi đúng 6/8, hỏi thừa 3, bỏ sót IB09 và IB17. A không hỏi đúng ca nào trong 8, hỏi thừa 1. Chính xác toàn bộ trường 0/20 cho mỗi arm, có giới hạn projection.
