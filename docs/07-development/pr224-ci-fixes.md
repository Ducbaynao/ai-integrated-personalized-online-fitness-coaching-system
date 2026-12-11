# PR #224 — sửa CI tại baseline eeb4bc5

Run đã điều tra: `48844866672`. HEAD lúc bắt đầu là `eeb4bc50c36958e78904dad6451de0c1a1d9b941`, working tree sạch. Có **2 job thất bại, 3 nhóm lỗi**, không phải 3 job:

- AI Service, job `150194373311`: Ruff 34 lỗi; pytest chưa chạy.
- Client Mobile, job `150194374005`: InBody 4 test lỗi và font 1 test lỗi; tổng 204 suite (202 qua, 2 lỗi), 1959 test (1954 qua, 5 lỗi). Lint/typecheck bị skipped.

Hai log gốc được đọc tại `services/backend/target/pr224-job-*.log`; không cần tải lại hoặc kích hoạt workflow GitHub.

## Nguyên nhân và phần sửa

### AI Service / Ruff

CI cài Ruff **0.17.7** từ khoảng phiên bản trong `pyproject.toml`. System local 0.17.5 cũng tái hiện 34 lỗi; venv dev cũ 0.16.8 có thêm hai DTZ001, giải thích số 36 được quan sát trước đó. Kiểm chứng chính dùng venv test riêng với đúng **0.17.7**, không đổi venv/provider dev.

- Sắp xếp import, chuyển Callable sang collections.abc, dùng datetime.UTC; Decimal(integer) giữ nguyên giá trị chính xác. Auto-fix chỉ chọn các rule safe này, sau đó review diff; không dùng unsafe auto-fix.
- Gộp điều kiện tương đương, bỏ int(round(...)) sau khi kiểm tra round không truyền ndigits luôn trả integer. Không đổi deadline, retry, token cap hoặc late-completion gate.
- Thu hẹp catch của parse recognition/schema thành TypeError/ValueError; parse HTTP JSON chỉ bắt ValueError. Hai lỗi kiểu dữ liệu InBody dùng TypeError và vẫn đi qua handler INVALID_SCHEMA_OUTPUT hiện có.
- Các catch ở ranh giới provider/evaluation được giữ có chủ ý bằng noqa BLE001 **từng dòng**, kèm giải thích: mọi lỗi adapter cần đối soát reservation/usage/telemetry hoặc kết thúc lifecycle có trạng thái. Không nuốt BaseException/cancellation, không tăng retry/budget. Loader manifest tiếp tục ValueError cho nội dung JSON không hợp lệ, có ngoại lệ TRY004 cục bộ để giữ contract.
- Giữ nguyên đầu vào datetime naive của test từ chối invalid TimeContext. Parser ngày đo cũng tiếp tục dùng wall time trên phiếu, không tự gán timezone. Không thêm noqa DTZ001 vì rule này không enabled trên bản Ruff CI; noqa thừa sẽ làm RUF100 thất bại. Không đổi global rules/excludes.

### Client Mobile / InBody

`inbodyDraftReview.test.tsx` còn theo form cũ: tải ảnh ngay khi mở, expand nhóm composition, nút clear/save toàn form, reupload form và Confirm ngay trong popup. UI hiện tại chỉ tải ảnh khi bấm xem, sửa từng chỉ số bằng icon, và ACCEPT chính thức trên thẻ chat.

Đã cập nhật các test theo tương tác thật và tăng từ **5 lên 12 test** trong file: 94 trường không trùng, authoritative draft, ảnh có xác thực tải theo yêu cầu, 0 khác missing, inline PATCH/normalize giá trị/revision, double tap, retry cùng commandKey, 409 giữ ô đang sửa, blank không xóa measurement đã biết, đóng khi còn sửa, thu hồi quyền, auth scope/response muộn, ảnh không đọc được, và official ACCEPT chỉ sau flag/ngày đo/xác nhận cùng ngày hợp lệ. Không khôi phục form cũ hoặc thêm nút điều hướng.

Regression mới phát hiện lỗi runtime: sau PATCH 403, popup vẫn hiện dữ liệu riêng và ô sửa. `InbodyDraftReviewSheet.tsx` nay xóa draft/editor/photo khi bị thu hồi quyền, chặn cả callback cũ bằng ref; lỗi quyền khi tải ảnh cũng được xử lý tương tự. Có test PATCH/photo bị thu hồi và pending response khi đổi scope. Layout và tương tác trong trường hợp hợp lệ được giữ nguyên.

### Client Mobile / font

`PlannerLibrary.tsx`: bổ sung fontWeight `500` cho unsavedNote (medium), `600` cho outOfSyncBadge (semiBold). System font family không đổi. Giữ nguyên test font và các assertion quét caller toàn Mobile.

### Lỗi lộ ra khi pytest chạy được

- `.env` dev bật các provider/workflow live. `tests/conftest.py` pin mặc định test về simulated/auto, tắt image workflow mặc định như clean CI, cho phép từng test override rõ ràng và chặn HTTP provider thật ở cả sync/async transport. Không sửa `.env` hoặc provider đang chạy; không gọi API trả phí.
- Fixture `WF29-NM-HOLD-01` còn kỳ vọng INSUFFICIENT_DATA cho catalog rỗng, trong khi contract/proposer và test hiện có cho phép PROPOSED tham khảo không có catalogKey. Cập nhật đúng expected status/3 ngày/không abstain trong manifest và bổ sung assertion ở `test_wf29_eval_runner.py`. Vẫn giữ ownerApproved=false, PENDING_SPECIALIST_REVIEW, contentQuality=NOT_REVIEWED và không đủ điều kiện holdout; không nâng chất lượng/xác minh để làm test xanh.

## Kiểm chứng local

Môi trường: Windows, Python **3.12.10** (CI Ubuntu dùng 3.12.16), Node **22.13.1** như CI. Venv riêng `D:/Projects/pr224-ci-python`, cài editable `.[dev]` và Ruff 0.17.7; pytest 8.4.2, FastAPI 0.167.0, httpx 0.29.0, Pydantic 2.14.4, pydantic-settings 2.16.4 khớp các bản trong log CI. Windows bổ sung tzdata vào venv test để có IANA timezone như Ubuntu và dùng thư mục temp/cache test mới trong workspace vì temp mặc định bị sandbox từ chối; không thay timezone/fixture nghiệp vụ.

| Lệnh | Kết quả |
|---|---|
| AI Service: python -m ruff check . | Qua trên Ruff 0.17.7 |
| AI Service: python -m pytest | **258 qua, 1 skip** |
| npm --prefix apps/mobile test -- --runInBand | **204 suite qua, 1966 test qua** trên Node 22.13.1 |
| npm run lint:mobile | **0 lỗi, 31 warning** ở các caller/test có sẵn ngoài phần sửa |
| npm run typecheck:mobile | Qua |
| git diff --check | Qua; Git chỉ thông báo chuyển LF/CRLF, không báo whitespace error |

Một pytest skip là test parity CPU cần torch/torchvision/Pillow, model bundle và ảnh local thật. Không bỏ test CI nào để tránh lỗi. Số Mobile tăng thêm 7 do mở rộng các regression InBody, không đổi số suite. Không chạy Backend/Admin hoặc các pipeline ngoài phạm vi.

Logs: `D:/Projects/pr224-ruff-after.log`, `pr224-pytest.log`, `pr224-mobile-before.log`, `pr224-mobile-targeted.log`, `pr224-mobile-full-node22.log`, `pr224-mobile-lint.log`, `pr224-mobile-typecheck.log`. Exit code Mobile được capture trực tiếp tại `pr224-mobile-exit-codes.json`; Python wrapper tránh PowerShell biến stderr chứa summary thành lỗi shell dù test đã qua.

## Bàn giao

Các file chính: ba file Mobile nêu trên; AI agent/evaluation/schema/provider và các test import tương ứng; `tests/conftest.py`; fixture evaluation và test của nó. Xem `git status --short` / `git diff --stat` để review toàn bộ working-tree delta. Không thay dependencies/config lint toàn cục.

**Đây là kết quả local, chưa phải GitHub CI PASS.** Cần lượt GitHub Actions mới sau khi chủ dự án review và đưa thay đổi lên PR. Không add/commit/push/merge, deploy, migrate DB dev hoặc xóa dữ liệu; không restart các component dev trong tác vụ CI này. Không tuyên bố nghiệm thu UI trên điện thoại từ các test local.
