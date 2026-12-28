package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.ApplicationValidationException;
import com.fitnesscoaching.platform.common.exception.ExerciseNotFoundException;
import com.fitnesscoaching.platform.modules.ai.application.service.PlanRangeGenerationService.ImageExerciseConstraintInput;
import com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.FindingSeverity;
import com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.PlanRangeValidationReport;
import com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationFinding;
import com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationOutcomeStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.EquipmentStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.LimitationsStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ReadinessStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionAvailability;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.WorkflowRangeContextEnvelope;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogDetail;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseEquipment;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseMuscle;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseVariation;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.regex.Pattern;

import static com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.MEDICAL_CLEARANCE_DISCLAIMER;
import static com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.RULE_VERSION;
import static com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.VALIDATION_SCOPE;
import static com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.VALIDATOR_VERSION;

/**
 * WF-22 Authoritative deterministic domain validator for {@code PLAN_RANGE_CREATE} drafts.
 *
 * <p>Executes 0 LLM/Vision calls and 0 domain writes. Reuses {@link ExerciseCatalogUseCase},
 * {@link WorkflowRangeContextEnvelope}, F02 continuity rules, and schedule/availability boundaries.
 */
@Service
public class PlanRangeDomainValidator {
    // Only certify separation in the direction supported by the activity query (start only).
    static boolean endsBeforeExisting(Map<?,?> day, List<?> exercises, java.time.LocalTime earliest) {
        if (earliest == null || exercises.isEmpty() || !(day.get("estimatedDurationMinutes") instanceof Number n)
                || n.doubleValue() != n.intValue() || n.intValue() < 1 || n.intValue() > 180) return false;
        int end = -1, previous = -1;
        for (Object exercise : exercises) {
            if (!(exercise instanceof Map<?,?> item) || !(item.get("time") instanceof String time)
                    || !time.matches("([01][0-9]|2[0-3]):[0-5][0-9]")) return false;
            int start = java.time.LocalTime.parse(time).toSecondOfDay();
            if (end < 0) end = start + n.intValue()*60;
            if (start < previous || start >= end) return false;
            previous = start;
        }
        return end <= earliest.toSecondOfDay();
    }


    private static final int MAX_REPS_PER_SET = 200;
    private static final int MAX_DURATION_SECONDS = 3600;
    private static final int MAX_SETS = 20;
    private static final int MAX_REST_SECONDS = 600;
    private static final int PROLONGED_INACTIVITY_MAX_SESSIONS_PER_WEEK = 3;
    private static final int PROLONGED_INACTIVITY_MAX_SETS_PER_EXERCISE = 3;

    private static final Pattern ABSOLUTE_WEIGHT_PATTERN =
            Pattern.compile("(?i)^\\d+(?:[.,]\\d+)?\\s*(kg|lb|lbs)$");
    private static final Pattern CLEAR_LOAD_PATTERN =
            Pattern.compile("(?i)^(\\d+(?:[.,]\\d+)?\\s*(kg|lb|lbs)|bw|bodyweight|rpe\\s*\\d+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?\\s*%\\s*1rm)$");
    private static final Pattern BARE_NUMBER_PATTERN =
            Pattern.compile("^\\d+(?:[.,]\\d+)?$");

    private final ObjectProvider<ExerciseCatalogUseCase> exerciseCatalogProvider;
    private final Clock clock;

    @Autowired
    public PlanRangeDomainValidator(
            ObjectProvider<ExerciseCatalogUseCase> exerciseCatalogProvider,
            Clock clock
    ) {
        this.exerciseCatalogProvider = exerciseCatalogProvider;
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    public PlanRangeValidationReport validate(
            WorkflowRangeContextEnvelope envelope,
            Map<String, Object> daysByIsoDate,
            List<ImageExerciseConstraintInput> imageConstraints,
            Map<String, Object> draftMetadata,
            Map<String, Object> previousSourceVersions
    ) {
        List<ValidationFinding> findings = new ArrayList<>();
        Set<String> checkedChecks = new LinkedHashSet<>();
        Set<String> unverifiedChecks = new LinkedHashSet<>();

        Instant now = Instant.now(clock);
        Map<String, Object> sourceVersions = envelope != null && envelope.sourceVersions() != null
                ? new LinkedHashMap<>(envelope.sourceVersions())
                : new LinkedHashMap<>();

        if (envelope == null) {
            addFinding(findings, "WF22-CTX-001", FindingSeverity.ERROR, "WF22_CONTEXT_MISSING",
                    null, null, null, "context",
                    "Thiếu ngữ cảnh đầu vào để kiểm chứng giáo án.",
                    "Tạo lại ngữ cảnh từ nguồn domain trước khi kiểm tra.");
            return buildReport(findings, checkedChecks, unverifiedChecks, sourceVersions, now, null, null);
        }

        String planDigest = computePlanDigest(envelope, daysByIsoDate);
        String catalogDigest = computeCatalogMetadataDigest(daysByIsoDate,
                exerciseCatalogProvider != null ? exerciseCatalogProvider.getIfAvailable() : null);

        // 1. Authority, readiness, and source drift checks
        checkedChecks.add("AUTHORITY_AND_SOURCE_DRIFT");
        if (envelope.readiness() == ReadinessStatus.RESTRICTED || !envelope.planDecisionAuthorized()) {
            addFinding(findings, "WF22-AUTH-001", FindingSeverity.BLOCKING, "WF22_COACHING_AUTHORITY_DENIED",
                    null, null, null, "coachingAuthority",
                    "Actor không có quyền quyết định hoặc truy cập giáo án cho học viên này.",
                    "Kiểm tra lại quyền sở hữu hoặc coaching period hiện hành.");
        }
        if (envelope.readiness() == ReadinessStatus.ERROR || (envelope.errors() != null && !envelope.errors().isEmpty())) {
            addFinding(findings, "WF22-SRC-002", FindingSeverity.ERROR, "WF22_CONTEXT_SOURCE_ERROR",
                    null, null, null, "contextErrors",
                    "Một hoặc nhiều nguồn dữ liệu domain gặp lỗi khi truy vấn.",
                    "Thử tải lại ngữ cảnh khi các dịch vụ domain ổn định.");
        }
        if (hasSourceVersionDrift(previousSourceVersions, envelope.sourceVersions())) {
            addFinding(findings, "WF22-SRC-001", FindingSeverity.BLOCKING, "WF22_SOURCE_VERSION_DRIFT",
                    null, null, null, "sourceVersions",
                    "Dữ liệu tập luyện, số đo hoặc thông tin huấn luyện đã thay đổi kể từ khi tạo bản nháp.",
                    "Làm mới ngữ cảnh và sinh lại hoặc xác nhận lại bản nháp theo phiên bản nguồn mới.");
        }

        if (envelope.requestedPeriod() == null
                || envelope.requestedPeriod().startDate() == null
                || envelope.requestedPeriod().endExclusive() == null
                || !envelope.requestedPeriod().startDate().isBefore(envelope.requestedPeriod().endExclusive())) {
            addFinding(findings, "WF22-RANGE-001", FindingSeverity.BLOCKING, "WF22_INVALID_PERIOD",
                    null, null, null, "requestedPeriod",
                    "Khoảng thời gian giáo án [startDate, endExclusive) không hợp lệ.",
                    "Chọn lại khoảng ngày hợp lệ.");
            return buildReport(findings, checkedChecks, unverifiedChecks, sourceVersions, now, planDigest, catalogDigest);
        }

        LocalDate startDate = envelope.requestedPeriod().startDate();
        LocalDate endExclusive = envelope.requestedPeriod().endExclusive();
        LocalDate localToday = envelope.timeContext() != null && envelope.timeContext().localToday() != null
                ? envelope.timeContext().localToday()
                : LocalDate.now(clock);

        // 2. Range coverage, rest/workout day separation, past date rules
        checkedChecks.add("RANGE_COVERAGE_AND_DAY_STRUCTURE");
        Set<LocalDate> expectedDates = new LinkedHashSet<>();
        for (LocalDate d = startDate; d.isBefore(endExclusive); d = d.plusDays(1)) {
            expectedDates.add(d);
        }

        if (daysByIsoDate == null || daysByIsoDate.isEmpty()) {
            addFinding(findings, "WF22-RANGE-001", FindingSeverity.BLOCKING, "WF22_EMPTY_PLAN_DAYS",
                    null, null, null, "days",
                    "Giáo án không có dữ liệu ngày nào.",
                    "Sinh lại giáo án đầy đủ cho khoảng ngày đã chọn.");
            return buildReport(findings, checkedChecks, unverifiedChecks, sourceVersions, now, planDigest, catalogDigest);
        }

        Set<LocalDate> seenDates = new LinkedHashSet<>();
        Map<LocalDate, Map<?, ?>> parsedDays = new LinkedHashMap<>();
        for (Map.Entry<String, Object> entry : daysByIsoDate.entrySet()) {
            String key = entry.getKey();
            LocalDate parsed;
            try {
                parsed = key != null ? LocalDate.parse(key.trim()) : null;
            } catch (Exception ex) {
                parsed = null;
            }
            if (parsed == null) {
                addFinding(findings, "WF22-RANGE-001", FindingSeverity.BLOCKING, "WF22_INVALID_DAY_KEY",
                        key, "day", null, "days",
                        "Ngày không đúng định dạng ISO YYYY-MM-DD: " + key,
                        "Sửa lại khóa ngày đúng chuẩn ISO.");
                continue;
            }
            if (!expectedDates.contains(parsed)) {
                addFinding(findings, "WF22-RANGE-001", FindingSeverity.BLOCKING, "WF22_OUT_OF_RANGE_DAY",
                        key, "day", null, "requestedPeriod",
                        "Ngày " + key + " nằm ngoài khoảng [" + startDate + ", " + endExclusive + ").",
                        "Xóa ngày ngoài khoảng hoặc cập nhật lại khoảng thời gian.");
                continue;
            }
            if (!seenDates.add(parsed)) {
                addFinding(findings, "WF22-RANGE-001", FindingSeverity.BLOCKING, "WF22_DUPLICATE_DAY",
                        key, "day", null, "days",
                        "Ngày " + key + " bị trùng lặp trong giáo án.",
                        "Giữ duy nhất một cấu hình cho mỗi ngày.");
                continue;
            }
            if (entry.getValue() instanceof Map<?, ?> dayMap) {
                parsedDays.put(parsed, dayMap);
            } else {
                addFinding(findings, "WF22-RANGE-001", FindingSeverity.BLOCKING, "WF22_INVALID_DAY_OBJECT",
                        key, "day", null, "days",
                        "Dữ liệu ngày " + key + " không hợp lệ.",
                        "Cung cấp đối tượng ngày hợp lệ.");
            }
        }

        for (LocalDate expected : expectedDates) {
            if (!seenDates.contains(expected)) {
                addFinding(findings, "WF22-RANGE-001", FindingSeverity.BLOCKING, "WF22_MISSING_DAY",
                        expected.toString(), "day", null, "requestedPeriod",
                        "Thiếu ngày " + expected + " trong khoảng [" + startDate + ", " + endExclusive + ").",
                        "Bổ sung ngày tập hoặc ngày nghỉ cho " + expected + ".");
            }
        }

        // 3. Prepare equipment, catalog cache, schedule dates, continuity, preferences
        var prefs = envelope.preferences();
        Set<String> availableEquipment = resolveAvailableEquipment(prefs, findings);
        String experienceLevel = prefs != null ? prefs.trainingExperienceLevel() : null;
        Integer preferredDaysPerWeek = prefs != null ? prefs.preferredDaysPerWeek() : null;
        Integer preferredSessionMinutes = prefs != null ? prefs.preferredSessionMinutes() : null;

        Set<LocalDate> existingScheduledDates = resolveScheduledWorkoutDates(envelope, findings);
        checkedChecks.add("SCHEDULE_AND_APPOINTMENT_BOUNDARY");

        Map<UUID, ExerciseCatalogDetail> catalogCache = new HashMap<>();
        Set<String> confirmedCustomNames = collectConfirmedCustomNames(imageConstraints);

        // Track per-day primary muscle groups for recovery check
        Map<LocalDate, Set<String>> primaryMusclesByDate = new LinkedHashMap<>();
        List<LocalDate> workoutDates = new ArrayList<>();
        List<Integer> workoutSets = new ArrayList<>();
        Set<String> matchedConstraintKeys = new LinkedHashSet<>();

        // Validate each day in chronological order
        for (LocalDate d : expectedDates) {
            Map<?, ?> dayMap = parsedDays.get(d);
            if (dayMap == null) {
                continue;
            }
            String dateStr = d.toString();

            // Past date check: never treat past date as completed/actual workout
            if (d.isBefore(localToday)) {
                boolean claimsActual = Boolean.TRUE.equals(dayMap.get("completed"))
                        || Boolean.TRUE.equals(dayMap.get("actualCompleted"))
                        || dayMap.get("loggedAt") != null;
                if (claimsActual) {
                    addFinding(findings, "WF22-RANGE-003", FindingSeverity.BLOCKING, "WF22_PAST_DATE_CANNOT_BE_ACTUAL",
                            dateStr, "day", null, "timeContext",
                            "Ngày quá khứ " + dateStr + " trong giáo án đề xuất không được gắn trạng thái đã hoàn thành/Actual Workout.",
                            "Loại bỏ trạng thái hoàn thành khỏi bản nháp đề xuất.");
                } else {
                    addFinding(findings, "WF22-RANGE-003", FindingSeverity.INFO, "WF22_PAST_DATE_REFERENCE_ONLY",
                            dateStr, "day", null, "timeContext",
                            "Ngày " + dateStr + " nằm trước ngày hiện tại (" + localToday + "); chỉ dùng tham khảo, không tự ghi thành buổi đã tập.",
                            null);
                }
            }

            boolean isRestDay = Boolean.TRUE.equals(dayMap.get("isRestDay"));
            List<?> exercises = dayMap.get("exercises") instanceof List<?> list ? list : List.of();

            if (isRestDay && !exercises.isEmpty()) {
                addFinding(findings, "WF22-RANGE-002", FindingSeverity.BLOCKING, "WF22_REST_DAY_HAS_EXERCISES",
                        dateStr, "day", null, "days",
                        "Ngày nghỉ " + dateStr + " không được chứa bài tập.",
                        "Xóa bài tập khỏi ngày nghỉ hoặc chuyển thành ngày tập.");
                continue;
            }
            if (!isRestDay && exercises.isEmpty()) {
                addFinding(findings, "WF22-RANGE-002", FindingSeverity.BLOCKING, "WF22_WORKOUT_DAY_EMPTY",
                        dateStr, "day", null, "days",
                        "Ngày tập " + dateStr + " phải có ít nhất một bài tập hoặc được đánh dấu là ngày nghỉ.",
                        "Thêm bài tập hoặc đánh dấu ngày nghỉ.");
                continue;
            }

            if (isRestDay) {
                continue;
            }

            workoutDates.add(d);

            // Schedule conflict boundary: existing Planned Workout on this date without start time/duration
            if (existingScheduledDates.contains(d) && !endsBeforeExisting(dayMap, exercises,
                    envelope.futureSchedule().firstStarts() == null ? null : envelope.futureSchedule().firstStarts().get(d))) {
                addFinding(findings, "WF22-RANGE-005", FindingSeverity.NEEDS_INPUT,
                        "WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN",
                        dateStr, "day", null, "futureSchedule:" + dateStr,
                        "Ngày " + d.format(java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy")) + " bạn đã có buổi tập. Mình chưa đủ thông tin để loại trừ trùng giờ. Bạn muốn đổi ngày tập hay xem lại bản nháp?",
                        "Kiểm tra giờ và thời lượng của hai buổi trước khi áp dụng. Lịch hiện tại vẫn được giữ nguyên.");
            } else if (existingScheduledDates.contains(d)) {
                var first = java.time.LocalTime.parse((String)((Map<?,?>)exercises.getFirst()).get("time"));
                var finish = first.plusMinutes(((Number)dayMap.get("estimatedDurationMinutes")).longValue());
                addFinding(findings,"WF22-RANGE-005", FindingSeverity.INFO, "WF24_BEFORE_EXISTING",
                        dateStr,"day",null,"futureSchedule:" + dateStr,
                        d.format(java.time.format.DateTimeFormatter.ofPattern("dd/MM")) + " " + first + "–" + finish
                        + ", buổi cũ từ " + envelope.futureSchedule().firstStarts().get(d),
                        "Kiểm tra lại nếu lịch cá nhân thay đổi.");
            }

            // Day supervision check
            String daySupervision = str(dayMap.get("supervision"));
            checkSupervision(daySupervision, envelope.coachingMode(), dateStr, "day", null, findings);

            // Day duration check
            Integer estimatedMinutes = dayMap.get("estimatedDurationMinutes") instanceof Number n
                    ? n.intValue() : null;
            int deterministicMinSeconds = 0;
            long prescribedSeconds = 0;
            long prescribedSets = 0;
            boolean warm = false, cool = false;
            boolean phased = false;
            boolean separateLast = exercises.size()>1 && exercises.getLast() instanceof Map<?,?> tail
                    && tail.get("sessionId") instanceof String id && id.equals("extra-"+dateStr+"-"+tail.get("time"));

            int secondStart=separateLast?exercises.size():-1;
            if (ExerciseTaskV33.v35()) {
                for (int k=1;k<exercises.size();k++) {
                    if (exercises.get(k) instanceof Map<?,?> entry && entry.get("sessionId") instanceof String sid
                            && sid.equals("extra-"+dateStr+"-"+entry.get("time"))
                            && exercises.subList(k,exercises.size()).stream().allMatch(z->z instanceof Map<?,?> r && sid.equals(r.get("sessionId")))) {
                        secondStart=k+1;
                        break;
                    }
                }
            }
            Set<String> dayPrimaryMuscles = new LinkedHashSet<>();
            int itemIdx = 0;
            for (Object exObj : exercises) {
                itemIdx++;
                if (!(exObj instanceof Map<?, ?> exMap)) {
                    addFinding(findings, "WF22-PARAM-000", FindingSeverity.BLOCKING, "WF22_INVALID_EXERCISE_OBJECT",
                            dateStr, "day", itemIdx, "days",
                            "Mục bài tập thứ " + itemIdx + " ngày " + dateStr + " không hợp lệ.",
                            "Cung cấp đối tượng bài tập hợp lệ.");
                    continue;
                }
                int seq = exMap.get("sequenceNumber") instanceof Number n ? n.intValue() : itemIdx;
                String itemSupervision = str(exMap.get("supervision"));
                checkSupervision(itemSupervision, envelope.coachingMode(), dateStr, "exercise", seq, findings);

                // Parameters: sets, kind (REPS vs DURATION), count, restSeconds, load
                Integer sets = exMap.get("sets") instanceof Number n ? n.intValue() : null;
                String kind = str(exMap.get("kind"));
                Integer count = exMap.get("count") instanceof Number n ? n.intValue() : null;
                Integer restSeconds = exMap.get("restSeconds") instanceof Number n ? n.intValue() : null;

                if (sets == null || sets < 1 || sets > MAX_SETS) {
                    addFinding(findings, "WF22-PARAM-001", FindingSeverity.BLOCKING, "WF22_INVALID_SETS",
                            dateStr, "exercise", seq, "exerciseParams",
                            "Số hiệp (sets) phải từ 1 đến " + MAX_SETS + ".",
                            "Điều chỉnh số hiệp hợp lệ.");
                } else {
                    workoutSets.add(sets);
                }

                if (!"REPS".equals(kind) && !"DURATION".equals(kind)) {
                    addFinding(findings, "WF22-PARAM-001", FindingSeverity.BLOCKING, "WF22_INVALID_EXERCISE_KIND",
                            dateStr, "exercise", seq, "exerciseParams",
                            "Loại thông số phải là REPS hoặc DURATION.",
                            "Chọn REPS hoặc DURATION rõ ràng.");
                } else if ("REPS".equals(kind)) {
                    if (count == null || count < 1 || count > MAX_REPS_PER_SET) {
                        addFinding(findings, "WF22-PARAM-001", FindingSeverity.BLOCKING, "WF22_INVALID_REPS_COUNT",
                                dateStr, "exercise", seq, "exerciseParams",
                                "Số reps phải từ 1 đến " + MAX_REPS_PER_SET + ".",
                                "Điều chỉnh số reps hợp lệ.");
                    }
                } else {
                    if (count == null || count < 1 || count > MAX_DURATION_SECONDS) {
                        addFinding(findings, "WF22-PARAM-001", FindingSeverity.BLOCKING, "WF22_INVALID_DURATION_SECONDS",
                                dateStr, "exercise", seq, "exerciseParams",
                                "Thời lượng bài tập (giây) phải từ 1 đến " + MAX_DURATION_SECONDS + ".",
                                "Điều chỉnh thời lượng giây hợp lệ.");
                    }
                }

                if (restSeconds == null || restSeconds < 0 || restSeconds > MAX_REST_SECONDS) {
                    addFinding(findings, "WF22-PARAM-001", FindingSeverity.BLOCKING, "WF22_INVALID_REST_SECONDS",
                            dateStr, "exercise", seq, "exerciseParams",
                            "Thời gian nghỉ (restSeconds) phải từ 0 đến " + MAX_REST_SECONDS + " giây.",
                            "Điều chỉnh thời gian nghỉ hợp lệ.");
                }

                if (sets != null && sets > 0) {
                    int restPerSet = restSeconds != null && restSeconds >= 0 ? restSeconds : 0;
                    prescribedSets += sets;
                    String instruction = str(exMap.get("notes"));
                    boolean first = "Trước bài đầu, khởi động 8 phút: đi bộ nhẹ 5 phút, vận động khớp nhẹ trong tầm thoải mái 3 phút.".equals(instruction);
                    boolean last = "Sau bài cuối, thả lỏng 5 phút: đi bộ chậm 3 phút, thở đều 2 phút.".equals(instruction);
                    phased |= first || last;
                    warm |= first && itemIdx == 1;
                    cool |= last && itemIdx == (secondStart<0 ? exercises.size() : secondStart-1);
                    if (count != null) {
                        prescribedSeconds += (long) sets * count * ("REPS".equals(kind) ? 3 : 1)
                                + (long) (sets - 1) * restPerSet + (itemIdx > 1 && itemIdx!=secondStart ? 60 : 0);
                    }
                    deterministicMinSeconds += Math.max(0, sets - 1) * restPerSet;
                    if ("DURATION".equals(kind) && count != null && count > 0) {
                        deterministicMinSeconds += sets * count;
                    }
                }

                // Load & units
                String load = str(exMap.get("load"));
                if (load != null) {
                    if (BARE_NUMBER_PATTERN.matcher(load).matches()) {
                        addFinding(findings, "WF22-PARAM-002", FindingSeverity.NEEDS_INPUT, "WF22_LOAD_UNIT_AMBIGUOUS",
                                dateStr, "exercise", seq, "exerciseParams",
                                "Mức tạ '" + load + "' thiếu đơn vị (kg/lb/RPE).",
                                "Bổ sung đơn vị rõ ràng (ví dụ: kg, lb, BW, RPE).");
                    } else if (!CLEAR_LOAD_PATTERN.matcher(load).matches()) {
                        addFinding(findings, "WF22-PARAM-002", FindingSeverity.NEEDS_INPUT, "WF22_LOAD_FORMAT_UNRECOGNIZED",
                                dateStr, "exercise", seq, "exerciseParams",
                                "Định dạng mức tải '" + load + "' chưa rõ đơn vị hoặc kiểu tải.",
                                "Ghi rõ mức tải kèm đơn vị (kg, lb, BW, RPE hoặc %1RM).");
                    } else if (ABSOLUTE_WEIGHT_PATTERN.matcher(load).matches()) {
                        boolean hasLoadBaseline = envelope.trainingContinuity() != null
                                && envelope.trainingContinuity().totalVolume28d() != null;
                        if (!hasLoadBaseline) {
                            unverifiedChecks.add("ABSOLUTE_LOAD_BASELINE");
                            addFinding(findings, "WF22-PARAM-002", FindingSeverity.UNVERIFIED, "WF22_ABSOLUTE_LOAD_UNVERIFIED",
                                    dateStr, "exercise", seq, "trainingContinuity",
                                    "Mức tạ tuyệt đối '" + load + "' chưa có dữ liệu lịch sử tải trọng để kiểm chứng.",
                                    "Người dùng hoặc HLV tự xác nhận mức tạ phù hợp trước khi tập.");
                        }
                    }
                }

                // Catalog vs Custom validation
                String source = str(exMap.get("source"));
                if ("CATALOG".equalsIgnoreCase(source)) {
                    validateCatalogExerciseItem(
                            exMap, dateStr, seq, availableEquipment, experienceLevel,
                            catalogCache, dayPrimaryMuscles, matchedConstraintKeys, d, findings, unverifiedChecks);
                } else if ("CUSTOM".equalsIgnoreCase(source)) {
                    validateCustomExerciseItem(
                            exMap, dateStr, seq, confirmedCustomNames, imageConstraints,
                            matchedConstraintKeys, d, findings, unverifiedChecks);
                } else {
                    addFinding(findings, "WF22-CAT-001", FindingSeverity.BLOCKING, "WF22_INVALID_EXERCISE_SOURCE",
                            dateStr, "exercise", seq, "exerciseSource",
                            "Nguồn bài tập không hợp lệ: " + source + " (chỉ chấp nhận CATALOG hoặc CUSTOM).",
                            "Chọn bài từ thư viện hoặc bài CUSTOM đã xác nhận.");
                }
            }

            if (!dayPrimaryMuscles.isEmpty()) {
                primaryMusclesByDate.put(d, dayPrimaryMuscles);
            }

            // Duration evidence check
            checkedChecks.add("DURATION_AND_SESSION_LIMITS");
            if (estimatedMinutes == null) {
                unverifiedChecks.add("SESSION_DURATION_EVIDENCE");
                addFinding(findings, "WF22-PARAM-003", FindingSeverity.NEEDS_INPUT, "WF22_MISSING_DURATION_EVIDENCE",
                        dateStr, "day", null, "preferredSessionMinutes",
                        "Ngày tập " + dateStr + " thiếu thời lượng ước tính (estimatedDurationMinutes), không thể tự bịa nhịp tập để kết luận nằm trong giới hạn "
                                + (preferredSessionMinutes != null ? preferredSessionMinutes + " phút" : "buổi tập") + ".",
                        "Bổ sung thời lượng ước tính hoặc xác nhận thời lượng buổi tập.");
            } else {
                if (phased && (!warm || !cool || prescribedSets > 20 || (prescribedSeconds + 780 + 59) / 60 != estimatedMinutes
                        || (preferredSessionMinutes != null && prescribedSeconds + 780 < 48L * preferredSessionMinutes))) {
                    addFinding(findings, "WF22-PARAM-003", FindingSeverity.BLOCKING, "WF22_PHASE_DURATION_INVALID",
                            dateStr, "day", null, "exerciseParams",
                            "Thời lượng chưa khớp với bài tập, khởi động và thả lỏng.",
                            "Kiểm tra lại thời gian và thứ tự các bài tập.");
                }
                if (deterministicMinSeconds > estimatedMinutes * 60) {
                    addFinding(findings, "WF22-PARAM-003", FindingSeverity.BLOCKING, "WF22_DURATION_UNDERESTIMATED",
                            dateStr, "day", null, "exerciseParams",
                            "Thời lượng ước tính (" + estimatedMinutes + " phút) nhỏ hơn tổng thời gian nghỉ và thời lượng bài DURATION tối thiểu ("
                                    + (deterministicMinSeconds / 60) + " phút).",
                            "Tăng thời lượng ước tính hoặc giảm số hiệp/thời gian nghỉ.");
                }
                if (preferredSessionMinutes != null && estimatedMinutes > preferredSessionMinutes) {
                    addFinding(findings, "WF22-PARAM-003", FindingSeverity.BLOCKING, "WF22_SESSION_DURATION_EXCEEDS_PREFERENCE",
                            dateStr, "day", null, "preferredSessionMinutes",
                            "Thời lượng buổi tập " + dateStr + " (" + estimatedMinutes + " phút) vượt quá giới hạn mong muốn (" + preferredSessionMinutes + " phút).",
                            "Giảm khối lượng bài tập trong ngày hoặc cập nhật thời lượng buổi tập mong muốn.");
                }
            }
        }

        // 4. Weekly frequency & non-round weeks
        checkedChecks.add("WEEKLY_FREQUENCY_AND_PARTIAL_WEEKS");
        checkFrequencyAndPartialWeeks(startDate, endExclusive, workoutDates, preferredDaysPerWeek, findings);

        // 5. Continuity, prolonged inactivity, recovery, and limitations
        checkedChecks.add("CONTINUITY_AND_PROLONGED_INACTIVITY");
        checkContinuityAndRecovery(envelope, startDate, endExclusive, workoutDates, workoutSets,
                primaryMusclesByDate, draftMetadata, findings, unverifiedChecks);

        checkedChecks.add("LIMITATIONS_REVIEW");
        checkLimitations(envelope, draftMetadata, findings, unverifiedChecks);

        // 6. Image exercise constraints
        checkedChecks.add("IMAGE_EXERCISE_CONSTRAINTS");
        checkImageConstraints(imageConstraints, matchedConstraintKeys, draftMetadata, findings);

        checkedChecks.add("CATALOG_EQUIPMENT_DIFFICULTY_SUPERVISION");
        return buildReport(findings, checkedChecks, unverifiedChecks, sourceVersions, now, planDigest, catalogDigest);
    }

    private void validateCatalogExerciseItem(
            Map<?, ?> exMap,
            String dateStr,
            int seq,
            Set<String> availableEquipment,
            String experienceLevel,
            Map<UUID, ExerciseCatalogDetail> catalogCache,
            Set<String> dayPrimaryMuscles,
            Set<String> matchedConstraintKeys,
            LocalDate dayDate,
            List<ValidationFinding> findings,
            Set<String> unverifiedChecks
    ) {
        UUID exerciseId = parseUuid(exMap.get("catalogExerciseId"));
        UUID variationId = parseUuid(exMap.get("catalogVariationId"));
        if (exerciseId == null || variationId == null) {
            addFinding(findings, "WF22-CAT-001", FindingSeverity.BLOCKING, "WF22_MISSING_CATALOG_IDS",
                    dateStr, "exercise", seq, "exerciseCatalog",
                    "Bài CATALOG thiếu catalogExerciseId hoặc catalogVariationId hợp lệ.",
                    "Chọn lại bài tập từ thư viện.");
            return;
        }

        ExerciseCatalogUseCase catalog = exerciseCatalogProvider != null ? exerciseCatalogProvider.getIfAvailable() : null;
        if (catalog == null) {
            addFinding(findings, "WF22-CAT-001", FindingSeverity.ERROR, "WF22_CATALOG_UNAVAILABLE",
                    dateStr, "exercise", seq, "exerciseCatalog",
                    "Không thể truy cập dịch vụ thư viện bài tập để kiểm chứng.",
                    "Thử lại khi dịch vụ thư viện bài tập khả dụng.");
            return;
        }

        ExerciseCatalogDetail detail = catalogCache.get(exerciseId);
        if (detail == null) {
            try {
                detail = catalog.getDetail(exerciseId);
                catalogCache.put(exerciseId, detail);
            } catch (ExerciseNotFoundException | ApplicationValidationException notFound) {
                addFinding(findings, "WF22-CAT-001", FindingSeverity.BLOCKING, "WF22_EXERCISE_INACTIVE_OR_NOT_FOUND",
                        dateStr, "exercise", seq, "exerciseCatalog:" + exerciseId,
                        "Bài tập thư viện không tồn tại hoặc đã ngừng kích hoạt.",
                        "Thay thế bằng bài tập đang hoạt động trong thư viện.");
                return;
            } catch (Exception ex) {
                addFinding(findings, "WF22-CAT-001", FindingSeverity.ERROR, "WF22_CATALOG_QUERY_FAILED",
                        dateStr, "exercise", seq, "exerciseCatalog:" + exerciseId,
                        "Lỗi khi truy vấn chi tiết bài tập từ thư viện.",
                        "Thử lại sau khi nguồn thư viện ổn định.");
                return;
            }
        }

        ExerciseVariation matchedVariation = null;
        for (ExerciseVariation v : detail.variations()) {
            if (variationId.equals(v.id())) {
                matchedVariation = v;
                break;
            }
        }
        if (matchedVariation == null) {
            addFinding(findings, "WF22-CAT-001", FindingSeverity.BLOCKING, "WF22_VARIATION_MISMATCH_OR_INACTIVE",
                    dateStr, "exercise", seq, "exerciseCatalog:" + exerciseId,
                    "Biến thể bài tập không thuộc bài gốc hoặc đã bị tắt.",
                    "Chọn biến thể hợp lệ thuộc đúng bài tập.");
            return;
        }

        matchedConstraintKeys.add("CATALOG:" + exerciseId + ":" + variationId + ":" + dayDate);
        matchedConstraintKeys.add("CATALOG_ANY_DATE:" + exerciseId + ":" + variationId);

        // Equipment check (REQUIRED / ALTERNATIVE / OPTIONAL)
        if (availableEquipment != null) {
            List<String> requiredCodes = new ArrayList<>();
            List<String> alternativeCodes = new ArrayList<>();
            for (ExerciseEquipment eq : matchedVariation.equipment()) {
                if (eq == null || eq.code() == null) {
                    continue;
                }
                String code = eq.code().trim().toUpperCase(Locale.ROOT);
                String req = eq.requirement() != null ? eq.requirement().trim().toUpperCase(Locale.ROOT) : "REQUIRED";
                if ("REQUIRED".equals(req)) {
                    requiredCodes.add(code);
                } else if ("ALTERNATIVE".equals(req)) {
                    alternativeCodes.add(code);
                }
                // OPTIONAL does not block
            }

            for (String reqCode : requiredCodes) {
                if (!availableEquipment.contains(reqCode)) {
                    addFinding(findings, "WF22-EQUIP-001", FindingSeverity.BLOCKING, "WF22_MISSING_REQUIRED_EQUIPMENT",
                            dateStr, "exercise", seq, "exerciseEquipment:" + reqCode,
                            "Bài '" + detail.name() + "' yêu cầu thiết bị bắt buộc '" + reqCode + "' không có trong danh sách hiện có.",
                            "Đổi bài phù hợp thiết bị hoặc bổ sung thiết bị.");
                }
            }
            if (!alternativeCodes.isEmpty() && alternativeCodes.stream().noneMatch(availableEquipment::contains)) {
                addFinding(findings, "WF22-EQUIP-001", FindingSeverity.BLOCKING, "WF22_MISSING_ALTERNATIVE_EQUIPMENT",
                        dateStr, "exercise", seq, "exerciseEquipment:" + String.join("|", alternativeCodes),
                        "Bài '" + detail.name() + "' cần ít nhất một thiết bị thay thế trong " + alternativeCodes + ".",
                        "Đổi bài hoặc bổ sung một trong các thiết bị thay thế.");
            }
            if (requiredCodes.isEmpty() && alternativeCodes.isEmpty() && !availableEquipment.contains("BODYWEIGHT")) {
                addFinding(findings, "WF22-EQUIP-001", FindingSeverity.BLOCKING, "WF22_BODYWEIGHT_NOT_ALLOWED",
                        dateStr, "exercise", seq, "preferences.allowBodyweight",
                        "Bài bodyweight '" + detail.name() + "' không phù hợp khi thiết bị hiện tại không cho phép bài không tạ.",
                        "Bật allowBodyweight/bodyweightOnly hoặc chọn bài dùng thiết bị đã khai báo.");
            }
        }

        // Difficulty check (reuse HttpF02AiServiceClient rule)
        String difficulty = matchedVariation.difficulty() != null && !matchedVariation.difficulty().isBlank()
                ? matchedVariation.difficulty().trim().toUpperCase(Locale.ROOT)
                : (detail.difficulty() != null ? detail.difficulty().trim().toUpperCase(Locale.ROOT) : null);
        if (difficulty == null || difficulty.isBlank()) {
            unverifiedChecks.add("CATALOG_VARIATION_DIFFICULTY");
            addFinding(findings, "WF22-DIFF-001", FindingSeverity.UNVERIFIED, "WF22_EXERCISE_DIFFICULTY_UNVERIFIED",
                    dateStr, "exercise", seq, "exerciseDifficulty",
                    "Bài '" + detail.name() + "' thiếu thông tin độ khó trong thư viện.",
                    "Kiểm tra thủ công mức độ phù hợp của bài tập.");
        } else if ("BEGINNER".equalsIgnoreCase(experienceLevel) && !"BEGINNER".equals(difficulty)) {
            addFinding(findings, "WF22-DIFF-001", FindingSeverity.BLOCKING, "WF22_DIFFICULTY_EXCEEDS_BEGINNER",
                    dateStr, "exercise", seq, "studentProfile.trainingExperienceLevel",
                    "Bài '" + detail.name() + "' có độ khó " + difficulty + ", vượt mức BEGINNER của người tập.",
                    "Thay thế bằng bài mức BEGINNER.");
        } else if ("INTERMEDIATE".equalsIgnoreCase(experienceLevel) && "ADVANCED".equals(difficulty)) {
            addFinding(findings, "WF22-DIFF-001", FindingSeverity.NEEDS_INPUT, "WF22_DIFFICULTY_REQUIRES_REVIEW",
                    dateStr, "exercise", seq, "studentProfile.trainingExperienceLevel",
                    "Bài '" + detail.name() + "' có độ khó ADVANCED cho người tập mức INTERMEDIATE.",
                    "Xác nhận giữ bài nâng cao hoặc đổi sang bài INTERMEDIATE.");
        }

        // Primary muscle tracking for recovery check
        for (ExerciseMuscle m : matchedVariation.muscles()) {
            if (m != null && m.code() != null && "PRIMARY".equalsIgnoreCase(m.involvement())) {
                dayPrimaryMuscles.add(m.code().trim().toUpperCase(Locale.ROOT));
            }
        }
    }

    private void validateCustomExerciseItem(
            Map<?, ?> exMap,
            String dateStr,
            int seq,
            Set<String> confirmedCustomNames,
            List<ImageExerciseConstraintInput> imageConstraints,
            Set<String> matchedConstraintKeys,
            LocalDate dayDate,
            List<ValidationFinding> findings,
            Set<String> unverifiedChecks
    ) {
        if (exMap.get("catalogExerciseId") != null || exMap.get("catalogVariationId") != null) {
            addFinding(findings, "WF22-CUSTOM-001", FindingSeverity.BLOCKING, "WF22_CUSTOM_MUST_NOT_HAVE_CATALOG_ID",
                    dateStr, "exercise", seq, "customExercise",
                    "Bài CUSTOM không được gắn catalogExerciseId hoặc catalogVariationId.",
                    "Xóa ID thư viện khỏi bài CUSTOM.");
            return;
        }
        String displayName = str(exMap.get("displayName"));
        if (displayName == null) {
            addFinding(findings, "WF22-CUSTOM-001", FindingSeverity.BLOCKING, "WF22_CUSTOM_NAME_MISSING",
                    dateStr, "exercise", seq, "customExercise",
                    "Bài CUSTOM thiếu tên hiển thị.",
                    "Nhập tên bài CUSTOM đã xác nhận.");
            return;
        }

        String norm = normalizeName(displayName);
        boolean confirmedByFlag = "USER_CONFIRMED_CUSTOM".equalsIgnoreCase(str(exMap.get("confirmationState")));
        boolean confirmedByConstraint = confirmedCustomNames.contains(norm);
        if (!confirmedByFlag && !confirmedByConstraint) {
            addFinding(findings, "WF22-CUSTOM-001", FindingSeverity.BLOCKING, "WF22_CUSTOM_NOT_CONFIRMED",
                    dateStr, "exercise", seq, "customExercise",
                    "Bài CUSTOM '" + displayName + "' chưa được người dùng xác nhận.",
                    "Xác nhận tên bài CUSTOM trước khi đưa vào giáo án.");
            return;
        }

        matchedConstraintKeys.add("CUSTOM:" + norm + ":" + dayDate);
        matchedConstraintKeys.add("CUSTOM_ANY_DATE:" + norm);

        // Check if CUSTOM has equipment & difficulty metadata
        boolean hasEquipmentMeta = exMap.get("equipment") instanceof List<?> l && !l.isEmpty();
        boolean hasDifficultyMeta = str(exMap.get("difficulty")) != null;
        if (!hasEquipmentMeta || !hasDifficultyMeta) {
            // Check if image constraint carried metadata
            for (ImageExerciseConstraintInput ic : imageConstraints != null ? imageConstraints : List.<ImageExerciseConstraintInput>of()) {
                if (ic != null && "CUSTOM".equalsIgnoreCase(ic.source()) && ic.displayName() != null
                        && normalizeName(ic.displayName()).equals(norm)) {
                    if (ic.equipment() != null && !ic.equipment().isEmpty()) {
                        hasEquipmentMeta = true;
                    }
                    if (ic.difficulty() != null && !ic.difficulty().isBlank()) {
                        hasDifficultyMeta = true;
                    }
                }
            }
        }
        if (!hasEquipmentMeta || !hasDifficultyMeta) {
            unverifiedChecks.add("CUSTOM_EXERCISE_EQUIPMENT_DIFFICULTY");
            addFinding(findings, "WF22-CUSTOM-002", FindingSeverity.UNVERIFIED, "WF22_CUSTOM_METADATA_UNVERIFIED",
                    dateStr, "exercise", seq, "customExercise",
                    "Bài CUSTOM '" + displayName + "' thiếu metadata thiết bị/độ khó nên chưa thể khẳng định đã kiểm đủ điều kiện thiết bị và trình độ.",
                    "Người dùng hoặc HLV kiểm tra trực tiếp thiết bị và độ khó của bài CUSTOM.");
        }
    }

    private void checkFrequencyAndPartialWeeks(
            LocalDate startDate,
            LocalDate endExclusive,
            List<LocalDate> workoutDates,
            Integer preferredDaysPerWeek,
            List<ValidationFinding> findings
    ) {
        if (preferredDaysPerWeek == null) {
            return;
        }
        long totalDays = ChronoUnit.DAYS.between(startDate, endExclusive);
        Set<LocalDate> workoutSet = Set.copyOf(workoutDates);

        long fullWeeks = totalDays / 7;
        for (long w = 0; w < fullWeeks; w++) {
            LocalDate wStart = startDate.plusDays(w * 7);
            LocalDate wEnd = wStart.plusDays(7);
            int count = 0;
            for (LocalDate d = wStart; d.isBefore(wEnd); d = d.plusDays(1)) {
                if (workoutSet.contains(d)) {
                    count++;
                }
            }
            if (count > preferredDaysPerWeek) {
                addFinding(findings, "WF22-RANGE-004", FindingSeverity.BLOCKING, "WF22_PREFERRED_DAYS_EXCEEDED",
                        wStart.toString(), "week:" + (w + 1), null, "preferences.preferredDaysPerWeek",
                        "Tuần từ " + wStart + " có " + count + " buổi tập, vượt quá số buổi mong muốn (" + preferredDaysPerWeek + " buổi/tuần).",
                        "Giảm số buổi tập trong tuần hoặc tăng preferredDaysPerWeek.");
            } else if (count == 0) {
                addFinding(findings, "WF22-RANGE-004", FindingSeverity.NEEDS_INPUT, "WF22_WEEK_HAS_NO_WORKOUTS",
                        wStart.toString(), "week:" + (w + 1), null, "preferences.preferredDaysPerWeek",
                        "Tuần từ " + wStart + " không có buổi tập nào.",
                        "Xác nhận tuần nghỉ hoàn toàn hoặc bổ sung buổi tập.");
            }
        }

        int remainderDays = (int) (totalDays % 7);
        if (remainderDays > 0) {
            LocalDate remStart = startDate.plusDays(fullWeeks * 7);
            int remCount = 0;
            for (LocalDate d = remStart; d.isBefore(endExclusive); d = d.plusDays(1)) {
                if (workoutSet.contains(d)) {
                    remCount++;
                }
            }
            int maxAllowedRemainder = Math.min(remainderDays, preferredDaysPerWeek);
            if (remCount > maxAllowedRemainder) {
                addFinding(findings, "WF22-RANGE-004", FindingSeverity.BLOCKING, "WF22_PARTIAL_WEEK_DAYS_EXCEEDED",
                        remStart.toString(), "partialWeek", null, "preferences.preferredDaysPerWeek",
                        "Phần lẻ " + remainderDays + " ngày từ " + remStart + " có " + remCount + " buổi, vượt giới hạn tỷ lệ (" + maxAllowedRemainder + ").",
                        "Điều chỉnh số buổi trong phần ngày lẻ.");
            } else {
                addFinding(findings, "WF22-RANGE-004", FindingSeverity.INFO, "WF22_PARTIAL_WEEK_PROPORTIONAL_CHECK",
                        remStart.toString(), "partialWeek", null, "requestedPeriod",
                        "Khoảng ngày không tròn tuần (" + totalDays + " ngày): kiểm tra phần lẻ " + remainderDays + " ngày theo giới hạn không vượt min(ngày lẻ, preferredDaysPerWeek) thay vì ép thành tuần đủ.",
                        null);
            }
        }
    }

    private void checkContinuityAndRecovery(
            WorkflowRangeContextEnvelope envelope,
            LocalDate startDate,
            LocalDate endExclusive,
            List<LocalDate> workoutDates,
            List<Integer> workoutSets,
            Map<LocalDate, Set<String>> primaryMusclesByDate,
            Map<String, Object> draftMetadata,
            List<ValidationFinding> findings,
            Set<String> unverifiedChecks
    ) {
        var continuity = envelope.trainingContinuity();
        String state = continuity != null ? continuity.continuityState() : "UNKNOWN_HISTORY";

        if ("UNKNOWN_HISTORY".equals(state) || "RESTRICTED_HISTORY".equals(state)
                || continuity == null || continuity.availability() != SectionAvailability.AVAILABLE) {
            unverifiedChecks.add("TRAINING_HISTORY_" + state);
            addFinding(findings, "WF22-CONT-002", FindingSeverity.INFO, "WF22_TRAINING_HISTORY_NOT_ASSUMED_ACTIVE",
                    null, null, null, "trainingContinuity:" + state,
                    "Lịch sử luyện tập ở trạng thái " + state + "; không mặc định người dùng đã tập đều đặn trước đó.",
                    null);
        }

        if ("PROLONGED_INACTIVITY".equals(state)) {
            long totalDays = ChronoUnit.DAYS.between(startDate, endExclusive);
            Set<LocalDate> workoutSet = Set.copyOf(workoutDates);
            long fullWeeks = totalDays / 7;
            for (long w = 0; w < fullWeeks; w++) {
                LocalDate wStart = startDate.plusDays(w * 7);
                LocalDate wEnd = wStart.plusDays(7);
                int count = 0;
                for (LocalDate d = wStart; d.isBefore(wEnd); d = d.plusDays(1)) {
                    if (workoutSet.contains(d)) {
                        count++;
                    }
                }
                if (count > PROLONGED_INACTIVITY_MAX_SESSIONS_PER_WEEK) {
                    addFinding(findings, "WF22-CONT-001", FindingSeverity.BLOCKING, "WF22_PROLONGED_INACTIVITY_FREQUENCY_EXCEEDED",
                            wStart.toString(), "week:" + (w + 1), null, "progressEngine:PROLONGED_INACTIVITY",
                            "Trạng thái PROLONGED_INACTIVITY giới hạn tối đa 3 buổi/tuần (phát hiện " + count + " buổi).",
                            "Giảm tần suất xuống <= 3 buổi/tuần để tái thích nghi.");
                }
            }
            int remDays = (int) (totalDays % 7);
            if (remDays > 0) {
                LocalDate remStart = startDate.plusDays(fullWeeks * 7);
                int remCount = 0;
                for (LocalDate d = remStart; d.isBefore(endExclusive); d = d.plusDays(1)) {
                    if (workoutSet.contains(d)) {
                        remCount++;
                    }
                }
                int remCap = Math.min(remDays, PROLONGED_INACTIVITY_MAX_SESSIONS_PER_WEEK);
                if (remCount > remCap) {
                    addFinding(findings, "WF22-CONT-001", FindingSeverity.BLOCKING, "WF22_PROLONGED_INACTIVITY_FREQUENCY_EXCEEDED",
                            remStart.toString(), "partialWeek", null, "progressEngine:PROLONGED_INACTIVITY",
                            "Trạng thái PROLONGED_INACTIVITY giới hạn tối đa " + remCap + " buổi trong " + remDays + " ngày lẻ (phát hiện " + remCount + ").",
                            "Giảm số buổi tập trong phần ngày lẻ.");
                }
            }

            for (int sets : workoutSets) {
                if (sets > PROLONGED_INACTIVITY_MAX_SETS_PER_EXERCISE) {
                    addFinding(findings, "WF22-CONT-001", FindingSeverity.BLOCKING, "WF22_PROLONGED_INACTIVITY_VOLUME_EXCEEDED",
                            null, null, null, "progressEngine:PROLONGED_INACTIVITY",
                            "Trạng thái PROLONGED_INACTIVITY giới hạn tối đa 3 sets/bài (phát hiện " + sets + " sets).",
                            "Giảm số sets mỗi bài xuống <= 3.");
                    break;
                }
            }

            if (!hasReturnToTrainingGuidance(draftMetadata)) {
                addFinding(findings, "WF22-CONT-001", FindingSeverity.NEEDS_INPUT, "WF22_PROLONGED_INACTIVITY_GUIDANCE_REQUIRED",
                        null, null, null, "progressEngine:PROLONGED_INACTIVITY",
                        "Người dùng có gián đoạn tập kéo dài (PROLONGED_INACTIVITY); giáo án thiếu hướng dẫn tái thích nghi / lưu ý không dùng lại mức tạ cũ.",
                        "Bổ sung hướng dẫn quay lại tập luyện (limitations/notes) rõ ràng.");
            }
        }

        // Consecutive same primary muscle recovery check (unverified threshold -> review needed, no invented medical threshold)
        LocalDate prevDate = null;
        Set<String> prevMuscles = Set.of();
        for (Map.Entry<LocalDate, Set<String>> entry : primaryMusclesByDate.entrySet()) {
            LocalDate curDate = entry.getKey();
            Set<String> curMuscles = entry.getValue();
            if (prevDate != null && prevDate.plusDays(1).equals(curDate)) {
                Set<String> overlap = new LinkedHashSet<>(prevMuscles);
                overlap.retainAll(curMuscles);
                if (!overlap.isEmpty()) {
                    unverifiedChecks.add("MUSCLE_RECOVERY_THRESHOLD_UNVERIFIED");
                    addFinding(findings, "WF22-REC-001", FindingSeverity.UNVERIFIED, "WF22_CONSECUTIVE_SAME_PRIMARY_MUSCLE_REVIEW",
                            curDate.toString(), "day", null, "exerciseMuscles:" + String.join(",", overlap),
                            "Hai ngày liên tiếp (" + prevDate + " và " + curDate + ") cùng tác động nhóm cơ chính " + overlap
                                    + "; hệ thống chưa có ngưỡng giờ phục hồi lâm sàng nên cần người dùng/HLV rà lại.",
                            "Xem xét xen kẽ ngày nghỉ hoặc đổi nhóm cơ giữa hai ngày liên tiếp.");
                }
            }
            prevDate = curDate;
            prevMuscles = curMuscles;
        }
    }

    private void checkLimitations(
            WorkflowRangeContextEnvelope envelope,
            Map<String, Object> draftMetadata,
            List<ValidationFinding> findings,
            Set<String> unverifiedChecks
    ) {
        var prefs = envelope.preferences();
        if (prefs == null || prefs.limitationsStatus() == LimitationsStatus.UNKNOWN) {
            addFinding(findings, "WF22-LIM-001", FindingSeverity.NEEDS_INPUT, "WF22_LIMITATIONS_UNKNOWN",
                    null, null, null, "preferences.limitations",
                    "Chưa rõ hạn chế vận động/chấn thương của người tập.",
                    "Xác nhận không có hạn chế hoặc liệt kê các hạn chế cần lưu ý.");
            return;
        }
        if (prefs.limitationsStatus() == LimitationsStatus.EXPLICIT && prefs.limitations() != null && !prefs.limitations().isEmpty()) {
            unverifiedChecks.add("MEDICAL_CONTRAINDICATION_NOT_EVALUATED");
            addFinding(findings, "WF22-LIM-001", FindingSeverity.NEEDS_INPUT, "WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW",
                    null, null, null, "preferences.limitations",
                    "Người tập có khai báo hạn chế (" + String.join(", ", prefs.limitations())
                            + "). Đây là dữ liệu đầu vào cần người dùng/HLV đối chiếu trực tiếp, không phải chẩn đoán y khoa.",
                    "Xác nhận các bài tập trong giáo án phù hợp với hạn chế đã nêu.");
        }
    }

    private void checkImageConstraints(
            List<ImageExerciseConstraintInput> imageConstraints,
            Set<String> matchedConstraintKeys,
            Map<String, Object> draftMetadata,
            List<ValidationFinding> findings
    ) {
        if (imageConstraints == null || imageConstraints.isEmpty()) {
            return;
        }
        for (int i = 0; i < imageConstraints.size(); i++) {
            ImageExerciseConstraintInput ic = imageConstraints.get(i);
            if (ic == null) {
                continue;
            }
            String confState = ic.confirmationState() != null ? ic.confirmationState().trim().toUpperCase(Locale.ROOT) : "";
            if ("ASK".equals(confState) || "OUT_OF_SCOPE".equals(confState) || "PENDING_CUSTOM_CONFIRMATION".equals(confState)) {
                addFinding(findings, "WF22-IMG-001", FindingSeverity.BLOCKING, "WF22_IMAGE_CONSTRAINT_UNCONFIRMED",
                        ic.targetDate() != null ? ic.targetDate().toString() : null, "imageConstraint", i + 1,
                        "imageConstraint:" + (i + 1),
                        "Ràng buộc bài từ ảnh '" + ic.displayName() + "' đang ở trạng thái " + confState + ", chưa thể dùng làm bài hợp lệ.",
                        "Hoàn tất nhận diện hoặc xác nhận bài tập trước khi đưa vào giáo án.");
                continue;
            }
            if (!ic.required()) {
                continue;
            }

            boolean satisfied = false;
            if ("CATALOG".equalsIgnoreCase(ic.source()) && ic.catalogExerciseId() != null) {
                if (ic.catalogVariationId() != null) {
                    if (ic.targetDate() != null) {
                        satisfied = matchedConstraintKeys.contains(
                                "CATALOG:" + ic.catalogExerciseId() + ":" + ic.catalogVariationId() + ":" + ic.targetDate());
                    } else if (ic.targetRangeStart() != null && ic.targetRangeEndExclusive() != null) {
                        for (LocalDate d = ic.targetRangeStart(); d.isBefore(ic.targetRangeEndExclusive()); d = d.plusDays(1)) {
                            if (matchedConstraintKeys.contains("CATALOG:" + ic.catalogExerciseId() + ":" + ic.catalogVariationId() + ":" + d)) {
                                satisfied = true;
                                break;
                            }
                        }
                    } else {
                        satisfied = matchedConstraintKeys.contains(
                                "CATALOG_ANY_DATE:" + ic.catalogExerciseId() + ":" + ic.catalogVariationId());
                    }
                } else {
                    String prefix = "CATALOG_ANY_DATE:" + ic.catalogExerciseId() + ":";
                    satisfied = matchedConstraintKeys.stream().anyMatch(k -> k.startsWith(prefix));
                }
            } else if ("CUSTOM".equalsIgnoreCase(ic.source()) && ic.displayName() != null) {
                String norm = normalizeName(ic.displayName());
                if (ic.targetDate() != null) {
                    satisfied = matchedConstraintKeys.contains("CUSTOM:" + norm + ":" + ic.targetDate());
                } else {
                    satisfied = matchedConstraintKeys.contains("CUSTOM_ANY_DATE:" + norm);
                }
            }

            if (!satisfied) {
                addFinding(findings, "WF22-IMG-001", FindingSeverity.BLOCKING, "WF22_IMAGE_CONSTRAINT_NOT_SATISFIED",
                        ic.targetDate() != null ? ic.targetDate().toString() : null, "imageConstraint", i + 1,
                        "imageConstraint:" + (i + 1),
                        "Ràng buộc bài từ ảnh bắt buộc '" + ic.displayName() + "' không được đáp ứng đúng biến thể/ngày yêu cầu trong giáo án.",
                        "Bổ sung đúng bài/biến thể vào đúng ngày yêu cầu hoặc sinh lại giáo án.");
            }
        }
    }

    private void checkSupervision(
            String supervision,
            String coachingMode,
            String dateStr,
            String slot,
            Integer seq,
            List<ValidationFinding> findings
    ) {
        if (!"COACH_REQUIRED".equalsIgnoreCase(supervision)) {
            return;
        }
        if ("SELF_DIRECTED".equalsIgnoreCase(coachingMode)) {
            addFinding(findings, "WF22-SUP-001", FindingSeverity.BLOCKING, "WF22_COACH_REQUIRED_IN_SELF_DIRECTED",
                    dateStr, slot, seq, "coachingMode:SELF_DIRECTED",
                    "Nội dung yêu cầu COACH_REQUIRED không hợp lệ trong chế độ SELF_DIRECTED.",
                    "Chuyển sang bài tự tập (SELF_PERFORMABLE) hoặc bắt đầu Coaching Period với HLV.");
        } else {
            addFinding(findings, "WF22-SUP-001", FindingSeverity.NEEDS_INPUT, "WF22_COACH_REQUIRED_NEEDS_APPOINTMENT_CONFIRMATION",
                    dateStr, slot, seq, "coachingMode:" + coachingMode,
                    "Nội dung yêu cầu COACH_REQUIRED; cần HLV xác nhận lịch hẹn kèm buổi tập.",
                    "Chờ HLV duyệt lịch hẹn/giám sát tương ứng.");
        }
    }

    private Set<String> resolveAvailableEquipment(
            com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.PreferencesSection prefs,
            List<ValidationFinding> findings
    ) {
        if (prefs == null || prefs.equipmentStatus() == null || prefs.equipmentStatus() == EquipmentStatus.UNKNOWN) {
            addFinding(findings, "WF22-EQUIP-001", FindingSeverity.NEEDS_INPUT, "WF22_EQUIPMENT_UNKNOWN",
                    null, null, null, "preferences.equipment",
                    "Chưa rõ thiết bị tập luyện hiện có.",
                    "Cung cấp danh sách thiết bị hoặc xác nhận chỉ tập bodyweight.");
            return null;
        }
        if (prefs.equipmentStatus() == EquipmentStatus.CONFLICT) {
            addFinding(findings, "WF22-EQUIP-001", FindingSeverity.BLOCKING, "WF22_EQUIPMENT_CONFLICT",
                    null, null, null, "preferences.equipment",
                    "Thông tin thiết bị tập bị mâu thuẫn (bodyweightOnly và danh sách thiết bị).",
                    "Chọn rõ chỉ bodyweight hoặc giữ danh sách thiết bị cụ thể.");
            return null;
        }
        Set<String> available = new LinkedHashSet<>();
        if (prefs.equipmentStatus() == EquipmentStatus.BODYWEIGHT_ONLY) {
            available.add("BODYWEIGHT");
            return available;
        }
        if (prefs.equipment() != null) {
            for (String eq : prefs.equipment()) {
                if (eq != null && !eq.isBlank()) {
                    available.add(eq.trim().toUpperCase(Locale.ROOT));
                }
            }
        }
        if (Boolean.TRUE.equals(prefs.allowBodyweight())) {
            available.add("BODYWEIGHT");
        }
        return available;
    }

    private Set<LocalDate> resolveScheduledWorkoutDates(
            WorkflowRangeContextEnvelope envelope,
            List<ValidationFinding> findings
    ) {
        var fs = envelope.futureSchedule();
        if (fs == null) {
            return Set.of();
        }
        if (fs.availability() == SectionAvailability.ERROR) {
            addFinding(findings, "WF22-RANGE-005", FindingSeverity.ERROR, "WF22_SCHEDULE_SOURCE_UNAVAILABLE",
                    null, null, null, "futureSchedule",
                    "Không thể truy vấn lịch tập hiện có để kiểm tra xung đột.",
                    "Thử lại khi dịch vụ lịch tập ổn định.");
            return Set.of();
        }
        if (fs.availability() == SectionAvailability.AVAILABLE && fs.upcomingWorkoutDates() != null) {
            return Set.copyOf(fs.upcomingWorkoutDates());
        }
        return Set.of();
    }

    private static Set<String> collectConfirmedCustomNames(List<ImageExerciseConstraintInput> imageConstraints) {
        Set<String> names = new LinkedHashSet<>();
        if (imageConstraints == null) {
            return names;
        }
        for (ImageExerciseConstraintInput ic : imageConstraints) {
            if (ic == null || !"CUSTOM".equalsIgnoreCase(ic.source()) || ic.displayName() == null) {
                continue;
            }
            String st = ic.confirmationState() != null ? ic.confirmationState().trim().toUpperCase(Locale.ROOT) : "USER_CONFIRMED_CUSTOM";
            if ("USER_CONFIRMED_CUSTOM".equals(st) || st.isBlank()) {
                names.add(normalizeName(ic.displayName()));
            }
        }
        return names;
    }

    private static boolean hasReturnToTrainingGuidance(Map<String, Object> draftMetadata) {
        if (draftMetadata == null) {
            return false;
        }
        if (draftMetadata.get("limitations") instanceof List<?> list && !list.isEmpty()) {
            return true;
        }
        StringBuilder sb = new StringBuilder();
        if (draftMetadata.get("summary") instanceof String s) {
            sb.append(s).append(' ');
        }
        if (draftMetadata.get("assumptions") instanceof List<?> list) {
            list.forEach(o -> sb.append(o).append(' '));
        }
        String lower = sb.toString().toLowerCase(Locale.ROOT);
        return lower.contains("return") || lower.contains("ramp") || lower.contains("inactivity")
                || lower.contains("quay lại") || lower.contains("tái thích nghi") || lower.contains("gián đoạn")
                || lower.contains("làm quen") || lower.contains("khởi động lại");
    }

    public static boolean hasSourceVersionDrift(Map<String, Object> prev, Map<String, Object> curr) {
        if (prev == null || prev.isEmpty()) {
            return false;
        }
        for (String key : List.of(
                "activePlanId", "activePlanVersion",
                "coachingMode", "coachingPeriodId",
                "inbodyReportId", "inbodyReportVersion", "inbodyMeasuredAt", "inbodyWatermark",
                "measurementObservationIds", "measurementWatermark",
                "continuityState", "scheduledWorkoutDates"
        )) {
            Object pVal = prev.get(key);
            Object cVal = curr != null ? curr.get(key) : null;
            if (pVal != null && !Objects.equals(String.valueOf(pVal), cVal != null ? String.valueOf(cVal) : null)) {
                return true;
            }
        }
        return false;
    }

    private static PlanRangeValidationReport buildReport(
            List<ValidationFinding> findings,
            Set<String> checkedChecks,
            Set<String> unverifiedChecks,
            Map<String, Object> sourceVersions,
            Instant validatedAt,
            String planDigest,
            String catalogMetadataDigest
    ) {
        boolean hasError = findings.stream().anyMatch(f -> f.severity() == FindingSeverity.ERROR);
        boolean hasBlocking = findings.stream().anyMatch(f -> f.severity() == FindingSeverity.BLOCKING);
        boolean hasNeedsInput = findings.stream().anyMatch(
                f -> f.severity() == FindingSeverity.NEEDS_INPUT || f.severity() == FindingSeverity.UNVERIFIED);

        ValidationOutcomeStatus status;
        if (hasError) {
            status = ValidationOutcomeStatus.ERROR;
        } else if (hasBlocking) {
            status = ValidationOutcomeStatus.BLOCKED;
        } else if (hasNeedsInput) {
            status = ValidationOutcomeStatus.NEEDS_INPUT;
        } else {
            status = ValidationOutcomeStatus.PASSED;
        }

        return new PlanRangeValidationReport(
                VALIDATOR_VERSION,
                RULE_VERSION,
                VALIDATION_SCOPE,
                MEDICAL_CLEARANCE_DISCLAIMER,
                status,
                status == ValidationOutcomeStatus.PASSED,
                planDigest,
                catalogMetadataDigest,
                List.copyOf(checkedChecks),
                List.copyOf(unverifiedChecks),
                List.copyOf(findings),
                sourceVersions,
                validatedAt
        );
    }

    public static String computePlanDigest(
            WorkflowRangeContextEnvelope envelope,
            Map<String, Object> daysByIsoDate
    ) {
        LocalDate start = envelope != null && envelope.requestedPeriod() != null ? envelope.requestedPeriod().startDate() : null;
        LocalDate end = envelope != null && envelope.requestedPeriod() != null ? envelope.requestedPeriod().endExclusive() : null;
        return computePlanDigest(start, end, daysByIsoDate);
    }

    public static String computePlanDigest(
            LocalDate startDate,
            LocalDate endExclusive,
            Map<?, ?> daysByIsoDate
    ) {
        StringBuilder sb = new StringBuilder();
        sb.append("period=").append(startDate).append("..").append(endExclusive).append('\n');
        if (daysByIsoDate != null) {
            TreeMap<String, Object> sorted = new TreeMap<>();
            daysByIsoDate.forEach((k, v) -> sorted.put(String.valueOf(k), v));
            for (Map.Entry<String, Object> e : sorted.entrySet()) {
                sb.append(e.getKey()).append(':').append(canonicalValue(e.getValue())).append('\n');
            }
        }
        return sha256Hex(sb.toString());
    }

    public static String computeCatalogMetadataDigest(
            Map<?, ?> daysByIsoDate,
            ExerciseCatalogUseCase catalog
    ) {
        if (daysByIsoDate == null || catalog == null) {
            return sha256Hex("NO_CATALOG");
        }
        Set<UUID> exIds = new LinkedHashSet<>();
        Map<UUID, Set<UUID>> varsByEx = new TreeMap<>();
        for (Object dayVal : daysByIsoDate.values()) {
            if (!(dayVal instanceof Map<?, ?> dayMap)) continue;
            if (!(dayMap.get("exercises") instanceof List<?> exList)) continue;
            for (Object exObj : exList) {
                if (!(exObj instanceof Map<?, ?> exMap)) continue;
                if (!"CATALOG".equalsIgnoreCase(str(exMap.get("source")))) continue;
                UUID exId = parseUuid(exMap.get("catalogExerciseId"));
                UUID varId = parseUuid(exMap.get("catalogVariationId"));
                if (exId != null && varId != null) {
                    exIds.add(exId);
                    varsByEx.computeIfAbsent(exId, k -> new LinkedHashSet<>()).add(varId);
                }
            }
        }
        StringBuilder sb = new StringBuilder();
        for (UUID exId : varsByEx.keySet()) {
            try {
                ExerciseCatalogDetail detail = catalog.getDetail(exId);
                List<UUID> sortedVars = varsByEx.get(exId).stream().sorted().toList();
                for (UUID varId : sortedVars) {
                    ExerciseVariation v = detail.variations().stream()
                            .filter(x -> varId.equals(x.id()))
                            .findFirst().orElse(null);
                    if (v == null) {
                        sb.append(exId).append(':').append(varId).append(":MISSING\n");
                        continue;
                    }
                    String diff = v.difficulty() != null ? v.difficulty() : detail.difficulty();
                    String eqs = v.equipment().stream()
                            .map(eq -> (eq.code() != null ? eq.code().toUpperCase(Locale.ROOT) : "") + ":"
                                    + (eq.requirement() != null ? eq.requirement().toUpperCase(Locale.ROOT) : "REQUIRED"))
                            .sorted()
                            .reduce((a, b) -> a + "," + b).orElse("");
                    sb.append(exId).append(':').append(varId)
                            .append(":diff=").append(diff)
                            .append(":eq=").append(eqs).append('\n');
                }
            } catch (Exception ex) {
                sb.append(exId).append(":ERR:").append(ex.getClass().getSimpleName()).append('\n');
            }
        }
        return sha256Hex(sb.toString());
    }

    private static String canonicalValue(Object val) {
        if (val == null) return "null";
        if (val instanceof Map<?, ?> map) {
            TreeMap<String, Object> sorted = new TreeMap<>();
            map.forEach((k, v) -> sorted.put(String.valueOf(k), v));
            StringBuilder sb = new StringBuilder("{");
            sorted.forEach((k, v) -> sb.append(k).append('=').append(canonicalValue(v)).append(','));
            sb.append('}');
            return sb.toString();
        }
        if (val instanceof List<?> list) {
            StringBuilder sb = new StringBuilder("[");
            list.forEach(item -> sb.append(canonicalValue(item)).append(','));
            sb.append(']');
            return sb.toString();
        }
        return String.valueOf(val).trim();
    }

    private static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    private static void addFinding(
            List<ValidationFinding> findings,
            String ruleId,
            FindingSeverity severity,
            String reasonCode,
            String date,
            String sessionSlot,
            Integer itemSequence,
            String sourceReference,
            String message,
            String requiredAction
    ) {
        findings.add(new ValidationFinding(
                ruleId, RULE_VERSION, severity, reasonCode, date, sessionSlot, itemSequence,
                sourceReference, message, requiredAction));
    }

    private static String normalizeName(String raw) {
        return raw == null ? "" : raw.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    private static String str(Object raw) {
        return raw instanceof String s && !s.isBlank() ? s.trim() : null;
    }

    private static UUID parseUuid(Object raw) {
        if (raw == null) {
            return null;
        }
        try {
            return UUID.fromString(String.valueOf(raw).trim());
        } catch (Exception ex) {
            return null;
        }
    }

}
