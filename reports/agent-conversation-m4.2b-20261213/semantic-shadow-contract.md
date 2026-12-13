# Shadow · IMPLEMENTED

POST /internal/v1/qa/intent-shadow chỉ đăng ký khi ENVIRONMENT=qa, kiểm khóa nội bộ, QA_SHADOW_ENABLED, model server, quota và cờ duyệt. Không nhận model, user ID, draft, tool hoặc lịch sử từ client. Chỉ message 1–1200. Không gọi từ router production. Không lưu vào nghiệp vụ. Nội bộ QA chỉ dùng câu tổng hợp.

Intent CREATE UPDATE RESUME CANCEL READ UNKNOWN. Domain WORKOUT MEALS BOTH KNOWLEDGE UNKNOWN. Scope PLAN WORKOUT MEALS WEEK DAY FIRST_SESSION SESSION EXERCISE MEAL DISH REFERENCE UNKNOWN. Slot sessionOrdinal cho buổi thứ n, dayOrdinal cho ngày thứ n. Hỗ trợ goal, durationDays, startDate, relativeStart, sessionsPerWeek, sessionDurationMinutes, preferredTime, preferredTimeWindow, workoutLocation, equipment, equipmentQuantity, equipmentWeight, mealSlot, food, portion, portionUnit, exclusion, allergy, movementRestriction, targetReference. Giá trị là chuỗi, kèm evidence, scope, negated, correction, confidence và requiresClarification. Trả cả missingInformation.

Schema strict, duplicate keys bị từ chối. Bằng chứng phải nằm trong input. Giờ cụ thể phải có giờ gốc, targetReference phải có trong evidence. Giới hạn 32 slot, không coi trích dẫn là bằng chứng đủ về nghĩa. Chưa có kiểm chứng suy luận số tiếng Việt, đa lượt, định danh tự nhiên hoặc phân biệt hoàn tác ở model thật. Không nối vào quyết định.
