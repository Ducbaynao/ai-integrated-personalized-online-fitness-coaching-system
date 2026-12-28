package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.LocalDate;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;

/** Read-only projection. No user, draft, exercise or session identifiers leave Spring. */
final class DialogueContextV7 {
    private DialogueContextV7() {}

    private static final Set<String> FACTS = Set.of(
            "temporaryGoal", "preferredDaysPerWeek", "preferredSessionMinutes", "preferredTime",
            "preferredWeekdays", "unavailableWeekdays", "trainingLocation", "equipment", "excludedEquipment",
            "availableAllWeek", "bodyweightOnly", "allowBodyweight", "noAllergiesReported", "noLimitations",
            "dietaryPreferences", "foodRestrictions");
    // Drop the entire utterance rather than retain a misleading fragment of sensitive text.
    private static final Pattern PRIVATE = Pattern.compile(
            "(?iu)@|://|[{}<>]|\\p{Cntrl}|[\\p{L}\\d_-]{22,}|\\d{5,}|\\d\\s*(?:kg|cm|lbs?|bpm|mmhg|% mỡ)"
            + "|\\b(?:inbody|bmi|bmr|smm|bodyfat|waist|weight|height|password|token|secret|api[ _-]?key)\\b"
            + "|(?:mật khẩu|số đo|số điện thoại|cân nặng|nặng |chiều cao|vòng eo|huyết áp|chỉ số cơ thể|mỡ cơ thể)");

    static boolean safe(String text) {
        return text != null && !text.isBlank() && text.length() <= 240 && !PRIVATE.matcher(text).find();
    }

    static Map<String,Object> facts(Map<?,?> values) {
        Map<String,Object> result = new LinkedHashMap<>();
        for (String name : FACTS) {
            Object value = values.get(name);
            if (value instanceof Boolean || value instanceof Number || value instanceof String s && safe(s)) {
                result.put(name,value);
            } else if (value instanceof List<?> list && list.size() <= 12
                    && list.stream().allMatch(x -> x instanceof String s && s.length() <= 64 && safe(s))) {
                result.put(name,List.copyOf(list));
            }
        }
        return result;
    }

    static Map<String,Object> memory(JdbcTemplate db, UUID actor, UUID conversation, int index,
                                     AiWorkflowDraftModels.WorkflowDraftView draft, PendingPlan pending) {
        var memory = new LinkedHashMap<String,Object>();
        Map<String,Object> payload = draft == null ? Map.of() : draft.payload();
        Map<String,Object> details = new LinkedHashMap<>();
        if (pending != null) details.putAll(facts(pending.slots()));
        if (payload.get("preferences") instanceof Map<?,?> prefs) details.putAll(facts(prefs));
        var menu = payload.get("nutritionPlan") instanceof Map<?,?> m ? m : payload;
        if (menu.get("dietaryProfile") instanceof Map<?,?> diet) details.putAll(facts(diet));
        if (payload.get("pendingMealProfile") instanceof Map<?,?> food) details.putAll(facts(food));
        memory.put("facts", details);

        boolean range = draft != null && draft.workflowType()==AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE;
        boolean combined = Boolean.TRUE.equals(payload.get("combinedRequested"));
        String scope = pending != null ? pending.content() : combined ? "BOTH" : range ? "WORKOUT"
                : draft != null && draft.workflowType()==AiWorkflowDraftModels.WorkflowType.NUTRITION_MEAL_PLAN ? "MEALS" : null;
        boolean workoutReady = range && "PASSED".equals(payload.get("validationStatus"));
        boolean mealsReady = draft != null && Set.of("UNVERIFIED","VALIDATED").contains(String.valueOf(menu.get("validationStatus")))
                && PlanGenerationGuard.completeMeals(menu.get("days"), draft.resolvedPeriod());
        memory.put("openTasks", openTasks(scope,workoutReady,mealsReady));
        if ((workoutReady || (range && Boolean.parseBoolean(System.getenv("AI_AGENT_V24_ENABLED"))
                && draft.missingData() != null && draft.missingData().contains("WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN"))) && payload.get("days") instanceof Map<?,?> days) {
            memory.put("workoutDates", days.entrySet().stream().filter(e -> isWorkout(e.getValue()))
                    .map(e -> String.valueOf(e.getKey())).filter(DialogueContextV7::isoDate).sorted().limit(90).toList());
        }

        if (range && combined && Boolean.parseBoolean(System.getenv("AI_AGENT_V31_ENABLED"))) {
            var recovery = AgentRecovery.current(payload, draft.revision());
            if (!recovery.isEmpty()) {
                memory.put("mealRecovery", Map.of("kind", recovery.get("kind"),
                        "attempts", recovery.get("attempts"), "stopped", recovery.get("stopped")));
            }
        }
        boolean v29=Boolean.parseBoolean(System.getenv("AI_AGENT_V29_ENABLED"));
        if (v29 && range && payload.get("days") instanceof Map<?,?> days) {
            if (ExerciseTaskV33.v35()) {
                var starts=new TreeMap<String,List<String>>();
                days.forEach((k,v)->{
                    if (v instanceof Map<?,?> day && day.get("exercises") instanceof List<?> rows && !rows.isEmpty()){
                        var sessions=new LinkedHashMap<String,String>();
                        for (var item:rows) if (item instanceof Map<?,?> row && row.get("sessionId") instanceof String id
                                && row.get("time") instanceof String time && PlanGenerationGuard.validTime(time))
                            sessions.putIfAbsent(id,time);
                        starts.put(k.toString(),List.copyOf(sessions.values()));
                    }
                });
                memory.put("sessionStarts",starts);
            }
            var rests=new TreeMap<String,String>();
            days.forEach((k,v)->{
                if (v instanceof Map<?,?> day && Boolean.TRUE.equals(day.get("isRestDay")))
                    rests.put(k.toString(),PlanPatch.skipped(day)?"USER_SKIPPED":"REST");
            });
            if (!rests.isEmpty()) memory.put("restDays",rests);
        }
        if (EntityMemoryV30.enabled() && range && index>1) {
            var images=EntityMemoryV30.images(db,actor,conversation,index);
            if (!images.isEmpty()) {
                memory.put("images",images);
                if (EntityMemoryV30.v32()) {
                    // Rehydrate only server prompts bound to the same active revision.
                    var prior = db.query("""
                        SELECT t.clarification_question FROM fitness.ai_conversation_turns t
                        JOIN fitness.ai_workflow_draft_revisions r ON r.draft_id=t.workflow_draft_id
                        WHERE t.conversation_id=? AND t.workflow_draft_id=? AND t.turn_index=?
                          AND r.revision=? AND t.created_at>=r.created_at AND t.status='SUCCEEDED'
                          AND t.created_at>now()-interval '30 minutes'
                        """,(rs,n)->rs.getString(1),conversation,draft.draftId(),index-1,draft.revision());
                    String question=prior.isEmpty()?null:prior.getFirst();
                    if (question!=null && payload.get("days") instanceof Map<?,?> plan) {
                        for (var key:plan.keySet()) {
                            var date=java.time.LocalDate.parse(key.toString());
                            if (question.startsWith("Để thêm bài, ") && question.contains("ngày "+date))
                                memory.put("imageTask", Map.of("date",key,"step","SELECT",
                                    "repeated",question.contains("chọn theo số")));
                            for (var image:images.entrySet()) {
                                var name=EntityMemoryV30.name(image.getValue());
                                if (name!=null && question.equals(EntityMemoryV30.question(draft.revision(),image.getKey(),name,date))) {
                                    memory.put("imageTask",Map.of("date",key,"step","CONFIRM","ref",image.getKey()));
                                    break;
                                }
                            }
                        }
                    }
                }
                memory.put("draftRevision",draft.revision());
                memory.put("dayTools",Map.of("WORKOUT",EntityMemoryV30.titles(payload.get("days"),"exercises","displayName"),
                        "MEAL",EntityMemoryV30.titles(menu.get("days"),"meals","title")));
            }
        }
        if (range && workoutReady && ExerciseTaskV33.enabled()) {
            memory.put("draftRevision",draft.revision());
            var task=new ExerciseTaskV33(db,actor,conversation,draft.draftId(),draft.revision()).current();
            if (task!=null) memory.put("exercisePreview",task);
            else if(ExerciseTaskV33.v34()){
                var waiting=new ExerciseTaskV33(db,actor,conversation,draft.draftId(),draft.revision()).pending();
                if(waiting!=null) memory.put("waitingExercise",waiting);
            }
            memory.putIfAbsent("dayTools",Map.of("WORKOUT",EntityMemoryV30.titles(payload.get("days"),"exercises","displayName")));
        }
        if (index <= 1) return memory;
        record Turn(int index, String message, String question, UUID draftId) {}
        var recent = db.query("""
                SELECT t.turn_index,t.user_message,t.clarification_question,t.workflow_draft_id
                FROM fitness.ai_conversation_turns t JOIN fitness.ai_conversations c ON c.id=t.conversation_id
                WHERE c.id=? AND c.owner_user_id=? AND c.subject_id=? AND c.actor_role='STUDENT'
                  AND t.turn_index<? AND t.status='SUCCEEDED' AND t.attached_media_id IS NULL
                  AND t.result_type IN ('PROPOSAL_DRAFT','CLARIFICATION_REQUIRED')
                ORDER BY t.turn_index DESC LIMIT 3
                """, (rs,n) -> new Turn(rs.getInt(1),rs.getString(2),rs.getString(3),rs.getObject(4,UUID.class)),
                conversation,actor,actor,index);
        var messages = new ArrayList<String>();
        for (var t : recent) {
            if (t.draftId()!=null && (draft==null || !draft.draftId().equals(t.draftId()))) break;
            if (safe(t.message())) messages.addFirst(t.message());
            if (t.index()!=index-1) continue;
            if (draft!=null && memory.containsKey("images") && draft.draftId().equals(t.draftId())
                    && safe(t.question()) && t.question().startsWith(EntityMemoryV30.prefix(draft.revision())))
                memory.put("imageQuestion",t.question());
            if (v29 && draft!=null && draft.draftId().equals(t.draftId()) && safe(t.message())
                    && safe(t.question()) && t.question().startsWith("Ngày nghỉ (bản "+draft.revision()+") "))
                memory.put("pendingRest",t.message());
            if (safe(t.question())) memory.put("lastQuestion",t.question());
            if (Boolean.parseBoolean(System.getenv("AI_AGENT_V28_ENABLED")) && draft!=null
                    && draft.draftId().equals(t.draftId()) && safe(t.message()) && safe(t.question())
                    && t.question().startsWith("Để thêm bài, ")) memory.put("pendingExercise",t.message());
            if (draft!=null && draft.draftId().equals(t.draftId())
                    && payload.get("editReference") instanceof Map<?,?> reference
                    && Integer.valueOf(draft.revision()).equals(reference.get("revision"))
                    && reference.get("date") instanceof String date && isoDate(date)) {
                memory.put("referenceDate",date);
                if (Boolean.TRUE.equals(reference.get("verifiedPatch"))) {
                    if (reference.get("mealSlot") instanceof String slot
                            && Set.of("BREAKFAST","LUNCH","DINNER","SNACK").contains(slot))
                        memory.put("referenceMealSlot",slot);
                    else if ("WORKOUT".equals(reference.get("kind"))) memory.put("referenceWorkout",true);
                }
            }
        }
        memory.put("recentTurns",messages);
        return memory;
    }

    private static boolean isoDate(String date) {
        try { return LocalDate.parse(date).toString().equals(date); }
        catch (java.time.DateTimeException ex) { return false; }
    }

    static List<String> openTasks(String scope,boolean workoutReady,boolean mealsReady) {
        var open = new ArrayList<String>();
        if (!workoutReady && ("BOTH".equals(scope) || "WORKOUT".equals(scope))) open.add("WORKOUT");
        if (!mealsReady && ("BOTH".equals(scope) || "MEALS".equals(scope))) open.add("MEALS");
        return List.copyOf(open);
    }

    private static boolean isWorkout(Object day) {
        return day instanceof Map<?,?> row && row.get("exercises") instanceof List<?> items && !items.isEmpty();
    }

    static Map<String,Object> audit(Map<String,Object> payload, String scope, boolean workoutReady, boolean mealsReady) {
        var audit = new LinkedHashMap<String,Object>();
        var prefs = payload.get("preferences") instanceof Map<?,?> map ? map : Map.of();
        if (prefs.get("preferredSessionMinutes") instanceof Number minutes)
            audit.put("requestedMinutes",minutes.intValue());
        var dates = payload.get("days") instanceof Map<?,?> days ? days : Map.of();
        int workouts=0, exceptions=0;
        var durations=new IntSummaryStatistics();
        for (var day : dates.values()) {
            if (PlanPatch.skipped(day)) exceptions++;
            if (!isWorkout(day)) continue;
            workouts++;
            // Only the explicit replacement session is exempt from the original minimum.
            if (ExerciseTaskV33.v35() && day instanceof Map<?,?> custom
                    && Boolean.TRUE.equals(custom.get("userSelectedShortSession"))
                    && custom.get("estimatedDurationMinutes") instanceof Number length
                    && length.intValue()>0 && prefs.get("preferredSessionMinutes") instanceof Number cap
                    && length.intValue()<=cap.intValue()) continue;
            if (day instanceof Map<?,?> row && row.get("estimatedDurationMinutes") instanceof Number n && n.intValue()>0)
                durations.accept(n.intValue());
        }
        audit.put("actualWorkouts",workouts);
        audit.put("timedWorkouts",(int)durations.getCount());
        // Do not extrapolate a partial week or count a user-requested skip as a missing workout.
        if (workoutReady && !dates.isEmpty() && dates.size()%7==0 && prefs.get("preferredDaysPerWeek") instanceof Number n)
            audit.put("expectedWorkouts",Math.max(0,dates.size()/7*n.intValue()-exceptions));
        if (durations.getCount()>0) {
            audit.put("minMinutes",durations.getMin());
            audit.put("maxMinutes",durations.getMax());
        }
        var menu = payload.get("nutritionPlan") instanceof Map<?,?> m ? m : payload;
        int mealDays=0,mealCount=0;
        if (menu.get("days") instanceof Map<?,?> rows) {
            for (var day : rows.values()) {
                if (day instanceof Map<?,?> row && row.get("meals") instanceof List<?> meals && !meals.isEmpty()) {
                    mealDays++;
                    mealCount+=meals.size();
                }
            }
        }
        audit.put("mealDays",mealDays);
        audit.put("mealCount",mealCount);
        audit.put("unverified",!"VALIDATED".equals(menu.get("validationStatus"))
                || !Boolean.TRUE.equals(menu.get("fullyValidated")) || !Boolean.TRUE.equals(menu.get("totalsComplete")));
        audit.put("openTasks",openTasks(scope,workoutReady,mealsReady));
        return audit;
    }
}
