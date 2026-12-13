# M4.3C — Tích hợp provider cho Agent QA và chuẩn bị kiểm thử trên điện thoại

Hãy triển khai trực tiếp trên working tree hiện tại. Đọc AGENTS.md ở các cấp liên quan, áp dụng skill dự án, kiểm tra git status và bảo toàn thay đổi kế thừa. Đọc roadmap, plan, progress, bàn giao M4.2I-D, M4.3A và toàn bộ báo cáo M4.3B, nhất là generation-architecture.md, next-implementation-handoff.md, provider-readiness.md, qa-api-contract.md và device-uat-checklist.md.

Mục tiêu là kết nối luồng Mobile QA hiện có với adapter provider thật, kiểm thử xuyên suốt bằng HTTP giả lập và chuẩn bị một lần chạy thật có giới hạn sau phê duyệt. Hoàn thành code, test, build, smoke và bàn giao trong giai đoạn này. Giữ CV-13 IN_REVIEW. Chủ dự án đã xác nhận phần đã thử trên điện thoại. Giữ nguyên trạng thái các case chưa được kiểm chứng riêng.

## 1. Phạm vi và môi trường

- Mặc định OFFLINE. Cho phép kiểm thử adapter mới bằng HTTP giả lập trên loopback. Chế độ LIVE_QA phải đóng khi thiếu bất kỳ điều kiện cấp quyền nào. Không sử dụng key, gọi provider bên ngoài, chạy holdout, ghi ledger cũ, chuyển production sang ASSIST, deploy, ghi Git, đổi Backend 8080 hoặc DB dev trong M4.3C.
- Chỉ ghi nghiệp vụ vào PostgreSQL QA cô lập với tài khoản tổng hợp. Kiểm tra đích DB trước khi chạy. Giữ Expo Go qua Wi-Fi và cơ chế duyệt thiết bị, QR cấp phiên, hết hạn, thu hồi và thoát. Không yêu cầu ADB, không mở FastAPI hoặc PostgreSQL ra LAN. Không gửi key cho Mobile hoặc nhúng vào bundle.
- Bảo toàn luồng M4.3B làm đối chứng. Không dừng phiên QA người dùng đang thử hoặc xóa dữ liệu của phiên đó. Dùng instance cô lập cho smoke nếu cổng bận.

## 2. Kiểm tra đúng đường chạy trước khi sửa

Truy vết một yêu cầu từ AgentQaRoot, agentQa.ts, API chat Spring đến ContextPreview, ContextInterpreter, QaDialogue, QaMerge, QaPlans, validateDatedDays, checkpoint, Kho và Apply. Xác định source set thực sự được launcher đóng gói. Đối chiếu PlanRangeGenerationService, AiWorkflowCommandService và AiWorkflowDraftService. Ghi rõ phần nào đang dùng lại, phần nào chỉ tồn tại trong QA.

M4.3B sinh nội dung bằng QaPlans và lưu nháp trong checkpoint QA. Các lượt sau khi vào trạng thái tạo có thể chỉ chạy luật cục bộ. Viết test chứng minh adapter được gọi từ đúng lượt trên API Mobile, không chỉ từ một script đánh giá độc lập. Tách điều phối khỏi controller nếu cần. Dùng chung validation và cấu trúc Unified Planner. Không tạo kho hoặc hệ thống lịch thứ hai.

## 3. Tích hợp từng nhiệm vụ độc lập

Thiết kế cấu hình QA riêng cho hiểu câu, sinh bài tập, sinh bữa ăn và diễn đạt phản hồi. Mỗi nhiệm vụ bật tắt độc lập. Tái sử dụng adapter và cơ chế kiểm soát chi phí đã kiểm chứng ở M4.2I nếu tương thích. Trước khi chốt contract, đối chiếu tài liệu chính thức hiện hành về model dự kiến GPT-6 Luna, endpoint, structured output, giới hạn, token và giá. Ghi nguồn và ngày kiểm tra. Nếu chưa xác minh được, để live đóng và tiếp tục hoàn thiện offline.

1. Hiểu câu. Kết hợp parser, ngữ cảnh Backend và semantic có bằng chứng. Xử lý cả trường hợp parser tự tin nhưng bỏ sót dữ kiện. Kiểm tra IB01, IB02, phủ định, số viết chữ, thay đổi phạm vi, câu ngắn và câu hỏi xen giữa. Giữ dữ kiện hợp lệ khi field độc lập bị loại. Khi còn mơ hồ, hỏi đúng phần thiếu trước khi thực thi.
2. Lịch tập. Backend lập khung ngày, ngày bận, số buổi, giới hạn phút, dụng cụ và các ràng buộc đã xác nhận. Chỉ gửi danh sách ứng viên cần thiết với mã tham chiếu giới hạn theo request. Provider đề xuất bài tập, thứ tự, hiệp, lần, thời lượng và nghỉ. Backend đối chiếu catalog và kiểm tra lại toàn bộ ràng buộc.
3. Bữa ăn. Hỗ trợ nhiều món, khẩu phần, đơn vị, giờ đề xuất và giờ người dùng chọn. Kiểm tra ăn chay, thực phẩm loại trừ và dữ liệu dị ứng. Không gán ID hay dinh dưỡng chưa được xác minh. Nếu thiếu bằng chứng về thành phần liên quan dị ứng, chặn đề xuất đó và yêu cầu làm rõ hoặc thay món có dữ liệu phù hợp. Giữ thông tin chưa biết là chưa biết.
4. Diễn đạt. Chỉ diễn đạt dữ kiện Backend đã xác nhận. Không cho model tự báo đã tạo, lưu hoặc áp dụng. Dùng card và câu ngắn hiện có khi đủ. Không mặc định gọi thêm model ở mọi lượt.

Ghi nguồn thực tế theo từng nhiệm vụ trong diagnostics QA. Không gọi kết quả giả lập, kết quả cache hoặc fallback là kết quả live. Không tự chuyển sang fake để chấm một phiên live thành PASS.

## 4. Catalog, ngữ cảnh và quyền ghi

- Kiểm tra giới hạn 7 bài fixture và món CUSTOM_REFERENCE của M4.3B. Bổ sung dữ liệu QA có nguồn phù hợp để kiểm thử đủ tình huống ở nhà, có tạ, không tạ, ăn chay và nhiều món. Không sao chép hồ sơ hay lịch người dùng thật. Nếu catalog không đủ, trả mã lý do rõ ràng và giữ bản nháp tốt gần nhất.
- Model chỉ nhận dữ liệu tổng hợp tối thiểu đã cho phép. Không gửi token, ID tài khoản, lịch sử thô không liên quan hoặc dữ liệu thiết bị. Không ghi nội dung nhạy cảm vào log.
- Gắn đúng phiên, chủ sở hữu, hội thoại, draft và revision cho từng yêu cầu. Nếu chỉ hỗ trợ một draft mỗi chat, phải chọn đúng chat hoặc hỏi lại khi mơ hồ. Không tự chọn draft gần nhất để ghi. Hai client sửa cùng revision chỉ được phép có một lần ghi thắng.
- Khi chỉnh một ngày, một buổi hoặc một món, so sánh dữ liệu trước và sau ngoài phạm vi. Bảo toàn chỉnh sửa thủ công khi tính lại. Nếu xung đột thì yêu cầu quyết định. Phản hồi muộn không được ghi đè revision mới.
- Xác nhận tạo chỉ tạo nháp. Save và Apply vẫn là hành động riêng có kiểm quyền, chống lặp và transaction. Không gửi lệnh ghi nghiệp vụ cho model thực thi.

## 5. Sinh bất đồng bộ và phục hồi

Mobile QA có timeout khoảng 15 giây. Dùng lại cơ chế job hiện có nếu đáp ứng. Trả về ID thao tác sớm, theo dõi bằng polling có giới hạn hoặc cơ chế sẵn có. Có trạng thái chờ, đang xử lý, hoàn tất, lỗi, đã hủy. Hiển thị tiến độ thật, nút hủy và khả năng mở lại chat sau khi rời app. Không tăng timeout vô hạn.

Với giáo án dài, chọn cách chia theo tuần hoặc khối có giới hạn sau khi đo payload. Duy trì ngữ cảnh giữa các khối. Kiểm tra trùng và thiếu ngày, tổng tần suất, giờ, ràng buộc theo tuần và tính đồng nhất của giáo án kết hợp. Chỉ công bố một draft hoàn chỉnh sau khi tất cả phần bắt buộc hợp lệ. Giữ checkpoint để phục hồi phần lỗi có kiểm soát. Không tự gửi lại request trả phí khi mất kết nối hoặc restart.

Kiểm tra lại quyền và revision trước dispatch và trước ghi. Hủy, hết hạn hoặc thu hồi phải chặn request tiếp theo và kết quả đến muộn. Bảo toàn usage cả khi kết quả bị loại. Nếu không biết provider đã nhận request hay chưa, giữ dự phòng và không tự retry.

## 6. Kiểm soát ngân sách và preflight

Tạo manifest có phiên bản cho từng bước live dự kiến. Khóa model, endpoint, prompt, schema, payload được phép, phiên bản code, giới hạn từng loại request, token, chi phí, thời hạn, điều kiện dừng và checksum. Đếm cả request phụ, diễn đạt, semantic và từng khối sinh. Tách dự toán thông thường khỏi trần tối đa. Không lấy 1 USD trong báo cáo làm quyền chi tiêu.

Kiểm thử ledger nguyên tử khi có hai worker, restart, timeout, usage thiếu, thu hồi giữa lượt, payload thay đổi sau đếm và chạm trần. Không retry mặc định. Chặn trước dispatch nếu không đủ hạn mức. Khóa phiên khi có lỗi kỹ thuật, vi phạm quyền, dữ liệu hoặc ngân sách theo manifest. Không dùng lại phê duyệt cũ.

Preflight offline phải chạy qua cùng client và serialization dự kiến dùng thật, chỉ đổi transport sang loopback. Chứng minh không có outbound tới provider thật. Kiểm tra LIVE_QA bị từ chối khi thiếu phê duyệt, key hoặc manifest không khớp.

## 7. Kiểm thử và nghiệm thu

Chạy lại test M4.3B liên quan và ghi rõ từng case A–R đã chạy, còn thiếu hoặc bị chặn. Bổ sung các chuỗi qua API Mobile → Spring QA → FastAPI → fake HTTP → validation → PostgreSQL QA → đọc lại từ Mobile.

| Ca | Kết quả bắt buộc |
|---|---|
| Tăng cơ 7 ngày tại nhà | Đúng lịch và dụng cụ, ID có trong tập ứng viên |
| Thực đơn 7 ngày | Nhiều món, bảo toàn giờ, kiểm tra loại trừ |
| Thực đơn chay cho chín ngày tới | MEALS, 9 ngày, giữ ăn chay, không hỏi tạo mới hay chỉnh khi đã rõ |
| Giáo án kết hợp 14 ngày | Một draft có cả tập và ăn, đủ ngày |
| Tăng cơ 5 tuần từ tuần sau, 4 buổi mỗi tuần, 90 phút, đôi tạ 5 kg, nghỉ thứ tư | Sau “Đồng ý” hoặc “Xếp lịch đi” có 35 ngày, 20 buổi, không tập thứ tư, không lặp tóm tắt |
| Tuần hai đi công tác, không tạ, tối đa 45 phút | Chỉ đổi tuần hai, đối chiếu dữ liệu các tuần còn lại |
| ID lạ, món bị loại trừ, thiếu ngày, JSON lỗi, output bị cắt | Không ghi draft lỗi hoặc báo thành công giả |
| Provider chậm hơn 15 giây, mất Wi-Fi, restart, hủy, hết hạn, bấm hai lần | Không tạo trùng, không nhận kết quả muộn, khôi phục đúng trạng thái |
| Chỉnh thủ công, sửa bằng chat, lưu, áp dụng, tải lại | Đọc đúng dữ liệu trong Kho, Dashboard và Cá nhân hóa, không mất giờ |

Chạy backend regression liên quan, PostgreSQL Testcontainers, pytest, Ruff, OpenAPI, contract, TypeScript, Jest, lint, Android bundle, Wi-Fi smoke và git diff --check. Không thay expected lịch sử. Build candidate QA riêng, kiểm tra SHA256 và class thực tế. Phân biệt kiểm thử API, UI giả lập và điện thoại thật.

## 8. Bàn giao và dừng trước chi phí

Tạo reports/agent-conversation-m4.3c-YYYYMMDD/ và cập nhật roadmap, plan, progress. Bàn giao sơ đồ đường chạy, contract, catalog, job và phục hồi, phạm vi dữ liệu được gửi, kết quả từng case, bằng chứng kiểm soát ngân sách, candidate, cách chạy Wi-Fi và rollback.

Kết luận riêng cho offline, live smoke, live generation, live Mobile và production. Nêu rõ phần còn mô phỏng. Nếu preflight đạt, chuẩn bị đề nghị phê duyệt M4.3D cho một ca lịch tập 7 ngày, kèm nội dung tổng hợp, số request từng loại, token tối đa, trần USD, điều kiện dừng, checksum và cách cấp key ẩn. Chưa mở phiên live. Chỉ đề xuất mở rộng sau khi đối chiếu kết quả lượt đầu.
