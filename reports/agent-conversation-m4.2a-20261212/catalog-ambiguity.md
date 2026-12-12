# Row

Ba bộ replay từng tạo lại Row với code ngẫu nhiên trong một DB. Test nay dùng code fixture ổn định, kiểm tra sự tồn tại trước khi seed. Không xóa dữ liệu. Catalog cho phép trùng tên. PlanRangeGenerationService.editCandidate kiểm tên chính xác, thiết bị, mức độ, biến thể và tính duy nhất. Nếu còn trang chưa đọc thì hỏi lại. ScopedPlanEdit yêu cầu một đích và dùng itemId khi tiếp tục. Không chọn dòng đầu theo thứ tự DB.

Kiểm thử rowCandidatesMustBeUniqueAndFullyEnumerated cho hai thiết bị, hai biến thể tương thích, đổi thứ tự và trang chưa đủ. sameNamedRowsInOneSessionRequireDisambiguation cho một và hai bài cùng tên trong draft. Chạy gộp independentEdits, longEdits và frozenChains trên cùng DB để đối chiếu kết quả cũ 33/40.
