package com.fitnesscoaching.platform.modules.workout.application.service;

import com.fitnesscoaching.platform.modules.workout.application.port.in.PersonalScheduleReplacementUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleBatchUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleChangeUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutScheduleCalendarReadPort;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutScheduleCalendarReadPort.Existing;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Day;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Exercise;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Month;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutScheduleFailure;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;

@Service
@Transactional(propagation = Propagation.MANDATORY)
public class PersonalScheduleReplacementService implements PersonalScheduleReplacementUseCase {
    @org.springframework.beans.factory.annotation.Autowired
    private ProgramLibraryStore programs;
    private final MonthlyPlannerService planner;
    private final WorkoutScheduleCalendarReadPort calendar;
    private final WorkoutScheduleChangeUseCase changes;
    private final WorkoutScheduleBatchUseCase batches;
    private final Clock clock;
    private final ObjectMapper mapper;

    public PersonalScheduleReplacementService(MonthlyPlannerService planner, WorkoutScheduleCalendarReadPort calendar,
            WorkoutScheduleChangeUseCase changes, WorkoutScheduleBatchUseCase batches, Clock clock, ObjectMapper mapper) {
        this.planner = planner;
        this.calendar = calendar;
        this.changes = changes;
        this.batches = batches;
        this.clock = clock;
        this.mapper = mapper;
    }

    private record Plan(Preview preview, Map<YearMonth, Month> months, Map<YearMonth, Map<String, Day>> updates,
                        Map<String, Day> copy, List<Existing> replacements, boolean libraryApply) {}

    @Override public UUID receiveProgram(Request request) {
        if (!batches.isProgram(request.batch(), request.trainer())) return null;
        return programs.receive(planner, request);
    }

    public Preview previewProgram(UUID student, UUID template, LocalDate start) {
        return inspect(programs.shifted(student,template,start,"preview-program"), true).preview();
    }

    public void applyProgram(UUID student, UUID template, MonthlyPlannerService.Apply input) {
        Request request = programs.shifted(student,template,input.startDate(),input.commandKey());
        Plan plan = inspect(request, true);
        if (input.previewToken()==null || !input.previewToken().equals(plan.preview().previewToken()))
            throw failure("PREVIEW_STALE");
        boolean changed = plan.preview().replacedDays()>0;
        commit(request,plan,input.previewToken(),changed ? "REPLACE_PERSONAL_RANGE" : null,
                changed ? input.savePersonalCopy() : null, "program-copy-" + UUID.nameUUIDFromBytes(input.commandKey().getBytes(StandardCharsets.UTF_8)));
        var batch = batches.applyProgram(request.batch(), request.proposalId(),request.trainer());
        programs.applied(template,batch.batchId());
    }

    @Override public Preview preview(Request request) {
        return inspect(request,false).preview();
    }

    @Override public UUID replace(Request request, String token, String mode, Boolean save) {
        return commit(request,inspect(request,false),token,mode,save,"proposal-copy-" + request.proposalId());
    }

    private UUID commit(Request request, Plan plan, String token, String mode, Boolean save, String copyKey) {
        Preview preview = plan.preview();
        if (token != null && !token.equals(preview.previewToken()))
            throw failure("PREVIEW_STALE");
        if (preview.blocker() != null) throw failure(preview.blocker().code());
        if (preview.replacedDays() == 0) {
            if (mode != null || save != null) throw failure("PREVIEW_STALE");
            return null;
        }
        if (token == null || !"REPLACE_PERSONAL_RANGE".equals(mode) || save == null)
            throw failure("REPLACEMENT_CONFIRMATION_REQUIRED");

        var student = request.batch().actorId();
        UUID saved = null;
        if (save) {
            if (!preview.canSaveCopy()) throw failure("COPY_FAILED");
            saved = UUID.randomUUID();
            try {
                planner.saveSnapshot(student, saved, new MonthlyPlannerService.SaveTemplate(
                        copyName(preview.startDate(), preview.endExclusive().minusDays(1)), 0, plan.copy(),
                        copyKey, 2, "DATED_RANGE",
                        preview.startDate(), preview.endExclusive(), preview.timezone(), null));
            } catch (RuntimeException invalidCopy) {
                throw new WorkoutScheduleFailure("WORKOUT_SCHEDULE_COPY_FAILED", 409);
            }
        }
        for (var entry : plan.updates().entrySet())
            planner.replaceWorkouts(student, plan.months().get(entry.getKey()), entry.getValue());
        for (var row : plan.replacements()) {
            long version = row.version();
            if (!row.sealed() && "SCHEDULED".equals(row.status())) {
                String key = UUID.nameUUIDFromBytes((request.proposalId() + "/" + row.id()).getBytes(StandardCharsets.UTF_8)).toString();
                changes.cancel(new WorkoutScheduleChangeUseCase.Cancel(row.id(), student, version,
                        "Học viên áp dụng giáo án", key));
                version++;
            }
            if (plan.libraryApply()) planner.supersede(student, row.id(), version);
        }
        return saved;
    }

    private Plan inspect(Request request, boolean libraryApply) {
        var batch = request.batch();
        var student = batch.actorId();
        ZoneId zone = planner.lockForReplacement(student);
        Instant now = clock.instant();
        var incoming = (libraryApply ? batches.inspectProgram(batch, request.trainer())
                : batches.inspectAcceptance(batch, request.trainer())).stream()
                .sorted(Comparator.comparing(WorkoutScheduleBatchUseCase.ConfirmedItem::plannedStartAt)).toList();
        LocalDate first = incoming.getFirst().plannedStartAt().atZone(zone).toLocalDate();
        LocalDate last = incoming.getLast().plannedStartAt().atZone(zone).toLocalDate();
        // An explicit range consists of civil dates. Never grow it because a converted instant crossed a boundary.
        LocalDate start = request.startDate() == null ? first : request.startDate();
        LocalDate end = request.endExclusive() == null ? last.plusDays(1) : request.endExclusive();
        if (start.isAfter(first) || !last.isBefore(end) || end.isAfter(start.plusDays(90)))
            throw failure("INVALID_RANGE");
        Instant from = start.atStartOfDay(zone).toInstant(), until = end.atStartOfDay(zone).toInstant();
        Instant through = incoming.stream().map(WorkoutScheduleBatchUseCase.ConfirmedItem::plannedEndAt)
                .max(Instant::compareTo).filter(i -> i.isAfter(until)).orElse(until);
        var rows = calendar.replacementWindow(student, from, through);
        var months = new TreeMap<YearMonth, Month>();
        var updates = new TreeMap<YearMonth, Map<String, Day>>();
        var copy = new TreeMap<String, Day>();
        var replacements = new ArrayList<Existing>();
        boolean copyComplete = true;
        var protectedIds = new HashSet<String>();
        var days = new ArrayList<DayImpact>();
        var existingIds = new HashMap<String, Existing>();
        for (var row : rows) existingIds.put(row.id().toString(), row);
        var mirrored = new HashSet<String>();
        Block block = start.isBefore(now.atZone(zone).toLocalDate()) ? new Block(start, "", "DAY_LOCKED") : null;
        for (LocalDate date : start.datesUntil(end).toList()) {
            var ym = YearMonth.from(date);
            var month = months.computeIfAbsent(ym, m -> planner.replacementMonth(student, m));
            String index = String.valueOf(date.getDayOfMonth());
            Day day = month.days().get(index);
            var old = new ArrayList<Session>();
            var kept = new ArrayList<Session>();
            var added = new ArrayList<Session>();
            for (var item : incoming) {
                if (item.plannedStartAt().atZone(zone).toLocalDate().equals(date))
                    added.add(new Session(null, time(item.plannedStartAt(), zone), time(item.plannedEndAt(), zone), item.clientItemId()));
            }
            if (libraryApply && day != null) {
                // Empty incoming dates are rest days. Snapshot the entire previous day, including meals.
                copy.put(date.toString(), day);
                updates.computeIfAbsent(ym, m -> new TreeMap<>(month.days())).remove(index);
                var seen = new HashSet<String>();
                for (Exercise exercise : day.exercises()) {
                    String hour = hour(day, exercise);
                    String id = exercise.sessionId();
                    String group = id == null || id.isBlank() ? "time:" + hour : id;
                    if (!seen.add(group)) continue;
                    if (existingIds.containsKey(group)) {
                        mirrored.add(group);
                        continue;
                    }
                    old.add(new Session(day.title().isBlank() ? exercise.name() : day.title(), hour, null, null));
                }
                for (var meal : day.meals())
                    old.add(new Session("Bữa ăn · " + meal.name(), meal.time(), null, null));
                if (old.isEmpty() && seen.isEmpty())
                    old.add(new Session(day.title().isBlank() ? "Lịch cá nhân" : day.title(), "", null, null));
            } else if (day != null && !day.exercises().isEmpty()) {
                var remove = new HashSet<Exercise>();
                var groups = new LinkedHashMap<String, List<Exercise>>();
                for (Exercise exercise : day.exercises()) {
                    String id = exercise.sessionId();
                    String group = id == null || id.isBlank() ? "time:" + hour(day, exercise) : id;
                    groups.computeIfAbsent(group, k -> new ArrayList<>()).add(exercise);
                }
                for (var group : groups.entrySet()) {
                    var exercises = group.getValue();
                    String hour = hour(day, exercises.getFirst());
                    var row = existingIds.get(group.getKey());
                    boolean editable = exercises.stream().allMatch(ex -> future(date, hour(day, ex), zone, now));
                    if (row != null) {
                        editable &= replaceable(row, from, until, now) && row.start().atZone(zone).toLocalDate().equals(date);
                        if (editable) mirrored.add(group.getKey());
                        else protectedIds.add(group.getKey());
                    }
                    if (editable) remove.addAll(exercises);
                    if (!editable && block == null) {
                        for (var exercise : exercises) {
                            var time = hour(day, exercise);
                            if (time.isBlank()) continue;
                            var local = date.atTime(LocalTime.parse(time));
                            if (zone.getRules().getValidOffsets(local).size() != 1) {
                                block = new Block(date, time, "DAY_LOCKED");
                                break;
                            }
                            Instant at = local.atZone(zone).toInstant();
                            Instant finish = at.plusSeconds(60L * day.minutes(exercise));
                            if (incoming.stream().anyMatch(i -> (!i.plannedStartAt().isAfter(at) || i.plannedStartAt().isBefore(finish))
                                    && i.plannedEndAt().isAfter(at)))
                                block = new Block(date, time, "OVERLAP");
                        }
                    }
                    if (row == null) {
                        String name = day.title().isBlank() ? exercises.getFirst().name() : day.title();
                        (editable ? old : kept).add(new Session(name, hour, day.minutes(exercises.getFirst()) == 0 ? null : LocalTime.parse(hour).plusMinutes(day.minutes(exercises.getFirst())).toString(), null));
                    }
                }
                if (!remove.isEmpty()) {
                    var removed = day.exercises().stream().filter(remove::contains).toList();
                    var remaining = day.exercises().stream().filter(ex -> !remove.contains(ex)).toList();
                    copy.put(date.toString(), new Day(day.title(), day.workoutTime(), removed, List.of(), null, day.sessionsFor(removed)));
                    var next = updates.computeIfAbsent(ym, m -> new TreeMap<>(month.days()));
                    if (remaining.isEmpty() && day.meals().isEmpty() && day.nutritionDay() == null) next.remove(index);
                    else next.put(index, new Day(remaining.isEmpty() ? "" : day.title(),
                            remaining.isEmpty() ? "" : day.workoutTime(), remaining, day.meals(), day.nutritionDay(), day.sessionsFor(remaining)));
                }
            }
            for (Existing row : rows) {
                if (!row.start().atZone(zone).toLocalDate().equals(date)) continue;
                var session = new Session(row.name(), time(row.start(), zone), time(row.end(), zone), null);
                boolean protectedSession = row.sealed() || !"SCHEDULED".equals(row.status()) || !row.start().isAfter(now);
                if (libraryApply && protectedSession && block == null)
                    block = new Block(date, time(row.start(), zone), "DAY_LOCKED");
                boolean replace = libraryApply
                        ? !row.linked() && !protectedSession
                        : replaceable(row, from, until, now) && !protectedIds.contains(row.id().toString());
                if (replace) {
                    if (libraryApply && !mirrored.contains(row.id().toString())) {
                        boolean copied = row.end() != null && programs.append(copy,row.sessionId(),row.start().atZone(zone).toLocalDateTime(),
                                row.end().atZone(zone).toLocalDateTime());
                        if (copied) mirrored.add(row.id().toString());
                        else copyComplete = false;
                    }
                    replacements.add(row);
                    old.add(session);
                } else kept.add(session);
            }
            old.sort(Comparator.comparing(Session::start));
            kept.sort(Comparator.comparing(Session::start));
            days.add(new DayImpact(date, old, added, kept));
        }
        // The last incoming workout can run into a protected day outside the replacement window.
        // Read those months for the conflict check and token only. Never add them to updates.
        if (through.isAfter(until)) {
            LocalDate lastOccupied = through.minusNanos(1).atZone(zone).toLocalDate();
            for (LocalDate date = end; !date.isAfter(lastOccupied); date = date.plusDays(1)) {
                var month = months.computeIfAbsent(YearMonth.from(date), m -> planner.replacementMonth(student, m));
                var outside = month.days().get(String.valueOf(date.getDayOfMonth()));
                if (outside == null || block != null) continue;
                for (Exercise exercise : outside.exercises()) {
                    var time = hour(outside, exercise);
                    if (time.isBlank()) continue;
                    var local = date.atTime(LocalTime.parse(time));
                    var offsets = zone.getRules().getValidOffsets(local);
                    if (offsets.size() != 1 || local.toInstant(offsets.getFirst()).isBefore(through)) {
                        block = new Block(date, time, "OVERLAP");
                        break;
                    }
                }
            }
        }
        replacements.sort(Comparator.comparing(Existing::id));
        for (var row : rows) {
            if (replacements.contains(row)) continue;
            if (row.end() == null && ("SCHEDULED".equals(row.status()) || "IN_PROGRESS".equals(row.status()))) {
                block = new Block(row.start().atZone(zone).toLocalDate(), time(row.start(), zone), "EXISTING_END_UNKNOWN");
                break;
            }
            if (row.end() == null) continue;
            for (var item : incoming) {
                if (block == null && item.plannedStartAt().isBefore(row.end()) && item.plannedEndAt().isAfter(row.start())) {
                    boolean duplicate = item.planSessionId().equals(row.sessionId()) && item.plannedStartAt().equals(row.start());
                    block = new Block(item.plannedStartAt().atZone(zone).toLocalDate(), time(item.plannedStartAt(), zone),
                            duplicate ? "DUPLICATE" : "OVERLAP");
                }
            }
        }
        for (String id : protectedIds) {
            if (mirrored.contains(id) || replacements.contains(existingIds.get(id))) {
                var row = existingIds.get(id);
                block = new Block(row.start().atZone(zone).toLocalDate(), time(row.start(), zone), "DAY_LOCKED");
                break;
            }
        }
        var changed = days.stream().filter(day -> !day.current().isEmpty()).toList();
        long rests = changed.stream().filter(day -> day.incoming().isEmpty() && day.retained().isEmpty()).count();
        // Never silently drop meals or unsupported prescriptions from a requested backup.
        boolean canSave = copyComplete && !copy.isEmpty() && replacements.stream().allMatch(row -> mirrored.contains(row.id().toString()));
        String token = digest(Arrays.asList(student, request.proposalId(), request.version(), request.trainer(),
                batch.planId(), batch.sourcePlanVersionId(), batch.expectedPlanAggregateVersion(), batch.items(),
                start, end, zone.getId(), months.values().stream().map(Month::version).toList(), rows, days, block, canSave));
        var view = new Preview(request.proposalId(), request.version(), start, end, zone.getId(), incoming.size(),
                changed.size(), rests, days, block, canSave, token);
        return new Plan(view, months, updates, copy, replacements, libraryApply);
    }

    private static boolean replaceable(Existing row, Instant from, Instant until, Instant now) {
        return row.personal() && !row.linked() && !row.sealed() && "SCHEDULED".equals(row.status())
                && row.end() != null && row.start().isAfter(now) && !row.start().isBefore(from) && row.start().isBefore(until);
    }

    private static boolean future(LocalDate date, String hour, ZoneId zone, Instant now) {
        if (hour.isBlank()) return date.isAfter(now.atZone(zone).toLocalDate());
        var local = date.atTime(LocalTime.parse(hour));
        return zone.getRules().getValidOffsets(local).size() == 1 && local.atZone(zone).toInstant().isAfter(now);
    }

    private static String hour(Day day, Exercise ex) {
        return ex.time() == null || ex.time().isBlank() ? day.workoutTime() : ex.time();
    }

    private static String time(Instant value, ZoneId zone) {
        return value == null ? null : value.atZone(zone).format(DateTimeFormatter.ofPattern("HH:mm"));
    }

    private static String copyName(LocalDate start, LocalDate last) {
        String prefix = start.equals(last) ? "" : start.format(DateTimeFormatter.ofPattern(
                start.getYear() != last.getYear() ? "dd/MM/uuuu" : start.getMonth() != last.getMonth() ? "dd/MM" : "dd")) + "–";
        return "Lịch cá nhân · " + prefix + last.format(DateTimeFormatter.ofPattern("dd/MM/uuuu"));
    }

    private String digest(Object evidence) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(mapper.writeValueAsBytes(evidence)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static WorkoutScheduleFailure failure(String code) {
        return new WorkoutScheduleFailure("WORKOUT_SCHEDULE_" + code, 409);
    }
}
