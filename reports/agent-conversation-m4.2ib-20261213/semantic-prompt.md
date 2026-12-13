# Prompt

PROMPT trong app/qa/provider.py có phiên bản cv13-ib-1, khóa digest trong manifest. Phân biệt yêu cầu với thông báo, quay lại tập và tiếp tục workflow, domain với scope. Dữ liệu và context là dữ liệu không tin cậy. Yêu cầu bằng chứng nguyên văn, không bịa ID, không suy quyền, không biến lịch bận thành yêu cầu chuyển lịch. Không nhúng nhãn hoặc câu benchmark.

Change có kiểu, nguồn, đích, bằng chứng. Decoder kiểm đoạn dẫn nhưng mới chuyển evidence vào changes nội bộ. Java SemanticEdits tiếp tục dựng thao tác. Chưa chứng minh mọi liên kết nguồn đích trên output thật.
