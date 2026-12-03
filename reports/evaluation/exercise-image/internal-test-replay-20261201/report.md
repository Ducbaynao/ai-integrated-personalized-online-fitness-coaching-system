# IMAGE-001 Internal Test Replay Report (internal-test-replay-20261201)

> **Run Kind:** `INTERNAL_TEST_REPLAY` — Đánh giá lại trên tập test nội bộ gốc (`hasyimabdillah/workoutexercises-images/versions/15`). **KHÔNG PHẢI** external holdout độc lập mới, **KHÔNG** dùng để kết luận vượt LLM hoặc xác nhận nguồn/người độc lập.

## Tổng hợp kết quả và đối chiếu Baseline Bundle

- **Model:** `IMAGE-001` (`efficientnet_b0`, `modelSha256=d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507`, `device=cpu`, `loadCount=1`)
- **Policy:** `top1_argmax` (không áp dụng ngưỡng abstention mới; giữ nguyên EXIF/RGB/pad-224/ImageNet preprocessing và trọng số)
- **Kiểm toàn vẹn:** `images_verified=2775/2775`, `hash_mismatches=0`, `missing_files=0`, `errors=0`, `timeouts=0`

| Chỉ số | Thực đo CPU (`INTERNAL_TEST_REPLAY`) | Baseline công bố trong bundle | Chênh lệch |
|---|---:|---:|---:|
| Số ảnh đúng / tổng | **2,579 / 2,775** | 2,579 / 2,775 | +0 ảnh |
| Top-1 Accuracy | **92.9369%** (`0.9293693694`) | 92.9369% (`0.9293693694`) | +0.000000 pp |
| Macro F1 (22 lớp) | **0.926447** (`0.9264467219`) | 0.926447 (`0.9264467219`) | +0.000000000 |
| Weighted F1 (22 lớp) | **0.928988** (`0.9289876501`) | 0.928988 (`0.9289876501`) | +0.000000000 |
| Top-3 Hit Rate | **2,701 / 2,775 (97.3333%)** | Không công bố | — |

- **Trạng thái khớp baseline:** `EXACT_MATCH` — Khớp chính xác tuyệt đối số ảnh đúng (2.579/2.775), accuracy và macro F1 với baseline bundle.

## Thời gian thực thi trên CPU

- **Thời gian nạp model (1 lần/process):** `4366.273 ms`
- **Tổng thời gian replay (đọc ảnh + kiểm SHA-256 + inference 2,775 ảnh):** `63.077 s` (43.99 img/s)
- **Tổng thời gian inference (`predict_bytes` cộng dồn):** `60.833 s` (45.62 img/s)
- **Latency mỗi ảnh (`predict_bytes`, ms):** min `11.432`, p50 `20.157`, mean `21.922`, p95 `34.541`, p99 `63.946`, max `249.407`
- **CPU / Runtime:** `torch=2.14.1+cpu`, `torchvision=0.29.1+cpu`, `pillow=11.3.0`, `torch_threads=8`, `os_cpu_count=16`

## Kết quả từng lớp (22 lớp)

| # | Nhãn | Support | Predicted | TP | FP | FN | Precision | Recall | F1 | Top-3 Hit |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | `barbell biceps curl` | 141 | 139 | 132 | 7 | 9 | 0.9496 | 0.9362 | 0.9429 | 99.29% |
| 1 | `bench press` | 125 | 106 | 100 | 6 | 25 | 0.9434 | 0.8000 | 0.8658 | 84.00% |
| 2 | `chest fly machine` | 106 | 118 | 95 | 23 | 11 | 0.8051 | 0.8962 | 0.8482 | 97.17% |
| 3 | `deadlift` | 106 | 103 | 101 | 2 | 5 | 0.9806 | 0.9528 | 0.9665 | 98.11% |
| 4 | `decline bench press` | 103 | 93 | 92 | 1 | 11 | 0.9892 | 0.8932 | 0.9388 | 94.17% |
| 5 | `hammer curl` | 109 | 110 | 107 | 3 | 2 | 0.9727 | 0.9817 | 0.9772 | 99.08% |
| 6 | `hip thrust` | 111 | 100 | 79 | 21 | 32 | 0.7900 | 0.7117 | 0.7488 | 93.69% |
| 7 | `incline bench press` | 146 | 153 | 142 | 11 | 4 | 0.9281 | 0.9726 | 0.9498 | 99.32% |
| 8 | `lat pulldown` | 129 | 122 | 118 | 4 | 11 | 0.9672 | 0.9147 | 0.9402 | 93.80% |
| 9 | `lateral raise` | 171 | 163 | 160 | 3 | 11 | 0.9816 | 0.9357 | 0.9581 | 98.83% |
| 10 | `leg extension` | 117 | 126 | 115 | 11 | 2 | 0.9127 | 0.9829 | 0.9465 | 99.15% |
| 11 | `leg raises` | 103 | 103 | 102 | 1 | 1 | 0.9903 | 0.9903 | 0.9903 | 100.00% |
| 12 | `plank` | 199 | 195 | 190 | 5 | 9 | 0.9744 | 0.9548 | 0.9645 | 98.99% |
| 13 | `pull up` | 123 | 127 | 121 | 6 | 2 | 0.9528 | 0.9837 | 0.9680 | 100.00% |
| 14 | `push-up` | 120 | 125 | 113 | 12 | 7 | 0.9040 | 0.9417 | 0.9224 | 100.00% |
| 15 | `romanian deadlift` | 111 | 121 | 110 | 11 | 1 | 0.9091 | 0.9910 | 0.9483 | 100.00% |
| 16 | `russian twist` | 105 | 124 | 101 | 23 | 4 | 0.8145 | 0.9619 | 0.8821 | 100.00% |
| 17 | `shoulder press` | 103 | 102 | 93 | 9 | 10 | 0.9118 | 0.9029 | 0.9073 | 96.12% |
| 18 | `squat` | 148 | 134 | 129 | 5 | 19 | 0.9627 | 0.8716 | 0.9149 | 93.92% |
| 19 | `t bar row` | 134 | 145 | 130 | 15 | 4 | 0.8966 | 0.9701 | 0.9319 | 99.25% |
| 20 | `tricep dips` | 140 | 148 | 140 | 8 | 0 | 0.9459 | 1.0000 | 0.9722 | 100.00% |
| 21 | `tricep pushdown` | 125 | 118 | 109 | 9 | 16 | 0.9237 | 0.8720 | 0.8971 | 95.20% |

## Các cặp nhầm lẫn nhiều nhất (tổng sai Top-1: 196 / 2775)

| Hạng | Nhãn thật (`ground_truth`) | Dự đoán (`predicted`) | Số ca | % tổng lỗi |
|---:|---|---|---:|---:|
| 1 | `hip thrust` | `russian twist` | 21 | 10.71% |
| 2 | `bench press` | `hip thrust` | 17 | 8.67% |
| 3 | `tricep pushdown` | `chest fly machine` | 9 | 4.59% |
| 4 | `plank` | `push-up` | 8 | 4.08% |
| 5 | `squat` | `romanian deadlift` | 8 | 4.08% |
| 6 | `barbell biceps curl` | `t bar row` | 6 | 3.06% |
| 7 | `chest fly machine` | `tricep pushdown` | 5 | 2.55% |
| 8 | `decline bench press` | `incline bench press` | 5 | 2.55% |
| 9 | `push-up` | `plank` | 5 | 2.55% |
| 10 | `shoulder press` | `chest fly machine` | 5 | 2.55% |
| 11 | `bench press` | `leg extension` | 4 | 2.04% |
| 12 | `decline bench press` | `bench press` | 4 | 2.04% |
| 13 | `squat` | `chest fly machine` | 4 | 2.04% |
| 14 | `chest fly machine` | `tricep dips` | 3 | 1.53% |
| 15 | `deadlift` | `t bar row` | 3 | 1.53% |
| 16 | `hip thrust` | `t bar row` | 3 | 1.53% |
| 17 | `lat pulldown` | `chest fly machine` | 3 | 1.53% |
| 18 | `lat pulldown` | `tricep pushdown` | 3 | 1.53% |
| 19 | `lateral raise` | `barbell biceps curl` | 3 | 1.53% |
| 20 | `barbell biceps curl` | `pull up` | 2 | 1.02% |

## Confusion Matrix 22x22 (hàng = nhãn thật `#0..#21`, cột = dự đoán `#0..#21`)

| True \ Pred | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | ERR |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `#00` `barbell biceps curl` | 132 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 6 | 0 | 0 | 0 |
| `#01` `bench press` | 0 | 100 | 0 | 0 | 0 | 0 | 17 | 1 | 2 | 0 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 |
| `#02` `chest fly machine` | 2 | 0 | 95 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 3 | 5 | 0 |
| `#03` `deadlift` | 0 | 0 | 0 | 101 | 0 | 0 | 1 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 |
| `#04` `decline bench press` | 0 | 4 | 0 | 0 | 92 | 0 | 0 | 5 | 0 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `#05` `hammer curl` | 0 | 0 | 0 | 0 | 0 | 107 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `#06` `hip thrust` | 0 | 1 | 0 | 2 | 1 | 1 | 79 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 1 | 0 | 21 | 0 | 0 | 3 | 0 | 0 | 0 |
| `#07` `incline bench press` | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 142 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 1 | 0 | 0 | 0 |
| `#08` `lat pulldown` | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 118 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 1 | 1 | 0 | 3 | 0 |
| `#09` `lateral raise` | 3 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 160 | 0 | 0 | 0 | 1 | 2 | 0 | 1 | 0 | 1 | 0 | 1 | 0 | 0 |
| `#10` `leg extension` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 115 | 0 | 0 | 0 | 0 | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| `#11` `leg raises` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 102 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `#12` `plank` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 190 | 0 | 8 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `#13` `pull up` | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 121 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `#14` `push-up` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 5 | 0 | 113 | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 0 |
| `#15` `romanian deadlift` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 110 | 0 | 0 | 1 | 0 | 0 | 0 | 0 |
| `#16` `russian twist` | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 101 | 0 | 0 | 0 | 0 | 0 | 0 |
| `#17` `shoulder press` | 0 | 0 | 5 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 93 | 0 | 1 | 1 | 0 | 0 |
| `#18` `squat` | 0 | 0 | 4 | 0 | 0 | 1 | 0 | 1 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 8 | 0 | 2 | 129 | 0 | 1 | 1 | 0 |
| `#19` `t bar row` | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 130 | 0 | 0 | 0 |
| `#20` `tricep dips` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 140 | 0 | 0 |
| `#21` `tricep pushdown` | 2 | 0 | 9 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 1 | 0 | 1 | 0 | 1 | 1 | 0 | 0 | 109 | 0 |

## Lưu ý phương pháp và phạm vi

- Tập `test_manifest.csv` có `split=test` nhưng toàn bộ 2.775 dòng ghi `used_for_training=True` theo metadata pipeline gốc và `SOURCE/PERSON INDEPENDENCE NOT VERIFIED`; do đó đây chỉ là **replay tái lập baseline gốc trên CPU**, không dùng để ước lượng tổng quát trên ảnh người dùng ngoài thực tế.
- Không đánh giá `OUT_OF_CATALOG` hoặc `AMBIGUOUS`; model luôn chọn Top-1 trong 22 nhãn.
- Artifact không chứa ảnh gốc hay đường dẫn home cá nhân.
