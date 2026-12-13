# cv13-v4 · chỉ QA

[schema.json](schema.json) là schema xuất từ Answer. Query có version, message, pending và domain. V3 giữ nguyên, phải chọn đúng phiên bản, không tự dịch kết quả lịch sử. slots giữ chuỗi, scope, confidence, negated, correction, evidence, requiresClarification và thêm source. Tối đa 32 slot, 14 cửa sổ, 12 thuộc tính, 24 thông tin thiếu.

attributes chứa intensity LIGHT, returnToTraining true, inactivityDuration bằng count và DAY/WEEK/MONTH, planWeekOrdinal dạng số, knowledgeTopic và knowledgeConcept. Không định lượng thời gian nghỉ mơ hồ. sessionOrdinal, dayOrdinal, preferredTimeWindow và relativeStart dùng slot có sẵn. availability chứa weekday, relativeWeek, timeWindow, at, frequency, afterWork, status và inferredConstraint. explicitAction đi cùng actionEvidence. Không có trường ID, lệnh hoặc API ghi.

EXPLICIT trích trực tiếp. NORMALIZED kiểm tra theo kiểu và cụm nguyên văn. CONTEXT do evaluator suy từ domain đã cấp khi pending, không cho model chọn đích. INFERRED chỉ cho hạn chế chưa xác nhận. UNKNOWN giữ chưa biết. Phạm vi từ vựng hữu hạn, chưa kiểm tính tương thích schema với provider thật. Không có thay đổi WF22_PROLONGED_INACTIVITY_GUIDANCE_REQUIRED hay hồ sơ.
