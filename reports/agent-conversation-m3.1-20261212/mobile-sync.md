# Đồng bộ Mobile

StudentChatbotTabScreen theo dõi kết quả GET theo draftId, revision, status. Nếu không lấy được bản hiện hành, hiện nút tải lại tại thẻ. Nút chỉ gọi lại GET, không gửi lại turn. Giữ currentDraft, superseded và cleanup khi đổi phiên. InlineWorkflowCard kiểm authEpoch và capabilityEpoch cả khi có lỗi và sau GET do 409, không dùng bản cũ hơn expectedRevision. Giữ commandKey khi retry mạng. Lỗi mạng không hiển thị exception kỹ thuật.

chatbotWave6 mô phỏng GET lỗi rồi thành công trước khi chọn chip. workflowDraftPreview kiểm double tap và retry. Chưa kiểm offline xuyên lúc app bị hệ điều hành đóng, đồng thời hai điện thoại hay thu hồi quyền qua mạng thật. Không bổ sung hàng đợi bền vững trên thiết bị.
