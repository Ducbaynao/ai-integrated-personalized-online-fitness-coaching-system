package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.json.JsonMapper;

/** One short-lived preview per conversation. No user text or media stored. */
record ExerciseTaskV33(JdbcTemplate db, UUID actor, UUID conversation, UUID draft, int revision) {
    record Item(String date, String ref, String name) {}
    record Preview(String receipt, List<Item> items) {}
    private static final JsonMapper JSON=JsonMapper.builder().build();

    static boolean enabled() { return Boolean.parseBoolean(System.getenv("AI_AGENT_V33_ENABLED")); }

    static boolean batch(List<PlanPatch.Op> ops) {
        return enabled() && !ops.isEmpty() && ops.size()<=4 && ops.stream().allMatch(o ->
                "ADD_EXERCISE".equals(o.kind()) && o.exercise()!=null && o.exercise().startsWith("V33:")
                && o.time()==null && o.amount()==null && o.sets()==null);
    }

    record Pending(String missing, List<String> refs, String date, int attempts) {
        boolean valid() {
            if (v35() && "SESSION_CONFIRM".equals(missing))
                return refs!=null && refs.size()==1 && PlanGenerationGuard.validTime(refs.getFirst())
                    && date!=null && java.time.LocalDate.parse(date)!=null && attempts>=0 && attempts<=2;
            return refs!=null && refs.size()<=4 && refs.stream().allMatch(r->r.matches("T[0-9]+|[\\p{L} -]{2,52}"))
                    && attempts>=0 && attempts<=2
                    && (("DATE".equals(missing) && date==null && !refs.isEmpty())
                    || ("IMAGE".equals(missing) && refs.isEmpty() && java.time.LocalDate.parse(date)!=null)
                    || (v35() && refs.isEmpty() && (("REST_DATE".equals(missing) && date==null)
                        || ("REST_CONFIRM".equals(missing) && date!=null && java.time.LocalDate.parse(date)!=null)))
                    || ("CLEAR".equals(missing) && refs.isEmpty() && date==null));
        }
    }

    static boolean verifiedGear(Preview preview, String message) {
        String text = PlanAvailability.fold(message).replaceAll("\\s+", " ").trim();
        for (Item item : preview.items()) {
            String required = switch (item.name()) {
                case "Jump Rope" -> "day nhay";
                case "Pull Up" -> "xa(?: don)?";
                default -> null;
            };
            if (required == null) continue;
            if (java.util.regex.Pattern.compile("\\?|\\b(khong|chua|ko|neu|thieu|nhung|chang)\\b")
                    .matcher(text).find()) return false;
            String assertion = "\\b(?:(?:da |san )?co(?: san| du)?|da chuan bi|dang co) (?:mot )?"
                    + required + "(?: roi)?\\b";
            if (!java.util.regex.Pattern.compile(assertion).matcher(text).find()) return false;
            text = text.replaceAll(assertion, " ");
        }
        return !text.replaceAll("\\b(toi|minh|em|va)\\b|[\\s.,!…]", "").isBlank();
    }

    static boolean v36() {return v35() && Boolean.parseBoolean(System.getenv("AI_AGENT_V36_ENABLED"));}

    static boolean v35() {return Boolean.parseBoolean(System.getenv("AI_AGENT_V35_ENABLED"));}

    static boolean v34() {return Boolean.parseBoolean(System.getenv("AI_AGENT_V34_ENABLED"));}

    Pending pending() {
        return db.query("""
            SELECT state FROM fitness.ai_exercise_tasks WHERE conversation_id=? AND actor_id=? AND draft_id=?
                AND revision=? AND expires_at>now()
            """,(rs,n)->JSON.readValue(rs.getString(1),Pending.class),
                conversation,actor,draft,revision).stream().findFirst().orElse(null);
    }

    void clearPending(){
        db.update("DELETE FROM fitness.ai_exercise_tasks WHERE conversation_id=? AND actor_id=? AND draft_id=? AND revision=?",
                conversation,actor,draft,revision);
    }

    void waitFor(Pending state){
        if(!state.valid()) throw PlanPatch.exerciseError();
        if (v36() && "REST_DATE".equals(state.missing())) {
            var prior=pending();
            if (prior!=null && "REST_CONFIRM".equals(prior.missing())) throw PlanPatch.exerciseError();
        }
        clearPending();
        if ("CLEAR".equals(state.missing())) return;
        var preview=current();
        if(!v36() && preview!=null) consume(preview.receipt());
        db.update("DELETE FROM fitness.ai_exercise_tasks WHERE expires_at<=now()");
        db.update("""
            INSERT INTO fitness.ai_exercise_tasks(conversation_id,actor_id,draft_id,revision,state,expires_at)
            VALUES(?,?,?,?,?,now()+interval '30 minutes')
            ON CONFLICT(conversation_id) DO UPDATE SET draft_id=excluded.draft_id,revision=excluded.revision,
                state=excluded.state,expires_at=excluded.expires_at
            WHERE fitness.ai_exercise_tasks.actor_id=excluded.actor_id
            """,conversation,actor,draft,revision,JSON.writeValueAsString(state));
    }

    Preview current() {
        return db.query("""
            SELECT receipt,items FROM fitness.ai_exercise_previews
            WHERE conversation_id=? AND actor_id=? AND draft_id=? AND revision=? AND expires_at>now()
            """,(rs,n)->new Preview(rs.getString(1),List.of(JSON.readValue(rs.getString(2),Item[].class))),
                conversation,actor,draft,revision).stream().findFirst().orElse(null);
    }

    void save(List<Item> items) {
        if(v34()) clearPending();
        db.update("DELETE FROM fitness.ai_exercise_previews WHERE expires_at<=now()");
        db.update("""
            INSERT INTO fitness.ai_exercise_previews(conversation_id,actor_id,draft_id,revision,receipt,items,expires_at)
            VALUES (?,?,?,?,?,?,now()+interval '30 minutes')
            ON CONFLICT(conversation_id) DO UPDATE SET draft_id=excluded.draft_id, revision=excluded.revision,
                receipt=excluded.receipt,items=excluded.items,expires_at=excluded.expires_at
            WHERE fitness.ai_exercise_previews.actor_id=excluded.actor_id
            """,conversation,actor,draft,revision,UUID.randomUUID(),JSON.writeValueAsString(items));
    }

    boolean consume(String receipt) {
        return db.update("""
            DELETE FROM fitness.ai_exercise_previews WHERE conversation_id=? AND actor_id=? AND draft_id=?
                AND revision=? AND receipt::text=? AND expires_at>now()
            """,conversation,actor,draft,revision,receipt)==1;
    }
}
