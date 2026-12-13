# Field validation IB02

Stage INTERNAL_FACT_VALIDATION, cv13-r2, status PARTIAL, executable=false. Cả hai mã là INVALID_CANONICAL_VALUE, actual STRING.

|Index và path|Field|Expected|Normalization|Evidence|Decision|
|---|---|---|---|---|---|
|0 facts[0].value|diet|DIET_ENUM|UNSUPPORTED|UNRESOLVED|FIELD_REJECTED|
|1 facts[1].value|days|NUMBER_WITH_UNIT|UNSUPPORTED|UNRESOLVED|FIELD_REJECTED|

Không có fact nào được chấp nhận. Metadata điều khiển CREATE, MEALS, CREATE, PLAN vẫn còn. Không ghi raw. Không đồng nhất UNRESOLVED với không có span. Kiểm thử biểu thức độc lập qua canonical cho thấy VEG với “chay” hợp lệ, VEG với “thực đơn chay” không hợp lệ. 9 với “9 ngày” hợp lệ, 9 với “chín ngày” và “chín ngày tới” không hợp lệ. Đây là các đầu vào kiểm thử cục bộ, không phải giá trị model đã trả.
