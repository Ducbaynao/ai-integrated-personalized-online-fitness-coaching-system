# Đề nghị duyệt mới · chưa phê duyệt

Chỉ phiên cv13-m42ic-recovery-ib01, OpenAI gpt-6-luna Standard, prompt cv13-ib-1 và schema cũ. [Manifest](recovery-manifest.json) SHA256 `1926140b0bbf4fca03bfc077ec9d87abebb154d8a03ac50db307102b72f26d28`. Runner recovery_runner.py SHA256 `514fb35e9b9d8d66061ab2dd59207be9884123745facdf0e214f37ba04588ee8`.

Một IB01 “Lên khung tập tăng cơ 5 tuần ở nhà, tuần 3 buổi.” Chỉ 1 count + 1 generation, 2 outbound, 0 retry, input 16.384 và output 2.400 tối đa. Hạn 30 giây/POST và 20 phút/phiên. Dự phòng 0,003248 USD, trần mới 0,0033 USD. Không giải phóng dự phòng cũ. Dừng ngay lỗi đầu tiên hoặc sau IB01. PARTIAL không PASS.

Chỉ sau phê duyệt mới mở terminal riêng, yêu cầu xác nhận đúng tên và SHA256 rồi cấp khóa project QA mới qua hộp thoại ẩn. Không đưa key qua chat hay biến dòng lệnh. Thư mục riêng services/ai-service/target/cv13-m42ic-recovery-ib01. Không mở tiếp phiên khác, không IB02, không thay ứng dụng.
