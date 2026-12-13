# Đích và thao tác

SemanticEdits.Edit tách source, destination, reference, value, evidence, preserved, missing, conflict và yêu cầu xác nhận. Enum gồm CREATE READ UPDATE MOVE REPLACE ADD REMOVE KEEP CANCEL RESUME. Vòng đời vẫn dùng intent của ContextInterpreter, KEEP chủ yếu là thuộc tính giữ nguyên. Không có quyền thực thi.

MOVE lấy theo hai vế “thứ tư sang thứ năm”, SESSION giữ giờ. REPLACE lấy bữa trưa ngày thứ 4, thịt gà → đậu phụ 120g, MEALS/DISH. Test directions kiểm một chiều, không dùng thứ tự mảng. Ngày thứ 4 là số ngày trong mẫu, khác thứ tư và buổi 4. Chưa hỗ trợ bữa theo ordinal. Số buổi kiểm theo số sessionId phân biệt tại revision. Thứ, món, tên và buổi không liên tục còn cần resolver định danh duy nhất. Không coi nhãn là ID.
