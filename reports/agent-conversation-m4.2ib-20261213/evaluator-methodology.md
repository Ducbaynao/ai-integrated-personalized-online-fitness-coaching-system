# 20 ca mới

[Đề](dataset.json), [ngữ cảnh](contexts.json), [nhãn](labels.json) và [manifest](evaluation-manifest.json) tách file. Tác giả triển khai cũng soạn nhãn, có nguy cơ thiên lệch. Cần reviewer độc lập. Không đọc 40 holdout. Câu giống nhau dùng context khác ở IB04–06 và IB07–09. IB16 chấm operation chính và slot phần còn lại. Có nhãn ordinal và keep cần projection từ proposal. Chưa đánh giá model.

app/qa/evaluator.py yêu cầu bốn arm parser, semantic, hybrid, context. Chỉ so trên giao các ID eligible, in ID loại. Chấm intent, domain, operation, scope, nguồn, đích, phủ định, đính chính, retention và nhu cầu gọi theo nhãn có sẵn. Slot micro P/R/F1, mất dữ kiện, clarification thừa và P/R. Không đổi mẫu rỗng thành 0. Unsupported, hallucination, unsafe, completeness, trigger, latency, phí phải có bằng chứng từng arm. Chưa có bộ xuất tự động đủ bốn arm, phải gắn provenance và review bổ sung. Test cohort chung không phải kết quả semantic thật.
