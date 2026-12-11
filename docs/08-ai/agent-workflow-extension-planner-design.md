# Thiết kế kho giáo án có mốc ngày, tương thích mẫu 30 ngày và mapping Apply (WF-03)

**Ngày:** 08/12/2026 (UTC+7) · **Task:** WF-03 (Milestone WF-M0)  
**Trạng thái:** `IN_REVIEW` (thiết kế đề xuất, chưa triển khai, chưa được chủ dự án phê duyệt cuối).  
**Tài liệu liên quan:** [Đặc tả](agent-workflow-extension-spec.md) · [Hợp đồng WF-02](agent-workflow-extension-contracts.md) · [Inventory (WF-01)](../07-development/agent-workflow-extension-inventory.md) · [Roadmap](../07-development/agent-workflow-extension-roadmap.md) · [Tiến độ](../07-development/agent-workflow-extension-progress.md) · [Nghiệm thu](../07-development/agent-workflow-extension-acceptance.md)

> **Lưu ý phạm vi:** Mọi số migration (`V84+`) chỉ là dự kiến và phải kiểm tra lại tại thời điểm triển khai. Các đề xuất thay đổi hành vi sản phẩm (như cho phép Apply `DATED_RANGE` sang tháng tương lai hoặc lưu `DATED_RANGE` template chưa gán giờ) được đánh dấu rõ để chủ dự án quyết định, **không** tự coi là đã được phê duyệt.

---

## 1. Baseline & Source References

### Hành vi hiện tại đã xác minh trong source
- **`MonthlyPlannerService.java` & `MonthlyPlannerController.java` (`/api/v1/planner`):**
  - `saveTemplate`: lưu vào `fitness.monthly_planner_templates(id, owner_id, name, version, days jsonb, updated_at)`. Dùng `validateDays(input.days(), 30, true)`:
    - Giới hạn cứng **tối đa 30 ngày**, key phải là `"1".."30"` (từ chối ngày 31).
    - `requireItemTimes = true`: mọi bài tập và bữa ăn có nội dung bắt buộc phải có `time` (`HH:mm`), không được trùng giờ trong cùng ngày.
    - `Exercise.source` hỗ trợ `"CATALOG"` (UUID kiểm qua `ExerciseCatalogUseCase.getDetail`) và `"CUSTOM"` (`id` phải rỗng).
    - Hỗ trợ `expectedVersion` (optimistic locking), `commandKey` (`monthly_planner_receipts` + `payload_hash`), và `pg_advisory_xact_lock`.
  - `apply`: chỉ `SELF_DIRECTED` (`requireSelfDirected`), chỉ áp dụng vào **tháng hiện tại** theo timezone (`target.equals(YearMonth.from(Instant.now(clock).atZone(zone)))`). Hàm `replaceDays` ghi đè/xóa trắng các ngày `1..Math.min(30, length)`, giữ nguyên ngày 31, và gọi `cancelReplacedWorkouts` hủy các `SCHEDULED` occurrences chưa bắt đầu.
  - `saveMonth` / `saveCalendars`: lưu `monthly_planner_revisions` + `monthly_planner_months` (`month` kiểu `date` với `DAY = 1`), hỗ trợ đến `lengthOfMonth()` (có ngày 31), `requireItemTimes = false`, và `saveCalendars` hỗ trợ tối đa 2 tháng/lần với kiểm tra không sửa ngày quá khứ (`!month.atDay(day).isBefore(today)`).
- **Mobile (`monthlyPlannerApi.ts`, `plannerDraft.ts`, `monthlyPlanner.ts`):**
  - `plannerDaysFromDates` cắt ngày > 30 và chuyển `"YYYY-MM-DD"` thành `"1".."30"`.
  - `isTemplateAppliedToCurrentMonth` so sánh `replacesMonth && sourceTemplateId === template.id` trên `1..Math.min(30, monthLength)`.
- **Flyway & Kiểm thử hiện có:** `V78__monthly_planner_library.sql` và `MonthlyPlannerIntegrationTest.java` (các ca test về cross-month atomic, day 31 preservation, Feb 29/30 not shifted to March, `HUMAN_COACH` guard, concurrent Apply).

---

## 2. Phương án chính và Trade-off

### So sánh ngắn các phương án mô hình dữ liệu
| Phương án | Mô tả | Trade-off | Kết luận |
|---|---|---|---|
| **A. Tách bảng mới hoàn toàn cho giáo án có mốc ngày** | Tạo `dated_planner_templates` tách rời `monthly_planner_templates`. | Nhân đôi API kho, UI thư viện, bảng receipts và logic sharing. | Không chọn |
| **B. Mở rộng `monthly_planner_templates` với `schemaVersion` & `templateKind`** | Giữ 1 bảng `monthly_planner_templates` và 1 API `/api/v1/planner/templates`. Phân biệt `LEGACY_30_DAY` (`schemaVersion=1`, key `"1".."30"`) và `DATED_RANGE` (`schemaVersion=2`, key `"YYYY-MM-DD"` trong `[startDate, endExclusive)`). | Cần cẩn thận kiểm tra `templateKind` ở validator/UI/Apply để không làm hỏng mẫu cũ; bù lại giữ nguyên 100% hành vi legacy, tái sử dụng receipts/ownership/sharing. | **Chọn làm phương án chính** |

### Biểu diễn Canonical của `DATED_RANGE` (`schemaVersion = 2`)
- **Khoảng ngày:** `[startDate, endExclusive)` (ISO `YYYY-MM-DD`, đầu đóng, cuối mở), kèm `timezone` (IANA, ví dụ `"Asia/Ho_Chi_Minh"`). Hỗ trợ ngày 31, tháng 2 nhuận/không nhuận, qua năm và nhiều tháng.
- **Phân biệt ngày trống vs ngoài phạm vi:**
  - Ngày `d` thuộc `[startDate, endExclusive)` nhưng không có key trong `days` (hoặc có key với `exercises=[]`, `meals=[]`): là **ngày nghỉ / ngày trống có chủ đích** trong giáo án.
  - Ngày `d` nằm ngoài `[startDate, endExclusive)`: **không thuộc phạm vi giáo án**, không được đụng tới khi Merge/Apply.
- **Provenance (`sourceMetadata`):** `origin` (`MANUAL | AI_WORKFLOW`), `sourceDraftId`, `sourceDraftRevision`, `sourceTemplateId`, `sourceTemplateVersion`.

---

## 3. Contract lưu / đọc / sửa Kho giáo án

### 3.1 Mở rộng `Template` & `SaveTemplate` (tương thích ngược)
Khi tạo mới template bằng request legacy (không có `schemaVersion`/`templateKind`), mặc định `schemaVersion = 1` (`LEGACY_30_DAY`). **Không** cho phép request legacy ghi đè hoặc hạ cấp (`downgrade`) một template đã là `DATED_RANGE` (`schemaVersion = 2`): nếu nhận request legacy nhắm vào ID của `DATED_RANGE`, backend từ chối với `409 Conflict` / `422` (`LEGACY_CLIENT_CANNOT_DOWNGRADE_DATED_TEMPLATE`).

**Ví dụ JSON `SaveTemplate` cho `DATED_RANGE` (10 ngày qua năm `2026-12-25`..`2027-01-03`):**
```json
{
  "name": "Giáo án 10 ngày cuối năm",
  "expectedVersion": 0,
  "commandKey": "planner-tpl-save-001",
  "schemaVersion": 2,
  "templateKind": "DATED_RANGE",
  "startDate": "2026-12-25",
  "endExclusive": "2027-01-04",
  "timezone": "Asia/Ho_Chi_Minh",
  "sourceMetadata": {
    "origin": "AI_WORKFLOW",
    "sourceDraftId": "77777777-8888-4999-aaaa-bbbbbbbbbbbb",
    "sourceDraftRevision": 2
  },
  "days": {
    "2026-12-25": {
      "title": "Upper Body",
      "workoutTime": "18:00",
      "exercises": [
        {
          "id": "",
          "name": "Bulgarian Split Squat",
          "sets": "3",
          "kind": "reps",
          "count": "10",
          "load": "",
          "time": "",
          "source": "CUSTOM",
          "itemId": "ex-1",
          "order": 0
        }
      ],
      "meals": []
    },
    "2027-01-01": {
      "title": "Full Body",
      "workoutTime": "",
      "exercises": [
        {
          "id": "11111111-2222-4333-8444-555555555555",
          "name": "Squat",
          "sets": "4",
          "kind": "reps",
          "count": "8",
          "load": "60",
          "time": "17:30",
          "source": "CATALOG",
          "itemId": "ex-2",
          "order": 0
        }
      ],
      "meals": []
    }
  }
}
```

### 3.2 Quy tắc Validation & Lưu trữ
1. **Validation `LEGACY_30_DAY`:** Giữ nguyên `validateDays(days, 30, true)` (keys `"1".."30"`, bắt buộc giờ, chống trùng giờ trong ngày).
2. **Validation `DATED_RANGE`:**
   - `startDate` và `endExclusive` hợp lệ (`startDate < endExclusive`), độ dài `(endExclusive - startDate)` nằm trong giới hạn cấu hình (giá trị cap cụ thể chờ `WF-O05`).
   - Mọi key trong `days` phải khớp `YYYY-MM-DD` và thỏa `startDate <= key < endExclusive`.
   - `CATALOG` bắt buộc có UUID hợp lệ tồn tại trong `ExerciseCatalogUseCase`; `CUSTOM` bắt buộc `id` rỗng.
   - `itemId` và `order` hợp lệ; giờ `time` (nếu có) không được trùng giữa các item trong cùng ngày.
3. **Lưu bản mới vs Cập nhật template nguồn:**
   - Khi người dùng xác nhận `ACCEPT` từ workflow (`PLAN_DAY_PATCH` hoặc `PLAN_RANGE_CREATE`), hệ thống **chỉ gọi `saveTemplate`** (tạo ID mới cho `SAVE_AS_NEW_TEMPLATE`, hoặc cập nhật ID nguồn kèm `expectedVersion` cho `UPDATE_SOURCE_TEMPLATE`).
   - Tuyệt đối **không** gọi `saveMonth`, `saveCalendars`, hay `apply` từ bước `ACCEPT`.
   - Nếu có từ 0 hoặc >= 1 template và người dùng chưa chọn rõ nguồn (khi patch một ngày), **không** tự mặc định "có 1 template là người dùng chọn nó" nếu không có xác nhận/ngữ cảnh rõ; hỏi lại qua `NEEDS_INPUT` / `clarify`.

---

## 4. Quy tắc giờ tập (Workout Time)

| Trạng thái | Giờ tập (`time` của bài tập / bữa ăn) | Hành vi |
|---|---|---|
| **1. Bản nháp workflow (`WorkflowDraft`)** | Cho phép rỗng (`""`) | Cho phép tạo và sửa nháp giáo án AI mà không ép bịa giờ. |
| **2. Template trong kho (`LEGACY_30_DAY`)** | **Bắt buộc** (`requireItemTimes = true`) | Giữ nguyên 100% validation hiện hành của mẫu 30 ngày cũ. |
| **3. Template trong kho (`DATED_RANGE`, đề xuất)** | **Tùy chọn** (`requireItemTimes = false`) | Cho phép người dùng lưu giáo án AI vào kho dù chưa chốt giờ từng bài; nếu đã nhập giờ thì vẫn chống trùng giờ trong ngày. |
| **4. Áp dụng lên lịch (`Apply`)** | Kiểm tra trước khi Apply | Nếu template có bài thiếu `time` và luồng lịch/materialization yêu cầu giờ (hoặc có xung đột giờ với lịch hiện có), màn hình Apply Preview **bắt buộc hiển thị danh sách mục thiếu giờ và yêu cầu người dùng điền/chọn giờ**, tuyệt đối không tự bịa giờ. |

---

## 5. Mapping Apply, Merge vs Replace và Xử lý biên

### 5.1 Ba chế độ Apply
1. **`LEGACY_30_DAY` (giữ nguyên):** Chỉ áp dụng tháng hiện tại, map `"1".."30"` vào ngày `1..Math.min(30, lengthOfMonth)`, giữ nguyên ngày 31.
2. **`DATED_RANGE` — `KEEP_DATES` (đề xuất mặc định cho bản đầu):**
   - Map trực tiếp mỗi ngày `d` trong `[startDate, endExclusive)` sang đúng ngày `d` (`YYYY-MM-DD`) trên `monthly_planner_months` của tháng chứa `d`.
   - Hỗ trợ tự động trải qua nhiều tháng, ngày 31, tháng 2 nhuận/không nhuận, và qua năm mới (`2026-12-25` → `2027-01-03`).
   - Không bao giờ mất thông tin tháng/năm do chỉ dùng day-of-month đơn lẻ.
3. **`DATED_RANGE` — `SHIFT_START_DATE` (ngoài phạm vi phát hành hiện tại):**
   - Chưa mở ở lần triển khai 10/12/2026 (chỉ áp dụng trực tiếp theo `[startDate, endExclusive)`).

> **Quyết định sản phẩm đã chốt (`WF-O06a`, 10/12/2026):** Chủ dự án đã phê duyệt mở `Apply` cho `DATED_RANGE` trên `[startDate, endExclusive)` (bao gồm tháng tương lai), thay thế toàn bộ các ngày trong phạm vi (bao gồm ngày nghỉ/ngày trống, không merge ngầm với giáo án cũ) và giữ nguyên ngày ngoài phạm vi (gồm ngày 31 khi ngoài phạm vi); đồng thời enforcing tối đa 1 giáo án đang sử dụng (`fitness.monthly_planner_selections`, `V91`) trên mỗi học viên. `LEGACY_30_DAY` giữ nguyên giới hạn tháng hiện tại (`1..Math.min(30, lengthOfMonth)`). `SHIFT_START_DATE` tiếp tục giữ ngoài phạm vi.

### 5.2 Semantics Thay thế phạm vi khi Apply (cập nhật 10/12/2026)
- **Thay thế phạm vi trực tiếp (mặc định & duy nhất đang mở):**
  - Với `DATED_RANGE`: trong `[startDate, endExclusive)`, lịch hiện tại khớp đúng snapshot phiên bản giáo án được áp dụng (ngày nghỉ/ngày trống trong template mới sẽ xóa bài/bữa cũ trong phạm vi — không merge ngầm với giáo án cũ); các ngày ngoài `[startDate, endExclusive)` giữ nguyên.
  - Với `LEGACY_30_DAY`: giữ nguyên thay thế `1..Math.min(30, lengthOfMonth)` của tháng hiện tại và bảo toàn ngày 31.
- **Ngày quá khứ (`startDate < localToday` theo timezone giáo án) hoặc buổi tập đã bắt đầu/hoàn thành:**
  - Từ chối atomic toàn bộ thao tác (`409 CONFLICT`), không áp dụng một phần và không thay đổi `monthly_planner_selections` hay lịch hiện tại.

### 5.3 Ví dụ Request/Response `Apply` cho `DATED_RANGE` (dự kiến)
```json
{
  "templateVersion": 1,
  "mode": "KEEP_DATES",
  "conflictStrategy": "MERGE",
  "includePastDays": false,
  "expectedMonthVersions": {
    "2026-12": 4,
    "2027-01": 0
  },
  "timezone": "Asia/Ho_Chi_Minh",
  "commandKey": "planner-apply-range-001"
}
```

---

## 6. Bổ sung bài vào một ngày (`PLAN_DAY_PATCH`) & Chống trùng

1. **Sao chép nguồn:** Clone toàn bộ `days` từ template nguồn (hoặc bản nháp mới nếu chưa có nguồn), giữ nguyên `itemId`, `order`, bữa ăn, bài khác và mọi ngày khác (kể cả ngày trống).
2. **Identity & Quy tắc chống trùng (Deterministic Code):**
   - **Hiện trạng trong source:** `MonthlyPlannerService.Exercise` hiện lưu `id` (UUID của `ExerciseCatalogUseCase.getDetail(exerciseId)`) và `name`, **chưa** có trường `variationId`.
   - **Giải pháp tối thiểu đủ dùng:** Giữ `id` là `catalogExerciseId` cho `CATALOG` (tương thích 100% mẫu cũ) và bổ sung trường tùy chọn `variationId` (`String`, mặc định `""` cho legacy) khi cần phân biệt biến thể chi tiết; trade-off là không bắt buộc backfill `variationId` cho mẫu cũ.
   - **`CATALOG`:** Trùng khi cùng `source = "CATALOG"` và cùng `id` **và** (nếu một trong hai có `variationId` khác rỗng thì phải cùng `variationId`; nếu cả hai đều legacy chưa có `variationId` thì cùng `normalize(name)`). Không gộp các biến thể khác nhau thành một bài.
   - **`CUSTOM`:** `id` bắt buộc rỗng (`""`); trùng khi cùng `source = "CUSTOM"` và khớp danh tính/tên/alias đã được người dùng xác nhận (`normalize(name)` + `variantLabel` nếu có). Không bịa catalog ID; nếu tên mơ hồ với bài hiện có, hỏi người dùng xác nhận.
3. **Kết quả `no-op`:** Nếu bài đã tồn tại ở ngày đích, trả về `dedupResult = "NO_OP_ALREADY_EXISTS"` và thông báo rõ cho người dùng; khi `ACCEPT` không tạo template mới âm thầm.

---

## 7. Quyền, Atomicity qua nhiều tháng & Tương tác Domain

- **Quyền:**
  - `ACCEPT` từ workflow chỉ lưu kho (`monthly_planner_templates`). `Apply` là hành động riêng của người dùng.
  - `Apply` giữ nguyên `authorize(actor, true)` và `requireSelfDirected(actor)`: Student trong `HUMAN_COACH` bị chặn `403`, không thể tự sửa hay áp dụng plan do Trainer quản lý.
- **Atomicity khi Apply qua nhiều tháng (trong một `@Transactional`, 0 LLM calls):**
  1. Khóa theo thứ tự cố định: `workoutPlans.lockStudentAndActor(actor, actor)` và `pg_advisory_xact_lock(hashtextextended('monthly-planner:' || actor, 0))`.
  2. Kiểm tra `monthly_planner_receipts(actor_id, command_key)`: trùng `payload_hash` → trả kết quả cũ; khác hash → `409 Conflict`.
  3. Kiểm tra `template.version == templateVersion` và kiểm tra `current.version() == expectedMonthVersions.get(month)` cho **tất cả** các tháng bị ảnh hưởng (sắp xếp theo `YearMonth` tăng dần). Nếu bất kỳ tháng nào sai version → `409 Conflict`, rollback toàn bộ (không bao giờ áp dụng dở dang 1 tháng).
  4. Kiểm tra `requireSelfDirected`, ngày quá khứ và `time` bắt buộc.
  5. Nếu `conflictStrategy == REPLACE_RANGE`: gọi `WorkoutScheduleChangeUseCase.cancel` với deterministic `childCommandKey` cho các `SCHEDULED` occurrences chưa bắt đầu thuộc các ngày bị thay thế. Không bao giờ sửa/xóa `WorkoutExecution` (Actual Workout) hay `Food Log`.
  6. Ghi `monthly_planner_revisions`, `monthly_planner_months` cho từng tháng bị ảnh hưởng và lưu receipt.

---

## 8. Compatibility, Migration Strategy & Checklist thay đổi

### Chiến lược Migration (`V87` & `V91` đã triển khai)
- `V87__monthly_planner_dated_range.sql`: mở rộng `fitness.monthly_planner_templates` (`schema_version`, `template_kind`, `start_date`, `end_exclusive`, `timezone`, `source_metadata`).
- `V91__monthly_planner_active_selection.sql`: tạo bảng `fitness.monthly_planner_selections` với unique partial index `uq_monthly_planner_selections_one_active_per_student ON monthly_planner_selections (student_id) WHERE status = 'ACTIVE'` và `UNIQUE (student_id, selection_version)`, bảo đảm mỗi học viên chỉ có tối đa một giáo án đang sử dụng đồng thời giữ nguyên lịch sử `SUPERSEDED`; mở rộng `monthly_planner_revisions` (`source_template_version`, `selection_id`, `replaced_days`).
- **Tương thích legacy & API nguồn sự thật:**
  - `GET /api/v1/planner/active-selection`: nguồn sự thật về giáo án đang sử dụng của học viên kèm `syncStatus` (`NONE | IN_SYNC | TEMPLATE_UPDATED | CALENDAR_MODIFIED | OUT_OF_SYNC`).
  - `GET /api/v1/planner/templates` mặc định chỉ trả về `LEGACY_30_DAY` (truyền `?includeDated=true` để đọc cả `DATED_RANGE`); client cũ không thể downgrade `DATED_RANGE` (`409`).
  - **Rollback:** Tắt `ai.workflow.dated-planner-apply-enabled=false` chỉ chặn Apply `DATED_RANGE` mới (`501`/`403` theo endpoint); dữ liệu template và lịch đã áp dụng vẫn an toàn trong DB.

### Phân tách thay đổi cần làm sau này (WF-12, WF-14, WF-23, WF-24)
- **Database:** Forward migration `V84+` mở rộng `monthly_planner_templates` (kiểm lại số thứ tự khi triển khai).
- **Spring Backend:** Cập nhật `MonthlyPlannerService` (`validateDatedRange`, `applyDatedRange`, `patchDay`), `MonthlyPlannerController` DTOs.
- **Mobile Types & API:** Cập nhật `PlannerTemplate`, `monthlyPlannerApi.ts`, bỏ filter `<= 30` trong `plannerDaysFromDates` cho mẫu `DATED_RANGE`, cập nhật `isTemplateAppliedToCurrentMonth` và UI Preview Apply (hiển thị thiếu giờ / ngày quá khứ / chọn `MERGE` vs `REPLACE_RANGE`).

---

## 9. Ví dụ xuyên suốt & Bảng mapping ngày (Fixture cố định)

| Tình huống (Fixture cố định) | Khoảng nguồn (`[startDate, endExclusive)`) | Mapping sang lịch đích | Hành vi & Kiểm chứng |
|---|---|---|---|
| **1. Giáo án 10 ngày qua năm mới** (`25/12/2026`) | `[2026-12-25, 2027-01-04)` (`10` ngày) | `2026-12-25..31` (7 ngày vào `2026-12`) + `2027-01-01..03` (3 ngày vào `2027-01`) | Atomic 2 tháng; không mất ngày `31/12/2026`; không dồn sang năm cũ. |
| **2. Giáo án trọn tháng 01/2027** (có ngày 31) | `[2027-01-01, 2027-02-01)` (`31` ngày) | `2027-01-01..31` vào `2027-01` | Lưu và Apply đủ ngày `31/01/2027` (khắc phục giới hạn 30 ngày). |
| **3. Mẫu legacy 30 ngày áp dụng tháng 2** | `LEGACY_30_DAY` (`"1".."30"`) | Tháng `2027-02` (28 ngày): map `"1".."28"`; Tháng `2028-02` (29 ngày): map `"1".."29"` | Ngày 29/30 không bị đẩy sang tháng 3 (giữ nguyên behavior `MonthlyPlannerIntegrationTest`). |
| **4. Bổ sung Squat vào ngày đã có Squat** | `PLAN_DAY_PATCH` cùng `CATALOG` Squat ID | Ngày đích giữ nguyên 1 Squat | `NO_OP_ALREADY_EXISTS`; không tạo bản trùng, không tạo template mới âm thầm. |
| **5. Bổ sung bài vào ngày chưa có** | `PLAN_DAY_PATCH` thêm `Bulgarian Split Squat` (`CUSTOM`) | Thêm vào ngày đích, giữ nguyên 4 bài/bữa khác và các ngày khác | `CUSTOM` có `id=""`, không insert vào `ExerciseCatalog`. |
| **6. Thiếu giờ hoặc chứa ngày quá khứ** | `[2026-12-01, 2027-01-01)` tại `localToday = 2026-12-07` | Ngày `01..06/12` bị đánh dấu quá khứ; bài thiếu `time` bị gắn cờ | Apply Preview chặn ghi tự động, yêu cầu bổ sung giờ hoặc chọn bỏ qua ngày quá khứ / dời mốc. |
| **7. Retry / Concurrent Apply** | Hai request cùng `expectedMonthVersions` | Thắng 1 request, request kia `409 Conflict`; retry cùng `commandKey` trả receipt cũ | Không nhân đôi lịch, không ghi đè bản mới. |

---

## 10. Acceptance Mapping, Quyết định còn mở & Đầu vào cho WF-12, WF-14, WF-21–24

- **Acceptance IDs liên quan:** `AT-11`–`AT-16` (patch/dedup/no-op/Accept chỉ lưu kho), `AT-18`–`AT-20` (giáo án đa ngày, ngày 31, qua tháng, tương thích mẫu 30 ngày, migration/Apply).
- **Quyết định còn mở:**
  - Giữ `WF-O01`–`WF-O05` ở trạng thái `OPEN`.
  - `WF-O06a` đã chốt `DECIDED` (`10/12/2026`, mở Apply `DATED_RANGE` thay thế phạm vi trực tiếp với single active selection `V91`; `SHIFT_START_DATE` giữ ngoài phạm vi); `WF-O06b` tiếp tục ghi nhận trạng thái riêng.
- **Đầu vào bàn giao:**
  - **WF-12 / WF-14:** Dùng quy tắc dedup `CATALOG`/`CUSTOM`, `NO_OP` và `ACCEPT` chỉ gọi `saveTemplate`.
  - **WF-21 / WF-22:** Sinh & validate `days` theo key `YYYY-MM-DD` trong `[startDate, endExclusive)`, cho phép `time: ""` ở draft.
  - **WF-23 / WF-24:** Thực hiện migration `V84+`, `MonthlyPlannerService` (`DATED_RANGE` + multi-month atomic `apply`) và regression cho mẫu 30 ngày + `HUMAN_COACH`.
