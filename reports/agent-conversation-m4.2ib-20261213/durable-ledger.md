# Ledger tạm bền vững

app/qa/ledger.py dùng SQLite trên file riêng, BEGIN IMMEDIATE khi kiểm quyền, hạn, manifest, trần và số lượt. Khóa capability qua digest. Một ID chỉ đặt chỗ một lần, dành trọn mức 3.248.000 nano-USD trước count. Request, prompt, context, schema và manifest có digest. Không trả lại khoản dự phòng khi chưa biết usage. Stage reserved → count → generation → done, không retry. Không ghi prompt, credential hoặc dữ liệu khách hàng vào ledger.

Đã đọc lại chỉ các ledger test trong ia-run-1c45caae84 và ia-run-1a0edee0b4. Cả 7 sealed=1. Smoke có 57 done. Đối chứng có 19 done và 5 phiên lỗi mỗi phiên còn 1 generation chưa settle. Usage và chi phí là số giả lập. Cấu hình 320 của host phục vụ smoke và race local, không phải quyền chạy live. preflight kiểm giới hạn riêng và đòi ledger gắn digest. Cần ràng buộc quota ledger bằng đúng 20 ở runner live tương lai.
