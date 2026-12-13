# Dùng Wi-Fi

Nếu cửa sổ ChatGiHiHi M4.3B · Wi-Fi còn mở, dùng luôn. Trên Android cùng mạng tin cậy mở Expo Go, Scan QR code. Chỉ duyệt IP của mình trên máy tính. Bấm Cấp phiên QA, rồi Quét mã QA trong app. Không chia sẻ ảnh QR, chỉ nhập dữ liệu giả. Phiên tối đa 10 phút, cấp lại từ chính cửa sổ này để lấy lại kho và lịch sử.

Nếu cần khởi động sau khi đã đóng phiên, chạy từ gốc dự án

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\services\backend\qa\start-mobile.ps1 -Wifi
```

Cổng mặc định 18080/18091, dự phòng 18280/18291 khi bộ cổng trước bận. Chỉ dùng URL trên cửa sổ mới. Không cần USB hay tunnel. Không đóng launcher nếu cần giữ dữ liệu.