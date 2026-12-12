# Phục hồi

Trong nhánh sinh kết hợp bằng clarify, nếu chỉ thiếu đúng một ngày ăn và các ngày đã materialize không có blocker, unresolved hoặc action required, lưu partialMealDays và partialRevision trong payload NEEDS_INPUT. Không gắn nutritionPlan hợp lệ. Khi retry rõ ràng đúng revision và không kèm đổi sở thích, dựng context một ngày, kiểm đúng khóa ngày trả về rồi revalidateEditedDraft toàn kỳ. Giữ nguyên phần tập. Không tự tăng ngân sách hay retry. Lỗi provider không có phần hợp lệ dùng lại nhánh sinh phần ăn. Lỗi quyền phải dừng.

repairsOnlyOneDay kiểm 7→1, 14→1, 28→1, so sánh nguyên các ngày giữ lại. flowE dùng hai latch để tách lúc vào provider và lúc trả về sau CANCEL. Không dùng sleep. Kiểm thêm cờ lateValidated sau khi thả latch, xác nhận validator trả UNVERIFIED hợp lệ. Nếu task trả exception phải có root cause AiWorkflowException.

PlanRangeGenerationServiceTest chạy riêng 7/7 PASS. Trên cả 7, 14 và 28 ngày, HTTP stub kiểm thiếu, trùng, ngoài kỳ, đảo thứ tự, sai giờ, sai bài, ngày nghỉ có bài, thông số và khóa tham chiếu hỏng. Nhánh meal guard kiểm ngày thiếu, bữa rỗng và giờ sai. Đây là bằng chứng từ chối đầu ra sai, không chứng minh có tự sửa các lỗi đó.

Telemetry debug phần tập chỉ ghi finish reason thuộc allowlist hoặc unknown, byte phản hồi JSON, số ngày, retry và thời gian. Không ghi prompt hay payload. Không suy token từ byte. Chưa có telemetry tương đương mọi provider. Chưa tự phục hồi cục bộ ngày tập, ngày trùng, sai giờ hoặc nhiều ngày lỗi. Những nhánh này cần tiếp tục qua kiểm tra toàn kỳ.
