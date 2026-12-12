# Diagnostic CV-09

Lỗi lịch sử UNKNOWN. Không có payload hoặc finish reason đủ để quy cho token cap hay provider. B/C03 dùng stub cố tình trả DAYS_EMPTY. Không dùng các lần đó làm bằng chứng tái hiện nguyên nhân cũ.

PlanRangeGenerationService trước đây đưa message exception ra ngoài, bỏ giờ sai định dạng, chấp nhận ngày đảo thứ tự. AiWorkflowCommandService chỉ kiểm số phần tử khi tạo và nonempty khi dùng lại. combinedProposal cũng chỉ đếm. Sai khóa ngày có thể vượt kiểm tra đó. Parser M2 chặn scope hẹp nhưng chưa thực hiện ordinal. Test Apply đầu tiên dùng sai khóa ISO, trong khi MonthlyPlannerService trả số ngày theo từng tháng.

Phân loại nội bộ bổ sung RATE_LIMITED, PROVIDER_TIMEOUT, INVALID_JSON, PROVIDER_UNAVAILABLE, UNKNOWN ở biên HTTP. INVALID_SCHEMA, DATE_ORDER, WORKOUT_TIME_INVALID ở bước materialize. Giữ các nhánh DAYS_EMPTY, DAYS_COUNT_MISMATCH, DATE_DUPLICATE, DATE_OUTSIDE, REST_EXERCISES, TRAINING_EMPTY, PARAMETERS, UNKNOWN_CANDIDATE và lỗi quyền/revision của M2. Không suy OUTPUT_TRUNCATED nếu không có finish reason. Log ngắn theo stage, reason, số ngày hoặc elapsedMs. Không thêm prompt, nội dung sức khỏe hay exception message. Chưa có đủ telemetry kích thước đầu ra và finish reason xuyên dịch vụ.
