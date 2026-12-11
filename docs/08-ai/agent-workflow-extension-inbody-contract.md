# Hợp đồng Trích xuất InBody, Validation và Provenance (WF-15)

**Ngày:** 08/12/2026 (UTC+7) · **Task:** WF-15 (Milestone WF-M3)  
**Trạng thái:** `IN_REVIEW` (contract + executable validators/tests; chưa triển khai provider OCR/Vision `WF-16`, UI `WF-17` hay handler lưu `WF-18`).  
**Tài liệu liên quan:** [Hợp đồng tổng WF-02](agent-workflow-extension-contracts.md) · [Đặc tả](agent-workflow-extension-spec.md) · [Tiến độ](../07-development/agent-workflow-extension-progress.md) · [Nghiệm thu](../07-development/agent-workflow-extension-acceptance.md)

---

## 1. Source of Truth và Mapping Schema

- **Source of Truth (Backend):** `services/backend/src/main/resources/inbody-field-schema.json` — hiện có **94** định nghĩa trường (đếm trực tiếp từ file JSON, không hardcode).
- **Đối chiếu Mobile (`apps/mobile/src/features/measurements/inbodySchema.ts`):** Hiện có **92** trường (thiếu `weightKg` và `heightCm` do Mobile tách nhập riêng ở phần đầu phiếu trong màn hình đo; comment `"92 fields"` là mốc baseline lịch sử). Hai trường `weightKg` (`number`, `positive: true`, đơn vị `kg`) và `heightCm` (`number`, `positive: true`, đơn vị `cm`) chỉ nằm trong schema backend. Kiểm thử drift tự động đối chiếu bản sao `services/ai-service/app/schemas/inbody_field_schema.json` với `inbody-field-schema.json` và đối chiếu 92 trường chung với Mobile.
- **Tách biệt 3 nhóm dữ liệu:**
  1. `report.fields`: Chỉ nhận các key có trong `inbody-field-schema.json`. Dùng `skeletalMuscleKg` (kg) và `bodyFatPercent` (%). **Cấm** dùng `smmKg` hoặc `pbf` trong `report.fields`.
  2. `report.history`: Tối đa `8` dòng lịch sử in ở cuối phiếu; mỗi dòng chỉ nhận `at` (`YYYY-MM-DDTHH:mm`), `weightKg` (`> 0`), `smmKg` (`> 0`), `pbf` (`0..100`). **Cấm** dùng `skeletalMuscleKg` hoặc `bodyFatPercent` trong `report.history`.
  3. **Metadata / Provenance:** Tách riêng khỏi `report.fields` và `report.history`; không cho phép LLM tự điền `actorId`, `subjectId`, `mediaId`, `mediaSha256`, `draftId`, hay quyết định `ACCEPT`.

---

## 2. Trạng thái Trích xuất (`ExtractionStatus`)

| Trạng thái | Ý nghĩa | Hành vi draft |
|---|---|---|
| `SUCCEEDED` | Đọc được phiếu InBody, có `measuredAt` hợp lệ và ít nhất 1 trường đo hợp lệ. | Tạo/cập nhật `WorkflowDraft` (`DRAFT_READY` nếu không còn thiếu/xung đột ngày đo). |
| `PARTIAL` | Đúng phiếu InBody nhưng thiếu `measuredAt`, có trường mờ/lỗi đơn vị hoặc cần người dùng kiểm tra. | Giữ `NEEDS_INPUT` kèm `warnings[]` & `unreadableFields[]`. |
| `NEEDS_BETTER_IMAGE` | Ảnh mờ, lóa, mất góc hoặc không đủ bằng chứng để đọc. | Giữ `NEEDS_INPUT` yêu cầu tải ảnh rõ hơn; không bịa số. |
| `NOT_INBODY_REPORT` | Ảnh không phải phiếu InBody/thành phần cơ thể. | Không tạo bản nháp InBody hợp lệ; trả thông báo rõ. |
| `OPERATIONAL_ERROR` | Lỗi provider, timeout, 429 hoặc schema lỗi. | **Không** biến thành bản nháp thành công; giữ nguyên revision hợp lệ trước đó (nếu có). |

---

## 3. Biểu diễn Trường, Đơn vị & Chuẩn hóa Bằng Code

- **Mỗi trường trích xuất (`ObservedFieldValue`):**
  - `rawText`: Chuỗi thô đọc được trên phiếu (phục vụ review và chuyển đổi).
  - `rawUnit`: Đơn vị đọc được trên phiếu (`kg`, `g`, `L`, `mL`, `%`, `kcal`, `kg/m²`, `Ω`, `/100`, `cấp độ`, `""`, hoặc `null`).
  - `canonicalValue`: Chuỗi chuẩn hóa tương thích `InbodyReportService` (dấu chấm thập phân, `YYYY-MM-DDTHH:mm` cho ngày giờ, `"" | "under" | "normal" | "over"` cho `select`), hoặc `null` nếu không đọc được/mơ hồ.
  - `origin`: `"EXTRACTED"` (hoặc `"USER_EDITED"` / `"USER_CLEARED"` / `"PRESERVED_PRIOR"` trong draft).
  - `needsReview` & `reviewReason`: Cờ và lý do cần người dùng kiểm tra (không tạo `confidence` số giả khi provider không cung cấp).
- **Quy tắc chuẩn hóa xác định bằng code:**
  - **Missing vs Zero:** Giá trị `"0"` hợp lệ với trường số không gắn `positive: true` (ví dụ `bodyFatPercent = "0"`, `weightControlKg = "0"`). Trường thiếu hoặc không đọc được là `null`/vắng mặt, **không** biến thành `"0"`.
  - **Số thập phân & giá trị âm:** Chấp nhận dấu phẩy `,` hoặc chấm `.` (`"33,1"` → `"33.1"`). Chỉ cho phép số âm ở 3 trường `signed: true` (`weightControlKg`, `fatControlKg`, `muscleControlKg`). Chỉ ép `> 0` ở 3 trường `positive: true` (`skeletalMuscleKg`, `weightKg`, `heightCm`) và giới hạn `<= 100` ở `bodyFatPercent`.
  - **Chuyển đổi đơn vị xác định:** `g` → `kg` (`/ 1000`), `mL` → `L` (`/ 1000`). **Không** tự đoán khi thiếu đơn vị/đơn vị lạ/đơn vị xung đột (ví dụ `kg` cho trường `%`); **không** nhầm `skeletalMuscleKg` với `fatFreeMassKg`, hay `bodyFatPercent` với `bodyFatMassKg`.
  - **Reference ranges:** Các key `ref_*_low` / `ref_*_high` tách riêng và kiểm tra `low <= high`; không lẫn vào giá trị đo.
  - **Select enums:** Khớp `['', 'under', 'normal', 'over']` (hỗ trợ map nhãn tiếng Việt chuẩn trên phiếu `'Dưới chuẩn' -> 'under'`, `'Bình thường' -> 'normal'`, `'Trên chuẩn' -> 'over'`). Giá trị lạ → `canonicalValue = null` + cảnh báo review.
  - **Ngày đo (`measuredAt`):** Phải có đủ `YYYY-MM-DDTHH:mm`. Thiếu năm hoặc mơ hồ giữ `null` + cảnh báo `MISSING_YEAR_IN_DATE` / `AMBIGUOUS_MEASURED_AT`; **không** tự lấy ngày upload làm ngày đo.

---

## 4. Provenance & An toàn Dữ liệu

- `mediaId`, `mediaSha256`, `actorId`, `subjectId`, `conversationId`, `turnId`, `draftId`, `provider`, `modelVersion`, `promptVersion`, `schemaVersion`, `extractedAt` (tách riêng với `measuredAt` và `confirmedAt`) đều do **Spring Boot xác lập/xác minh**, không tin giá trị do LLM tự khai.
- Cấm nhúng bytes/base64/`data:image/` vào extraction output, draft hay context.
- Không đưa PII (họ tên, SĐT, mã khách hàng in trên phiếu) vào prompt/log/payload khi không cần thiết.
- Tuân thủ media access (`ExerciseImageMediaPort`), account erasure (`AiWorkflowErasureService`) và không tự đặt TTL production khi `WF-O05` còn `OPEN`.

---

## 5. `INBODY_NEW_VERSION` vs `INBODY_UPDATE_SAME_DATE` và Thứ tự Ưu tiên

- **`INBODY_NEW_VERSION`:** Tạo phiên bản phiếu mới; `preservedPriorFields = {}`.
- **`INBODY_UPDATE_SAME_DATE`:** Chỉ hợp lệ khi có `priorReportId`/`priorReportVersion > 0` và `measuredAt` **cùng ngày** (`YYYY-MM-DD`) với phiếu trước. Khác ngày đo → chặn `WF_VALIDATION_FAILED` (`INBODY_DATE_MISMATCH_FOR_UPDATE`).
- **Cùng ngày nhưng khác giờ đo (`HH:mm`):** Cùng ngày chưa chắc cùng lần đo. Khi `measuredAt` khác giờ với `priorMeasuredAt` (hoặc không có giờ để đối chiếu), hệ thống gắn cờ `sameDateSessionConfirmationRequired = true` + cảnh báo `SAME_DATE_DIFFERENT_TIME_CONFIRM_REQUIRED` yêu cầu người dùng xác nhận rõ là cập nhật cùng lần đo hay tạo phiếu mới.
- **Thứ tự ưu tiên khi hợp nhất (`mergedFields`):**
  1. `userClearedFields` (người dùng chủ động xóa → giữ trống, **không** tự phục hồi từ OCR hay bản cũ).
  2. `userEditedFields` (người dùng sửa/nhập tay).
  3. `extractedFields` (giá trị OCR hợp lệ).
  4. `preservedPriorFields` (chỉ khi `saveMode = INBODY_UPDATE_SAME_DATE` và đủ điều kiện cùng ngày; ảnh thiếu trường không xóa trường cũ).

---

## 6. Phân lớp Validation & Bàn giao WF-16 / WF-17

1. **JSON/Schema Validation:** Reject key lạ, `smmKg`/`pbf` trong `fields`, `skeletalMuscleKg`/`bodyFatPercent` trong `history`, `history.size() > 8`, embedded image bytes.
2. **Field/Unit Normalization:** Chuẩn hóa dấu phẩy/chấm, chuyển đổi `g→kg`, `mL→L`, chuẩn hóa nhãn enum, từ chối đơn vị xung đột.
3. **Domain Validation (tương thích `InbodyReportService`):** Kiểm `type`, `signed`, `positive`, `max`, `ref_*_low <= ref_*_high`, `datetime-local`, `history` constraints.
4. **Data-Quality Warnings:** Gắn cờ `needsReview` cho trường mờ, chuyển đổi đơn vị, thiếu năm ngày đo, cùng ngày khác giờ đo.
- **Bàn giao WF-16:** Dùng `InbodyExtractOutput` (`services/ai-service/app/schemas/inbody_extract.py`) trả JSON có cấu trúc cho Spring `InbodyExtractionValidatorService`; mọi lỗi provider trả `OPERATIONAL_ERROR`, không fake draft.
- **Bàn giao WF-17:** Dùng `InbodyDraftPayload` (`extractedFields`, `userEditedFields`, `userClearedFields`, `preservedPriorFields`, `mergedFields`, `warnings`, `unreadableFields`, `saveMode`, `sameDateSessionConfirmationRequired`) để hiển thị diff, nguồn từng trường và cho phép xóa/sửa có chủ đích.


---

## 8. Ánh xạ InBody Report đã xác nhận → Context cá nhân hóa (WF-19, Read-Only)

- **Read port & caller:** `InbodyReportContextQuery.queryLatestMeasuredContext(actorId, studentId, timezone, asOf)` triển khai bởi `InbodyReportContextService` (`@Transactional(readOnly = true)`) và được gọi tối thiểu từ `F01PersonalContextBuilder.readInbodyContext(...)` chuẩn bị cho `WF-20`.
- **Nguồn hợp lệ & sắp xếp (đã hardening):** Chỉ đọc `fitness.inbody_reports` (tuyệt đối không đọc `ai_workflow_drafts`); chấp nhận cả `AI_CONFIRMED` (có `provenance_json.draftId`) và `MANUAL_LEGACY` (`provenance_json` trống/null); chọn bản ghi theo **`measuredAt <= asOf` mới nhất** (không dùng `version` mới nhất hoặc `savedAt` nếu người dùng nhập bổ sung phiếu cũ sau phiếu mới), đồng thời tôn trọng cửa sổ `historyFrom`/`historyUntil` của `DataScope.BODY_METRICS` (`MeasurementAccessPolicy`). Với actor không phải chủ sở hữu (Trainer): nếu không có bản ghi hợp lệ trong cửa sổ được chia sẻ (thiếu `measuredAt`, sai định dạng, tương lai hoặc ngoài `[historyFrom, historyUntil]`) → **fail closed**, trả `available=false` đã lược sạch `reportId`, `reportVersion`, `savedAt`, `measuredAtRaw`, `device`, `provenance`, `sourceWatermark` và mọi giá trị metric.
- **Transaction & Concurrency boundary:** Pha 1 chạy trong `TransactionTemplate` mức `ISOLATION_REPEATABLE_READ` (read-write ở JDBC để giữ khóa `SELECT ... FOR SHARE`, tuyệt đối read-only ở nghiệp vụ/SQL): khóa `AccountErasureFence.lockActiveWithoutErasure` theo thứ tự UUID xác định (`min(actorId, studentId)` → `max(actorId, studentId)`), kiểm `MeasurementAccessPolicy.evaluateAccess(..., DataScope.BODY_METRICS)` (`FOR SHARE` trên `student_profiles` + `CoachingAuthorityService.lockAuthorityBoundary`), và đọc `inbody_reports`/`metric_definitions`. Pha 2 gọi `MeasurementProgressQuery.query` (`REQUIRES_NEW`) **sau** khi nhả khóa Pha 1 để tránh self-deadlock với lệnh `FOR UPDATE` revoke/erasure cạnh tranh; revoke/erasure thắng trước điểm kiểm quyền sẽ bị chặn hoặc trả `EMPTY_AFTER_ERASURE`.
- **6 metric được ánh xạ có kiểm soát (khớp `V56 metric_definitions`):**
  1. `WEIGHT` (`KG`, 20–500, `staleAfterDays=14`) ← `weightKg`
  2. `HEIGHT` (`CM`, 50–260, `staleAfterDays=365`) ← `heightCm`
  3. `BMI` (`SCORE`, 5–100, `staleAfterDays=14`) ← `bmi`
  4. `BODY_FAT_PERCENTAGE` (`PERCENT`, 1–75, `staleAfterDays=30`) ← `bodyFatPercent`
  5. `MUSCLE_MASS` (`KG`, 5–250, `staleAfterDays=30`) ← `skeletalMuscleKg`
  6. `VISCERAL_FAT` (`SCORE`, 0–100, `staleAfterDays=30`) ← `visceralFatLevel` (giữ `0` hợp lệ)
- **Các trường cố ý KHÔNG ánh xạ ở WF-19:** `fatFreeMassKg` (khác `skeletalMuscleKg`), `bodyFatMassKg` (khác `bodyFatPercent`), `totalBodyWaterL` / `proteinKg` / `mineralsKg` (khác đơn vị `%` / `BONE_MASS` của `metric_definitions`), `bmrKcal` (chưa có `BMR` trong `metric_definitions`), toàn bộ `ref_*`, trở kháng, điểm số, calo tiêu hao theo hoạt động.
- **Quality, freshness & conflict:** Giá trị thiếu → `NOT_AVAILABLE` (`value=null`); ngoài `[valid_min, valid_max]` → `INVALID_VALUE` (`OUT_OF_RANGE`, `value=null`); thiếu hoặc tương lai `measuredAt` → `available=false` (`MISSING_TIMESTAMP`/`FUTURE_TIMESTAMP`). Trả `ageDays` + `domainStaleAfterDays` và giữ `freshnessState="UNCLASSIFIED"` (chưa tự chốt ngưỡng production `WF-O05`). Xung đột với `MeasurementProgressQuery` (`MEASUREMENT_DIFFERS_SAME_DAY` / `NEWER_MEASUREMENT_EXISTS`) được ghi rõ trong `conflicts[]` mà không tự ưu tiên InBody; chỉ dedup khi `measurements.external_record_id` khớp tường minh `reportId`.
- **Phạm vi Ingestion riêng (chưa triển khai trong WF-19):** Nếu sau này cần nhập báo cáo InBody vào `fitness.measurements`, phải tách thành tác vụ riêng theo từng metric trên `MeasurementService` với `measurement_sources='INBODY'`, `measurement_methods='INBODY_BIA'`, `external_record_id = "{reportId}:{fieldKey}"`, khóa giao dịch theo batch và kiểm `AccountErasureFence`; **WF-19 chỉ là read-only**.
