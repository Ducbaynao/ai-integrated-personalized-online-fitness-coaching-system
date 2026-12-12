# Nâng cấp hội thoại đa lượt của Fitness Agent

Ngày 12/12/2026 · Chủ dự án đồng ý hướng nâng cấp trong hội thoại. Phạm vi đầu tiên là tạo và sửa giáo án cá nhân bằng tiếng Việt. [Kế hoạch triển khai](agent-conversation-plan.md) · [Tiến độ và bằng chứng](agent-conversation-progress.md) · [Roadmap workflow trước đó](agent-workflow-extension-roadmap.md)

## Kết quả người dùng cần thấy

Học viên nói “Tạo giáo án giảm cân trong 2 tuần cho tôi”, tiếp “Bắt đầu từ tuần sau”, rồi “Tôi chỉ có thể tập ở nhà”. Agent giữ mục đích giảm cân, thời lượng 14 ngày và cả tập lẫn ăn. Agent cập nhật mốc bắt đầu và địa điểm trên cùng yêu cầu, chỉ hỏi thông tin thực sự thiếu. Nếu chưa biết dụng cụ, có thể hỏi “Ở nhà bạn có dụng cụ gì?”. Nếu đã biết có tạ, không hỏi lại. Người dùng có thể gõ hoặc bấm lựa chọn.

Mốc kiểm thử dùng ngày địa phương 12/12/2026, tuần bắt đầu thứ Hai. Khoảng mong đợi là 14–27/12, lưu dạng [14/12, 28/12). Đây là dữ liệu mẫu. Khi chạy thật lấy múi giờ, ngày và đầu tuần từ TimeContext. Nếu thiếu mốc, giữ thời lượng và áp dụng chính sách đã cấu hình hoặc hỏi riêng ngày bắt đầu. Không tự đổi Fitness Goal khi người dùng nêu mục đích của giáo án.

## Bằng chứng khiến phạm vi thay đổi

Đối chiếu ảnh người dùng và trạng thái đọc từ dev ngày 12/12, UTC+7. Không lưu ID, nội dung hồ sơ hay ảnh cá nhân ở đây.

| Giờ | Quan sát trước nâng cấp | Điều phải kiểm chứng |
|---|---|---|
| 17:54:24 | Cụm “cho tôi trong 2 tuần” vào PLAN_RANGE_CREATE, NEEDS_INPUT, revision 1 | Cách nói tương đương cho cùng ý định và thời lượng |
| 17:54:35 | CLARIFY thất bại với WF_GENERATOR_OUTPUT_INVALID | Xác định nhánh validation cụ thể. Mã chung chưa cho biết lỗi trường nào |
| 17:55:02 | Trả lời tập ở nhà nhận RULE_BLOCKED, lượt không gắn draft | Phân biệt trả lời câu hỏi với yêu cầu mới, giữ trạng thái sau lỗi |
| 17:55:26 | Đổi vị trí “cho tôi” nhận UNSUPPORTED_COMPOUND_PERIOD | Nhận thời lượng ở mọi vị trí mà không nuốt mốc thời gian khác |
| 17:55:42 | “Bắt đầu từ tuần sau” nhận RULE_BLOCKED, không gắn draft | Nối tiếp được cả lúc đang hỏi ngày mà chưa có draft |

Các lượt từ chối chưa chứng minh lỗi nằm ở model hay một quy tắc an toàn cụ thể. Cần ghi nhận nhánh định tuyến và quyết định kiểm tra trước khi thay model hoặc sửa rào chắn.

## Lộ trình theo kết quả

| Mốc | Hạng mục | Điều kiện chuyển mốc |
|---|---|---|
| M0 · Tái hiện | CV-01–02 | Có kiểm thử thất bại trên bản cũ và truy vết phân biệt lỗi định tuyến, sinh kế hoạch, xác thực, hiển thị |
| M1 · Hiểu ngày và giữ ngữ cảnh | CV-03–05 | Hai cách nói đều là 14 ngày. Trả lời ngày, địa điểm và dụng cụ nối tiếp đúng trong cùng cuộc trò chuyện dù chưa có draft |
| M2 · Hiểu câu tự nhiên | CV-06–08 | Trích xuất nhiều thông tin, sửa ý, đổi chủ đề, hỏi lại khi mơ hồ. Câu rõ không phát sinh thêm lượt model để phân loại |
| M3 · Tạo, sửa và phục hồi | CV-09–11 | Sửa đúng phần được yêu cầu, lỗi sinh có thể thử lại, Mobile giữ câu trả lời và hiển thị đúng nguyên nhân |
| M4 · Nghiệm thu | CV-12–14 | Có kết quả hồi quy, đánh giá model và thiết bị, số đo chi phí cùng phương án quay lui |

Thứ tự ưu tiên là M0 → M1 → M2 → M3 → M4. Sau M0 có thể xử lý lỗi generator và thông báo song song với M1. Phải thử lại toàn bộ chuỗi sau khi tích hợp.

## Ranh giới và quyết định

- Mở rộng workflow hiện tại. Giữ một giáo án, một kho và quyền xác nhận của người dùng. Tạo giáo án chung gồm tập và ăn, yêu cầu riêng chỉ sinh phần được hỏi. Lưu và Apply tách biệt. [Hợp đồng hiện hành](../08-ai/agent-workflow-extension-contracts.md) tiếp tục điều khiển REPLACE_ALL và bảo vệ lịch sử.
- Spring xác định quyền, thời gian, trạng thái và dữ liệu được ghi. Model đề xuất cách hiểu. Không cho câu tự nhiên, kể cả “đồng ý”, tự kích hoạt thao tác ghi khi chưa xác định duy nhất đối tượng và xác nhận hợp lệ. Không mở rộng quyền Trainer, đổi mục tiêu, tự đặt lịch hay tạo bộ nhớ xuyên tài khoản.
- Chưa chốt đổi model, ngân sách, ngưỡng phát hành hoặc schema mới. WF-O01/03/04/06b dùng nhánh hỏi lại khi cần. WF-O05 điều khiển đánh giá trả phí. Không để các mục này chặn tái hiện offline.
- Đợt này có bảng riêng. 28/32 là số việc kỹ thuật của đợt trước. WF-29 nhận kết quả hội thoại và UAT, WF-30 nhận số đo và thử tắt tính năng, WF-31 quyết định phát hành dựa trên bằng chứng.

## Cập nhật 12/12/2026 · M2

CV-06–08 đang IN_REVIEW. [Đối chiếu baseline](../../reports/agent-conversation-m2-20261212/baseline-comparison.md) tách kiểm thử parser khỏi replay Spring và dữ liệu giả lập. X8 cần CV-10 để chỉnh riêng buổi tập. CV-02 còn thiếu bằng chứng nguyên nhân generator lịch sử. CV-04 và CV-05 giữ IN_REVIEW vì chưa kiểm trọn vòng đời trên app và các trường hợp xung đột hồ sơ. Chưa mở provider thật.

## M3 · 12/12/2026

CV-09–11 ở IN_REVIEW. [Bằng chứng offline](../../reports/agent-conversation-m3-20261212/end-to-end-results.md) và [phần còn lại](../../reports/agent-conversation-m3-20261212/m4-implementation-handoff.md). CV-02, 04–08 giữ nguyên trạng thái. Chưa xác nhận lỗi lịch sử, model thật, recovery mọi trường hợp hoặc UAT.

## M3.1 · 12/12/2026

Hoàn thiện CV-09, CV-10 và CV-11 trong phạm vi 14 công việc. Giữ IN_REVIEW cho cả ba vì chưa có kết quả model thật, phục hồi ngày tập lỗi và kiểm thử thiết bị. CV-01 và CV-03 DONE. CV-02, CV-04 đến CV-08 giữ IN_REVIEW. CV-12 đến CV-14 TODO. Xem [triển khai](../../reports/agent-conversation-m3.1-20261212/implementation.md), [kết quả](../../reports/agent-conversation-m3.1-20261212/regression-results.md) và [điều kiện chuyển M4](../../reports/agent-conversation-m3.1-20261212/m4-implementation-handoff.md).

## M4.1 · CV-12 · 12/12/2026

CV-12 chuyển IN_REVIEW. Kiểm tra HTTP có JWT trên Spring cổng ngẫu nhiên và PostgreSQL Testcontainers, phân biệt kiểm thử bộ phân loại giả lập với đánh giá model. Giữ 14 công việc, CV-13 và CV-14 TODO. Xem [ma trận C01–C16](../../reports/agent-conversation-m4.1-20261212/acceptance-matrix-c01-c16.md), [báo cáo](../../reports/agent-conversation-m4.1-20261212/implementation.md) và [điều kiện CV-13](../../reports/agent-conversation-m4.1-20261212/cv13-implementation-handoff.md).

## M4.2A · Chuẩn bị CV-13 · 12/12/2026

CV-12 IN_REVIEW. CV-13 và CV-14 TODO. Adapter semantic có chế độ OpenAI tắt mặc định, kiểm thử Spring → FastAPI với transport giả, kiểm tra quota và replay DB chung. Cần duyệt QA, model, chi phí và thiết bị riêng. [Bàn giao M4.2B](../../reports/agent-conversation-m4.2a-20261212/m4.2b-implementation-handoff.md).
