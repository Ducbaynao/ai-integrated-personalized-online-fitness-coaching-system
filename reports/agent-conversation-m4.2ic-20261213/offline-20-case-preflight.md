# Preflight PASS · FAKE

Từ services/ai-service, với virtualenv và các provider dev được thay bằng simulated trong tiến trình test, chạy

```powershell
.\.venv\Scripts\python.exe -m app.qa.runner_ic preflight 7ea4dcf25962f7c0c83b39b5d54941905a19d4e5c76d6411ac53f88ec88f49c2
.\.venv\Scripts\python.exe -m pytest -q qa_ic_candidate.py tests/test_ic.py tests/test_ic_dispatch.py
```

Kiểm lại toàn bộ file khóa I-B và I-C, 20 input đúng thứ tự, context và labels tách riêng. Fixture HTTP độc lập trả INFORM / UNKNOWN cố định để kiểm đường truyền. Đúng 20 count và 20 generation loopback, body canonical đối chiếu từng byte, không retry. 40 completed, 64.960.000 nano-USD dự phòng mô phỏng, phí thực 0 USD. [Dữ liệu](offline.json) gắn cùng SHA manifest. Không phải kết quả của Luna.

|Arm|Eligible|Route semantic|
|---|---:|---:|
|Parser|20|0|
|Semantic|20|20|
|Hybrid SHADOW|20|0|
|ContextInterpreter|20|20|

Giao 20/20. B và D tái sử dụng cùng output. C không kích hoạt cv13-v3. Chi tiết [phương pháp](evaluator-exporter.md).
