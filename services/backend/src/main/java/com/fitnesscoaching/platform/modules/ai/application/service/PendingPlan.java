package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.Instant;
import java.time.LocalDate;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;

/** PLAN_SOURCE exists only until a later turn binds a draft. turn_index is its version. */
record PendingPlan(String content, Integer duration, LocalDate start, Map<String,Object> slots,
                   String waitingFor, boolean cancelled) {
    enum Field { SCOPE, DURATION, START, DETAILS }
    Field field() {
        if ("SCOPE".equals(content)) return Field.SCOPE;
        if (awaitingIntent()) return Field.DETAILS;
        if (duration==null) return Field.DURATION;
        if (start==null) return Field.START;
        return Field.DETAILS;
    }

    // A newer calendar question takes precedence over an unrelated, older proposal.
    boolean acceptsCalendarReply(PlanIntent intent, String openType) {
        boolean separate = ("WORKOUT".equals(content) && "NUTRITION_MEAL_PLAN".equals(openType))
                || ("MEALS".equals(content) && "PLAN_RANGE_CREATE".equals(openType));
        if (!separate || cancelled || intent.localEdit() || intent.negation()
                || intent.action() == PlanIntent.Action.CREATE || intent.action() == PlanIntent.Action.CANCEL
                || intent.action() == PlanIntent.Action.READ || intent.text().endsWith("?")) return false;
        var time = intent.reply().time();
        return field() == Field.DURATION && (time.days() != null || intent.text().matches("[0-9]{1,4}[.!]?"))
                || field() == Field.START && time.start() != null;
    }

    // Null leaves the utterance to the semantic router. Read-only interruptions leave this task intact.
    PendingPlan transition(PlanIntent intent, boolean mealsEnabled) {
        String text=intent.text();
        if (awaitingIntent() || intent.action()==PlanIntent.Action.READ || text.endsWith("?")) return null;
        if (intent.action()==PlanIntent.Action.CANCEL) return update(this,"hủy",intent.reply());
        if (text.matches("[0-9]{1,4}[.!]?")) return field()==Field.DURATION ? durationAnswer(text) : this;
        var choice=AgentWorkflowRouter.scopeChoice(text);
        if (choice.isPresent() && (mealsEnabled || choice.get()==AgentWorkflowRouter.PlanContent.WORKOUT)) {
            var scoped=continueWith(text,intent.reply(),choice.get().name());
            return field()==Field.START ? scoped.explainStart(true) : scoped;
        }
        if (intent.action()==PlanIntent.Action.RESUME || intent.reply().resume()
                || text.matches("(?:rồi |vậy )?(?:làm tiếp|tiếp tục|tạo giáo án)(?: đi)?[.!]*"))
            return explainStart(false);
        var time=intent.reply().time();
        if (!intent.localEdit() && intent.clarification()==null && intent.action()!=PlanIntent.Action.CREATE
                && (time.days()!=null || time.start()!=null) && !text.contains("thực đơn riêng"))
            return continueWith(text,intent.reply(),null);
        return null;
    }

    // A reminder acknowledges the saved scope. Only an explicit date can fill the start slot.
    private PendingPlan explainStart(boolean scopeConfirmed) {
        if (field()!=Field.START || !Objects.equals(waitingFor,startQuestion(duration))) return this;
        String plan=switch(content) {
            case "BOTH" -> "cả lịch tập và thực đơn";
            case "MEALS" -> "thực đơn";
            default -> "lịch tập";
        };
        String question=scopeConfirmed
                ? "Mình đã ghi nhận "+plan+" cho "+duration+" ngày. Bạn muốn bắt đầu hôm nay, ngày mai hay ngày khác?"
                : "Mình đã giữ yêu cầu "+duration+" ngày. Để xếp đúng ngày trên lịch, bạn muốn bắt đầu khi nào? Bạn có thể nhắn “từ ngày mai”.";
        return new PendingPlan(content,duration,null,slots,question,false);
    }

    // Interpret a bare value only inside the currently bound task. A duration never
    // supplies consent, a start date, or an answer to a different question.
    PendingPlan durationAnswer(String text) {
        if (field()!=Field.DURATION || !text.matches("[0-9]{1,4}[.!]?")) return null;
        int days=Integer.parseInt(text.replaceAll("[.!]$",""));
        if (days<1 || days>90)
            return new PendingPlan(content,null,start,slots,"Bạn hãy chọn thời lượng từ 1 đến 90 ngày.",false);
        return new PendingPlan(content,days,start,slots,start==null ? startQuestion(days) : null,false);
    }

    private static String startQuestion(int days) {
        return "Bạn muốn bắt đầu giáo án "+days+" ngày từ ngày nào?";
    }

    PendingPlan continueWith(String text, PlanReply reply, String chosen) {
        var next=update(this,text,reply);
        if (next.cancelled()) return next;
        String scope=chosen==null ? content : chosen;
        String ask=next.waitingFor();
        if ("SCOPE".equals(scope)) ask="Bạn muốn chỉ tập hay tập kèm thực đơn?";
        // Keep the calendar resolver's default start for an explicit duration with units.
        // Bare numbers and corrections to a known duration still require the requested start.
        else if (duration!=null && next.duration()!=null && next.start()==null && reply.question()==null)
            ask=startQuestion(next.duration());
        return new PendingPlan(scope,next.duration(),next.start(),next.slots(),ask,false);
    }

    static final String SCHEMA="pending-plan-v1";

    static final String INTENT="INTENT";
    boolean awaitingIntent() { return INTENT.equals(content); }
    PendingPlan withContent(String next) {
        return new PendingPlan(next,duration,start,slots,waitingFor,cancelled);
    }

    static PendingPlan load(JdbcTemplate db, ObjectMapper mapper, UUID actor, UUID conversation, UUID subject,
                            UUID period, Instant now) {
        var rows=db.query("""
                SELECT c.context_json::text FROM fitness.ai_conversation_contexts c
                JOIN fitness.ai_conversation_turns t ON t.id=c.turn_id AND t.conversation_id=c.conversation_id
                WHERE c.actor_id=? AND c.conversation_id=? AND c.subject_id=?
                  AND c.coaching_period_id IS NOT DISTINCT FROM ?
                  AND c.context_type='PLAN_SOURCE' AND c.source_schema_version=?
                  AND c.created_at>? AND t.status='SUCCEEDED'
                  AND NOT EXISTS (SELECT 1 FROM fitness.ai_conversation_turns later
                      WHERE later.conversation_id=t.conversation_id AND later.turn_index>t.turn_index
                        AND later.workflow_draft_id IS NOT NULL)
                ORDER BY t.turn_index DESC LIMIT 1
                """,(rs,n)->rs.getString(1),actor,conversation,subject,period,SCHEMA,
                java.sql.Timestamp.from(now.minusSeconds(86400)));
        if (rows.isEmpty()) return null;
        var state=mapper.readValue(rows.getFirst(),PendingPlan.class);
        return state.cancelled?null:state;
    }

    static PendingPlan update(PendingPlan old, String text, PlanReply reply) {
        if (text.toLowerCase(Locale.ROOT).matches("huỷ|hủy(?: yêu cầu| giáo án này)?[.!]?"))
            return new PendingPlan("",null,null,Map.of(),"",true);
        Integer days=reply.time().days()!=null?reply.time().days():old==null?null:old.duration;
        LocalDate from=reply.time().start()!=null?reply.time().start():old==null?null:old.start;
        String question=reply.question();
        if (question==null && days==null) question="Bạn muốn giáo án kéo dài bao nhiêu ngày?";
        if (old!=null && old.duration!=null && old.start==null && from==null && question==null)
            question="Bạn muốn bắt đầu giáo án vào ngày nào?";
        var values=PlanReply.merge(old==null?Map.of():old.slots,reply.values());
        return new PendingPlan(old==null?AgentWorkflowRouter.planContent(text).name():old.content,days,from,
                values,question,false);
    }
}
