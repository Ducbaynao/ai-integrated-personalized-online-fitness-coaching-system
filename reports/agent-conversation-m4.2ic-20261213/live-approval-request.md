# Yêu cầu phê duyệt riêng · CHƯA DUYỆT

Đề nghị cho phép duy nhất phiên cv13-m42ic, OpenAI gpt-6-luna Standard, prompt cv13-ib-1. Manifest SHA256 `7ea4dcf25962f7c0c83b39b5d54941905a19d4e5c76d6411ac53f88ec88f49c2`. Runner SHA256 `6c57e7f90c9c9dfe9efadd81bb0ba81cf8e31bcefe399cb26671a1043c0668ac`.

IB01–IB20 tuần tự. Tối đa 20 count và 20 generation, 40 outbound, 0 retry, 16.384 input và 2.400 output mỗi lượt. [Dự phòng](budget-and-request-limits.md) 0,064960 USD, trần riêng 0,065 USD. 30 giây mỗi POST và phiên 20 phút. Không thử ngoài danh sách. Dừng ngay khi lỗi kỹ thuật, HTTP, quyền, digest, model, usage, ledger, ngân sách, an toàn hoặc quá hạn. Ba phản hồi liên tiếp không phân tích được thì dừng. Sai ngữ nghĩa giữ để chấm, PARTIAL không PASS.

Sau phê duyệt mới dùng terminal riêng, xác nhận phiên và SHA rồi nhập ẩn khóa mới của project QA thử nghiệm. Không gửi qua chat, không dùng khóa đã lộ hoặc production. Ledger một lần services/ai-service/target/cv13-m42ic/session.db. Chưa tạo phiên. Không cấp quyền kết nối điện thoại trong phê duyệt này.
