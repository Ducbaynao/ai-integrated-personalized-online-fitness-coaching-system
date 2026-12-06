package com.fitnesscoaching.platform.modules.workout.application.service;

import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleChangeUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutPlanPersistencePort;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutScheduleCalendarReadPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import com.fasterxml.jackson.annotation.JsonCreator;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.*;
import java.util.*;

/** Calendar designs are separate from executable Workout occurrences and actual logs. */
@Service
@Transactional
public class MonthlyPlannerService {
    public record Exercise(String id, String name, String sets, String kind, String count, String load, String time, String source, String itemId, Integer order) {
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
        }
        public Exercise(String id, String name, String sets, String kind, String count, String load, String time, String source) {
            this(id, name, sets, kind, count, load, time, source, "", null);
        }
    }
    public record Meal(String name, String food, String time, String kcal, String itemId, Integer order) {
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
    public record Day(String title, String workoutTime, List<Exercise> exercises, List<Meal> meals) {
        public Day {
            if (title == null) title = "";
            if (workoutTime == null) workoutTime = "";
            if (exercises == null) exercises = List.of();
            if (meals == null) meals = List.of();
        }
    }
    public record Days(Map<String, Day> days) {}
    public record Template(UUID id, String name, long version, Map<String, Day> days) {}
    public record Month(String month, long version, Map<String, Day> days, boolean replacesMonth, UUID sourceTemplateId) {
        public Month(String month, long version, Map<String, Day> days, boolean replacesMonth) {
            this(month, version, days, replacesMonth, null);
        }
    }
    public record SaveTemplate(String name, long expectedVersion, Map<String, Day> days, String commandKey) {}
    public record SaveMonth(long expectedVersion, Map<String, Day> days, String commandKey) {}
    public record CalendarChange(String month, long expectedVersion, Map<String, Day> days) {}
    public record SaveCalendars(List<CalendarChange> calendars, String commandKey) {}
    public record Calendars(List<Month> calendars) {}
    public record Apply(long expectedVersion, long templateVersion, String month, String timezone, String commandKey) {}

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final CurrentUserQuery users;
    private final CurrentCoachingContextQuery contexts;
    private final Clock clock;
    private final ExerciseCatalogUseCase exercises;
    private final WorkoutPlanPersistencePort workoutPlans;
    private final WorkoutScheduleCalendarReadPort calendar;
    private final WorkoutScheduleChangeUseCase scheduleChanges;

    public MonthlyPlannerService(JdbcTemplate jdbc, ObjectMapper mapper, CurrentUserQuery users,
            CurrentCoachingContextQuery contexts, Clock clock, WorkoutPlanPersistencePort workoutPlans,
            WorkoutScheduleCalendarReadPort calendar, WorkoutScheduleChangeUseCase scheduleChanges, ExerciseCatalogUseCase exercises) {
        this.jdbc = jdbc; this.mapper = mapper; this.users = users; this.contexts = contexts; this.clock = clock;
        this.workoutPlans = workoutPlans; this.calendar = calendar; this.scheduleChanges = scheduleChanges;
        this.exercises = exercises;
    }

    @Transactional(readOnly = true)
    public List<Template> templates(UUID actor) {
        authorize(actor, false);
        return jdbc.query("SELECT id,name,version,days::text FROM fitness.monthly_planner_templates WHERE owner_id=? ORDER BY updated_at DESC,id",
                (rs, n) -> new Template(rs.getObject(1, UUID.class), rs.getString(2), rs.getLong(3), readDays(rs.getString(4))), actor);
    }

    /** Owner-scoped source for an immutable chat share; recipients never read the owner's library. */
    @Transactional(readOnly = true)
    public Template templateForSharing(UUID actor, UUID id) {
        authorize(actor, false);
        var rows = jdbc.query("SELECT id,name,version,days::text FROM fitness.monthly_planner_templates WHERE owner_id=? AND id=?",
                (rs, n) -> new Template(rs.getObject(1, UUID.class), rs.getString(2), rs.getLong(3), readDays(rs.getString(4))), actor, id);
        if (rows.isEmpty()) throw error(HttpStatus.NOT_FOUND, "Không tìm thấy giáo án.");
        return rows.getFirst();
    }

    public Template saveTemplate(UUID actor, UUID id, SaveTemplate input) {
        authorize(actor, false); lock(actor);
        authorize(actor, false);
        String hash = hash(List.of("TEMPLATE", id, input));
        Template replay = replay(actor, input.commandKey(), hash, Template.class);
        if (replay != null) return replay;
        validateDays(input.days(), 30, true);
        validateReferences(input.days());
        require(input.name() != null && !input.name().isBlank() && input.name().length() <= 160, "Nhập tên giáo án.");
        List<Long> versions = jdbc.query("SELECT version FROM fitness.monthly_planner_templates WHERE id=? AND owner_id=? FOR UPDATE", (rs, n) -> rs.getLong(1), id, actor);
        long current = versions.isEmpty() ? 0 : versions.getFirst();
        conflict(current == input.expectedVersion(), "Giáo án đã thay đổi. Hãy tải lại.");
        if (current == 0 && !jdbc.query("SELECT id FROM fitness.monthly_planner_templates WHERE id=?", (rs,n) -> rs.getObject(1), id).isEmpty())
            throw error(HttpStatus.NOT_FOUND, "Không tìm thấy giáo án.");
        Template result = new Template(id, input.name().trim(), current + 1, Map.copyOf(input.days()));
        jdbc.update("""
            INSERT INTO fitness.monthly_planner_templates(id,owner_id,name,version,days) VALUES (?,?,?,?,?::jsonb)
            ON CONFLICT(id) DO UPDATE SET name=excluded.name,version=excluded.version,days=excluded.days,updated_at=now()
            """, id, actor, result.name(), result.version(), json(new Days(result.days())));
        receipt(actor, input.commandKey(), hash, result);
        return result;
    }

    @Transactional(readOnly = true)
    public Month month(UUID actor, String month) {
        authorize(actor, true);
        return readMonth(actor, parseMonth(month));
    }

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
        requireSelfDirected(actor);
        var user = users.findCurrentUserById(actor).orElseThrow();
        ZoneId zone = ZoneId.of(user.timezone());
        Set<Integer> changed = new HashSet<>();
        var affectedDays = new HashSet<>(current.days().keySet());
        affectedDays.addAll(input.days().keySet());
        affectedDays.forEach(day -> {
            Day value = input.days().getOrDefault(day, new Day("", "", List.of(), List.of()));
            Day previous = current.days().get(day);
            if (previous == null ? !value.exercises().isEmpty() || !value.workoutTime().isBlank()
                    : !value.exercises().equals(previous.exercises()) || !value.workoutTime().equals(previous.workoutTime()))
                changed.add(Integer.parseInt(day));
        });
        cancelReplacedWorkouts(actor, target, zone, changed, input.commandKey());
        Month result = writeMonth(actor, target, current.version() + 1, input.days(), null, current.replacesMonth());
        receipt(actor, input.commandKey(), hash, result);
        return result;
    }

    /** A cross-month drag is one transaction, including cancellation and both revisions. */
    public Calendars saveCalendars(UUID actor, SaveCalendars input) {
        authorize(actor, true); lock(actor); authorize(actor, true);
        String digest = hash(List.of("CALENDARS", input));
        Calendars replay = replay(actor, input.commandKey(), digest, Calendars.class);
        if (replay != null) return replay;
        requireSelfDirected(actor);
        require(input.calendars() != null && !input.calendars().isEmpty() && input.calendars().size() <= 2, "Chọn một hoặc hai tháng.");
        var seen = new HashSet<YearMonth>();
        LocalDate today = LocalDate.now(clock.withZone(ZoneId.of(users.findCurrentUserById(actor).orElseThrow().timezone())));
        for (CalendarChange change : input.calendars()) {
            require(change != null, "Tháng không hợp lệ.");
            YearMonth month = parseMonth(change.month());
            require(seen.add(month), "Tháng bị trùng.");
            validateDays(change.days(), month.lengthOfMonth(), false);
            Month current = readMonth(actor, month);
            conflict(current.version() == change.expectedVersion(), "Lịch đã thay đổi. Hãy tải lại trước khi lưu.");
            var dayKeys = new HashSet<>(current.days().keySet());
            dayKeys.addAll(change.days().keySet());
            for (String day : dayKeys) {
                if (!Objects.equals(current.days().get(day), change.days().get(day)))
                    require(!month.atDay(Integer.parseInt(day)).isBefore(today), "Không thể thay đổi kế hoạch ngày đã qua.");
            }
        }
        var saved = new ArrayList<Month>();
        for (CalendarChange change : input.calendars()) {
            String childKey = "calendar-" + hash(List.of(input.commandKey(), change.month()));
            saved.add(saveMonth(actor, change.month(), new SaveMonth(change.expectedVersion(), change.days(), childKey)));
        }
        var result = new Calendars(List.copyOf(saved));
        receipt(actor, input.commandKey(), digest, result);
        return result;
    }

    public Month apply(UUID actor, UUID templateId, Apply input) {
        authorize(actor, true); lock(actor);
        authorize(actor, true);
        require(input.timezone() != null && ZoneId.getAvailableZoneIds().contains(input.timezone()), "Múi giờ không hợp lệ.");
        require(input.timezone().equals(users.findCurrentUserById(actor).orElseThrow().timezone()), "Múi giờ đã thay đổi. Hãy tải lại hồ sơ.");
        YearMonth target = parseMonth(input.month());
        String hash = hash(List.of("APPLY", templateId, input));
        Month replay = replay(actor, input.commandKey(), hash, Month.class);
        if (replay != null) return replay;
        conflict(target.equals(YearMonth.from(Instant.now(clock).atZone(ZoneId.of(input.timezone())))), "Tháng hiện tại đã thay đổi. Hãy mở lại kho giáo án.");
        Template template = templates(actor).stream().filter(row -> row.id().equals(templateId)).findFirst()
                .orElseThrow(() -> error(HttpStatus.NOT_FOUND, "Không tìm thấy giáo án."));
        conflict(template.version() == input.templateVersion(), "Giáo án đã thay đổi. Hãy tải lại.");
        validateReferences(template.days());
        Month current = readMonth(actor, target);
        conflict(current.version() == input.expectedVersion(), "Lịch đã thay đổi. Hãy tải lại trước khi áp dụng.");
        requireSelfDirected(actor);
        cancelReplacedWorkouts(actor, target, ZoneId.of(input.timezone()),
                new HashSet<>(java.util.stream.IntStream.rangeClosed(1, Math.min(30, target.lengthOfMonth())).boxed().toList()), input.commandKey());
        Map<String, Day> replaced = replaceDays(current.days(), template.days(), target.lengthOfMonth());
        Month result = writeMonth(actor, target, current.version() + 1, replaced, templateId, true);
        receipt(actor, input.commandKey(), hash, result);
        return result;
    }

    public static Map<String, Day> replaceDays(Map<String, Day> current, Map<String, Day> template, int length) {
        Map<String, Day> result = new TreeMap<>(current);
        for (int day = 1; day <= Math.min(30, length); day++) {
            String key = String.valueOf(day);
            if (template.containsKey(key)) result.put(key, template.get(key)); else result.remove(key);
        }
        return result;
    }

    private Month readMonth(UUID actor, YearMonth month) {
        return jdbc.query("""
            SELECT r.version,r.days::text,r.replaces_month,r.source_template_id FROM fitness.monthly_planner_months m
            JOIN fitness.monthly_planner_revisions r ON r.id=m.revision_id WHERE m.student_id=? AND m.month=?
            """, (rs,n) -> new Month(month.toString(), rs.getLong(1), readDays(rs.getString(2)), rs.getBoolean(3), rs.getObject(4, UUID.class)), actor, month.atDay(1))
                .stream().findFirst().orElse(new Month(month.toString(), 0, Map.of(), false, null));
    }
    private Month writeMonth(UUID actor, YearMonth month, long version, Map<String, Day> days, UUID template, boolean replacesMonth) {
        UUID revision = UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.monthly_planner_revisions(id,student_id,month,version,days,source_template_id,actor_id,replaces_month) VALUES (?,?,?,?,?::jsonb,?,?,?)",
                revision, actor, month.atDay(1), version, json(new Days(days)), template, actor, replacesMonth);
        jdbc.update("INSERT INTO fitness.monthly_planner_months(student_id,month,revision_id) VALUES (?,?,?) ON CONFLICT(student_id,month) DO UPDATE SET revision_id=excluded.revision_id",
                actor, month.atDay(1), revision);
        return new Month(month.toString(), version, Map.copyOf(days), replacesMonth, template);
    }
    private void authorize(UUID actor, boolean student) {
        var user = users.findCurrentUserById(actor).orElseThrow(() -> error(HttpStatus.UNAUTHORIZED, "Vui lòng đăng nhập lại."));
        if (user.status() != AccountStatus.ACTIVE || (student ? !user.capabilities().hasStudentProfile()
                : !user.capabilities().hasStudentProfile() && !user.capabilities().hasTrainerProfile()))
            throw error(HttpStatus.FORBIDDEN, "Tài khoản không có quyền dùng lịch này.");
    }
    private void requireSelfDirected(UUID actor) {
        var context = contexts.findEffectiveContext(actor, true);
        if (context.isPresent() && context.get().mode() == CurrentCoachingContextQuery.Mode.HUMAN_COACH)
            throw error(HttpStatus.FORBIDDEN, "Kế hoạch hiện tại do HLV quản lý. Hãy gửi giáo án cho HLV để được điều chỉnh.");
    }
    private void lock(UUID actor) {
        workoutPlans.lockStudentAndActor(actor, actor);
        jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended(?::text,0))", (rs,n) -> 0, "monthly-planner:" + actor);
    }
    private void cancelReplacedWorkouts(UUID actor, YearMonth month, ZoneId zone, Set<Integer> days, String commandKey) {
        var from = month.atDay(1).atStartOfDay(zone).toInstant();
        var until = month.plusMonths(1).atDay(1).atStartOfDay(zone).toInstant();
        var rows = new ArrayList<WorkoutScheduleCalendarReadPort.Row>();
        for (int page = 0; ; page++) {
            var result = calendar.findStudentWindow(actor, from, until, page, 100);
            rows.addAll(result.items());
            if (rows.size() >= result.totalItems() || result.items().isEmpty()) break;
        }
        for (var row : rows) {
            if (!"SCHEDULED".equals(row.status()) || row.executionStartedAt() != null
                    || !days.contains(row.plannedStartAt().atZone(zone).getDayOfMonth())) continue;
            String key = UUID.nameUUIDFromBytes((commandKey + row.occurrenceId()).getBytes(StandardCharsets.UTF_8)).toString();
            scheduleChanges.cancel(new WorkoutScheduleChangeUseCase.Cancel(row.occurrenceId(), actor, row.occurrenceVersion(),
                    "Thay lịch kế hoạch bằng giáo án tháng", key));
        }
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
            try {
            Day day = entry.getValue();
            require(day != null && text(day.title(), 160) && time(day.workoutTime()) && day.exercises() != null && day.exercises().size() <= 40
                    && day.meals() != null && day.meals().size() <= 10, "Nội dung ngày không hợp lệ.");
            Map<String, String> seenTimes = new HashMap<>();
            for (Exercise exercise : day.exercises()) {
                require(exercise != null
                        && Set.of("CATALOG", "CUSTOM").contains(exercise.source())
                        && text(exercise.name(), 160) && !exercise.name().isBlank()
                        && optionalPositive(exercise.sets()) && optionalPositive(exercise.count())
                        && exercise.kind() != null && Set.of("reps", "seconds").contains(exercise.kind())
                        && number(exercise.load())
                        && time(exercise.time())
                        && text(exercise.itemId(), 60)
                        && (exercise.order() == null || exercise.order() >= 0),
                    "Thông số bài tập không hợp lệ.");
                if (requireItemTimes) {
                    require(!exercise.time().isBlank(), "Chọn giờ cho bài tập \"" + exercise.name().trim() + "\".");
                }
                if ("CATALOG".equals(exercise.source())) {
                    require(text(exercise.id(), 60) && !exercise.id().isBlank() && uuid(exercise.id()),
                        "Bài tập thư viện phải có mã hợp lệ.");
                } else {
                    require(exercise.id().isBlank(),
                        "Bài tập tự nhập không được gán mã danh mục.");
                }
                if (!exercise.time().isBlank()) {
                    String normalizedTime = exercise.time().trim();
                    String existing = seenTimes.putIfAbsent(normalizedTime, "bài tập \"" + exercise.name().trim() + "\"");
                    require(existing == null, "Giờ " + normalizedTime + " bị trùng với " + existing + ". Hãy chọn giờ khác.");
                }
            }
            for (Meal meal : day.meals()) {
                require(meal != null && text(meal.name(), 60) && !meal.name().isBlank()
                        && text(meal.food(), 1000) && time(meal.time()) && number(meal.kcal())
                        && text(meal.itemId(), 60) && (meal.order() == null || meal.order() >= 0), "Bữa ăn không hợp lệ.");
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
                throw new ResponseStatusException(failure.getStatusCode(), "Ngày " + entry.getKey() + ": " + failure.getReason());
            }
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
}
