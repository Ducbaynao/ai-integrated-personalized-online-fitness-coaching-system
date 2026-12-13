# Validation từng field

Provider schema và decoder đều OK. Stage INTERNAL_FACT_VALIDATION. Mọi giá trị đều STRING. Không log raw value hoặc evidence. Quyết định toàn phiên STOP_PARTIAL, usage VERIFIED.

|Index và path|Tên|Expected|Code|Normalization|Evidence|Quyết định|
|---|---|---|---|---|---|---|
|facts[0].value|goal|GOAL_ENUM|OK|NORMALIZED|SUPPORTED|ACCEPTED|
|facts[1].value|window|WINDOW_ENUM|INVALID_CANONICAL_VALUE|UNSUPPORTED|UNRESOLVED|FIELD_REJECTED|
|facts[2].value|location|LOCATION_ENUM|OK|NORMALIZED|SUPPORTED|ACCEPTED|
|facts[3].value|frequency|NUMBER_WITH_UNIT|OK|NORMALIZED|SUPPORTED|ACCEPTED|

app/qa/r2/contract.py evaluate giữ mã mặc định khi normalize.py witness không ánh xạ được cặp value/evidence qua canonical. UNSUPPORTED khác MISSING_EVIDENCE. Không đủ dữ liệu để biết chuỗi nào đã được gửi, model dùng nhầm key hay validator quá chặt. Không quy lỗi cho phiên Recovery cũ. Không có observation days bị validator loại. Cho phép hỏi lại, chặn hành động.
