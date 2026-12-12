# Bữa và món

ScopedMealEdit chọn ngày, slot và định danh. Hỗ trợ thêm món có lượng, thay danh sách món, bỏ món xác định, tăng số gram cho món vừa chỉnh và bỏ bữa phụ khi ngày vẫn còn bữa. Có parser g, ml và phần. Không tự quy đổi phần sang gram. ScopedPlanEdit.addMeal yêu cầu thời gian và khẩu phần, kiểm trùng slot, giờ, buổi tập. Bữa sau tập chỉ gợi ý thời gian. Đề nghị thêm bữa không có món cần hỏi lại.

AiAgentConversationService gọi revalidateEditedDraft. Test dùng NutritionMealPlanService thực trong câu trả lời của mock với PostgreSQL và món ngoài danh mục. CUSTOM_REFERENCE vẫn UNVERIFIED. Không xác nhận tính đúng macro của thực phẩm đã đối chiếu chỉ qua fixture này. Chưa bao phủ mọi đơn vị, thêm hàng loạt ngày thiếu bữa và đổi ngữ nghĩa theo dị ứng. Không ghi Food Log hay Nutrition Target từ chỉnh draft.
