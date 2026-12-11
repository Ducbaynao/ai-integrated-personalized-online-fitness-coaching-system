package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.goal.application.port.in.GetCurrentFitnessGoalUseCase;
import com.fitnesscoaching.platform.modules.goal.domain.FitnessGoal;
import com.fitnesscoaching.platform.modules.goal.domain.GoalObjective;
import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery;
import com.fitnesscoaching.platform.modules.student.application.port.in.GetStudentProfileUseCase;
import com.fitnesscoaching.platform.modules.student.domain.StudentProfile;
import com.fitnesscoaching.platform.modules.student.domain.TrainingExperienceLevel;
import com.fitnesscoaching.platform.modules.workout.application.model.WorkoutExecutionViews;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutExecutionQueryUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleCalendarQuery;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutExecutionStatus;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Deterministic code-first parameter & schedule advisor for PLAN_DAY_PATCH (0 LLM/Vision calls).
 * Priority:
 *   1. User-declared values in message
 *   2. Recent valid workout execution history for the same exercise/variation
 *   3. Student profile, active fitness goal, and training continuity
 *   4. Transparent evidence-based defaults (never inventing kg from images/InBody, never 0 kg for unknown)
 */
@Service
public class PlanDayPatchParameterAdvisor {

    private static final Pattern TIME_COLON = Pattern.compile("(?:lúc\\s+)?\\b([01]?[0-9]|2[0-3]):([0-5][0-9])\\b", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern TIME_H = Pattern.compile("(?:lúc\\s+)?\\b([01]?[0-9]|2[0-3])h([0-5][0-9])?\\b", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern SETS_REPS_SHORTHAND = Pattern.compile("\\b([1-9][0-9]?)\\s*[x×]\\s*([1-9][0-9]{0,2})\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern SETS_EXPLICIT = Pattern.compile("\\b([1-9][0-9]?)\\s*(?:hiệp|sets?)\\b", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern REPS_EXPLICIT = Pattern.compile("\\b([1-9][0-9]{0,2})\\s*(?:lần|cái|reps?)\\b", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern REST_SECONDS_EXPLICIT = Pattern.compile("(?:nghỉ|rest)\\s*([1-9][0-9]{0,3})\\s*(?:giây|s)\\b", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern REST_MINUTES_EXPLICIT = Pattern.compile("(?:nghỉ|rest)\\s*([1-9][0-9]?)\\s*(?:phút|min)\\b", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern DURATION_EXPLICIT = Pattern.compile("\\b([1-9][0-9]{0,3})\\s*(?:giây|s)\\b", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern LOAD_KG_EXPLICIT = Pattern.compile("\\b([0-9]{1,4}(?:[.,][0-9]{1,2})?)\\s*(?:kg|kilogram|ký)\\b", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final List<String> FALLBACK_TIME_SLOTS = List.of(
            "18:00", "18:30", "19:00", "19:30", "17:00", "17:30",
            "20:00", "07:00", "08:00", "09:00", "10:00", "16:00", "21:00"
    );

    private static final int HISTORY_MAX_DAYS = 90;
    private static final int LOAD_HISTORY_MAX_DAYS = 60;
    private static final BigDecimal LB_TO_KG = new BigDecimal("0.45359237");
    private static final Set<String> GENERIC_CUSTOM_NAMES = Set.of(
            "bai tap", "exercise", "custom", "workout", "tap", "bai"
    );

    private final ObjectProvider<WorkoutExecutionQueryUseCase> executionQueryProvider;
    private final ObjectProvider<WorkoutScheduleCalendarQuery> calendarQueryProvider;
    private final ObjectProvider<GetStudentProfileUseCase> studentProfileProvider;
    private final ObjectProvider<GetCurrentFitnessGoalUseCase> goalProvider;
    private final ObjectProvider<ProgressEngineQuery> progressQueryProvider;

    @Autowired
    public PlanDayPatchParameterAdvisor(
            ObjectProvider<WorkoutExecutionQueryUseCase> executionQueryProvider,
            ObjectProvider<WorkoutScheduleCalendarQuery> calendarQueryProvider,
            ObjectProvider<GetStudentProfileUseCase> studentProfileProvider,
            ObjectProvider<GetCurrentFitnessGoalUseCase> goalProvider,
            ObjectProvider<ProgressEngineQuery> progressQueryProvider
    ) {
        this.executionQueryProvider = executionQueryProvider;
        this.calendarQueryProvider = calendarQueryProvider;
        this.studentProfileProvider = studentProfileProvider;
        this.goalProvider = goalProvider;
        this.progressQueryProvider = progressQueryProvider;
    }

    public PlanDayPatchParameterAdvisor() {
        this(null, null, null, null, null);
    }

    public record UserDeclaredParams(
            String time,
            String sets,
            String kind,
            String count,
            String load,
            String loadUnit,
            Integer restSeconds
    ) {
        public static UserDeclaredParams empty() {
            return new UserDeclaredParams(null, null, null, null, null, null, null);
        }
    }

    public record RecommendedParams(
            String time,
            String sets,
            String kind,
            String count,
            String load,
            String loadUnit,
            String loadGuidance,
            int restSeconds,
            Map<String, String> parameterSources,
            List<String> assumptions
    ) {}

    public UserDeclaredParams parseUserDeclaredParams(String rawMessage) {
        if (rawMessage == null || rawMessage.isBlank()) {
            return UserDeclaredParams.empty();
        }
        String msg = rawMessage.trim();

        String time = extractTime(msg);
        String sets = null;
        String kind = null;
        String count = null;
        String load = null;
        String loadUnit = null;
        Integer restSeconds = null;

        Matcher shorthand = SETS_REPS_SHORTHAND.matcher(msg);
        if (shorthand.find()) {
            sets = shorthand.group(1);
            count = shorthand.group(2);
            kind = "reps";
        }

        Matcher setsMatcher = SETS_EXPLICIT.matcher(msg);
        if (setsMatcher.find()) {
            sets = setsMatcher.group(1);
        }

        Matcher repsMatcher = REPS_EXPLICIT.matcher(msg);
        if (repsMatcher.find()) {
            count = repsMatcher.group(1);
            kind = "reps";
        }

        Matcher restSecMatcher = REST_SECONDS_EXPLICIT.matcher(msg);
        if (restSecMatcher.find()) {
            restSeconds = safeParseInt(restSecMatcher.group(1), 0, 600);
        } else {
            Matcher restMinMatcher = REST_MINUTES_EXPLICIT.matcher(msg);
            if (restMinMatcher.find()) {
                Integer mins = safeParseInt(restMinMatcher.group(1), 1, 10);
                if (mins != null) {
                    restSeconds = mins * 60;
                }
            }
        }

        if (count == null) {
            // Only treat "<N> giây" as exercise duration if it's not part of "nghỉ <N> giây"
            String withoutRest = REST_SECONDS_EXPLICIT.matcher(msg).replaceAll(" ");
            Matcher durMatcher = DURATION_EXPLICIT.matcher(withoutRest);
            if (durMatcher.find()) {
                count = durMatcher.group(1);
                kind = "seconds";
            }
        }

        Matcher loadMatcher = LOAD_KG_EXPLICIT.matcher(msg);
        if (loadMatcher.find()) {
            String rawLoad = loadMatcher.group(1).replace(',', '.');
            try {
                BigDecimal bd = new BigDecimal(rawLoad);
                if (bd.compareTo(BigDecimal.ZERO) > 0) {
                    load = bd.stripTrailingZeros().toPlainString();
                    loadUnit = "kg";
                }
            } catch (NumberFormatException ignored) {
                // ignore malformed number
            }
        }

        return new UserDeclaredParams(time, sets, kind, count, load, loadUnit, restSeconds);
    }

    public RecommendedParams recommend(
            UUID actorId,
            UUID subjectId,
            LocalDate targetDate,
            ZoneId timezone,
            Map<String, Object> exerciseRef,
            UserDeclaredParams declared,
            String dayWorkoutTime,
            List<Map<String, Object>> existingExercises,
            List<Map<String, Object>> existingMeals
    ) {
        UserDeclaredParams user = declared != null ? declared : UserDeclaredParams.empty();
        UUID targetStudentId = subjectId != null ? subjectId : actorId;
        ZoneId zone = timezone != null ? timezone : ZoneId.of("Asia/Ho_Chi_Minh");

        Map<String, String> sources = new LinkedHashMap<>();
        List<String> assumptions = new ArrayList<>();

        // Check continuity / detraining signal if available
        boolean longInactivity = hasLongInactivity(actorId, targetStudentId, targetDate, zone);

        // Lookup recent exercise history if needed
        HistoryMatch historyMatch = findRecentExerciseHistory(actorId, targetStudentId, targetDate, zone, exerciseRef);

        // Lookup student profile & goal for experience/goal-based defaults
        StudentProfile profile = loadProfileSafe(targetStudentId);
        FitnessGoal goal = loadGoalSafe(targetStudentId);

        // 1. Sets, Kind, Count, Rest
        String sets;
        String kind;
        String count;
        Integer restSeconds;

        if (user.sets() != null) {
            sets = user.sets();
            sources.put("sets", "USER_DECLARED");
        } else if (historyMatch != null && historyMatch.sets() != null) {
            int histSets = historyMatch.sets();
            if (longInactivity && histSets > 3) {
                histSets = 3;
                assumptions.add("Giữ mức 3 hiệp an toàn do có dấu hiệu gián đoạn tập luyện gần đây.");
            }
            sets = String.valueOf(histSets);
            sources.put("sets", "RECENT_HISTORY");
        } else {
            sets = String.valueOf(defaultSetsFromProfileOrGoal(profile, goal));
            sources.put("sets", (profile != null || goal != null) ? "PROFILE_OR_GOAL" : "DEFAULT_BASELINE");
        }

        if (user.count() != null && user.kind() != null) {
            kind = user.kind();
            count = user.count();
            sources.put("count", "USER_DECLARED");
        } else if (historyMatch != null && historyMatch.count() != null) {
            kind = historyMatch.kind();
            count = String.valueOf(historyMatch.count());
            sources.put("count", "RECENT_HISTORY");
        } else {
            kind = "reps";
            count = String.valueOf(defaultRepsFromProfileOrGoal(profile, goal));
            sources.put("count", (profile != null || goal != null) ? "PROFILE_OR_GOAL" : "DEFAULT_BASELINE");
        }

        if (user.restSeconds() != null) {
            restSeconds = user.restSeconds();
            sources.put("restSeconds", "USER_DECLARED");
        } else if (historyMatch != null && historyMatch.restSeconds() != null) {
            restSeconds = historyMatch.restSeconds();
            sources.put("restSeconds", "RECENT_HISTORY");
        } else {
            restSeconds = defaultRestFromProfileOrGoal(profile, goal);
            sources.put("restSeconds", (profile != null || goal != null) ? "PROFILE_OR_GOAL" : "DEFAULT_BASELINE");
        }

        // 2. Load (NEVER infer kg from image/InBody; NEVER 0 kg for unknown)
        String load = "";
        String loadUnit = null;
        String loadGuidance = null;
        if (user.load() != null) {
            load = user.load();
            loadUnit = user.loadUnit() != null ? user.loadUnit() : "kg";
            sources.put("load", "USER_DECLARED");
        } else if (!longInactivity && historyMatch != null && historyMatch.loadKg() != null) {
            load = historyMatch.loadKg();
            loadUnit = "kg";
            sources.put("load", "RECENT_HISTORY");
            assumptions.add("Mức tạ " + load + " kg lấy theo buổi tập gần nhất ngày " + historyMatch.performedDate() + ".");
        } else {
            sources.put("load", "GUIDANCE_ONLY");
            loadGuidance = "Chưa có lịch sử mức tạ cho bài này — chọn mức tạ vừa sức để còn dư khoảng 2–3 lần lặp (RIR 2–3 / RPE 7–8) ở cuối mỗi hiệp.";
            assumptions.add("Chưa có dữ liệu mức tạ kg phù hợp nên không tự điền số kg; dùng hướng dẫn RIR 2–3.");
        }

        // 3. Time (avoid known conflicts; transparent when no calendar evidence)
        String resolvedTime;
        if (user.time() != null) {
            resolvedTime = user.time();
            sources.put("time", "USER_DECLARED");
        } else {
            Set<String> occupied = collectOccupiedTimes(actorId, targetStudentId, targetDate, zone, existingExercises, existingMeals);
            String candidate = null;
            String candidateBasis = "DEFAULT_BASELINE";

            if (dayWorkoutTime != null && !dayWorkoutTime.isBlank() && isValidHhMm(dayWorkoutTime.trim())
                    && !occupied.contains(dayWorkoutTime.trim())) {
                candidate = dayWorkoutTime.trim();
                candidateBasis = "DAY_WORKOUT_TIME";
            } else if (historyMatch != null && historyMatch.typicalTime() != null
                    && !occupied.contains(historyMatch.typicalTime())) {
                candidate = historyMatch.typicalTime();
                candidateBasis = "RECENT_HISTORY";
            } else {
                for (String slot : FALLBACK_TIME_SLOTS) {
                    if (!occupied.contains(slot)) {
                        candidate = slot;
                        break;
                    }
                }
                if (candidate == null) {
                    candidate = "18:00";
                }
            }
            resolvedTime = candidate;
            sources.put("time", candidateBasis);
            if ("DEFAULT_BASELINE".equals(candidateBasis)) {
                if (!occupied.isEmpty()) {
                    assumptions.add("Đề xuất khung giờ " + resolvedTime + " để tránh trùng giờ đã có trong ngày (chưa có xác nhận lịch rảnh toàn ngày — có thể chỉnh sửa).");
                } else {
                    assumptions.add("Đề xuất giờ tập tham khảo " + resolvedTime + " (chưa có dữ liệu lịch rảnh xác nhận — bạn có thể chỉnh sửa).");
                }
            } else if ("RECENT_HISTORY".equals(candidateBasis)) {
                assumptions.add("Khung giờ " + resolvedTime + " dựa trên giờ tập gần đây (có thể chỉnh sửa nếu bận).");
            }
        }

        if ("RECENT_HISTORY".equals(sources.get("sets")) || "RECENT_HISTORY".equals(sources.get("count"))) {
            if (historyMatch != null) {
                assumptions.add("Số hiệp/reps tham khảo từ lịch sử gần nhất (" + historyMatch.performedDate() + ").");
            }
        } else if ("DEFAULT_BASELINE".equals(sources.get("sets"))) {
            assumptions.add("Thông số " + sets + " hiệp × " + count + ("seconds".equals(kind) ? " giây" : " lần")
                    + ", nghỉ " + restSeconds + " giây là mức khởi đầu tham khảo khi chưa có lịch sử bài tập này.");
        }

        return new RecommendedParams(
                resolvedTime, sets, kind, count, load, loadUnit, loadGuidance, restSeconds,
                Map.copyOf(sources), List.copyOf(assumptions)
        );
    }

    private Set<String> collectOccupiedTimes(
            UUID actorId,
            UUID studentId,
            LocalDate targetDate,
            ZoneId zone,
            List<Map<String, Object>> existingExercises,
            List<Map<String, Object>> existingMeals
    ) {
        Set<String> occupied = new LinkedHashSet<>();
        if (existingExercises != null) {
            for (Map<String, Object> ex : existingExercises) {
                String t = ex != null && ex.get("time") != null ? String.valueOf(ex.get("time")).trim() : "";
                if (!t.isEmpty()) occupied.add(t);
            }
        }
        if (existingMeals != null) {
            for (Map<String, Object> meal : existingMeals) {
                String t = meal != null && meal.get("time") != null ? String.valueOf(meal.get("time")).trim() : "";
                if (!t.isEmpty()) occupied.add(t);
            }
        }
        WorkoutScheduleCalendarQuery cal = calendarQueryProvider != null ? calendarQueryProvider.getIfAvailable() : null;
        if (cal != null && actorId != null && targetDate != null) {
            try {
                Instant from = targetDate.atStartOfDay(zone).toInstant();
                Instant until = targetDate.plusDays(1).atStartOfDay(zone).toInstant();
                WorkoutScheduleCalendarQuery.Page page = actorId.equals(studentId)
                        ? cal.listMine(actorId, from, until, 0, 20)
                        : cal.listForTrainer(actorId, studentId, from, until, 0, 20);
                if (page != null && page.items() != null) {
                    for (WorkoutScheduleCalendarQuery.Occurrence occ : page.items()) {
                        if (occ.status() != null && ("CANCELLED".equalsIgnoreCase(occ.status()) || "REPLACED".equalsIgnoreCase(occ.status()))) {
                            continue;
                        }
                        if (occ.plannedStartAt() != null) {
                            ZonedDateTime startZdt = occ.plannedStartAt().atZone(zone);
                            if (startZdt.toLocalDate().equals(targetDate)) {
                                occupied.add(formatHhMm(startZdt.toLocalTime()));
                                // Also block 30-min slot inside [start, end)
                                if (occ.plannedEndAt() != null) {
                                    ZonedDateTime endZdt = occ.plannedEndAt().atZone(zone);
                                    for (String slot : FALLBACK_TIME_SLOTS) {
                                        LocalTime lt = LocalTime.parse(slot);
                                        ZonedDateTime slotDt = targetDate.atTime(lt).atZone(zone);
                                        if (!slotDt.isBefore(startZdt) && slotDt.isBefore(endZdt)) {
                                            occupied.add(slot);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            } catch (RuntimeException ignored) {
                // Do not fail proposal if calendar read is unavailable or denied
            }
        }
        return occupied;
    }

    private record HistoryMatch(
            LocalDate performedDate,
            String typicalTime,
            Integer sets,
            String kind,
            Integer count,
            Integer restSeconds,
            String loadKg
    ) {}

    private HistoryMatch findRecentExerciseHistory(
            UUID actorId,
            UUID studentId,
            LocalDate targetDate,
            ZoneId zone,
            Map<String, Object> exerciseRef
    ) {
        WorkoutExecutionQueryUseCase execQuery = executionQueryProvider != null ? executionQueryProvider.getIfAvailable() : null;
        if (execQuery == null || actorId == null || studentId == null || exerciseRef == null) {
            return null;
        }
        WorkoutExecutionViews.Page page;
        try {
            page = execQuery.history(actorId, studentId, 0, 10);
        } catch (RuntimeException ex) {
            return null;
        }
        if (page == null || page.items() == null || page.items().isEmpty()) {
            return null;
        }

        String targetSource = str(exerciseRef.get("source"));
        String targetExId = str(exerciseRef.get("catalogExerciseId"));
        String targetVarId = str(exerciseRef.get("catalogVariationId"));
        String targetNormName = ExerciseCatalogMatcherService.normalizeExerciseText(str(exerciseRef.get("displayName")));
        String targetNormVariant = ExerciseCatalogMatcherService.normalizeExerciseText(str(exerciseRef.get("variantLabel")));
        LocalDate anchorDate = targetDate != null ? targetDate : LocalDate.now(zone);

        for (WorkoutExecutionViews.Detail detail : page.items()) {
            if (detail == null || detail.status() == null) continue;
            if (detail.status() != WorkoutExecutionStatus.COMPLETED
                    && detail.status() != WorkoutExecutionStatus.PARTIALLY_COMPLETED) {
                continue;
            }
            Instant refInstant = detail.performedEndedAt() != null ? detail.performedEndedAt() : detail.performedStartedAt();
            if (refInstant == null) continue;
            LocalDate performedDate = refInstant.atZone(zone).toLocalDate();
            long daysBeforeTarget = ChronoUnit.DAYS.between(performedDate, anchorDate);
            if (daysBeforeTarget < 0 || daysBeforeTarget > HISTORY_MAX_DAYS) {
                continue;
            }

            String typicalTime = detail.performedStartedAt() != null
                    ? formatHhMm(detail.performedStartedAt().atZone(zone).toLocalTime())
                    : null;

            for (WorkoutExecutionViews.Exercise ex : detail.exercises()) {
                ExerciseMatchResult match = evaluateExerciseMatch(
                        ex, targetSource, targetExId, targetVarId, targetNormName, targetNormVariant);
                if (!match.matched()) {
                    continue;
                }
                List<WorkoutExecutionViews.SetView> validSets = ex.sets().stream()
                        .filter(PlanDayPatchParameterAdvisor::isUsableSetForHistory)
                        .toList();

                Integer setsCount = !validSets.isEmpty() ? validSets.size() : ex.baselineSetCount();
                String kind = "reps";
                Integer count = null;
                Integer restSec = ex.restSeconds();
                String loadKg = null;

                if (!validSets.isEmpty()) {
                    WorkoutExecutionViews.SetView sample = validSets.getLast();
                    if (sample.repetitions() != null && sample.repetitions() > 0) {
                        kind = "reps";
                        count = sample.repetitions();
                    } else if (sample.durationSeconds() != null && sample.durationSeconds() > 0) {
                        kind = "seconds";
                        count = sample.durationSeconds();
                    }
                    if (restSec == null && sample.restAfterSeconds() != null && sample.restAfterSeconds() >= 0) {
                        restSec = sample.restAfterSeconds();
                    }
                    boolean loadRecent = daysBeforeTarget >= 0 && daysBeforeTarget <= LOAD_HISTORY_MAX_DAYS;
                    if (match.loadReusable() && loadRecent
                            && sample.loadValue() != null && sample.loadValue().compareTo(BigDecimal.ZERO) > 0) {
                        loadKg = resolveVerifiedLoadKg(sample.loadValue(), sample.loadUnit());
                    }
                } else {
                    if (ex.targetRepsMin() != null && ex.targetRepsMin() > 0) {
                        kind = "reps";
                        count = ex.targetRepsMin();
                    } else if (ex.durationSeconds() != null && ex.durationSeconds() > 0) {
                        kind = "seconds";
                        count = ex.durationSeconds();
                    }
                }

                return new HistoryMatch(performedDate, typicalTime, setsCount, kind, count, restSec, loadKg);
            }
        }
        return null;
    }

    private record ExerciseMatchResult(boolean matched, boolean loadReusable) {}

    private static boolean isUsableSetForHistory(WorkoutExecutionViews.SetView s) {
        if (s == null) return false;
        if (s.completionStatus() == null || s.completionStatus().isBlank()) return true;
        String status = s.completionStatus().trim().toUpperCase(Locale.ROOT);
        return "COMPLETED".equals(status) || "PARTIALLY_COMPLETED".equals(status);
    }

    private static String resolveVerifiedLoadKg(BigDecimal loadValue, WorkoutExecutionViews.UnitPresentation unit) {
        if (loadValue == null || loadValue.compareTo(BigDecimal.ZERO) <= 0) {
            return null;
        }
        if (unit == null || unit.code() == null || unit.code().isBlank()) {
            // Missing loadUnit must NEVER be defaulted to KG
            return null;
        }
        if (unit.dimension() != null && !unit.dimension().isBlank()
                && !"MASS".equalsIgnoreCase(unit.dimension().trim())) {
            return null;
        }
        String unitCode = unit.code().trim().toUpperCase(Locale.ROOT);
        if ("KG".equals(unitCode)) {
            return loadValue.stripTrailingZeros().toPlainString();
        }
        if ("LB".equals(unitCode) || "LBS".equals(unitCode)) {
            return loadValue.multiply(LB_TO_KG)
                    .setScale(1, RoundingMode.HALF_UP)
                    .stripTrailingZeros()
                    .toPlainString();
        }
        return null;
    }

    private static ExerciseMatchResult evaluateExerciseMatch(
            WorkoutExecutionViews.Exercise ex,
            String targetSource,
            String targetExId,
            String targetVarId,
            String targetNormName,
            String targetNormVariant
    ) {
        if (ex == null) return new ExerciseMatchResult(false, false);
        WorkoutExecutionViews.ExercisePresentation pres = ex.actualVariation() != null
                ? ex.actualVariation()
                : ex.prescribedVariation();
        if (pres == null) return new ExerciseMatchResult(false, false);

        if ("CATALOG".equalsIgnoreCase(targetSource) || targetExId != null) {
            if (targetExId == null) return new ExerciseMatchResult(false, false);
            String exIdStr = pres.canonicalExerciseId() != null
                    ? pres.canonicalExerciseId().toString()
                    : (pres.exerciseId() != null ? pres.exerciseId().toString() : null);
            String varIdStr = pres.variationId() != null ? pres.variationId().toString() : null;
            if (!targetExId.equals(exIdStr)) {
                return new ExerciseMatchResult(false, false);
            }
            // Same exercise: load is reusable ONLY when both variations are known and identical
            boolean exactVariation = targetVarId != null && varIdStr != null && targetVarId.equals(varIdStr);
            return new ExerciseMatchResult(true, exactVariation);
        }

        // CUSTOM: require clear, specific exercise name & variation identity before reusing load
        if (targetNormName == null || targetNormName.length() < 3 || GENERIC_CUSTOM_NAMES.contains(targetNormName)) {
            return new ExerciseMatchResult(false, false);
        }
        String exNorm = ExerciseCatalogMatcherService.normalizeExerciseText(pres.exerciseName());
        String varNorm = ExerciseCatalogMatcherService.normalizeExerciseText(pres.variationName());
        if (!targetNormName.equals(exNorm)) {
            return new ExerciseMatchResult(false, false);
        }
        boolean hasTargetVariant = targetNormVariant != null && !targetNormVariant.isEmpty();
        boolean hasHistoryVariant = (varNorm != null && !varNorm.isEmpty()) || pres.variationId() != null;
        if (hasTargetVariant) {
            boolean variantMatches = varNorm != null && targetNormVariant.equals(varNorm);
            return new ExerciseMatchResult(true, variantMatches);
        }
        // Target CUSTOM has no variantLabel: do not reuse load if history belongs to a specific variation
        return new ExerciseMatchResult(true, !hasHistoryVariant);
    }

    private boolean hasLongInactivity(UUID actorId, UUID studentId, LocalDate targetDate, ZoneId zone) {
        ProgressEngineQuery pq = progressQueryProvider != null ? progressQueryProvider.getIfAvailable() : null;
        if (pq == null || actorId == null || studentId == null) return false;
        try {
            LocalDate toDate = targetDate != null ? targetDate : LocalDate.now(zone);
            LocalDate fromDate = toDate.minusDays(28);
            ProgressEngineQuery.ProgressSnapshot snap = pq.query(
                    actorId, studentId, Set.of(), fromDate, toDate, zone, Instant.now());
            if (snap != null && snap.continuity() != null && snap.continuity().state() != null) {
                String state = snap.continuity().state().name();
                return state.contains("DETRAIN") || state.contains("INACTIV");
            }
        } catch (RuntimeException ignored) {
            // Optional signal
        }
        return false;
    }

    private StudentProfile loadProfileSafe(UUID studentId) {
        GetStudentProfileUseCase sp = studentProfileProvider != null ? studentProfileProvider.getIfAvailable() : null;
        if (sp == null || studentId == null) return null;
        try {
            return sp.getStudentProfile(studentId);
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private FitnessGoal loadGoalSafe(UUID studentId) {
        GetCurrentFitnessGoalUseCase gp = goalProvider != null ? goalProvider.getIfAvailable() : null;
        if (gp == null || studentId == null) return null;
        try {
            return gp.getCurrentFitnessGoal(studentId).orElse(null);
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private static int defaultSetsFromProfileOrGoal(StudentProfile profile, FitnessGoal goal) {
        if (hasObjective(goal, "STRENGTH") || (profile != null && profile.trainingExperienceLevel() == TrainingExperienceLevel.ADVANCED)) {
            return 4;
        }
        return 3;
    }

    private static int defaultRepsFromProfileOrGoal(StudentProfile profile, FitnessGoal goal) {
        if (hasObjective(goal, "STRENGTH")) return 6;
        if (hasObjective(goal, "ENDURANCE")) return 15;
        if (profile != null && profile.trainingExperienceLevel() == TrainingExperienceLevel.BEGINNER) return 12;
        return 10;
    }

    private static int defaultRestFromProfileOrGoal(StudentProfile profile, FitnessGoal goal) {
        if (hasObjective(goal, "STRENGTH")) return 120;
        if (hasObjective(goal, "ENDURANCE")) return 45;
        if (profile != null && profile.trainingExperienceLevel() == TrainingExperienceLevel.BEGINNER) return 60;
        return 90;
    }

    private static boolean hasObjective(FitnessGoal goal, String keyword) {
        if (goal == null || goal.currentVersion() == null || goal.currentVersion().objectives() == null) {
            return false;
        }
        for (GoalObjective obj : goal.currentVersion().objectives()) {
            if (obj != null && obj.goalTypeCode() != null
                    && obj.goalTypeCode().toUpperCase(Locale.ROOT).contains(keyword)) {
                return true;
            }
        }
        return false;
    }

    private static String extractTime(String msg) {
        Matcher colon = TIME_COLON.matcher(msg);
        if (colon.find()) {
            int h = Integer.parseInt(colon.group(1));
            int m = Integer.parseInt(colon.group(2));
            return String.format(Locale.ROOT, "%02d:%02d", h, m);
        }
        Matcher hMatch = TIME_H.matcher(msg);
        if (hMatch.find()) {
            int h = Integer.parseInt(hMatch.group(1));
            int m = hMatch.group(2) != null ? Integer.parseInt(hMatch.group(2)) : 0;
            return String.format(Locale.ROOT, "%02d:%02d", h, m);
        }
        return null;
    }

    private static boolean isValidHhMm(String s) {
        return s.matches("([01][0-9]|2[0-3]):[0-5][0-9]");
    }

    private static String formatHhMm(LocalTime t) {
        return String.format(Locale.ROOT, "%02d:%02d", t.getHour(), t.getMinute());
    }

    private static Integer safeParseInt(String s, int min, int max) {
        try {
            int v = Integer.parseInt(s);
            return (v >= min && v <= max) ? v : null;
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private static String str(Object o) {
        if (o == null) return null;
        String s = String.valueOf(o).trim();
        return s.isEmpty() || "null".equals(s) ? null : s;
    }
}
