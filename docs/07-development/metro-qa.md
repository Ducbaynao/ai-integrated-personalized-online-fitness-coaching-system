# GymStar Metro QA · Web và Expo Go

## Bàn giao giữa các phiên Codex

Chọn đúng worktree theo nhánh hoặc PR. Đặt working directory của terminal trực tiếp tại `apps/mobile` của worktree đó. Chạy từng lệnh độc lập. Giữ phiên terminal chạy Metro và dùng một lệnh riêng để kiểm tra. Không ghép script PowerShell, không đổi ExecutionPolicy hay cấu hình xét duyệt.

Ghi lại lúc bàn giao: nhánh, HEAD, đường dẫn worktree, cổng Metro, hai URL API công khai, IP LAN, phiên terminal, cách đã khởi động và trạng thái thực tế. Không ghi token, mật khẩu hay toàn bộ môi trường. Các cổng trong tài liệu là ví dụ của phiên unified, không áp đặt cho worktree khác.

## Chuẩn bị một lần cho mỗi worktree

- Dùng Node theo yêu cầu Expo SDK 58 của repo (máy QA đã thử Node 22.23.4). Cài dependencies theo hướng dẫn repo nếu thiếu. Launcher dùng Expo cục bộ.
- Xem `.env.example` trong `apps/mobile`. Nếu chưa có `.env.local`, tạo từ mẫu rồi thay IP tài liệu bằng IPv4 thật của máy trên cùng mạng với điện thoại. Không ghi đè tệp có sẵn. Git bỏ qua file local. [Expo public env](https://docs.expo.dev/guides/environment-variables/) được đưa vào app nên không chứa bí mật.
- `GYMSTAR_METRO_PORT` là cổng Metro của worktree. Mặc định 18103. `EXPO_PUBLIC_API_BASE_URL` trỏ đến API qua LAN, `EXPO_PUBLIC_WEB_API_BASE_URL` trỏ đến API Web qua loopback. Ví dụ unified dùng API 18102 với hậu tố `/api/v1`. Kiểm tra API health qua cả hai địa chỉ, CORS cho đúng origin Web và IP sau mỗi lần đổi Wi-Fi.
- Biến đã có trong terminal ưu tiên hơn file local. Dùng terminal sạch nếu đang kế thừa biến từ worktree khác. Chỉ đặt `REACT_NATIVE_PACKAGER_HOSTNAME` khi cần chọn đúng card mạng. Không thay đổi cấu hình máy toàn cục.
- Tham số `--port` theo lệnh ưu tiên hơn cấu hình. Chỉ dùng cổng riêng đã xác minh cho phiên QA độc lập. Dùng cùng số cổng cho cả ba thao tác. Đổi cổng Metro không tự đổi API hoặc CORS.

## 1. Kiểm tra trước khi chạy

```powershell
npm run metro:status
```

- Mã thoát 0 và `packager-status:running` kèm đúng đường dẫn cho biết Metro đang chạy tại worktree này. Kiểm tra thêm phiên bản bundle khi phụ thuộc source mới.
- Mã 1 với `free` cho biết loopback từ chối kết nối. Có thể chạy lệnh khởi động nếu đúng môi trường.
- Mã 2 hoặc lỗi khác: kiểm tra thông báo. Với timeout khi đang bundle, đợi rồi kiểm tra lại. Nếu bận, khác worktree hoặc chưa xác định, không khởi động chồng hay tự giải phóng cổng. Kiểm tra cả terminal vừa mở vì Metro có thể đang khởi động.
- Lệnh HTTP độc lập (thay 18103 nếu khác). Thêm `-i` để đọc header `X-React-Native-Project-Root`.

```powershell
curl.exe http://127.0.0.1:18103/status
```

## 2. Khởi động khi cần

```powershell
npm run metro:start
```

Chạy trực tiếp ở foreground. Giữ terminal mở. Launcher tự kiểm tra lại cổng và đường dẫn. Phiên đã hoạt động sẽ được giữ nguyên. Dùng Expo Go, LAN, Web, một worker, CI=1, BROWSER=none và mặc định 2048 MB Node heap nếu chưa có NODE_OPTIONS. Không tự mở browser. Sau khi thấy Waiting on, kiểm tra lại status độc lập, Web tại http://localhost:18103 và Expo Go tại `exp://<IPv4-LAN>:18103`. Kiểm tra đăng nhập và UI thiết bị riêng.

CI mode tắt watch để giảm lỗi EMFILE. Khi source hoặc env thay đổi, dừng đúng phiên được phép rồi khởi động lại. Chỉ khi cần làm mới cache, dùng `npm run metro:start -- --clear` thay lệnh start thông thường. Reload app sau khi Metro đã sẵn sàng.

## 3. Dừng đúng phiên

```powershell
npm run metro:stop
```

Chỉ dùng khi cần dừng phiên do launcher của worktree này quản lý. Launcher nhận tín hiệu qua file local trong `.expo` và chỉ dừng Expo con của chính nó. Xác minh lại bằng lệnh status. Với phiên chạy thủ công, dùng Ctrl+C tại terminal gốc sau khi xác minh worktree và cổng. Không dùng lệnh dừng mọi tiến trình Node.

Nếu mất điện hoặc launcher thoát bất thường, kiểm tra file `.expo/gymstar-metro-<port>.json`, PID launcher và listener. Chỉ dọn đúng file khóa tồn dư khi đã xác minh cả hai không còn hoạt động. Không xóa cả thư mục `.expo`.

## Worktree cũ

Nếu chưa có scripts, dùng lệnh curl và kiểm tra đúng thư mục trước. Cấu hình hai API riêng trong file local. Khi cổng đã xác minh còn trống, có thể dùng script gốc từ đúng thư mục. Lệnh này chạy theo biến của terminal và có thể bật watch.

```powershell
npm run start -- --go --lan --web --port 18103 --max-workers 1
```

Nếu bị chặn trước khi PowerShell chạy, ghi lại lệnh, thư mục, kết quả kiểm tra cổng và thông báo duyệt. Không diễn giải thành lỗi Expo khi chưa có bằng chứng. Không lách xét duyệt. Không yêu cầu owner tự bật thêm Metro khi phiên đúng đang hoạt động.
