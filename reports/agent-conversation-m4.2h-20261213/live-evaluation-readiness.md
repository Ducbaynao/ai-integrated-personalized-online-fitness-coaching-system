# M4.2I · chưa mở live

Đã kiểm contract QA, giới hạn trường, timeout loopback, bằng chứng và hồi quy offline lịch sử. Không cấp key, mở ledger, đọc holdout hay dùng quota cũ. Adapter fake chỉ gửi snapshot giảm thiểu. Không nối trực tiếp schema nội bộ với provider. Trước live cần khóa schema structured output tương thích, digest request và context, kiểm redaction, allowlist diagnostics HTTP 400 chỉ mã và đường dẫn trường, token count và reservation nguyên tử, model/usage, timeout, global stop, zero retry và khóa ledger mới bằng fault injection. Chưa chứng minh tích hợp các guard lịch sử với đường H.

Chuẩn bị bộ độc lập mới có nhãn đích, phủ định, độ đầy đủ và quyền. Chốt manifest, trần input/output, tổng outbound và chi phí riêng rồi xin duyệt trước chạy. Không bật mutation.
