# Khả năng biểu diễn QA02

Giữ prompt và schema cv13-v3 để so sánh. relativeStart biểu diễn tuần tới với evidence. durationDays và sessionsPerWeek có thể nằm trong missingInformation khi requiresClarification=true. Không biến thời gian đã nghỉ thành thời lượng kế hoạch. goal là trường hiện có nhưng không có mục tiêu cụ thể để tự điền.

Không có slot chuyên biệt cho intensity LIGHT, returnToTraining hay inactivityDuration. RESUME phù hợp khi có kế hoạch hoặc luồng đang chờ được tiếp tục. Trở lại vận động sau khi nghỉ không tự chứng minh có workflow để resume. Có thể diễn giải CREATE khi có ý định lập mới, hoặc UNKNOWN kèm hỏi lại nếu chưa rõ. Không dùng goal, allergy hay movementRestriction làm nơi chứa các khái niệm khác. Nếu cần các trường này phải đóng băng schema khác, đánh giá tách riêng sau phê duyệt.

PlanRangeDomainValidator áp WF22_PROLONGED_INACTIVITY_GUIDANCE_REQUIRED khi Progress Engine đã xác định trạng thái tương ứng và draft thiếu hướng dẫn trở lại. Câu nói đơn lẻ không cấp quyền đặt tín hiệu này. Không suy bệnh lý, thay mục tiêu hoặc cập nhật hồ sơ. Fixture kỹ thuật dùng câu khác, không phải phục hồi QA02.
