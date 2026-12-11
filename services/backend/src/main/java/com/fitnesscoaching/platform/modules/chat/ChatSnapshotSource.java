package com.fitnesscoaching.platform.modules.chat;

import com.fitnesscoaching.platform.modules.schedule.application.service.PlannerService;
import com.fitnesscoaching.platform.modules.measurement.application.service.MeasurementService;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

@Service
class ChatSnapshotSource {
    record Selection(String kind, LocalDate from, LocalDate until, String timezone, Boolean workouts, Boolean meals, List<UUID> measurements,
                     @JsonInclude(JsonInclude.Include.NON_NULL) UUID templateId,
                     @JsonInclude(JsonInclude.Include.NON_NULL) Long templateVersion) {
        Selection(String kind, LocalDate from, LocalDate until, String timezone, Boolean workouts, Boolean meals, List<UUID> measurements) {
            this(kind, from, until, timezone, workouts, meals, measurements, null, null);
        }
    }
    record Line(String heading,List<String> items) {}
    record PlanItem(String kind,String time,String title,List<String> lines) {}
    record PlanDay(String date,List<PlanItem> items) {}
    record Snapshot(String kind, UUID subject, String timezone,List<Line> sections,Integer version,List<PlanDay> days,
                    @JsonInclude(JsonInclude.Include.NON_NULL) MonthlyPlannerService.Template template) {
        Snapshot(String kind, UUID subject, String timezone,List<Line> sections,Integer version,List<PlanDay> days) {
            this(kind, subject, timezone, sections, version, days, null);
        }
    }
    record Preview(Snapshot snapshot,String version) {}
    private final com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseReferenceQuery exercises;
    private final PlannerService planner;
    private final MeasurementService metrics;
    private final ObjectMapper json;
    private final MonthlyPlannerService library;
    ChatSnapshotSource(PlannerService planner,MeasurementService metrics,ObjectMapper json,com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseReferenceQuery exercises, MonthlyPlannerService library) {
        this.exercises=exercises; this.planner=planner; this.metrics=metrics; this.json=json;
        this.library=library;
    }
    Preview preview(UUID actor,Selection s) {
        if (s==null || s.kind()==null || s.timezone()==null || !ZoneId.getAvailableZoneIds().contains(s.timezone())) throw invalid();
        if (s.templateId()!=null || s.templateVersion()!=null) {
            if (!"PLAN".equals(s.kind()) || s.templateId()==null || s.templateVersion()==null || s.templateVersion()<1
                    || s.from()!=null || s.until()!=null || s.workouts()!=null || s.meals()!=null
                    || s.measurements()!=null && !s.measurements().isEmpty()) throw invalid();
            MonthlyPlannerService.Template template;
            try { template=library.templateForSharing(actor,s.templateId()); }
            catch (org.springframework.web.server.ResponseStatusException unavailable) {
                if (unavailable.getStatusCode().value()==404) throw new ChatFailure("CHAT_SOURCE_UNAVAILABLE",404);
                throw unavailable;
            }
            if (template.version()!=s.templateVersion()) throw new ChatFailure("CHAT_SOURCE_CHANGED",409);
            boolean dated="DATED_RANGE".equals(template.templateKind());
            String zone=dated?template.timezone():s.timezone();
            String label=dated?"Giáo án từ "+template.startDate()+" đến trước "+template.endExclusive():"Giáo án 30 ngày";
            var snapshot=new Snapshot("PLAN",actor,zone,List.of(new Line(template.name(),List.of(label))),3,null,template);
            return new Preview(snapshot,ChatContentService.hash(json.writeValueAsBytes(List.of(s,template))));
        }
        List<Line> lines=new ArrayList<>();
        List<PlanDay> days=new ArrayList<>();
        List<String> versions=new ArrayList<>();
        if ("PLAN".equals(s.kind())) {
            if (s.from()==null || s.until()==null || s.until().isBefore(s.from()) || ChronoUnit.DAYS.between(s.from(),s.until())>6 || !(Boolean.TRUE.equals(s.workouts())||Boolean.TRUE.equals(s.meals())) || s.measurements()!=null && !s.measurements().isEmpty()) throw invalid();
            for(LocalDate date=s.from();!date.isAfter(s.until());date=date.plusDays(1)) {
                var day=planner.read(actor,actor,date,s.timezone());
                versions.add(day.sourceToken());
                List<PlanItem> timeline=new ArrayList<>();
                if(Boolean.TRUE.equals(s.workouts())) {
                    List<String> items=new ArrayList<>();
                    for(var workout:day.workouts()) {
                        items.add(join(workout.time(),workout.name()));
                        List<String> exercisesText=new ArrayList<>();
                        for(var ex:workout.exercises()) {
                            String name=ex.name();
                            if (name==null && ex.variationId()!=null) name=exercises.resolveHistorical(ex.variationId())
                                    .map(ref->Objects.equals(ref.exerciseName(),ref.variationName()) ? ref.exerciseName() : join(ref.exerciseName(),ref.variationName())).orElse(null);
                            String exerciseLine=join(name==null?"Bài tập chưa có tên":name,prescriptionText(ex),ex.load()==null?null:ex.load()+" kg");
                            items.add(exerciseLine);exercisesText.add(exerciseLine);
                        }
                        timeline.add(new PlanItem("WORKOUT",workout.time(),workout.name(),exercisesText));
                    }
                    lines.add(new Line(date+" · Lịch tập",items));
                }
                if(Boolean.TRUE.equals(s.meals())) lines.add(new Line(date+" · Bữa ăn",day.meals().stream().map(m->join(m.time(),m.name(),m.food(),m.kcal()==null?"Chưa có kcal":m.kcal()+" kcal")).toList()));
                if(Boolean.TRUE.equals(s.meals())) for(var meal:day.meals())
                    timeline.add(new PlanItem("MEAL",meal.time(),meal.name(),List.of(join(meal.food(),meal.kcal()==null?"Chưa có kcal":meal.kcal()+" kcal"))));
                days.add(new PlanDay(date.toString(),timeline));

            }
        } else if ("METRICS".equals(s.kind())) {
            if(Boolean.TRUE.equals(s.workouts())||Boolean.TRUE.equals(s.meals())||s.measurements()==null||s.measurements().isEmpty()||s.measurements().size()>16||new HashSet<>(s.measurements()).size()!=s.measurements().size()) throw invalid();
            for(UUID id:s.measurements()) {
                if(id==null) throw invalid();
                com.fitnesscoaching.platform.modules.measurement.adapter.in.web.dto.MeasurementResponse m;
                try { m=metrics.getMeasurementById(actor,id); }
                catch (com.fitnesscoaching.platform.modules.measurement.domain.MeasurementFailure unavailable) { throw new ChatFailure("CHAT_SOURCE_UNAVAILABLE",404); }
                if(!actor.equals(m.studentId())) throw new ChatFailure("CHAT_SOURCE_UNAVAILABLE",404);
                if(m.supersededById()!=null || !"VALID".equals(m.validationStatus())) throw new ChatFailure("CHAT_SOURCE_CHANGED",409);
                String value=m.numericValue()==null?(m.textValue()!=null?m.textValue():m.booleanValue()!=null?(m.booleanValue()?"Có":"Không"):"Chưa có giá trị"):m.numericValue().stripTrailingZeros().toPlainString().replace('.',',');
                String time=m.measuredAt().atZone(ZoneId.of(s.timezone())).format(java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm XXX"));
                lines.add(new Line(m.metricDisplayName(),List.of(join(value,m.unitSymbol()),join(time,m.sourceName(),"Measurement"))));
                versions.add(id.toString());
            }
        } else throw invalid();
        var snapshot=new Snapshot(s.kind(),actor,s.timezone(),lines,2,"PLAN".equals(s.kind())?days:null);
        return new Preview(snapshot,ChatContentService.hash(json.writeValueAsBytes(List.of(s,versions,snapshot))));
    }
    static String prescriptionText(com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutDayPort.Exercise exercise) {
        var p=exercise.prescription();
        if(p==null) return join(exercise.sets()>0?exercise.sets()+" hiệp":null,
                exercise.count()>0?exercise.count()+("seconds".equals(exercise.kind())?" giây":" lần"):null);
        String reps=null;
        if(p.repsMin()!=null && p.repsMax()!=null) {
            reps=p.repsMin().equals(p.repsMax())?p.repsMin()+" lần":p.repsMin()+"–"+p.repsMax()+" lần";
        } else if(p.repsMin()!=null) reps="Từ "+p.repsMin()+" lần";
        else if(p.repsMax()!=null) reps="Đến "+p.repsMax()+" lần";
        return join(p.sets()==null?null:p.sets()+" hiệp",reps,p.durationSeconds()==null?null:p.durationSeconds()+" giây");
    }
    private static String join(String... parts) { return String.join(" · ",Arrays.stream(parts).filter(Objects::nonNull).filter(v->!v.isBlank()).toList()); }
    private static ChatFailure invalid() { return new ChatFailure("CHAT_SELECTION_INVALID",400); }
}
