# Xin phê duyệt riêng • chưa chạy

Đề nghị duyệt cv13-m42ic-recovery2-ib01, OpenAI gpt-6-luna Standard, chỉ IB01, prompt/schema/context và hai request giữ nguyên. 1 count + 1 generation, tối đa 2 outbound, retry 0, input 16.384, output 2.400, dự phòng 0,003248 USD, trần 0,0033 USD, cộng dồn dự phòng 0,009744 USD. Chỉ dùng project QA riêng qua hộp thoại ẩn sau phê duyệt.

- Runner services/ai-service/app/qa/r2/runner.py SHA256 b792d1777aea2d134e716325b5f1e8ca4e1cbc39f084ed21d2243e37f3286e53
- Manifest recovery2-manifest.json SHA256 4a9e42185a33f5e6fb78c0c98e6eb4f88cb4f8217465a2552ef5b5c626b082bc

Dừng tại lỗi đầu tiên hoặc sau IB01, không chuyển IB02. Chưa tạo ledger live. Không áp dụng phê duyệt cũ.
