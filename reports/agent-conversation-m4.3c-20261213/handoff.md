# M4.3C · Bàn giao 13/12/2026

**CV-13 IN_REVIEW**. Offline đã kiểm chứng trong [phạm vi hồi quy](regression-results.md). [Đường chạy và contract](implementation.md). [Điều kiện thử thật](provider-readiness.md).

| Hạng mục | Trạng thái |
|---|---|
| C offline HTTP, job, PostgreSQL, Mobile adapter, Wi-Fi smoke | PASS trong phạm vi ghi nhận |
| UAT M4.3B | Chủ dự án xác nhận phần đã thử. Chưa có xác nhận từng dòng A–R |
| UAT M4.3C | NOT RUN |
| Live smoke, live generation và Live Mobile | NOT RUN. Chưa chi tiền. Chỉ chuẩn bị thử riêng một khối tập |
| Production | Giữ nguyên routing, 8080 và DB dev. Chưa đủ bằng chứng mở ASSIST |

## Bản chạy

JAR services/backend/target/chat-qa-9cc25c6d6ada.jar, SHA256 `9cc25c6d6ada3539d70b5d7b9d12b8bafe61c948613b587fd14c459ce8afd2b8`. Pin services/backend/qa/blocks.sha256. Đã kiểm QaMain, QaJobs, QaBlocks, QaPlans, QaPreview trong JAR. Nếu build lại bằng python -X utf8 services/backend/qa/build_id.py --blocks, phải đối chiếu pin và lập lại preflight khi digest đổi. Không thay pin B.

Từ thư mục gốc trong PowerShell, lệnh smoke tự kết thúc. Lệnh thứ hai để operator mở một phiên offline khi muốn thử điện thoại.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File services/backend/qa/start-mobile.ps1 -Wifi -Blocks -Smoke
powershell -NoProfile -ExecutionPolicy Bypass -File services/backend/qa/start-mobile.ps1 -Wifi -Blocks
```

Giữ cùng Wi-Fi riêng, dùng QR Expo của cửa sổ C (Metro 18391), duyệt đúng điện thoại rồi quét QR phiên trong app. Không gửi mã cho người khác. Vé 10 phút. Chỉ bridge tới Metro và Spring QA 18380. FastAPI 18381, fake và DB chỉ loopback. Không cần ADB. C không dùng chung vé hoặc dữ liệu với B.

Thử IB01, IB02 và chuỗi 35 ngày trong [ma trận](regression-results.md), xem tiến độ, đổi tuần hai, rời app rồi mở lại, kiểm tra hủy và mất Wi-Fi. Xem nháp, Save, sửa tay, chỉnh qua chat, xác nhận Apply, kiểm tra đúng ngày trong Dashboard và Cá nhân hóa. Đánh dấu từng ca sau khi quan sát. Không nhập dữ liệu thật.

Rollback bằng đóng đúng cửa sổ C, giữ nguyên cửa sổ B đang chạy. Dùng lại QR của B. Nếu cần mở phiên B mới thì bỏ -Blocks. Launcher chỉ dọn tiến trình và container tạm của chính nó. Không restart dịch vụ dev.
