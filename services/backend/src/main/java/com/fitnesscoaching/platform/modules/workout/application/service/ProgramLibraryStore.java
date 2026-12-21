package com.fitnesscoaching.platform.modules.workout.application.service;

import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerExerciseSnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.WorkoutSession;
import com.fitnesscoaching.platform.modules.workout.application.port.in.PersonalScheduleReplacementUseCase.Request;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleBatchUseCase.*;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.*;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutScheduleFailure;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** The server-owned delivery, never a client-supplied template flag, authorizes a later application. */
@Repository
public class ProgramLibraryStore {
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final CurrentUserQuery users;

    public ProgramLibraryStore(JdbcTemplate jdbc, ObjectMapper mapper, CurrentUserQuery users) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.users = users;
    }

    void freeze(UUID session, List<PlannerExerciseSnapshot> rows) {
        jdbc.update("insert into fitness.sealed_program_sessions(session_id,exercises) values (?,?::jsonb)",
                session, mapper.writeValueAsString(rows));
    }

    UUID receive(MonthlyPlannerService planner, Request request) {
        ConfirmBatch batch = request.batch();
        UUID student = batch.actorId();
        var items = batch.items().stream().sorted(Comparator.comparing(Item::localStart)).toList();
        LocalDate first = request.startDate() != null ? request.startDate() : items.getFirst().localStart().toLocalDate();
        LocalDate end = request.endExclusive() != null ? request.endExclusive() : items.getLast().localStart().toLocalDate().plusDays(1);
        String name = jdbc.queryForObject("select name from fitness.workout_plans where id=? and student_id=?",
                String.class, batch.planId(), student);
        var days = new TreeMap<String, Day>();
        for (Item item : items) {
            if (!append(days, item.planSessionId(), item.localStart(), item.localEnd())) throw invalid();
        }
        String trainer = users.findCurrentUserById(request.trainer()).map(u -> u.displayName()).orElse("HLV");
        var meta = Map.<String,Object>of("receivedProposalId", request.proposalId().toString(),
                "trainerName", trainer, "trainerId", request.trainer().toString());
        UUID id = UUID.randomUUID();
        try {
            planner.saveSnapshot(student, id, new SaveTemplate(name, 0, days, "receive-" + request.proposalId(),
                    2, "DATED_RANGE", first, end, batch.timezone(), meta));
        } catch (ResponseStatusException failure) {
            // The student only submitted an ID. Invalid content comes from the sealed source.
            if (failure.getStatusCode().value() == 400)
                throw new WorkoutScheduleFailure("WORKOUT_SCHEDULE_SOURCE_MISMATCH", 409);
            throw failure;
        }
        jdbc.update("insert into fitness.received_workout_programs(template_id,proposal_id,source_request) values (?,?,?::jsonb)",
                id, request.proposalId(), mapper.writeValueAsString(new Request(request.proposalId(), request.version(),
                        request.trainer(), first, end, batch)));
        return id;
    }

    // Old pending programs predate the extra authoring snapshot. Rebuild them from the sealed prescription.
    boolean append(Map<String, Day> days, UUID session, LocalDateTime start, LocalDateTime end) {
        if (session == null || end == null || end.isAfter(start.toLocalDate().plusDays(1).atStartOfDay())) return false;
        String date = start.toLocalDate().toString();
        String time = start.format(DateTimeFormatter.ofPattern("HH:mm"));
        String group = session.toString();
        var previous = days.getOrDefault(date, new Day("",time,List.of(),List.of()));
        var exercises = new ArrayList<>(previous.exercises());
        var sessions = new ArrayList<>(previous.workoutSessions());
        int duration = Math.toIntExact(Duration.between(start,end).toMinutes());
        if (duration <= 0) return false;
        var names = jdbc.query("""
                SELECT s.name, x.id, e.id, e.name, x.exercise_variation_id, x.target_sets, x.target_reps_min,
                    x.duration_seconds, x.rest_seconds, x.instructions, (f.exercises -> (x.sequence_number-1))::text
                FROM fitness.workout_plan_sessions s
                JOIN fitness.workout_plan_session_exercises x ON x.workout_plan_session_id=s.id
                JOIN fitness.exercise_variations v ON v.id=x.exercise_variation_id
                JOIN fitness.exercises e ON e.id=v.exercise_id
                LEFT JOIN fitness.sealed_program_sessions f ON f.session_id=s.id
                WHERE s.id=? ORDER BY x.sequence_number
                """, (rs,n) -> {
            String raw = rs.getString(11);
            var src = raw == null ? null : mapper.readValue(raw, PlannerExerciseSnapshot.class);
            boolean timed = rs.getObject(8) != null;
            String notes = src == null ? rs.getString(10) : src.notes();
            if (notes != null && notes.length() > 300) notes = notes.substring(0,300);
            exercises.add(new Exercise(rs.getString(3),src == null ? rs.getString(4) : src.name(),
                    Objects.toString(rs.getString(6),""),timed ? "seconds" : "reps",
                    Objects.toString(rs.getString(timed ? 8 : 7),""),src == null ? "" : Objects.toString(src.load(),""),
                    time,"CATALOG",rs.getString(2),exercises.size(),rs.getString(5),
                    src == null ? null : src.variantLabel(),src == null ? null : src.loadUnit(),
                    src == null ? null : src.loadGuidance(),rs.getObject(9,Integer.class),notes,
                    src == null ? null : src.parameterSources(),group));
            return rs.getString(1);
        }, session);
        if (names.isEmpty()) return false;
        sessions.add(new WorkoutSession(group,time,duration));
        days.put(date,new Day(previous.title().isBlank()?names.getFirst():previous.title(),previous.workoutTime(),
                exercises,previous.meals(),previous.nutritionDay(),sessions));
        return true;
    }

    Request shifted(UUID actor, UUID template, LocalDate first, String key) {
        var saved = jdbc.query("""
                SELECT r.source_request::text FROM fitness.received_workout_programs r
                JOIN fitness.monthly_planner_templates t ON t.id=r.template_id
                WHERE t.id=? AND t.owner_id=? AND t.version=1
                """, (rs,n)->mapper.readValue(rs.getString(1), Request.class),template,actor)
                .stream().findFirst().orElseThrow(ProgramLibraryStore::invalid);
        var b = saved.batch();
        if (!actor.equals(b.actorId()) || first == null) throw invalid();
        ZoneId zone = ZoneId.of(b.timezone());
        long delta = ChronoUnit.DAYS.between(saved.startDate(),first);
        var items = b.items().stream().map(i -> {
            var start = i.localStart().plusDays(delta);
            var end = i.localEnd().plusDays(delta);
            return new Item(i.clientItemId(),i.planSessionId(),i.weekNumber(),i.dayNumber(),i.sequenceNumber(),
                    start,end,offset(start,zone),offset(end,zone));
        }).toList();
        var anchor = first.with(java.time.temporal.TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        return new Request(saved.proposalId(),saved.version(),saved.trainer(),first,saved.endExclusive().plusDays(delta),
                new ConfirmBatch(actor,b.planId(),b.sourcePlanVersionId(),b.expectedPlanAggregateVersion(),
                        anchor,b.timezone(),items,key));
    }

    void applied(UUID template, UUID batch) {
        jdbc.update("update fitness.received_workout_programs set last_batch_id=? where template_id=?",batch,template);
    }

    private static String offset(LocalDateTime value, ZoneId zone) {
        var offsets = zone.getRules().getValidOffsets(value);
        if (offsets.size()!=1) throw invalid();
        return offsets.getFirst().equals(ZoneOffset.UTC) ? "+00:00" : offsets.getFirst().getId();
    }
    private static WorkoutScheduleFailure invalid() {
        return new WorkoutScheduleFailure("WORKOUT_SCHEDULE_INVALID_RANGE",409);
    }
}
