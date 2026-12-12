# Nguyên nhân và mức tin cậy

## P1, P2 · ảnh hưởng trực tiếp tạo giáo án

Hai nơi xác định thời lượng đề xuất. AgentDateResolver.resolve:122–256 xử lý ngày có điểm bắt đầu và N_WEEKS_ANY trả rule UNSUPPORTED_DURATION_UNIT_WEEK với lý do UNSUPPORTED_COMPOUND_PERIOD. AgentWorkflowRouter.proposalPeriod:88–96 giữ kết quả RESOLVED, nếu chưa resolved mới thử mẫu số + ngày/tuần **ở cuối**, chỉ khi prefix không có ngày. P1 được đổi thành 14 ngày từ hôm nay. P2 còn “cho tôi” nên giữ yêu cầu hỏi lại. Không gọi model cả hai. Bộ đọc thứ ba liên quan là parseShortRangePreferenceReply:2190, đọc tần suất, không phải resolver khoảng ngày. Với X18 nó chạy trước router và đọc “7 ngày” thành 7 buổi/tuần. Đây là thay đổi sai trên draft, ưu tiên cao.

## Mất mạch · ảnh hưởng mọi follow-up

AiAgentConversationService:1879–1918 dùng containsExerciseOrPlanCommand (gồm “tập”, “muốn”) chặn một số date reply. looksLikeShortPref, looksLikeDateReply đặc biệt dùng để quyết định hỏi chọn khi nhiều draft. Khi chỉ có một draft chờ PROVIDE_RANGE_PREFERENCES, nhánh 2034 đọc danh sách hữu hạn, thiếu vị trí, số tạ, kg, mốc bắt đầu. “Tập ở nhà” không suy ra không có dụng cụ. Không có slot phù hợp → quay lại router. Khi chưa có draft, lookup rỗng đã return null trước bước này. X2 và X3 chứng minh câu được nhận ra vẫn cập nhật một revision. C2 tạo PLAN_DAY_PATCH mới khi chưa có nội dung sẵn sàng. D mất liên kết dù draft còn trong DB.

## WF_GENERATOR_OUTPUT_INVALID · chặn sinh, nhánh lịch sử UNKNOWN

PlanRangeGenerationService.validate/materialize:500–601 có 12 điểm trả chung mã, nay tách 16 lý do. Xem diagnostics. Input thiếu thiết bị ở P1 dừng trước generator. CLARIFY B chủ động trả GENERATED với days rỗng kiểm tra được DAYS_EMPTY. Không suy từ fixture sang sự cố. AiWorkflowCommandService:3517–3529 chỉ commit FAILED và error_code, không lưu nội dung output hoặc nhánh. Receipt cũ không có error_message, ai_run_id, response_json. Không thể phân biệt ngày, thông số, catalog hay authority từ đó.

FastAPI plan_range_generator.py:367–533 dùng min cap cấu hình/budget, timeout theo deadline. length → WF_PROVIDER_OUTPUT_TRUNCATED, JSON/schema sai → WF_PROVIDER_INVALID_OUTPUT, refusal → WF_PROVIDER_REFUSAL. Spring:305–318 giữ errorCode provider, INSUFFICIENT_DATA thành WF_CONTEXT_NEEDS_INPUT. Khác với validation Java sau GENERATED. Mặc định 2500 completion token mỗi generator, Java từ chối khi còn dưới 200, CLARIFY có ngân sách 25 s. Không có usage cho sự cố generator. Không đủ bằng chứng 2500 đủ hay thiếu cho 14 hoặc 28 ngày. Stub không tiêu token, không chứng minh model sinh đủ. 28 ngày đi một khoảng, không thấy chia chunk tự động. Không đổi model, cap, timeout hay retry trước khi có phân bố lỗi.

## RULE_BLOCKED · route sai đã xác minh

Cả hai lượt có một FINAL_ANSWER BLOCKED, một call có token, không tool, không bước STOPPED bổ sung, câu trả lời không rỗng. Với source hiện tại, model_adapter.py:645–704 ánh xạ structured BLOCKED thành RULE_BLOCKED, giữ answer. Provider refusal không có answer sẽ đi loop.py:361–377 bổ sung STOPPED và fallback. Spring:3394–3399 chỉ thay khi trống. Dấu vết phù hợp mạnh với structured BLOCKED có nội dung do model trả. Không có trace raw/phiên bản FastAPI lịch sử để khẳng định tuyệt đối. Không có mã rule chi tiết chứng minh model đã chọn chính sách nào. prompts.py:9–27 cấm tự áp dụng và quy định chặn an toàn, không cấm chung đề xuất giảm cân. Hai câu không tự chứng minh có vi phạm. Không có bằng chứng cần hạ guard. Cần giữ lượt bổ sung trong workflow trước khi gọi chat.
