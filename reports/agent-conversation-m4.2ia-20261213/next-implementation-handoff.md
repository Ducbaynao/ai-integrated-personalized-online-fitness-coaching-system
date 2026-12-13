# CV-13 IN_REVIEW

1. Kiểm resolver bằng payload đầy đủ của draft, kho, active, các ngày khác và target trùng. Xử lý stale bằng hiển thị lại lựa chọn thay vì yêu cầu reset. Cải thiện câu xác nhận đủ món và lượng.
2. Thay khóa SHARE theo bảng bằng hàng rào theo subject phù hợp trước mở rộng. Test revoke, revision và thay đổi hồ sơ qua endpoint, tách grant từng phạm vi. Bổ sung kiểm hai worker semantic, expiry và finalize.
3. M4.2I-B offline theo [adapter](provider-adapter-readiness.md). Live vẫn cần duyệt mới.
4. Chỉ sau kiểm soát phiên và quyền mới thử [Mobile](mobile-connection-plan.md). Không bật ASSIST.
