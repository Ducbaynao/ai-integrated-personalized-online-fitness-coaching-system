package com.fitnesscoaching.platform.modules.workout.application.service;

import com.fitnesscoaching.platform.modules.audit.AuditRecord;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionMealPlanReferencePort;
import com.fitnesscoaching.platform.modules.audit.AuditService;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerTemplateCommandPort;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleChangeUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutPlanPersistencePort;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutScheduleCalendarReadPort;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonInclude;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.IntStream;

/** Calendar designs are separate from executable Workout occurrences and actual logs. */
@Service
@Transactional
public class MonthlyPlannerService implements MonthlyPlannerReadPort, MonthlyPlannerTemplateCommandPort {
    public record Exercise(
            String id,
            String name,
            String sets,
            String kind,
            String count,
            String load,
            String time,
            String source,
            String itemId,
            Integer order,
            String catalogVariationId,
            String variantLabel,
            String loadUnit,
            String loadGuidance,
            Integer restSeconds,
            String notes,
            Map<String, String> parameterSources,
            String sessionId
    ) {
        public Exercise(String id,
            String name,
            String sets,
            String kind,
            String count,
            String load,
            String time,
            String source,
            String itemId,
            Integer order,
            String catalogVariationId,
            String variantLabel,
            String loadUnit,
            String loadGuidance,
            Integer restSeconds,
            String notes,
            Map<String, String> parameterSources) {
            this(id, name, sets, kind, count, load, time, source, itemId, order, catalogVariationId, variantLabel, loadUnit, loadGuidance, restSeconds, notes, parameterSources, null);
        }

        @JsonCreator
        public Exercise {
            if (id == null) id = "";
            if (sets == null) sets = "";
            if (kind == null || kind.isBlank()) kind = "reps";
            if (count == null) count = "";
            if (load == null) load = "";
            if (time == null) time = "";
            if (source == null) source = "CATALOG";
            if (itemId == null) itemId = "";
            if (catalogVariationId != null && catalogVariationId.isBlank()) catalogVariationId = null;
            if (variantLabel != null && variantLabel.isBlank()) variantLabel = null;
            if (loadUnit != null && loadUnit.isBlank()) loadUnit = null;
            if (loadGuidance != null && loadGuidance.isBlank()) loadGuidance = null;
            if (notes != null && notes.isBlank()) notes = null;
            if (parameterSources != null) {
                parameterSources = Map.copyOf(parameterSources);
            }
        }
        public Exercise(String id, String name, String sets, String kind, String count, String load, String time, String source, String itemId, Integer order) {
            this(id, name, sets, kind, count, load, time, source, itemId, order,
                    null, null, null, null, null, null, null);
        }
        public Exercise(String id, String name, String sets, String kind, String count, String load, String time, String source) {
            this(id, name, sets, kind, count, load, time, source, "", null,
                    null, null, null, null, null, null, null);
        }
    }
    public record Meal(String name, String food, String time, String kcal, String itemId, Integer order,
                       @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
                       String suggestedTime,
                       @JsonInclude(JsonInclude.Include.NON_NULL) List<MealItem> items,
                       @JsonInclude(JsonInclude.Include.NON_NULL) String mealType) {
        public Meal(String name, String food, String time, String kcal, String itemId, Integer order, String suggestion) {
            this(name, food, time, kcal, itemId, order, suggestion, null, null);
        }
        public Meal(String name, String food, String time, String kcal, String itemId, Integer order) {
            this(name, food, time, kcal, itemId, order, null);
        }

        @JsonCreator
        public Meal {
            if (name == null) name = "";
            if (food == null) food = "";
            if (time == null) time = "";
            if (kcal == null) kcal = "";
            if (itemId == null) itemId = "";
        }
        public Meal(String name, String food, String time, String kcal) {
            this(name, food, time, kcal, "", null);
        }
    }
    public record Day(String title, String workoutTime, List<Exercise> exercises, List<Meal> meals, Map<String, Object> nutritionDay,
                      @JsonInclude(JsonInclude.Include.NON_EMPTY) List<WorkoutSession> workoutSessions) {
        public Day(String title, String workoutTime, List<Exercise> exercises, List<Meal> meals, Map<String,Object> nutritionDay) {
            this(title, workoutTime, exercises, meals, nutritionDay, null);
        }
        public List<WorkoutSession> sessionsFor(List<Exercise> rows) {
            return workoutSessions.stream().filter(s -> rows.stream().anyMatch(e -> s.id().equals(e.sessionId()))).toList();
        }
        public int minutes(Exercise row) {
            return workoutSessions.stream().filter(s -> s.id().equals(row.sessionId()))
                    .mapToInt(WorkoutSession::durationMinutes).findFirst().orElse(0);
        }
        public Day(String title, String workoutTime, List<Exercise> exercises, List<Meal> meals) {
            this(title, workoutTime, exercises, meals, null);
        }
        @JsonCreator
        public Day {
            if (workoutSessions == null) workoutSessions = List.of();
            if (title == null) title = "";
            if (workoutTime == null) workoutTime = "";
            if (exercises == null) exercises = List.of();
            if (meals == null) meals = List.of();
            meals = withSourceMealTimes(meals, nutritionDay);
            nutritionDay = withRecordedMealTimes(nutritionDay, meals);
        }
    }
    @SuppressWarnings("unchecked")
    private static Day resolveMealHours(Day day, boolean confirm) {
        if (day.meals().stream().noneMatch(m -> m.time().isBlank())) return day;
        Map<String, Map<String, Object>> rich = new HashMap<>();
        if (day.nutritionDay() != null && day.nutritionDay().get("meals") instanceof List<?> raw) {
            for (int i = 0; i < raw.size(); i++) {
                var row = (Map<String, Object>) raw.get(i);
                rich.put(String.valueOf(row.getOrDefault("mealId", "meal-" + i)), row);
            }
        }
        List<Map<String, Object>> source = new ArrayList<>();
        for (Meal meal : day.meals()) {
            var row = new LinkedHashMap<>(rich.getOrDefault(meal.itemId(), Map.of()));
            row.putIfAbsent("mealSlot", meal.name());
            row.put("time", meal.time());
            source.add(row);
        }
        var reserved = new java.util.HashSet<String>();
        for (Exercise exercise : day.exercises()) reserved.add(exercise.time());
        reserved.add(day.workoutTime());
        var suggestions = com.fitnesscoaching.platform.modules.nutrition.MealTimeSuggestions.aroundWorkouts(source, reserved);
        List<Meal> resolved = new ArrayList<>();
        for (Meal meal : day.meals()) {
            var row = suggestions.get(resolved.size()); // same input sequence, never sorted
            String suggestion = (String) row.get("suggestedTime");
            resolved.add(meal.time().isBlank() ? new Meal(meal.name(), meal.food(), confirm ? suggestion : "",
                    meal.kcal(), meal.itemId(), meal.order(), confirm ? null : suggestion, meal.items(), meal.mealType()) : meal);
        }
        return new Day(day.title(), day.workoutTime(), day.exercises(), resolved, day.nutritionDay(), day.workoutSessions());
    }

    private static List<Meal> withSourceMealTimes(List<Meal> meals, Map<String, Object> rich) {
        if (rich == null || !(rich.get("meals") instanceof List<?> raw)) return meals;
        Map<String, String> times = new HashMap<>();
        for (int i = 0; i < raw.size(); i++) if (raw.get(i) instanceof Map<?, ?> meal) {
            String id = meal.get("mealId") instanceof String s && !s.isBlank() ? s : "meal-" + i;
            if (meal.get("time") instanceof String t && !t.isBlank() && time(t)) times.put(id, t);
        }
        return meals.stream().map(m -> m.time().isBlank() && times.containsKey(m.itemId())
                ? new Meal(m.name(), m.food(), times.get(m.itemId()), m.kcal(), m.itemId(), m.order(), null, m.items(), m.mealType()) : m).toList();
    }
    @SuppressWarnings("unchecked")
    private static Map<String, Object> withRecordedMealTimes(Map<String, Object> rich, List<Meal> meals) {
        if (rich == null || !(rich.get("meals") instanceof List<?> raw)) return rich;
        Map<String, Meal> byId = new HashMap<>();
        for (Meal meal : meals) if (meal.itemId() != null && !meal.itemId().isBlank()) {
            require(byId.putIfAbsent(meal.itemId(), meal) == null, "Định danh bữa ăn bị trùng.");
        }
        List<Map<String, Object>> updated = new ArrayList<>();
        for (int i = 0; i < raw.size(); i++) {
            var meal = (Map<String, Object>) raw.get(i);
            String id = meal.get("mealId") instanceof String s && !s.isBlank() ? s : "meal-" + i;
            Meal recorded = byId.get(id);
            if (recorded != null && !Objects.equals(recorded.time(), meal.getOrDefault("time", ""))) {
                var changed = new LinkedHashMap<>(meal);
                changed.put("mealId", id);
                changed.put("timeStatus", recorded.time().equals(changed.remove("suggestedTime")) ? "CONFIRMED" : "EDITED");
                if (recorded.time().isBlank()) changed.remove("time"); else changed.put("time", recorded.time());
                updated.add(changed);
            } else updated.add(meal);
        }
        var result = new LinkedHashMap<>(rich); result.put("meals", updated); return result;
    }
    public record Days(Map<String, Day> days) {}
    public record Template(
            UUID id,
            String name,
            long version,
            Map<String, Day> days,
            Integer schemaVersion,
            String templateKind,
            LocalDate startDate,
            LocalDate endExclusive,
            String timezone,
            Map<String, Object> sourceMetadata,
            String librarySource
    ) {
        public Template(UUID id, String name, long version, Map<String, Day> days, Integer schemaVersion, String templateKind, LocalDate startDate, LocalDate endExclusive, String timezone, Map<String, Object> sourceMetadata) {
            this(id, name, version, days, schemaVersion, templateKind, startDate, endExclusive, timezone, sourceMetadata, null);
        }
        public Template(UUID id, String name, long version, Map<String, Day> days) {
            this(id, name, version, days, 1, "LEGACY_30_DAY", null, null, null, null);
        }
    }
    public record ProgramPeriod(UUID selectionId, String name, LocalDate start, LocalDate endExclusive) {}
    public record CancelSelection(UUID selectionId, long expectedSelectionVersion, String commandKey) {}
    public record ActiveSelection(
            boolean active,
            UUID selectionId,
            long selectionVersion,
            UUID templateId,
            String templateName,
            long templateVersion,
            Long currentTemplateVersion,
            String templateKind,
            LocalDate appliedStartDate,
            LocalDate appliedEndExclusive,
            String appliedTimezone,
            Instant appliedAt,
            boolean templateModifiedAfterApply,
            boolean calendarModifiedAfterApply,
            String syncStatus,
            List<ProgramPeriod> periods
    ) {
        public static ActiveSelection none() { return none(List.of()); }
        static ActiveSelection none(List<ProgramPeriod> periods) {
            return new ActiveSelection(
                    false, null, 0L, null, null, 0L, null, null,
                    null, null, null, null, false, false, "NONE", periods
            );
        }
    }
    public record Month(
            String month,
            long version,
            Map<String, Day> days,
            boolean replacesMonth,
            UUID sourceTemplateId,
            Long sourceTemplateVersion,
            UUID selectionId,
            List<String> replacedDays,
            ActiveSelection activeSelection,
            List<Month> appliedMonths,
            List<String> replacedWorkoutDays
    ) {
        @JsonCreator
        public Month {
            if (days == null) days = Map.of();
            if (replacedDays == null) replacedDays = List.of();
        }
        public Month(String month, long version, Map<String, Day> days, boolean replacesMonth, UUID sourceTemplateId,
                     Long sourceTemplateVersion, UUID selectionId, List<String> replacedDays, ActiveSelection activeSelection, List<Month> appliedMonths) {
            this(month, version, days, replacesMonth, sourceTemplateId, sourceTemplateVersion, selectionId, replacedDays, activeSelection, appliedMonths, null);
        }
        public Month(String month, long version, Map<String, Day> days, boolean replacesMonth, UUID sourceTemplateId) {
            this(month, version, days, replacesMonth, sourceTemplateId, null, null, List.of(), null, null);
        }
        public Month(String month, long version, Map<String, Day> days, boolean replacesMonth) {
            this(month, version, days, replacesMonth, null, null, null, List.of(), null, null);
        }
    }
    public record SaveTemplate(
            String name,
            long expectedVersion,
            Map<String, Day> days,
            String commandKey,
            Integer schemaVersion,
            String templateKind,
            LocalDate startDate,
            LocalDate endExclusive,
            String timezone,
            Map<String, Object> sourceMetadata
    ) {
        public SaveTemplate(String name, long expectedVersion, Map<String, Day> days, String commandKey) {
            this(name, expectedVersion, days, commandKey, null, null, null, null, null, null);
        }
    }
    public record SaveMonth(long expectedVersion, Map<String, Day> days, String commandKey) {}
    public record CalendarChange(String month, long expectedVersion, Map<String, Day> days) {}
    public record SaveCalendars(List<CalendarChange> calendars, String commandKey) {}
    public record Calendars(List<Month> calendars) {}
    public record Apply(
            long expectedVersion,
            long templateVersion,
            String month,
            String timezone,
            String commandKey,
            Long expectedSelectionVersion,
            Map<String, Long> expectedMonthVersions,
            String scopeMode,
            LocalDate startDate,
            Boolean replaceConfirmed,
            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
            Boolean useSuggestedTimes,
            @JsonInclude(JsonInclude.Include.NON_NULL) String previewToken,
            @JsonInclude(JsonInclude.Include.NON_NULL) Boolean savePersonalCopy
    ) {
        public Apply(long version, long templateVersion, String month, String zone, String key, Long selection,
                     Map<String, Long> versions, String scope, LocalDate start, Boolean confirmed, Boolean suggested) {
            this(version, templateVersion, month, zone, key, selection, versions, scope, start, confirmed, suggested, null, null);
        }
        public Apply(long expectedVersion, long templateVersion, String month, String timezone, String commandKey,
                     Long expectedSelectionVersion, Map<String, Long> expectedMonthVersions, String scopeMode,
                     LocalDate startDate, Boolean replaceConfirmed) {
            this(expectedVersion, templateVersion, month, timezone, commandKey, expectedSelectionVersion,
                    expectedMonthVersions, scopeMode, startDate, replaceConfirmed, null);
        }
        @JsonCreator
        public Apply {
        }
        public Apply(long expectedVersion, long templateVersion, String month, String timezone, String commandKey, Long expectedSelectionVersion, Map<String, Long> expectedMonthVersions, String scopeMode) {
            this(expectedVersion, templateVersion, month, timezone, commandKey, expectedSelectionVersion, expectedMonthVersions, scopeMode, null, null);
        }
        public Apply(long expectedVersion, long templateVersion, String month, String timezone, String commandKey,
                     Long expectedSelectionVersion, Map<String, Long> expectedMonthVersions) {
            this(expectedVersion, templateVersion, month, timezone, commandKey, expectedSelectionVersion, expectedMonthVersions, null);
        }
        public Apply(long expectedVersion, long templateVersion, String month, String timezone, String commandKey) {
            this(expectedVersion, templateVersion, month, timezone, commandKey, null, null, null);
        }
    }

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final CurrentUserQuery users;
    private final CurrentCoachingContextQuery contexts;
    private final Clock clock;
    private final ExerciseCatalogUseCase exercises;
    private final WorkoutPlanPersistencePort workoutPlans;
    private final WorkoutScheduleCalendarReadPort calendar;
    private final WorkoutScheduleChangeUseCase scheduleChanges;
    private final int datedPlannerMaxDays;
    private final boolean datedPlannerApplyEnabled;
    private final AuditService audit;
    @Autowired private WorkoutPlanAccessPolicy plannerAccess;
    @Autowired private NutritionMealPlanReferencePort mealPlanReferences;

    public MonthlyPlannerService(JdbcTemplate jdbc, ObjectMapper mapper, CurrentUserQuery users,
            CurrentCoachingContextQuery contexts, Clock clock, WorkoutPlanPersistencePort workoutPlans,
            WorkoutScheduleCalendarReadPort calendar, WorkoutScheduleChangeUseCase scheduleChanges, ExerciseCatalogUseCase exercises) {
        this(jdbc, mapper, users, contexts, clock, workoutPlans, calendar, scheduleChanges, exercises, 90, true, null);
    }

    public MonthlyPlannerService(JdbcTemplate jdbc, ObjectMapper mapper, CurrentUserQuery users,
            CurrentCoachingContextQuery contexts, Clock clock, WorkoutPlanPersistencePort workoutPlans,
            WorkoutScheduleCalendarReadPort calendar, WorkoutScheduleChangeUseCase scheduleChanges, ExerciseCatalogUseCase exercises,
            int datedPlannerMaxDays) {
        this(jdbc, mapper, users, contexts, clock, workoutPlans, calendar, scheduleChanges, exercises, datedPlannerMaxDays, true, null);
    }

    public MonthlyPlannerService(JdbcTemplate jdbc, ObjectMapper mapper, CurrentUserQuery users,
            CurrentCoachingContextQuery contexts, Clock clock, WorkoutPlanPersistencePort workoutPlans,
            WorkoutScheduleCalendarReadPort calendar, WorkoutScheduleChangeUseCase scheduleChanges, ExerciseCatalogUseCase exercises,
            int datedPlannerMaxDays, AuditService audit) {
        this(jdbc, mapper, users, contexts, clock, workoutPlans, calendar, scheduleChanges, exercises, datedPlannerMaxDays, true, audit);
    }

    @Autowired
    public MonthlyPlannerService(JdbcTemplate jdbc, ObjectMapper mapper, CurrentUserQuery users,
            CurrentCoachingContextQuery contexts, Clock clock, WorkoutPlanPersistencePort workoutPlans,
            WorkoutScheduleCalendarReadPort calendar, WorkoutScheduleChangeUseCase scheduleChanges, ExerciseCatalogUseCase exercises,
            @Value("${ai.workflow.dated-planner-max-days:90}") int datedPlannerMaxDays,
            @Value("${ai.workflow.dated-planner-apply-enabled:false}") boolean datedPlannerApplyEnabled,
            AuditService audit) {
        this.jdbc = jdbc; this.mapper = mapper; this.users = users; this.contexts = contexts; this.clock = clock;
        this.workoutPlans = workoutPlans; this.calendar = calendar; this.scheduleChanges = scheduleChanges;
        this.exercises = exercises;
        this.datedPlannerMaxDays = Math.max(1, datedPlannerMaxDays);
        this.datedPlannerApplyEnabled = datedPlannerApplyEnabled;
        this.audit = audit;
    }

    @Transactional(readOnly = true)
    public List<Template> templates(UUID actor) {
        return templates(actor, false);
    }

    @Transactional(readOnly = true)
    public List<Template> templates(UUID actor, boolean includeDated) {
        authorize(actor, false);
        String sql = includeDated
                ? "SELECT id,name,version,days::text,schema_version,template_kind,start_date,end_exclusive,timezone,source_metadata::text FROM fitness.monthly_planner_templates WHERE owner_id=? ORDER BY updated_at DESC,id"
                : "SELECT id,name,version,days::text,schema_version,template_kind,start_date,end_exclusive,timezone,source_metadata::text FROM fitness.monthly_planner_templates WHERE owner_id=? AND template_kind='LEGACY_30_DAY' ORDER BY updated_at DESC,id";
        return jdbc.query(sql, (rs, n) -> mapTemplateRow(rs), actor);
    }

    /** Owner-scoped source for an immutable chat share; recipients never read the owner's library. */
    @Transactional(readOnly = true)
    public Template templateForSharing(UUID actor, UUID id) {
        authorize(actor, false);
        var rows = jdbc.query(
                "SELECT id,name,version,days::text,schema_version,template_kind,start_date,end_exclusive,timezone,source_metadata::text FROM fitness.monthly_planner_templates WHERE owner_id=? AND id=?",
                (rs, n) -> mapTemplateRow(rs), actor, id);
        if (rows.isEmpty()) throw error(HttpStatus.NOT_FOUND, "Không tìm thấy giáo án.");
        return rows.getFirst();
    }

    private Template mapTemplateRow(java.sql.ResultSet rs) throws java.sql.SQLException {
        LocalDate startDate = rs.getObject(7, LocalDate.class);
        LocalDate endExclusive = rs.getObject(8, LocalDate.class);
        String sourceMetaJson = rs.getString(10);
        Map<String, Object> sourceMeta = sourceMetaJson != null
                ? mapper.readValue(sourceMetaJson, new TypeReference<Map<String, Object>>() {})
                : null;
        var displayDays = new TreeMap<>(readDays(rs.getString(4)));
        displayDays.replaceAll((key, day) -> resolveMealHours(day, false));
        return new Template(
                rs.getObject(1, UUID.class),
                rs.getString(2),
                rs.getLong(3),
                displayDays,
                rs.getInt(5),
                rs.getString(6),
                startDate,
                endExclusive,
                rs.getString(9),
                sourceMeta
        );
    }

    @Autowired
    private org.springframework.beans.factory.ObjectProvider<PersonalScheduleReplacementService> programs;

    public com.fitnesscoaching.platform.modules.workout.application.port.in.PersonalScheduleReplacementUseCase.Preview
            previewProgram(UUID student, UUID id, LocalDate start) {
        authorize(student,true);
        lock(student);
        return programs.getObject().previewProgram(student,id,start);
    }

    private static boolean received(Map<String,Object> meta) {
        return meta != null && meta.containsKey("receivedProposalId");
    }

    public Template saveTemplate(UUID actor, UUID id, SaveTemplate input) {
        require(input != null && !received(input.sourceMetadata()), "Hãy nhân bản giáo án của HLV trước khi sửa.");
        return persistTemplate(actor, id, input, false);
    }

    // Only authoritatively reconstructed programs and replacement copies can import open targets.
    Template saveSnapshot(UUID actor, UUID id, SaveTemplate input) {
        return persistTemplate(actor, id, input, true);
    }

    private Template persistTemplate(UUID actor, UUID id, SaveTemplate input, boolean snapshot) {
        authorize(actor, false); lock(actor);
        authorize(actor, false);
        String hash = hash(List.of("TEMPLATE", id, input));
        Template replay = replay(actor, input.commandKey(), hash, Template.class);
        if (replay != null) return replay;

        boolean isLegacyRequest = (input.schemaVersion() == null && input.templateKind() == null)
                || (Integer.valueOf(1).equals(input.schemaVersion()) && "LEGACY_30_DAY".equals(input.templateKind())
                    && input.startDate() == null && input.endExclusive() == null);
        String targetKind;
        int targetSchemaVersion;
        if (isLegacyRequest) {
            targetKind = "LEGACY_30_DAY";
            targetSchemaVersion = 1;
            validateDays(input.days(), 30, true);
        } else if ("DATED_RANGE".equalsIgnoreCase(input.templateKind())
                || Integer.valueOf(2).equals(input.schemaVersion())) {
            require(input.schemaVersion() == null || input.schemaVersion() == 2, "schemaVersion không hợp lệ cho DATED_RANGE.");
            require(input.templateKind() == null || "DATED_RANGE".equalsIgnoreCase(input.templateKind()), "templateKind không hợp lệ.");
            targetKind = "DATED_RANGE";
            targetSchemaVersion = 2;
            require(input.startDate() != null && input.endExclusive() != null && input.startDate().isBefore(input.endExclusive()),
                    "Khoảng ngày giáo án không hợp lệ.");
            long spanDays = ChronoUnit.DAYS.between(input.startDate(), input.endExclusive());
            require(spanDays >= 1 && spanDays <= datedPlannerMaxDays,
                    "Thời lượng giáo án vượt quá giới hạn cho phép (" + datedPlannerMaxDays + " ngày).");
            require(input.timezone() != null && ZoneId.getAvailableZoneIds().contains(input.timezone()),
                    "Múi giờ giáo án không hợp lệ.");
            validateDatedDays(input.days(), input.startDate(), input.endExclusive(), false, snapshot);
        } else {
            throw error(HttpStatus.BAD_REQUEST, "Loại giáo án không hợp lệ.");
        }

        validateReferences(input.days());
        require(input.name() != null && !input.name().isBlank() && input.name().length() <= 160, "Nhập tên giáo án.");
        List<Map<String, Object>> existingRows = jdbc.queryForList(
                "SELECT version, template_kind, source_metadata::text AS source_meta_json FROM fitness.monthly_planner_templates WHERE id=? AND owner_id=? FOR UPDATE",
                id, actor);
        long current = existingRows.isEmpty() ? 0 : ((Number) existingRows.getFirst().get("version")).longValue();
        Map<String, Object> existingSourceMeta = null;
        // First edit promotes the owned reference under the same UUID and version stream.
        // Both writers hold the same student planner lock. No read or Apply materializes a template.
        if (existingRows.isEmpty() && mealPlanReferences != null) {
            var reference = mealPlanReferences.findOwnedReference(actor, id);
            if (reference.isPresent()) {
                var origin = reference.get();
                conflict("DATED_RANGE".equals(targetKind) && origin.startDate().equals(input.startDate())
                        && origin.endExclusive().equals(input.endExclusive()) && origin.timezone().equals(input.timezone()),
                        "Khoảng ngày giáo án đã thay đổi.");
                current = origin.version();
                existingSourceMeta = Map.of("sourceReferenceId", id.toString(), "referenceVersion", current,
                        "sourceDraftId", origin.sourceDraftId().toString(), "sourceDraftRevision", origin.sourceDraftRevision(),
                        "provenance", origin.provenance());
            }
        }
        if (!existingRows.isEmpty()) {
            String existingKind = String.valueOf(existingRows.getFirst().get("template_kind"));
            if ("DATED_RANGE".equals(existingKind) && isLegacyRequest) {
                throw error(HttpStatus.CONFLICT, "Giáo án có mốc ngày không thể bị ghi đè bởi phiên bản cũ.");
            }
            if ("LEGACY_30_DAY".equals(existingKind) && "DATED_RANGE".equals(targetKind)) {
                throw error(HttpStatus.CONFLICT, "Mẫu 30 ngày không thể bị ghi đè bởi định dạng có mốc ngày.");
            }
            Object rawMeta = existingRows.getFirst().get("source_meta_json");
            if (rawMeta instanceof String metaStr && !metaStr.isBlank()) {
                existingSourceMeta = mapper.readValue(metaStr, new TypeReference<Map<String, Object>>() {});
            }
        }
        conflict(!received(existingSourceMeta), "Hãy nhân bản giáo án của HLV trước khi sửa.");
        conflict(current == input.expectedVersion(), "Giáo án đã thay đổi. Hãy tải lại.");
        if (current == 0 && !jdbc.query("SELECT id FROM fitness.monthly_planner_templates WHERE id=?", (rs,n) -> rs.getObject(1), id).isEmpty())
            throw error(HttpStatus.NOT_FOUND, "Không tìm thấy giáo án.");

        Map<String, Object> safeSourceMeta = existingSourceMeta == null && input.sourceMetadata() != null
                ? Map.copyOf(input.sourceMetadata())
                : existingSourceMeta;
        Template result = new Template(
                id,
                input.name().trim(),
                current + 1,
                Map.copyOf(input.days()),
                targetSchemaVersion,
                targetKind,
                "DATED_RANGE".equals(targetKind) ? input.startDate() : null,
                "DATED_RANGE".equals(targetKind) ? input.endExclusive() : null,
                "DATED_RANGE".equals(targetKind) ? input.timezone() : null,
                safeSourceMeta
        );
        String sourceMetaJson = safeSourceMeta != null ? json(safeSourceMeta) : null;
        int written = jdbc.update("""
            INSERT INTO fitness.monthly_planner_templates(
                id, owner_id, name, version, days, schema_version, template_kind, start_date, end_exclusive, timezone, source_metadata
            ) VALUES (?,?,?,?,?::jsonb,?,?,?,?,?,?::jsonb)
            ON CONFLICT(id) DO UPDATE SET
                name=excluded.name,
                version=excluded.version,
                days=excluded.days,
                schema_version=excluded.schema_version,
                template_kind=excluded.template_kind,
                start_date=excluded.start_date,
                end_exclusive=excluded.end_exclusive,
                timezone=excluded.timezone,
                source_metadata=excluded.source_metadata,
                updated_at=now()
            WHERE monthly_planner_templates.owner_id=excluded.owner_id
              AND monthly_planner_templates.version=excluded.version-1
            """,
                id, actor, result.name(), result.version(), json(new Days(result.days())),
                result.schemaVersion(), result.templateKind(),
                result.startDate(), result.endExclusive(), result.timezone(), sourceMetaJson);
        conflict(written == 1, "Giáo án đã thay đổi.");
        receipt(actor, input.commandKey(), hash, result);
        return result;
    }

    @Override
    public SavedTemplateResult saveDatedTemplate(SaveDatedTemplateCommand command) {
        if (command == null) {
            throw error(HttpStatus.BAD_REQUEST, "Dữ liệu lưu giáo án không hợp lệ.");
        }
        Map<String, Day> domainDays = new TreeMap<>();
        if (command.days() != null) {
            for (Map.Entry<String, PlannerDaySnapshot> entry : command.days().entrySet()) {
                PlannerDaySnapshot snap = entry.getValue();
                List<Exercise> exs = snap.exercises() == null ? List.of() : snap.exercises().stream()
                        .map(e -> new Exercise(
                                e.id(), e.name(), e.sets(), e.kind(), e.count(),
                                e.load(), e.time(), e.source(), e.itemId(), e.order(),
                                e.catalogVariationId(), e.variantLabel(), e.loadUnit(),
                                e.loadGuidance(), e.restSeconds(), e.notes(), e.parameterSources(), e.sessionId()))
                        .toList();
                List<Meal> mls = snap.meals() == null ? List.of() : snap.meals().stream()
                        .map(m -> new Meal(m.name(), m.food(), m.time(), m.kcal(), m.itemId(), m.order(), null, m.items(), m.mealType()))
                        .toList();
                if (snap.nutritionDay() != null) {
                    // Project AI meals by identity, retaining independent hand-written meals on the same date.
                    var projected = projectMeals(snap.nutritionDay());
                    var richIds = projected.stream().map(Meal::itemId).toList();
                    var merged = new ArrayList<>(projected);
                    mls.stream().filter(meal -> !richIds.contains(meal.itemId())).forEach(merged::add);
                    mls = merged;
                }
                domainDays.put(entry.getKey(), new Day(snap.title(), snap.workoutTime(), exs, mls,
                        snap.nutritionDay(), snap.workoutSessions()));
            }
        }
        Template saved = saveTemplate(command.actorId(), command.templateId(), new SaveTemplate(
                command.name(),
                command.expectedVersion(),
                domainDays,
                command.commandKey(),
                2,
                "DATED_RANGE",
                command.startDate(),
                command.endExclusive(),
                command.timezone(),
                command.sourceMetadata()
        ));
        return new SavedTemplateResult(
                saved.id(),
                saved.name(),
                saved.version(),
                saved.schemaVersion(),
                saved.templateKind(),
                saved.startDate(),
                saved.endExclusive(),
                saved.timezone()
        );
    }

    /** Current workout visibility only. No template, meal, selection or write capability crosses this boundary. */
    public Month studentWorkouts(UUID actor, UUID student, String month) {
        authorize(actor, false);
        plannerAccess.verifyCurrentTrainer(actor, student,
                com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel.VIEW);
        Month source = readMonth(student, parseMonth(month));
        Map<String, Day> workouts = new TreeMap<>();
        source.days().forEach((key, day) -> {
            if (!day.exercises().isEmpty()) {
                workouts.put(key, new Day("", day.workoutTime(), day.exercises(), List.of(), null, day.workoutSessions()));
            }
        });
        return new Month(month, source.version(), Map.copyOf(workouts), false);
    }

    @Transactional(readOnly = true)
    public Month month(UUID actor, String month) {
        authorize(actor, true);
        return readMonth(actor, parseMonth(month));
    }

    @Transactional(readOnly = true)
    public ActiveSelection activeSelection(UUID actor) {
        authorize(actor, true);
        var rows = jdbc.query("""
                SELECT s.id, s.selection_version, COALESCE(s.template_id,s.nutrition_plan_id), t.name AS template_name,
                       s.template_version, t.version AS current_template_version,
                       s.template_kind, s.applied_start_date, s.applied_end_exclusive,
                       s.applied_timezone, s.snapshot_days::text, s.applied_at
                FROM fitness.monthly_planner_selections s
                LEFT JOIN fitness.monthly_planner_templates t
                  ON t.id = COALESCE(s.template_id,s.nutrition_plan_id) AND t.owner_id = s.student_id
                WHERE s.student_id = ? AND s.status = 'ACTIVE'
                """, (rs, n) -> new ActiveSelectionRow(
                rs.getObject(1, UUID.class),
                rs.getLong(2),
                rs.getObject(3, UUID.class),
                rs.getString(4),
                rs.getLong(5),
                rs.getObject(6) != null ? rs.getLong(6) : null,
                rs.getString(7),
                rs.getObject(8, LocalDate.class),
                rs.getObject(9, LocalDate.class),
                rs.getString(10),
                readDays(rs.getString(11)),
                rs.getTimestamp(12).toInstant()
        ), actor);
        if (rows.isEmpty()) {
            return ActiveSelection.none(programPeriods(actor));
        }
        ActiveSelectionRow row = rows.getFirst();
        if (row.templateName() == null && mealPlanReferences != null) {
            var reference = mealPlanReferences.findOwnedReference(actor, row.templateId());
            if (reference.isPresent()) {
                var ref = reference.get();
                row = new ActiveSelectionRow(row.id(), row.selectionVersion(), row.templateId(), ref.title(),
                        row.templateVersion(), ref.version(), row.templateKind(), row.appliedStartDate(),
                        row.appliedEndExclusive(), row.appliedTimezone(), row.snapshotDays(), row.appliedAt());
            }
        }
        boolean templateModified = row.currentTemplateVersion() == null
                || !row.currentTemplateVersion().equals(row.templateVersion());
        boolean calendarModified = hasCalendarDiverged(actor, row);
        String syncStatus;
        if (templateModified && calendarModified) {
            syncStatus = "OUT_OF_SYNC";
        } else if (templateModified) {
            syncStatus = "TEMPLATE_UPDATED";
        } else if (calendarModified) {
            syncStatus = "CALENDAR_MODIFIED";
        } else {
            syncStatus = "IN_SYNC";
        }
        return new ActiveSelection(
                true,
                row.id(),
                row.selectionVersion(),
                row.templateId(),
                row.templateName(),
                row.templateVersion(),
                row.currentTemplateVersion(),
                row.templateKind(),
                row.appliedStartDate(),
                row.appliedEndExclusive(),
                row.appliedTimezone(),
                row.appliedAt(),
                templateModified,
                calendarModified,
                syncStatus, programPeriods(actor)
        );
    }

    private List<ProgramPeriod> programPeriods(UUID actor) {
        var zone = ZoneId.of(users.findCurrentUserById(actor).orElseThrow().timezone());
        // A cancelled choice still limits earlier periods. Filtering it out before computing
        // the boundaries would erroneously bring back the old program after cancellation.
        return jdbc.query("""
                WITH periods AS (
                    SELECT s.*, least(applied_end_exclusive, min(applied_start_date) OVER (
                        ORDER BY selection_version DESC ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                    )) AS effective_end
                    FROM fitness.monthly_planner_selections s WHERE student_id=?
                )
                SELECT p.id, coalesce(t.name, CASE WHEN p.nutrition_plan_id IS NULL THEN 'Giáo án' ELSE 'Thực đơn' END),
                       p.applied_start_date, p.effective_end
                FROM periods p LEFT JOIN fitness.monthly_planner_templates t
                    ON t.owner_id=p.student_id AND t.id=p.template_id
                WHERE p.effective_end>? AND p.effective_end>p.applied_start_date
                  AND (p.status='ACTIVE' OR p.superseded_by_selection_id IS NOT NULL)
                ORDER BY p.applied_start_date
                """, (rs,i) -> new ProgramPeriod(rs.getObject(1,UUID.class),rs.getString(2),
                rs.getObject(3,LocalDate.class),rs.getObject(4,LocalDate.class)),actor,LocalDate.now(clock.withZone(zone)));
    }

    public ActiveSelection cancelSelection(UUID actor, CancelSelection input) {
        authorize(actor, true);
        var zone = lockForReplacement(actor);
        authorize(actor, true);
        contexts.findEffectiveContext(actor, true);
        require(input != null && input.selectionId()!=null, "Chọn giáo án cần hủy.");
        var digest = hash(List.of("CANCEL_SELECTION",input));
        var replay = replay(actor,input.commandKey(),digest,ActiveSelection.class);
        if (replay != null) return replay;
        var selected = activeSelection(actor);
        conflict(input.selectionId().equals(selected.selectionId())
                && input.expectedSelectionVersion()==selected.selectionVersion(), "Lựa chọn đã thay đổi. Tải lại kho giáo án.");
        var start = selected.appliedStartDate();
        conflict(start.isAfter(LocalDate.now(clock.withZone(zone))), "Chỉ hủy được giáo án chưa đến ngày bắt đầu.");
        var ids = calendar.selectedProgramOccurrences(actor, selected.selectionId());
        for (UUID id : ids) {
            var row = calendar.findOccurrence(id);
            conflict(row != null && actor.equals(row.studentId()) && "SCHEDULED".equals(row.status())
                    && !row.plannedStartAt().isBefore(start.atStartOfDay(zone).toInstant())
                    && row.executionStartedAt()==null && !calendar.isAppointmentLinked(id),
                    "Có buổi cần giữ. Không thể hủy giáo án này.");
            replaceOccurrence(actor,row,null,zone,input.commandKey(),"Hủy giáo án sắp áp dụng");
        }
        jdbc.update("""
                UPDATE fitness.monthly_planner_selections SET status='SUPERSEDED', superseded_at=?
                WHERE id=? AND student_id=? AND status='ACTIVE'
                """, Timestamp.from(clock.instant()),input.selectionId(),actor);
        removeOriginalItems(actor,start,Map.of(),input.selectionId());
        var result = activeSelection(actor);
        receipt(actor,input.commandKey(),digest,result);
        return result;
    }

    private record ActiveSelectionRow(
            UUID id,
            long selectionVersion,
            UUID templateId,
            String templateName,
            long templateVersion,
            Long currentTemplateVersion,
            String templateKind,
            LocalDate appliedStartDate,
            LocalDate appliedEndExclusive,
            String appliedTimezone,
            Map<String, Day> snapshotDays,
            Instant appliedAt
    ) {}

    public Month saveMonth(UUID actor, String month, SaveMonth input) {
        authorize(actor, true); lock(actor);
        authorize(actor, true);
        var target = parseMonth(month);
        String hash = hash(List.of("MONTH", month, input));
        Month replay = replay(actor, input.commandKey(), hash, Month.class);
        if (replay != null) return replay;
        validateDays(input.days(), target.lengthOfMonth(), false);
        validateReferences(input.days());
        Month current = readMonth(actor, target);
        conflict(current.version() == input.expectedVersion(), "Lịch đã thay đổi. Hãy tải lại trước khi lưu.");
        // Serialize with period changes. A coach does not own the personal calendar.
        contexts.findEffectiveContext(actor, true);
        var user = users.findCurrentUserById(actor).orElseThrow();
        ZoneId zone = ZoneId.of(user.timezone());
        return commitMonths(actor, zone, List.of(new PendingMonth(target, current, input, hash))).getFirst();
    }

    private record PendingMonth(YearMonth month, Month current, SaveMonth input, String digest) {}

    // JSON.stringify on mobile sends 100.0 as 100. Jackson reads those as
    // different Number types inside untyped nutrition maps. Keep the stored
    // snapshot when only the representation changed, including nested items.
    private static boolean sameNutritionValue(Object stored, Object incoming) {
        if (Objects.equals(stored, incoming)) return true;
        if (stored instanceof Number a && incoming instanceof Number b) {
            if (!Double.isFinite(a.doubleValue()) || !Double.isFinite(b.doubleValue())) return false;
            return new java.math.BigDecimal(a.toString()).compareTo(new java.math.BigDecimal(b.toString())) == 0;
        }
        if (stored instanceof Map<?, ?> a && incoming instanceof Map<?, ?> b) {
            return a.keySet().equals(b.keySet())
                    && a.entrySet().stream().allMatch(e -> sameNutritionValue(e.getValue(), b.get(e.getKey())));
        }
        if (stored instanceof List<?> a && incoming instanceof List<?> b) {
            if (a.size() != b.size()) return false;
            for (int i = 0; i < a.size(); i++) if (!sameNutritionValue(a.get(i), b.get(i))) return false;
            return true;
        }
        return false;
    }

    private static Map<String, Day> preserveNutrition(Month current, Map<String, Day> incoming) {
        var days = new LinkedHashMap<>(incoming);
        days.replaceAll((key, day) -> {
            Day saved = current.days().get(key);
            if (saved == null || Objects.equals(saved.nutritionDay(), day.nutritionDay())
                    || !sameNutritionValue(saved.nutritionDay(), day.nutritionDay())) return day;
            return new Day(day.title(), day.workoutTime(), day.exercises(), day.meals(),
                    saved.nutritionDay(), day.workoutSessions());
        });
        return days;
    }

    private static SortedSet<Integer> changedDays(Month current, Map<String, Day> next) {
        var keys = new HashSet<>(current.days().keySet());
        keys.addAll(next.keySet());
        SortedSet<Integer> changed = new TreeSet<>();
        for (String key : keys) {
            if (!Objects.equals(current.days().get(key), next.get(key))) changed.add(Integer.parseInt(key));
        }
        return changed;
    }

    private List<Month> commitMonths(UUID actor, ZoneId zone, List<PendingMonth> pending) {
        for (PendingMonth plan : pending.stream().sorted(Comparator.comparing(PendingMonth::month)).toList()) {
            var days = plan.input().days();
            var changed = changedDays(plan.current(), days);
            var workoutChanges = new HashSet<Integer>();
            Day empty = new Day("", "", List.of(), List.of());
            for (int day : changed) {
                String key = String.valueOf(day);
                Day before = plan.current().days().getOrDefault(key, empty);
                Day after = days.getOrDefault(key, empty);
                if (!before.exercises().equals(after.exercises()) || !before.workoutTime().equals(after.workoutTime())
                        || !before.workoutSessions().equals(after.workoutSessions()))
                    workoutChanges.add(day);
            }
            for (int number : workoutChanges) {
                var date = plan.month().atDay(number);
                if (!date.isAfter(LocalDate.now(clock.withZone(zone)))) {
                    var before = plan.current().days().get(String.valueOf(number));
                    if (before != null) protectCheckins(actor, date, before, days.get(String.valueOf(number)));
                }
            }
            if (!workoutChanges.isEmpty())
                checkWorkoutTimes(actor, plan.month(), zone, workoutChanges, days);
        }
        var saved = new ArrayList<Month>();
        for (PendingMonth plan : pending) {
            Month result = writeMonth(actor, plan.month(), plan.current().version() + 1, plan.input().days(),
                    null, null, null, null, plan.current().replacesMonth());
            receipt(actor, plan.input().commandKey(), plan.digest(), result);
            saved.add(result);
        }
        return List.copyOf(saved);
    }

    /** A cross-month drag is one transaction, including cancellation and both revisions. */
    public Calendars saveCalendars(UUID actor, SaveCalendars input) {
        authorize(actor, true); lock(actor); authorize(actor, true);
        String digest = hash(List.of("CALENDARS", input));
        Calendars replay = replay(actor, input.commandKey(), digest, Calendars.class);
        if (replay != null) return replay;
        // Serialize with period changes. A coach does not own the personal calendar.
        contexts.findEffectiveContext(actor, true);
        require(input.calendars() != null && !input.calendars().isEmpty() && input.calendars().size() <= 2, "Chọn một hoặc hai tháng.");
        var seen = new HashSet<YearMonth>();
        var currents = new LinkedHashMap<YearMonth, Month>();
        var normalized = new LinkedHashMap<YearMonth, Map<String, Day>>();
        ZoneId zone = ZoneId.of(users.findCurrentUserById(actor).orElseThrow().timezone());
        LocalDate today = LocalDate.now(clock.withZone(zone));
        for (CalendarChange change : input.calendars()) {
            require(change != null, "Tháng không hợp lệ.");
            YearMonth month = parseMonth(change.month());
            require(seen.add(month), "Tháng bị trùng.");
            validateDays(change.days(), month.lengthOfMonth(), false);
            Month current = readMonth(actor, month);
            conflict(current.version() == change.expectedVersion(), "Lịch đã thay đổi. Hãy tải lại trước khi lưu.");
            var days = preserveNutrition(current, change.days());
            normalized.put(month, days);
            for (int day : changedDays(current, days)) {
                require(!month.atDay(day).isBefore(today), "Không thể thay đổi kế hoạch ngày đã qua.");
            }
            currents.put(month, current);
        }
        var pending = new ArrayList<PendingMonth>();
        for (CalendarChange change : input.calendars()) {
            YearMonth month = YearMonth.parse(change.month());
            String childKey = "calendar-" + hash(List.of(input.commandKey(), change.month()));
            var child = new SaveMonth(change.expectedVersion(), normalized.get(month), childKey);
            String childHash = hash(List.of("MONTH", change.month(), child));
            // Successful batches always have a parent receipt. Never reuse an unrelated child key.
            conflict(replay(actor, childKey, childHash, Month.class) == null, "Mã lệnh đã được sử dụng.");
            validateReferences(child.days());
            pending.add(new PendingMonth(month, currents.get(month), child, childHash));
        }
        var result = new Calendars(commitMonths(actor, zone, pending));
        receipt(actor, input.commandKey(), digest, result);
        return result;
    }

    public Month apply(UUID actor, UUID templateId, Apply input) {
        return applyLibrary(actor, templateId, input, false);
    }

    public Month applyRange(UUID actor, UUID templateId, Apply input) {
        require(input != null && input.startDate() != null, "Chọn ngày bắt đầu áp dụng giáo án.");
        return applyLibrary(actor, templateId, input, false);
    }

    public Month applyNutrition(UUID actor, UUID planId, Apply input) {
        return applyLibrary(actor, planId, input, true);
    }

    private Month applyLibrary(UUID actor, UUID templateId, Apply input, boolean nutrition) {
        authorize(actor, true); lock(actor);
        authorize(actor, true);
        // Serialize with period changes. A coach does not own the personal calendar.
        contexts.findEffectiveContext(actor, true);
        require(input != null, "Dữ liệu áp dụng giáo án không hợp lệ.");
        String hash = hash(List.of(nutrition ? "APPLY_NUTRITION" : "APPLY", templateId, input));
        Month replay = replay(actor, input.commandKey(), hash, Month.class);
        if (replay != null) return replay;

        Template template = templates(actor, true).stream().filter(row -> row.id().equals(templateId)).findFirst()
                .orElseGet(() -> {
                    if (nutrition) return nutritionTemplate(actor, templateId);
                    throw error(HttpStatus.NOT_FOUND, "Không tìm thấy giáo án.");
                });
        conflict(template.version() == input.templateVersion(), "Giáo án đã thay đổi. Hãy tải lại.");
        validateReferences(template.days());
        if (received(template.sourceMetadata()))
            require(input.startDate()!=null && "REPLACE_ALL".equals(input.scopeMode()) && input.previewToken()!=null,
                    "Hãy xem trước toàn bộ giáo án của HLV.");
        if (nutrition) require(input.startDate() != null, "Chọn ngày bắt đầu áp dụng thực đơn.");
        if (input.startDate() != null) {
            require(Boolean.TRUE.equals(input.replaceConfirmed()), "Cần xác nhận phạm vi thay thế trước khi áp dụng.");
            require(input.expectedMonthVersions() != null && input.expectedSelectionVersion() != null,
                    "Thiếu phiên bản lịch đã xem trước.");
            if (!"DATED_RANGE".equals(template.templateKind())) {
                require(Objects.equals(input.timezone(), users.findCurrentUserById(actor).orElseThrow().timezone()),
                        "Múi giờ đã thay đổi. Hãy tải lại hồ sơ.");
            }
            if ("FROM_TODAY".equals(input.scopeMode())) {
                require("DATED_RANGE".equals(template.templateKind()), "Chỉ giữ ngày gốc của giáo án có khoảng ngày.");
                LocalDate today = LocalDate.now(clock.withZone(ZoneId.of(template.timezone())));
                conflict(!input.startDate().isBefore(today) && template.startDate().isBefore(today)
                        && template.days().entrySet().stream().anyMatch(e -> !LocalDate.parse(e.getKey()).isBefore(input.startDate()) && hasDayContent(e.getValue())),
                        "Khoảng ngày đã thay đổi. Hãy xem lại lịch.");
            } else {
                template = shiftTemplate(template, input.startDate(), input.timezone());
            }
        }

        var priorActiveRows = jdbc.queryForList(
                "SELECT id, selection_version, COALESCE(template_id,nutrition_plan_id) AS template_id, template_version FROM fitness.monthly_planner_selections WHERE student_id=? AND status='ACTIVE' FOR UPDATE",
                actor);
        UUID priorSelectionId = priorActiveRows.isEmpty() ? null : (UUID) priorActiveRows.getFirst().get("id");
        long currentSelectionVersion = priorActiveRows.isEmpty()
                ? 0L
                : ((Number) priorActiveRows.getFirst().get("selection_version")).longValue();
        UUID priorTemplateId = priorActiveRows.isEmpty() ? null : (UUID) priorActiveRows.getFirst().get("template_id");
        Long priorTemplateVersion = priorActiveRows.isEmpty() ? null : ((Number) priorActiveRows.getFirst().get("template_version")).longValue();
        Long maxSelectionVersionObj = jdbc.queryForObject(
                "SELECT COALESCE(MAX(selection_version), 0) FROM fitness.monthly_planner_selections WHERE student_id=?",
                Long.class, actor);
        long nextSelectionVersion = (maxSelectionVersionObj != null ? maxSelectionVersionObj : 0L) + 1L;
        if (input.expectedSelectionVersion() != null) {
            conflict(currentSelectionVersion == input.expectedSelectionVersion().longValue(),
                    "Lựa chọn giáo án hiện tại đã thay đổi. Hãy tải lại kho giáo án.");
        }

        if ("DATED_RANGE".equals(template.templateKind())) {
            return applyDatedRange(actor, template, input, hash,
                    priorSelectionId, priorTemplateId, priorTemplateVersion, nextSelectionVersion);
        }
        return applyLegacy30Day(actor, template, input, hash,
                priorSelectionId, priorTemplateId, priorTemplateVersion, nextSelectionVersion);
    }

    @SuppressWarnings("unchecked")
    private Template nutritionTemplate(UUID actor, UUID id) {
        var plan = mealPlanReferences.findOwnedReference(actor, id)
                .orElseThrow(() -> error(HttpStatus.NOT_FOUND, "Không tìm thấy giáo án."));
        Map<String, Day> days = new TreeMap<>();
        for (var entry : plan.days().entrySet()) {
            Map<String, Object> day = (Map<String, Object>) entry.getValue();
            List<Meal> meals = projectMeals(day);
            Map<String, Object> snapshot = new LinkedHashMap<>(day);
            snapshot.put("referenceProvenance", plan.provenance());
            snapshot.put("sourceReferenceId", plan.id().toString());
            snapshot.put("sourceTimezone", plan.timezone());
            snapshot.put("sourceDraftRevision", plan.sourceDraftRevision());
            snapshot.put("targetReferences", plan.targetReferences());
            snapshot.put("validationStatus", plan.validationStatus());
            snapshot.put("fullyValidated", plan.fullyValidated());
            snapshot.put("findings", plan.findings());
            days.put(entry.getKey(), new Day("", "", List.of(), meals, snapshot));
        }
        return new Template(plan.id(), plan.title(), plan.version(), days, 2, "DATED_RANGE", plan.startDate(),
                plan.endExclusive(), plan.timezone(), plan.provenance(), "NUTRITION");
    }

    @SuppressWarnings("unchecked")
    private static List<Meal> projectMeals(Map<String,Object> day) {
        List<Map<String, Object>> rawMeals = (List<Map<String, Object>>) day.getOrDefault("meals", List.of());
        List<Meal> meals = new ArrayList<>();
        for (int i = 0; i < rawMeals.size(); i++) {
            var meal = rawMeals.get(i);
            var items = (List<Map<String, Object>>) meal.getOrDefault("items", List.of());
            String food = String.join(", ", items.stream().map(item -> {
                for (String key : List.of("catalogFoodName", "foodName", "foodNameQuery")) {
                    if (item.get(key) instanceof String text && !text.isBlank()) return text;
                }
                return "Món ăn";
            }).toList());
            var totals = meal.get("totals") instanceof Map<?, ?> m ? m : Map.of();
            String kcal = Boolean.TRUE.equals(meal.get("totalsComplete")) && totals.get("energyKcal") != null
                    ? totals.get("energyKcal").toString() : "";
            // Only an explicitly stored time is authoritative. Slot fallback is presentation only.
            String time = meal.get("time") instanceof String t && time(t) ? t : "";
            String title = meal.get("title") instanceof String t && !t.isBlank() ? t : String.valueOf(meal.getOrDefault("mealSlot", "Bữa ăn"));
            String mealId = meal.get("mealId") instanceof String s && !s.isBlank() ? s : "meal-" + i;
            meals.add(new Meal(title, food, time, kcal, mealId, i));
        }
        return meals;
    }

    private Template shiftTemplate(Template source, LocalDate start, String timezone) {
        boolean dated = "DATED_RANGE".equals(source.templateKind());
        LocalDate originalStart = dated ? source.startDate() : start;
        long span = dated ? ChronoUnit.DAYS.between(source.startDate(), source.endExclusive()) : 30;
        require(span > 0 && span <= datedPlannerMaxDays, "Khoảng ngày giáo án không hợp lệ.");
        require(start.getYear() >= 2000 && !start.plusDays(span).isAfter(LocalDate.of(2101, 1, 1)),
                "Ngày bắt đầu nằm ngoài khoảng lịch được hỗ trợ.");
        Map<String, Day> shifted = new TreeMap<>();
        for (var entry : source.days().entrySet()) {
            long offset = dated ? ChronoUnit.DAYS.between(originalStart, LocalDate.parse(entry.getKey())) : Integer.parseInt(entry.getKey()) - 1L;
            require(offset >= 0 && offset < span, "Ngày nằm ngoài phạm vi giáo án.");
            shifted.put(start.plusDays(offset).toString(), copyDay(entry.getValue()));
        }
        return new Template(source.id(), source.name(), source.version(), shifted, 2, "DATED_RANGE", start,
                start.plusDays(span), source.timezone() != null ? source.timezone() : timezone, source.sourceMetadata(), source.librarySource());
    }

    private Month applyLegacy30Day(
            UUID actor,
            Template template,
            Apply input,
            String hash,
            UUID priorSelectionId,
            UUID priorTemplateId,
            Long priorTemplateVersion,
            long nextSelectionVersion) {
        require(input.timezone() != null && ZoneId.getAvailableZoneIds().contains(input.timezone()), "Múi giờ không hợp lệ.");
        require(input.timezone().equals(users.findCurrentUserById(actor).orElseThrow().timezone()), "Múi giờ đã thay đổi. Hãy tải lại hồ sơ.");
        YearMonth target = parseMonth(input.month());
        ZoneId zone = ZoneId.of(input.timezone());
        conflict(target.equals(YearMonth.from(Instant.now(clock).atZone(zone))), "Tháng hiện tại đã thay đổi. Hãy mở lại kho giáo án.");
        Month current = readMonth(actor, target);
        conflict(current.version() == input.expectedVersion(), "Lịch đã thay đổi. Hãy tải lại trước khi áp dụng.");
        if (input.expectedMonthVersions() != null) {
            Long expectedTargetVersion = input.expectedMonthVersions().get(target.toString());
            conflict(expectedTargetVersion != null && expectedTargetVersion == current.version(),
                    "Lịch tháng " + target + " đã thay đổi. Hãy tải lại trước khi áp dụng.");
        }
        int maxDay = Math.min(30, target.lengthOfMonth());
        Set<Integer> replacedDayNumbers = new HashSet<>(IntStream.rangeClosed(1, maxDay).boxed().toList());
        LocalDate localToday = LocalDate.now(clock.withZone(zone));
        Map<String, Day> snapshotDays = new TreeMap<>();
        for (int day = 1; day <= maxDay; day++) {
            String key = String.valueOf(day);
            Day d = template.days().get(key);
            if (d != null && hasDayContent(d)) {
                snapshotDays.put(key, copyDay(d));
            }
        }
        int firstDay = localToday.getDayOfMonth() + (priorSelectionId == null
                && !current.days().containsKey(String.valueOf(localToday.getDayOfMonth())) ? 0 : 1);
        conflict(firstDay <= maxDay, "Chọn ngày bắt đầu ở tháng sau.");
        LocalDate appliedStartDate = target.atDay(firstDay);
        snapshotDays.keySet().removeIf(key -> Integer.parseInt(key) < firstDay);
        replacedDayNumbers.removeIf(day -> day < firstDay);
        LocalDate appliedEndExclusive = target.atDay(maxDay).plusDays(1);
        List<String> replacedDayStrings = IntStream.rangeClosed(firstDay, maxDay).mapToObj(String::valueOf).toList();
        Map<String, Day> replaced = new TreeMap<>(current.days());
        replacedDayStrings.forEach(key -> {
            if (snapshotDays.containsKey(key)) replaced.put(key, snapshotDays.get(key));
            else replaced.remove(key);
        });
        cancelReplacedWorkoutsForLegacyApply(actor, target, zone, localToday, replacedDayNumbers, template.days(), input.commandKey());

        Instant appliedAt = Instant.now(clock);
        UUID selectionId = transitionActiveSelection(
                actor, priorSelectionId, nextSelectionVersion, template,
                appliedStartDate, appliedEndExclusive, input.timezone(), snapshotDays, input.commandKey(), appliedAt);

        var legacyDays = new TreeMap<>(replaced);
        retirePreviousPrograms(actor, selectionId, appliedStartDate, appliedEndExclusive, zone, input.commandKey(),
                Map.of(target, legacyDays));
        Month written = writeMonth(actor, target, current.version() + 1, legacyDays,
                template.id(), template.version(), selectionId, replacedDayStrings, firstDay == 1);

        ActiveSelection activeSelection = new ActiveSelection(
                true, selectionId, nextSelectionVersion, template.id(), template.name(),
                template.version(), template.version(), "LEGACY_30_DAY",
                appliedStartDate, appliedEndExclusive, input.timezone(), appliedAt,
                false, false, "IN_SYNC", programPeriods(actor)
        );
        recordApplyAudit(actor, priorSelectionId, priorTemplateId, priorTemplateVersion,
                activeSelection, List.of(target.toString()), appliedAt);

        Month result = new Month(
                written.month(), written.version(), written.days(), written.replacesMonth(),
                written.sourceTemplateId(), written.sourceTemplateVersion(), written.selectionId(),
                written.replacedDays(), activeSelection, List.of(written));
        receipt(actor, input.commandKey(), hash, result);
        return result;
    }

    private Month applyDatedRange(
            UUID actor,
            Template template,
            Apply input,
            String hash,
            UUID priorSelectionId,
            UUID priorTemplateId,
            Long priorTemplateVersion,
            long nextSelectionVersion) {
        if (!datedPlannerApplyEnabled) {
            throw error(HttpStatus.SERVICE_UNAVAILABLE,
                    "Chức năng áp dụng giáo án theo ngày hiện đang tắt.");
        }
        String scopeMode = input.scopeMode() == null || input.scopeMode().isBlank()
                ? "FULL_RANGE"
                : input.scopeMode().trim();
        require((input.startDate() == null ? Set.of("FULL_RANGE", "FROM_TODAY") : Set.of("REPLACE_ALL", "FROM_TODAY")).contains(scopeMode),
                "Phạm vi áp dụng giáo án không hợp lệ.");

        LocalDate startDate = template.startDate();
        LocalDate endExclusive = template.endExclusive();
        String templateTz = template.timezone();
        require(startDate != null && endExclusive != null && startDate.isBefore(endExclusive),
                "Khoảng ngày giáo án không hợp lệ.");
        require(templateTz != null && ZoneId.getAvailableZoneIds().contains(templateTz),
                "Múi giờ giáo án không hợp lệ.");
        long spanDays = ChronoUnit.DAYS.between(startDate, endExclusive);
        require(spanDays >= 1 && spanDays <= datedPlannerMaxDays,
                "Thời lượng giáo án vượt quá giới hạn cho phép (" + datedPlannerMaxDays + " ngày).");
        // These days were loaded from the owner's stored template, never from the Apply request.
        validateDatedDays(template.days(), startDate, endExclusive, false, true);
        if (input.timezone() != null && !input.timezone().isBlank()) {
            require(ZoneId.getAvailableZoneIds().contains(input.timezone()), "Múi giờ không hợp lệ.");
        }
        require(input.expectedMonthVersions() != null || input.expectedSelectionVersion() != null,
                "Thiếu thông tin phiên bản lịch hoặc lựa chọn hiện tại.");

        ZoneId zone = ZoneId.of(templateTz);
        LocalDate localToday = LocalDate.now(clock.withZone(zone));
        LocalDate effectiveStart;
        if ("FROM_TODAY".equals(scopeMode)) {
            effectiveStart = input.startDate()!=null ? input.startDate() : startDate.isBefore(localToday) ? localToday : startDate;
            conflict(effectiveStart.isBefore(endExclusive),
                    "Giáo án không còn ngày hợp lệ nào từ hôm nay (" + localToday + ") trở đi để áp dụng.");
        } else {
            conflict(!startDate.isBefore(localToday),
                    "Không thể áp dụng toàn bộ giáo án từ " + startDate + " vì phạm vi chứa ngày đã qua (trước " + localToday + "). Hãy chọn Áp dụng từ hôm nay đến hết giáo án để giữ nguyên ngày quá khứ.");
            effectiveStart = startDate;
        }

        ZoneId ownerZone = ZoneId.of(users.findCurrentUserById(actor).orElseThrow().timezone());
        LocalDate ownerToday = LocalDate.now(clock.withZone(ownerZone));
        conflict(!effectiveStart.isBefore(ownerToday), "Không thể thay đổi lịch đã qua.");
        if (effectiveStart.equals(ownerToday)) {
            Day existing = readMonth(actor, YearMonth.from(ownerToday)).days().get(String.valueOf(ownerToday.getDayOfMonth()));
            conflict(existing == null || !hasDayContent(existing),
                    "Hôm nay đã có lịch. Chọn từ ngày mai để giữ lịch hôm nay.");
        }
        TreeMap<YearMonth, List<LocalDate>> datesByMonth = new TreeMap<>();
        for (LocalDate d = effectiveStart; d.isBefore(endExclusive); d = d.plusDays(1)) {
            datesByMonth.computeIfAbsent(YearMonth.from(d), ignored -> new ArrayList<>()).add(d);
        }

        var protectedDates = template.sourceMetadata()!=null && template.sourceMetadata().get("protectedDates") instanceof List<?> dates
                ? dates : List.of();
        if (!protectedDates.isEmpty()) {
            require(input.expectedMonthVersions()!=null && Boolean.TRUE.equals(input.replaceConfirmed()),
                    "Hãy xem trước và xác nhận phiên bản lịch của từng tháng trước khi áp dụng.");
        }
        Map<YearMonth, Month> currentMonths = new LinkedHashMap<>();
        for (YearMonth ym : datesByMonth.keySet()) {
            Month current = readMonth(actor, ym);
            currentMonths.put(ym, current);
            if (input.expectedMonthVersions() != null) {
                Long expected = input.expectedMonthVersions().get(ym.toString());
                conflict(expected != null && expected == current.version(),
                        "Lịch tháng " + ym + " đã thay đổi. Hãy tải lại trước khi áp dụng.");
            }
        }
        if (input.expectedMonthVersions() == null && datesByMonth.size() == 1
                && input.month() != null && input.month().equals(datesByMonth.firstKey().toString())) {
            Month onlyMonth = currentMonths.get(datesByMonth.firstKey());
            conflict(onlyMonth.version() == input.expectedVersion(),
                    "Lịch tháng " + datesByMonth.firstKey() + " đã thay đổi. Hãy tải lại trước khi áp dụng.");
        }

        boolean scoped = input.startDate() != null;
        Map<String, Day> snapshotDays = new TreeMap<>();
        for (LocalDate d = effectiveStart; d.isBefore(endExclusive); d = d.plusDays(1)) {
            String iso = d.toString();
            Day day = template.days().getOrDefault(iso, new Day("", "", List.of(), List.of()));
            if (scoped && day.meals().stream().anyMatch(m -> m.time().isBlank())) {
                require(Boolean.TRUE.equals(input.useSuggestedTimes()), "Hãy chọn giờ hoặc dùng giờ gợi ý.");
                day = resolveMealHours(day, true);
            }
            if (scoped && !day.meals().isEmpty()) {
                var occupied = new java.util.HashSet<String>();
                for (Exercise exercise : day.exercises()) occupied.add(exercise.time());
                for (Meal meal : day.meals()) {
                    require(meal.time().isBlank() || occupied.add(meal.time()),
                            "Trùng giờ " + meal.time() + " ngày " + iso + ". Hãy chỉnh giờ trước khi áp dụng.");
                }
            }
            if (hasDayContent(day)) snapshotDays.put(iso, copyDay(day));
        }

        var prepared = new TreeMap<YearMonth, Map<String, Day>>();
        for (Map.Entry<YearMonth, List<LocalDate>> entry : datesByMonth.entrySet()) {
            YearMonth ym = entry.getKey();
            Month current = currentMonths.get(ym);
            Map<String, Day> nextDays = new TreeMap<>(current.days());
            for (LocalDate d : entry.getValue()) {
                String dayKey = String.valueOf(d.getDayOfMonth());
                if (protectedDates.contains(d.toString())) {
                    Day old = nextDays.get(dayKey);
                    conflict(old==null || !hasDayContent(old),
                            "Ngày "+d+" đã có dữ liệu. Hãy kiểm tra xung đột trước khi thay đổi lịch.");
                }
                Day templateDay = snapshotDays.get(d.toString());
                if (templateDay != null && hasDayContent(templateDay)) {
                    nextDays.put(dayKey, copyDay(templateDay));
                } else {
                    nextDays.remove(dayKey);
                }
            }
            prepared.put(ym, nextDays);
        }
        if (received(template.sourceMetadata())) {
            // The executable rows are the workout timeline. Do not mirror them into the personal editor.
            programs.getObject().applyProgram(actor, template.id(), input);
            for (YearMonth ym : datesByMonth.keySet()) {
                var refreshed = readMonth(actor,ym);
                currentMonths.put(ym,refreshed);
                prepared.put(ym,new TreeMap<>(refreshed.days()));
            }
        } else {
            cancelReplacedWorkoutsInDatedRange(actor, effectiveStart, endExclusive, ownerZone, template.days(), input.commandKey());
        }

        Instant appliedAt = Instant.now(clock);
        UUID selectionId = transitionActiveSelection(
                actor, priorSelectionId, nextSelectionVersion, template,
                effectiveStart, endExclusive, templateTz, snapshotDays, input.commandKey(), appliedAt);

        retirePreviousPrograms(actor, selectionId, effectiveStart, endExclusive, ownerZone, input.commandKey(), prepared);
        List<Month> appliedMonths = new ArrayList<>();
        List<String> affectedMonthKeys = new ArrayList<>();
        for (var entry : prepared.entrySet()) {
            YearMonth ym = entry.getKey();
            Month current = currentMonths.get(ym);
            Map<String, Day> nextDays = entry.getValue();
            List<String> replacedDayStrings = datesByMonth.get(ym).stream()
                    .map(d -> String.valueOf(d.getDayOfMonth())).toList();
            // A meal-only write cannot undo an earlier workout replacement, even on rest days.
            var workoutDays = new java.util.LinkedHashSet<>(current.replacedWorkoutDays() == null
                    ? current.replacedDays() : current.replacedWorkoutDays());
            if (current.replacedWorkoutDays() == null && current.replacesMonth()) {
                for (int i = 1; i <= Math.min(30, ym.lengthOfMonth()); i++) workoutDays.add(String.valueOf(i));
            }
            workoutDays.addAll(replacedDayStrings);
            Month written = writeMonth(actor, ym, current.version() + 1, nextDays,
                    "NUTRITION".equals(template.librarySource()) ? null : template.id(), template.version(), selectionId, replacedDayStrings, false, List.copyOf(workoutDays));
            appliedMonths.add(written);
            affectedMonthKeys.add(ym.toString());
        }

        ActiveSelection activeSelection = new ActiveSelection(
                true, selectionId, nextSelectionVersion, template.id(), template.name(),
                template.version(), template.version(), "DATED_RANGE",
                effectiveStart, endExclusive, templateTz, appliedAt,
                false, false, "IN_SYNC", programPeriods(actor)
        );
        recordApplyAudit(actor, priorSelectionId, priorTemplateId, priorTemplateVersion,
                activeSelection, affectedMonthKeys, appliedAt);

        Month primary = appliedMonths.getFirst();
        Month result = new Month(
                primary.month(), primary.version(), primary.days(), primary.replacesMonth(),
                primary.sourceTemplateId(), primary.sourceTemplateVersion(), primary.selectionId(),
                primary.replacedDays(), activeSelection, List.copyOf(appliedMonths), primary.replacedWorkoutDays());
        receipt(actor, input.commandKey(), hash, result);
        return result;
    }

    private void retirePreviousPrograms(UUID actor, UUID selection, LocalDate start, LocalDate end,
                                        ZoneId zone, String command, Map<YearMonth, Map<String, Day>> prepared) {
        // The old program remains effective up to (but not including) the chosen cutover.
        Instant cutover = start.atStartOfDay(zone).toInstant();
        for (UUID id : calendar.previousProgramOccurrences(actor, selection)) {
            var row = calendar.findOccurrence(id);
            if (row != null && actor.equals(row.studentId()) && !row.plannedStartAt().isBefore(cutover)
                    && row.plannedStartAt().isAfter(clock.instant()) && "SCHEDULED".equals(row.status())
                    && row.executionStartedAt() == null && !calendar.isAppointmentLinked(id))
                replaceOccurrence(actor, row, null, ZoneOffset.UTC, command, "Thay giáo án cũ");
        }

        removeOriginalItems(actor,end,prepared,null);
    }

    private void removeOriginalItems(UUID actor, LocalDate from, Map<YearMonth, Map<String, Day>> prepared, UUID onlySelection) {
        // The first revision of each selection is its original contribution. A later manual
        // revision may contain independent items, even on a day that used to belong to it.
        var originals = jdbc.query("""
                WITH first_write AS (
                    SELECT DISTINCT ON (s.id,r.month) r.month,r.version,r.days,s.applied_start_date,
                           s.applied_end_exclusive,s.selection_version
                    FROM fitness.monthly_planner_selections s
                    JOIN fitness.monthly_planner_revisions r ON r.selection_id=s.id AND r.student_id=s.student_id
                    WHERE s.student_id=? AND s.status='SUPERSEDED' AND (?::uuid IS NULL OR s.id=?)
                      AND s.applied_end_exclusive>?
                    ORDER BY s.id,r.month,r.version
                ), dates AS (
                    SELECT DISTINCT ON (dt) dt,f.month,f.version,f.days
                    FROM first_write f CROSS JOIN LATERAL generate_series(0,30) n
                    CROSS JOIN LATERAL (SELECT f.month+n AS dt) d
                    WHERE dt>=f.applied_start_date AND dt<f.applied_end_exclusive
                      AND dt < f.month+interval '1 month' AND dt>=?
                    ORDER BY dt,f.selection_version DESC
                )
                SELECT dt,days->'days'->(extract(day from dt)::int::text)
                FROM dates d WHERE days->'days'->(extract(day from dt)::int::text) IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM fitness.monthly_planner_revisions newer
                      WHERE newer.student_id=? AND newer.month=d.month AND newer.version>d.version
                        AND newer.days->'days'->(extract(day from dt)::int::text) IS NULL)
                """, (rs,n) -> Map.entry(rs.getObject(1,LocalDate.class),mapper.readValue(rs.getString(2),Day.class)),
                actor,onlySelection,onlySelection,from,from,actor);
        var outside = new TreeMap<YearMonth,Month>();
        var changes = new TreeMap<YearMonth,Map<String,Day>>();
        for (var entry : originals) {
            var month = YearMonth.from(entry.getKey());
            var key = Integer.toString(entry.getKey().getDayOfMonth());
            var days = prepared.get(month);
            if (days == null) {
                var current = outside.computeIfAbsent(month, m -> readMonth(actor,m));
                days = changes.computeIfAbsent(month, m -> new TreeMap<>(current.days()));
            }
            var day = days.get(key);
            if (day == null) continue;
            var original = entry.getValue();
            var exercises = day.exercises().stream().filter(e -> !original.exercises().contains(e)).toList();
            var meals = day.meals().stream().filter(m -> !original.meals().contains(m)).toList();
            var remaining = new Day(day.title().equals(original.title()) ? "" : day.title(),
                    day.workoutTime().equals(original.workoutTime()) ? "" : day.workoutTime(),
                    exercises, meals, Objects.equals(day.nutritionDay(),original.nutritionDay()) ? null : day.nutritionDay(),
                    day.sessionsFor(exercises));
            protectCheckins(actor,entry.getKey(),day,remaining);
            if (hasDayContent(remaining)) days.put(key,remaining);
            else days.remove(key);
        }
        changes.forEach((month, days) -> {
            var current = outside.get(month);
            if (!days.equals(current.days()))
                writeMonth(actor,month,current.version()+1,days,null,null,null,current.replacedDays(),
                        current.replacesMonth(),current.replacedWorkoutDays());
        });
    }

    private UUID transitionActiveSelection(
            UUID actor,
            UUID priorSelectionId,
            long nextSelectionVersion,
            Template template,
            LocalDate appliedStartDate,
            LocalDate appliedEndExclusive,
            String appliedTimezone,
            Map<String, Day> snapshotDays,
            String commandKey,
            Instant appliedAt) {
        UUID selectionId = UUID.randomUUID();
        Timestamp ts = Timestamp.from(appliedAt);
        if (priorSelectionId != null) {
            jdbc.update("""
                    UPDATE fitness.monthly_planner_selections
                    SET status = 'SUPERSEDED', superseded_at = ?
                    WHERE id = ? AND status = 'ACTIVE'
                    """, ts, priorSelectionId);
        }
        jdbc.update("""
                INSERT INTO fitness.monthly_planner_selections(
                    id, student_id, template_id, nutrition_plan_id, template_version, template_kind,
                    applied_start_date, applied_end_exclusive, applied_timezone,
                    snapshot_days, status, selection_version, actor_id, command_key, applied_at
                ) VALUES (?,?,?,?,?,?,?,?,?,?::jsonb,'ACTIVE',?,?,?,?)
                """,
                selectionId, actor, "NUTRITION".equals(template.librarySource()) ? null : template.id(),
                "NUTRITION".equals(template.librarySource()) ? template.id() : null, template.version(), template.templateKind(),
                appliedStartDate, appliedEndExclusive, appliedTimezone,
                json(new Days(snapshotDays)), nextSelectionVersion, actor, commandKey, ts);
        if (priorSelectionId != null) {
            jdbc.update("""
                    UPDATE fitness.monthly_planner_selections
                    SET superseded_by_selection_id = ?
                    WHERE id = ?
                    """, selectionId, priorSelectionId);
        }
        return selectionId;
    }

    private void recordApplyAudit(
            UUID actor,
            UUID priorSelectionId,
            UUID priorTemplateId,
            Long priorTemplateVersion,
            ActiveSelection next,
            List<String> affectedMonths,
            Instant occurredAt) {
        if (audit == null) {
            return;
        }
        Map<String, Object> before = new LinkedHashMap<>();
        if (priorSelectionId != null) {
            before.put("selectionId", priorSelectionId);
            before.put("templateId", priorTemplateId);
            before.put("templateVersion", priorTemplateVersion);
        }
        Map<String, Object> after = new LinkedHashMap<>();
        after.put("selectionId", next.selectionId());
        after.put("selectionVersion", next.selectionVersion());
        after.put("templateId", next.templateId());
        after.put("templateVersion", next.templateVersion());
        after.put("templateKind", next.templateKind());
        after.put("appliedStartDate", next.appliedStartDate().toString());
        after.put("appliedEndExclusive", next.appliedEndExclusive().toString());
        after.put("appliedTimezone", next.appliedTimezone());
        after.put("affectedMonths", affectedMonths);
        audit.recordAudit(AuditRecord.builder()
                .actorUserId(actor)
                .actorRole("STUDENT")
                .action("MONTHLY_PLANNER_TEMPLATE_APPLIED")
                .targetType("MONTHLY_PLANNER_SELECTION")
                .targetId(next.selectionId())
                .beforeDataJson(json(before))
                .afterDataJson(json(after))
                .occurredAt(occurredAt)
                .build());
    }

    public static Map<String, Day> replaceDays(Map<String, Day> current, Map<String, Day> template, int length) {
        Map<String, Day> result = new TreeMap<>(current);
        for (int day = 1; day <= Math.min(30, length); day++) {
            String key = String.valueOf(day);
            if (template.containsKey(key)) result.put(key, template.get(key)); else result.remove(key);
        }
        return result;
    }

    // Shared student and planner locks are held until the outer proposal transaction commits.
    ZoneId lockForReplacement(UUID student) {
        lock(student);
        return ZoneId.of(users.findCurrentUserById(student).orElseThrow().timezone());
    }

    Month replacementMonth(UUID student, YearMonth month) {
        return readMonth(student, month);
    }

    private void protectCheckins(UUID student, LocalDate date, Day before, Day after) {
        var confirmed = WorkoutCheckinService.latest(jdbc, student, date, date.plusDays(1));
        if (!confirmed.containsKey(date) || confirmed.get(date).result()!=WorkoutCheckinService.Result.DONE) return;
        var oldGroups = WorkoutCheckinService.groups(before);
        var remaining = WorkoutCheckinService.groups(after);
        oldGroups.forEach((id, exercises) -> {
            conflict(Objects.equals(remaining.get(id), exercises)
                    && before.sessionsFor(exercises).equals(after.sessionsFor(exercises))
                    && Objects.equals(before.workoutTime(), after.workoutTime()),
                    "Buổi đã xác nhận được giữ lại. Hãy hoàn tác trước khi sửa.");
        });
    }

    void replaceWorkouts(UUID student, Month expected, Map<String, Day> days) {
        YearMonth month = YearMonth.parse(expected.month());
        Month current = readMonth(student, month);
        if (current.version() != expected.version())
            throw new com.fitnesscoaching.platform.modules.workout.domain.WorkoutScheduleFailure(
                    "WORKOUT_SCHEDULE_PREVIEW_STALE", 409);
        for (int number : changedDays(current, days)) {
            var before = current.days().get(String.valueOf(number));
            if (before != null) protectCheckins(student, month.atDay(number), before, days.get(String.valueOf(number)));
        }
        writeMonth(student, month, current.version() + 1, days, current.sourceTemplateId(),
                current.sourceTemplateVersion(), current.selectionId(), current.replacedDays(),
                current.replacesMonth(), current.replacedWorkoutDays());
    }

    private Month readMonth(UUID actor, YearMonth month) {
        return jdbc.query("""
            SELECT r.version, r.days::text, r.replaces_month, r.source_template_id,
                   r.source_template_version, r.selection_id, r.replaced_days::text, r.replaced_workout_days::text
            FROM fitness.monthly_planner_months m
            JOIN fitness.monthly_planner_revisions r ON r.id=m.revision_id
            WHERE m.student_id=? AND m.month=?
            """, (rs, n) -> new Month(
                month.toString(),
                rs.getLong(1),
                readDays(rs.getString(2)),
                rs.getBoolean(3),
                rs.getObject(4, UUID.class),
                rs.getObject(5) != null ? rs.getLong(5) : null,
                rs.getObject(6, UUID.class),
                readStringList(rs.getString(7)),
                null,
                null,
                rs.getString(8) == null ? null : readStringList(rs.getString(8))
        ), actor, month.atDay(1))
                .stream().findFirst().orElse(new Month(month.toString(), 0, Map.of(), false, null));
    }

    private Month writeMonth(
            UUID actor,
            YearMonth month,
            long version,
            Map<String, Day> days,
            UUID template,
            Long templateVersion,
            UUID selectionId,
            List<String> replacedDays,
            boolean replacesMonth) {
        return writeMonth(actor, month, version, days, template, templateVersion, selectionId, replacedDays, replacesMonth, null);
    }

    private Month writeMonth(UUID actor, YearMonth month, long version, Map<String, Day> days, UUID template,
            Long templateVersion, UUID selectionId, List<String> replacedDays, boolean replacesMonth, List<String> replacedWorkoutDays) {
        UUID revision = UUID.randomUUID();
        String replacedDaysJson = replacedDays != null ? json(replacedDays) : null;
        jdbc.update("""
            INSERT INTO fitness.monthly_planner_revisions(
                id, student_id, month, version, days, source_template_id,
                source_template_version, selection_id, replaced_days, actor_id, replaces_month, replaced_workout_days
            ) VALUES (?,?,?,?,?::jsonb,?,?,?,?::jsonb,?,?,?::jsonb)
            """,
                revision, actor, month.atDay(1), version, json(new Days(days)),
                template, templateVersion, selectionId, replacedDaysJson, actor, replacesMonth, replacedWorkoutDays == null ? null : json(replacedWorkoutDays));
        jdbc.update("INSERT INTO fitness.monthly_planner_months(student_id,month,revision_id) VALUES (?,?,?) ON CONFLICT(student_id,month) DO UPDATE SET revision_id=excluded.revision_id",
                actor, month.atDay(1), revision);
        return new Month(month.toString(), version, Map.copyOf(days), replacesMonth, template,
                templateVersion, selectionId, replacedDays != null ? List.copyOf(replacedDays) : List.of(), null, null, replacedWorkoutDays);
    }

    private boolean hasCalendarDiverged(UUID actor, ActiveSelectionRow row) {
        Map<YearMonth, Month> cache = new HashMap<>();
        if ("DATED_RANGE".equals(row.templateKind())) {
            for (LocalDate d = row.appliedStartDate(); d.isBefore(row.appliedEndExclusive()); d = d.plusDays(1)) {
                Month month = cache.computeIfAbsent(YearMonth.from(d), ym -> readMonth(actor, ym));
                Day expected = canonicalDay(row.snapshotDays().get(d.toString()));
                Day actual = canonicalDay(month.days().get(String.valueOf(d.getDayOfMonth())));
                if (!Objects.equals(expected, actual)) {
                    return true;
                }
            }
            return false;
        }
        YearMonth ym = YearMonth.from(row.appliedStartDate());
        Month month = readMonth(actor, ym);
        int maxDay = Math.min(30, ym.lengthOfMonth());
        for (int day = row.appliedStartDate().getDayOfMonth(); day <= maxDay; day++) {
            String key = String.valueOf(day);
            Day expected = canonicalDay(row.snapshotDays().get(key));
            Day actual = canonicalDay(month.days().get(key));
            if (!Objects.equals(expected, actual)) {
                return true;
            }
        }
        return false;
    }

    private static boolean hasDayContent(Day day) {
        if (day == null) return false;
        if (!day.title().isBlank() || !day.workoutTime().isBlank() || !day.exercises().isEmpty()) return true;
        return day.meals().stream().anyMatch(m -> !m.food().isBlank() || !m.time().isBlank() || !m.kcal().isBlank());
    }

    private static Day copyDay(Day day) {
        if (day == null) return new Day("", "", List.of(), List.of());
        List<Exercise> exs = day.exercises().stream()
                .map(e -> new Exercise(
                        e.id(), e.name(), e.sets(), e.kind(), e.count(), e.load(), e.time(),
                        e.source(), e.itemId(), e.order(), e.catalogVariationId(), e.variantLabel(),
                        e.loadUnit(), e.loadGuidance(), e.restSeconds(), e.notes(), e.parameterSources(), e.sessionId()))
                .toList();
        List<Meal> mls = day.meals().stream()
                .map(m -> new Meal(m.name(), m.food(), m.time(), m.kcal(), m.itemId(), m.order(), null, m.items(), m.mealType()))
                .toList();
        return new Day(day.title(), day.workoutTime(), exs, mls, day.nutritionDay(), day.workoutSessions());
    }

    private static Day canonicalDay(Day day) {
        if (!hasDayContent(day)) {
            return null;
        }
        List<Exercise> exs = day.exercises().stream()
                .map(e -> new Exercise(
                        "CATALOG".equals(e.source()) ? e.id().trim() : "",
                        e.name().trim(),
                        e.sets().trim(),
                        e.kind(),
                        e.count().trim(),
                        e.load().trim(),
                        e.time().trim(),
                        e.source(),
                        "",
                        null,
                        "CATALOG".equals(e.source()) ? e.catalogVariationId() : null,
                        e.variantLabel(),
                        e.loadUnit(),
                        e.loadGuidance(),
                        e.restSeconds(),
                        e.notes(),
                        e.parameterSources(), e.sessionId()))
                .toList();
        List<Meal> mls = day.meals().stream()
                .filter(m -> !m.food().isBlank() || !m.time().isBlank() || !m.kcal().isBlank())
                .map(m -> new Meal(m.name().trim(), m.food().trim(), m.time().trim(), m.kcal().trim(), "", null, null, m.items(), m.mealType()))
                .toList();
        return new Day(day.title().trim(), day.workoutTime().trim(), exs, mls, day.nutritionDay(), day.workoutSessions());
    }

    private List<String> readStringList(String jsonValue) {
        if (jsonValue == null || jsonValue.isBlank()) {
            return List.of();
        }
        return mapper.readValue(jsonValue, new TypeReference<List<String>>() {});
    }
    ZoneId checkinZone(UUID actor, UUID student) {
        authorize(actor, actor.equals(student));
        if (!actor.equals(student)) plannerAccess.verifyCurrentTrainer(actor, student,
                com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel.VIEW);
        return ZoneId.of(users.findCurrentUserById(student).orElseThrow().timezone());
    }

    private void authorize(UUID actor, boolean student) {
        var user = users.findCurrentUserById(actor).orElseThrow(() -> error(HttpStatus.UNAUTHORIZED, "Vui lòng đăng nhập lại."));
        if (user.status() != AccountStatus.ACTIVE || (student ? !user.capabilities().hasStudentProfile()
                : !user.capabilities().hasStudentProfile() && !user.capabilities().hasTrainerProfile()))
            throw error(HttpStatus.FORBIDDEN, "Tài khoản không có quyền dùng lịch này.");
    }
    // A live execution keeps its immutable identity and can still finish through /workouts/current.
    void supersede(UUID actor, UUID occurrence, long version) {
        int changed = jdbc.update("""
                UPDATE fitness.planned_workouts
                   SET planner_replaced_at=clock_timestamp(), version=version+1
                 WHERE id=? AND student_id=? AND version=? AND planner_replaced_at IS NULL
                """, occurrence, actor, version);
        conflict(changed == 1, "Lịch đã thay đổi. Hãy tải lại trước khi áp dụng.");
    }

    private void replaceOccurrence(UUID actor, WorkoutScheduleCalendarReadPort.Row row, Day day,
                                   ZoneId zone, String commandKey, String reason) {
        if ("CANCELLED".equals(row.status()) || "RESCHEDULED".equals(row.status())) return;
        long version = row.occurrenceVersion();
        if ("SCHEDULED".equals(row.status()) && row.executionStartedAt() == null) {
            if (calendar.isAppointmentLinked(row.occurrenceId())) {
                checkWorkoutTime(row, day, zone);
                return;
            }
            String key = UUID.nameUUIDFromBytes((commandKey + row.occurrenceId()).getBytes(StandardCharsets.UTF_8)).toString();
            scheduleChanges.cancel(new WorkoutScheduleChangeUseCase.Cancel(row.occurrenceId(), actor, version, reason, key));
            version++;
        }
        supersede(actor, row.occurrenceId(), version);
    }

    private void checkWorkoutTime(WorkoutScheduleCalendarReadPort.Row row, Day day, ZoneId zone) {
        if (day == null) return;
        var local = row.plannedStartAt().atZone(zone);
        for (Exercise exercise : day.exercises()) {
            String time = exercise.time() == null || exercise.time().isBlank() ? day.workoutTime() : exercise.time();
            if (time == null || time.isBlank()) continue;
            var at = local.toLocalDate().atTime(java.time.LocalTime.parse(time)).atZone(zone).toInstant();
            var finish = at.plus(day.minutes(exercise), ChronoUnit.MINUTES);
            conflict((at.isBefore(row.plannedStartAt()) && !finish.isAfter(row.plannedStartAt())) || (row.plannedEndAt() != null && !at.isBefore(row.plannedEndAt())),
                    "Trùng buổi tập lúc " + local.format(java.time.format.DateTimeFormatter.ofPattern("HH:mm dd/MM/yyyy"))
                    + ". Hãy chọn giờ khác.");
        }
    }
    private void lock(UUID actor) {
        workoutPlans.lockStudentAndActor(actor, actor);
        jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended(?::text,0))", (rs,n) -> 0, "monthly-planner:" + actor);
    }
    private void checkWorkoutTimes(UUID actor, YearMonth month, ZoneId zone, Set<Integer> days, Map<String, Day> incoming) {
        var from = month.atDay(1).atStartOfDay(zone).toInstant();
        var until = month.plusMonths(1).atDay(1).atStartOfDay(zone).toInstant();
        for (var row : loadOccurrencesWindow(actor, from, until)) {
            int number = row.plannedStartAt().atZone(zone).getDayOfMonth();
            if (!days.contains(number) || "RESCHEDULED".equals(row.status()) || "CANCELLED".equals(row.status())) continue;
            checkWorkoutTime(row, incoming.get(String.valueOf(number)), zone);
        }
    }

    private void cancelReplacedWorkoutsForLegacyApply(
            UUID actor, YearMonth month, ZoneId zone, LocalDate localToday, Set<Integer> days, Map<String, Day> incoming, String commandKey) {
        var from = month.atDay(1).atStartOfDay(zone).toInstant();
        var until = month.plusMonths(1).atDay(1).atStartOfDay(zone).toInstant();
        var rows = loadOccurrencesWindow(actor, from, until);
        for (var row : rows) {
            LocalDate occDate = row.plannedStartAt().atZone(zone).toLocalDate();
            if (!days.contains(occDate.getDayOfMonth())) continue;
            if (!occDate.isBefore(localToday) && row.plannedStartAt().isAfter(clock.instant())
                    && row.executionStartedAt() == null && "SCHEDULED".equals(row.status()))
                replaceOccurrence(actor, row, incoming.get(String.valueOf(occDate.getDayOfMonth())), zone, commandKey,
                        "Thay lịch kế hoạch bằng giáo án tháng");
        }
    }

    private void cancelReplacedWorkoutsInDatedRange(
            UUID actor, LocalDate startDate, LocalDate endExclusive, ZoneId zone, Map<String, Day> incoming, String commandKey) {
        var from = startDate.atStartOfDay(zone).toInstant();
        var until = endExclusive.atStartOfDay(zone).toInstant();
        var rows = loadOccurrencesWindow(actor, from, until);
        for (var row : rows) {
            LocalDate occDate = row.plannedStartAt().atZone(zone).toLocalDate();
            if (occDate.isBefore(startDate) || !occDate.isBefore(endExclusive)) continue;
            if ("CANCELLED".equals(row.status()) || "RESCHEDULED".equals(row.status())) continue;
            conflict(row.plannedStartAt().isAfter(clock.instant()) && row.executionStartedAt() == null
                    && "SCHEDULED".equals(row.status()), "Có buổi cần giữ. Hãy chọn ngày bắt đầu sau buổi này.");
            replaceOccurrence(actor, row, incoming.get(occDate.toString()), zone, commandKey, "Áp dụng giáo án theo ngày");
        }
    }

    private List<WorkoutScheduleCalendarReadPort.Row> loadOccurrencesWindow(UUID actor, Instant from, Instant until) {
        var rows = new ArrayList<WorkoutScheduleCalendarReadPort.Row>();
        for (int page = 0; ; page++) {
            var result = calendar.findStudentWindow(actor, from, until, page, 100);
            rows.addAll(result.items());
            if (rows.size() >= result.totalItems() || result.items().isEmpty()) break;
        }
        return rows;
    }
    private Map<String, Day> readDays(String value) { return mapper.readValue(value, Days.class).days(); }
    private void validateReferences(Map<String, Day> days) {
        days.values().stream()
                .flatMap(day -> day.exercises().stream())
                .filter(exercise -> "CATALOG".equals(exercise.source()))
                .map(Exercise::id)
                .distinct()
                .forEach(id -> exercises.getDetail(UUID.fromString(id)));
    }
    private String json(Object value) { return mapper.writeValueAsString(value); }
    private String hash(Object value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(json(value).getBytes(StandardCharsets.UTF_8))); }
        catch (java.security.NoSuchAlgorithmException failure) { throw new IllegalStateException(failure); }
    }
    private <T> T replay(UUID actor, String key, String hash, Class<T> type) {
        require(key != null && !key.isBlank() && key.length() <= 120, "Mã thao tác không hợp lệ.");
        return jdbc.query("SELECT payload_hash,response::text FROM fitness.monthly_planner_receipts WHERE actor_id=? AND command_key=?", (rs,n) -> {
            conflict(hash.equals(rs.getString(1)), "Mã thao tác đã được dùng cho nội dung khác.");
            return mapper.readValue(rs.getString(2), type);
        }, actor, key).stream().findFirst().orElse(null);
    }
    private void receipt(UUID actor, String key, String hash, Object result) {
        jdbc.update("INSERT INTO fitness.monthly_planner_receipts(actor_id,command_key,payload_hash,response) VALUES (?,?,?,?::jsonb)", actor,key,hash,json(result));
    }
    private static YearMonth parseMonth(String value) {
        require(value != null && value.matches("[0-9]{4}-[0-9]{2}"), "Tháng không hợp lệ.");
        try { var month = YearMonth.parse(value); require(month.getYear() >= 2000 && month.getYear() <= 2100, "Tháng không hợp lệ."); return month; }
        catch (DateTimeException failure) { throw error(HttpStatus.BAD_REQUEST, "Tháng không hợp lệ."); }
    }
    public static void validateDays(Map<String, Day> days, int max) {
        validateDays(days, max, false);
    }

    public static void validateDays(Map<String, Day> days, int max, boolean requireItemTimes) {
        require(days != null && days.size() <= max, "Lịch không hợp lệ.");
        for (var entry : days.entrySet()) {
            require(entry.getKey().matches("[1-9]|[12][0-9]|3[01]") && Integer.parseInt(entry.getKey()) <= max, "Ngày không hợp lệ.");
            validateDayContent(entry.getKey(), entry.getValue(), requireItemTimes, false);
        }
    }

    public static void validateDatedDays(Map<String, Day> days, LocalDate startDate, LocalDate endExclusive, boolean requireItemTimes) {
        validateDatedDays(days, startDate, endExclusive, requireItemTimes, false);
    }

    private static void validateDatedDays(Map<String, Day> days, LocalDate startDate, LocalDate endExclusive,
                                          boolean requireItemTimes, boolean snapshot) {
        require(days != null, "Lịch không hợp lệ.");
        for (var entry : days.entrySet()) {
            String key = entry.getKey();
            require(key != null && key.matches("\\d{4}-\\d{2}-\\d{2}"), "Ngày không hợp lệ: " + key);
            LocalDate date;
            try {
                date = LocalDate.parse(key);
            } catch (DateTimeException ex) {
                throw error(HttpStatus.BAD_REQUEST, "Ngày không hợp lệ: " + key);
            }
            require(!date.isBefore(startDate) && date.isBefore(endExclusive),
                    "Ngày " + key + " nằm ngoài phạm vi [" + startDate + ", " + endExclusive + ").");
            validateDayContent(key, entry.getValue(), requireItemTimes, snapshot);
        }
    }

    private static void validateFoodItems(Map<String,Object> nutritionDay) {
        if (nutritionDay == null || !(nutritionDay.get("meals") instanceof List<?> meals)) return;
        for (Object value : meals) {
            if (!(value instanceof Map<?,?> meal) || !meal.containsKey("items")) continue;
            require(meal.get("items") instanceof List<?>, "Danh sách món không hợp lệ.");
            var ids = new java.util.HashSet<String>();
            for (Object raw : (List<?>) meal.get("items")) {
                require(raw instanceof Map<?,?>, "Món ăn không hợp lệ.");
                var item = (Map<?,?>) raw;
                // Old snapshots may lack IDs or portions. Never guess their values on read.
                if (item.get("itemId") != null) {
                    require(item.get("itemId") instanceof String key && !key.isBlank() && ids.add(key),
                            "Định danh món trong bữa bị trùng hoặc không hợp lệ.");
                }
                if (item.get("quantity") != null) {
                    require(item.get("quantity") instanceof Number n && Double.isFinite(n.doubleValue()) && n.doubleValue() > 0,
                            "Số lượng món ăn phải lớn hơn 0.");
                }
            }
        }
    }

    private static void validateDayContent(String dayKey, Day day, boolean requireItemTimes, boolean snapshot) {
        try {
            require(day != null && text(day.title(), 160) && time(day.workoutTime()) && day.exercises() != null && day.exercises().size() <= 40
                    && day.meals() != null && day.meals().size() <= 10, "Nội dung ngày không hợp lệ.");
            validateFoodItems(day.nutritionDay());
            Map<String, String> seenTimes = new HashMap<>();
            Map<String, WorkoutSession> sessions = new HashMap<>();
            Set<String> members = new HashSet<>(), ids = new HashSet<>();
            for (var session : day.workoutSessions()) {
                require(session != null && session.id() != null && session.id().matches("[a-zA-Z0-9_:.~-]{1,128}")
                        && time(session.start()) && !session.start().isBlank()
                        && session.durationMinutes() != null && session.durationMinutes() > 0
                        && session.durationMinutes() <= 1440, "Buổi tập không hợp lệ.");
                int from = LocalTime.parse(session.start()).toSecondOfDay() / 60;
                int until = from + session.durationMinutes();
                require(until <= 1440, "Buổi tập vượt quá ngày đã chọn");
                for (var other : sessions.values()) {
                    int at = LocalTime.parse(other.start()).toSecondOfDay() / 60;
                    require(until <= at || from >= at + other.durationMinutes(), "Trùng buổi " + other.start());
                }
                require(sessions.putIfAbsent(session.id(), session) == null, "Trùng mã buổi tập.");
                seenTimes.put(session.start(), "buổi tập");
            }
            for (Exercise exercise : day.exercises()) {
                require(exercise != null
                        && Set.of("CATALOG", "CUSTOM").contains(exercise.source())
                        && text(exercise.name(), 160) && !exercise.name().isBlank()
                        && optionalPositive(exercise.sets()) && optionalPositive(exercise.count())
                        && exercise.kind() != null && Set.of("reps", "seconds").contains(exercise.kind())
                        && number(exercise.load())
                        && time(exercise.time())
                        && text(exercise.itemId(), 60)
                        && (exercise.order() == null || exercise.order() >= 0)
                        && (exercise.restSeconds() == null || (exercise.restSeconds() >= 0 && exercise.restSeconds() <= 600))
                        && (exercise.loadUnit() == null || text(exercise.loadUnit(), 20))
                        && (exercise.loadGuidance() == null || text(exercise.loadGuidance(), 500))
                        && (exercise.variantLabel() == null || text(exercise.variantLabel(), 120))
                        && (exercise.notes() == null || text(exercise.notes(), 300))
                        && (exercise.sessionId() == null || exercise.sessionId().matches("[a-zA-Z0-9_:.~-]{1,128}"))
                                && (exercise.parameterSources() == null || exercise.parameterSources().size() <= 16),
                    "Thông số bài tập không hợp lệ.");
                if (requireItemTimes) {
                    require(!exercise.time().isBlank(), "Chọn giờ cho bài tập \"" + exercise.name().trim() + "\".");
                }
                if ("CATALOG".equals(exercise.source())) {
                    require(text(exercise.id(), 60) && !exercise.id().isBlank() && uuid(exercise.id()),
                        "Bài tập thư viện phải có mã hợp lệ.");
                    require(exercise.catalogVariationId() == null || uuid(exercise.catalogVariationId()),
                        "Mã biến thể bài tập không hợp lệ.");
                } else {
                    require(exercise.id().isBlank(),
                        "Bài tập tự nhập không được gán mã danh mục.");
                    require(exercise.catalogVariationId() == null,
                        "Bài tập tự nhập không được gắn mã biến thể danh mục.");
                }
                if (!exercise.itemId().isBlank()) require(ids.add(exercise.itemId()), "Dòng bài tập bị lặp.");
                var session = sessions.get(exercise.sessionId());
                if (session != null) {
                    // Older proposals could contain exercises without prescribed sets or repetitions.
                    // Their session and item IDs are assigned by the workout store. Keep any missing
                    // values blank rather than manufacturing a trainer prescription.
                    boolean imported = snapshot && "CATALOG".equals(exercise.source())
                            && uuid(session.id()) && uuid(exercise.itemId()) && exercise.catalogVariationId() != null;
                    require(!exercise.itemId().isBlank() && session.start().equals(exercise.time())
                            && (imported || (!exercise.sets().isBlank() && !exercise.count().isBlank())),
                            "Bài tập không khớp buổi tập.");
                    members.add(session.id());
                } else if (!exercise.time().isBlank()) {
                    String normalizedTime = exercise.time().trim();
                    String existing = seenTimes.putIfAbsent(normalizedTime, "bài tập \"" + exercise.name().trim() + "\"");
                    require(existing == null, "Giờ " + normalizedTime + " bị trùng với " + existing + ". Hãy chọn giờ khác.");
                }
            }
            require(members.size() == sessions.size(), "Buổi tập không có bài.");
            for (Meal meal : day.meals()) {
                require(meal != null && text(meal.name(), 60) && !meal.name().isBlank()
                        && text(meal.food(), 1000) && time(meal.time()) && number(meal.kcal())
                        && text(meal.itemId(), 60) && (meal.order() == null || meal.order() >= 0), "Bữa ăn không hợp lệ.");
                if (!meal.itemId().isBlank()) require(ids.add(meal.itemId()), "Dòng bữa ăn bị lặp.");
                if (meal.mealType() != null)
                    require(Set.of("BREAKFAST", "LUNCH", "DINNER", "SNACK").contains(meal.mealType()), "Loại bữa không hợp lệ.");
                if (meal.items() != null) {
                    require(!meal.items().isEmpty() && !meal.food().isBlank(), "Cần có món ăn.");
                    Set<String> foods = new HashSet<>();
                    for (var item : meal.items()) {
                        require(item != null && text(item.id(), 60) && !item.id().isBlank() && foods.add(item.id())
                                && text(item.name(), 160) && !item.name().isBlank()
                                && number(item.quantity()) && !item.quantity().isBlank()
                                && Double.parseDouble(item.quantity().replace(',', '.')) > 0
                                && text(item.unit(), 30) && !item.unit().isBlank(), "Khẩu phần không hợp lệ.");
                    }
                }
                if (requireItemTimes) {
                    boolean hasMealContent = !meal.food().isBlank() || !meal.time().isBlank() || !meal.kcal().isBlank();
                    if (hasMealContent) {
                        require(!meal.time().isBlank(), "Chọn giờ cho bữa ăn \"" + meal.name().trim() + "\".");
                    }
                }
                if (!meal.time().isBlank()) {
                    String normalizedTime = meal.time().trim();
                    String existing = seenTimes.putIfAbsent(normalizedTime, "bữa ăn \"" + meal.name().trim() + "\"");
                    require(existing == null, "Giờ " + normalizedTime + " bị trùng với " + existing + ". Hãy chọn giờ khác.");
                }
            }
        } catch (ResponseStatusException failure) {
            throw new ResponseStatusException(failure.getStatusCode(), "Ngày " + dayKey + ": " + failure.getReason());
        }
    }
    private static boolean uuid(String value) {
        try { UUID.fromString(value); return true; }
        catch (IllegalArgumentException failure) { return false; }
    }
    private static boolean text(String value, int max) { return value != null && value.length() <= max; }
    private static boolean time(String value) { return value != null && (value.isBlank() || value.matches("([01][0-9]|2[0-3]):[0-5][0-9]")); }
    private static boolean optionalPositive(String value) { return value != null && (value.isBlank() || value.matches("[1-9][0-9]{0,3}")); }
    private static boolean number(String value) { return value != null && (value.isBlank() || value.matches("[0-9]{1,7}([.,][0-9]{1,3})?")); }
    private static void require(boolean condition, String message) { if (!condition) throw error(HttpStatus.BAD_REQUEST, message); }
    private static void conflict(boolean condition, String message) { if (!condition) throw error(HttpStatus.CONFLICT, message); }
    private static ResponseStatusException error(HttpStatus status, String message) { return new ResponseStatusException(status, message); }

    @Override
    @Transactional(readOnly = true)
    public List<PlannerTemplateSnapshot> listOwnedTemplates(UUID actorId) {
        return templates(actorId, true).stream()
                .map(MonthlyPlannerService::toTemplateSnapshot)
                .toList();
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<PlannerTemplateSnapshot> findOwnedTemplate(UUID actorId, UUID templateId) {
        if (templateId == null) {
            return Optional.empty();
        }
        authorize(actorId, false);
        var rows = jdbc.query(
                "SELECT id,name,version,days::text,schema_version,template_kind,start_date,end_exclusive,timezone,source_metadata::text FROM fitness.monthly_planner_templates WHERE owner_id=? AND id=?",
                (rs, n) -> mapTemplateRow(rs),
                actorId, templateId);
        return rows.stream()
                .map(MonthlyPlannerService::toTemplateSnapshot)
                .findFirst();
    }

    private static PlannerTemplateSnapshot toTemplateSnapshot(Template t) {
        return new PlannerTemplateSnapshot(
                t.id(),
                t.name(),
                t.version(),
                toSnapshotDays(t.days()),
                t.schemaVersion(),
                t.templateKind(),
                t.startDate(),
                t.endExclusive(),
                t.timezone()
        );
    }

    @Override
    @Transactional(readOnly = true)
    public boolean hasPersonalWorkoutStart(UUID student, Instant start, Instant end) {
        ZoneId zone = ZoneId.of(users.findCurrentUserById(student).orElseThrow().timezone());
        LocalDate last = end.minusNanos(1).atZone(zone).toLocalDate();
        for (LocalDate date = start.atZone(zone).toLocalDate(); !date.isAfter(last); date = date.plusDays(1)) {
            Day day = readMonth(student, YearMonth.from(date)).days().get(String.valueOf(date.getDayOfMonth()));
            if (day == null) continue;
            for (Exercise item : day.exercises()) {
                String time = item.time().isBlank() ? day.workoutTime() : item.time();
                if (time.isBlank()) continue;
                Instant at = date.atTime(java.time.LocalTime.parse(time)).atZone(zone).toInstant();
                if (at.isBefore(end) && (!at.isBefore(start) || at.plus(day.minutes(item), ChronoUnit.MINUTES).isAfter(start))) return true;
            }
        }
        return false;
    }

    @Override
    @Transactional(readOnly = true)
    public PlannerMonthSnapshot readOwnedMonth(UUID actorId, YearMonth month) {
        Month m = month(actorId, month.toString());
        return new PlannerMonthSnapshot(m.month(), m.version(), toSnapshotDays(m.days()), m.replacesMonth(), m.sourceTemplateId());
    }

    private static Map<String, PlannerDaySnapshot> toSnapshotDays(Map<String, Day> source) {
        if (source == null || source.isEmpty()) {
            return Map.of();
        }
        Map<String, PlannerDaySnapshot> copy = new LinkedHashMap<>();
        for (Map.Entry<String, Day> e : source.entrySet()) {
            Day d = e.getValue();
            List<PlannerExerciseSnapshot> exs = d.exercises().stream()
                    .map(x -> new PlannerExerciseSnapshot(
                            x.id(), x.name(), x.sets(), x.kind(), x.count(),
                            x.load(), x.time(), x.source(), x.itemId(), x.order(),
                            x.catalogVariationId(), x.variantLabel(), x.loadUnit(),
                            x.loadGuidance(), x.restSeconds(), x.notes(), x.parameterSources(), x.sessionId()))
                    .toList();
            List<PlannerMealSnapshot> mls = d.meals().stream()
                    .map(m -> new PlannerMealSnapshot(m.name(), m.food(), m.time(), m.kcal(), m.itemId(), m.order(), m.items(), m.mealType()))
                    .toList();
            copy.put(e.getKey(), new PlannerDaySnapshot(d.title(), d.workoutTime(), exs, mls, d.nutritionDay(), d.workoutSessions()));
        }
        return Collections.unmodifiableMap(copy);
    }
}
