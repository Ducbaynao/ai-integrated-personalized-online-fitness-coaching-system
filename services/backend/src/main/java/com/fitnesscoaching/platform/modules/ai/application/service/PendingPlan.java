package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.Instant;
import java.time.LocalDate;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;

/** PLAN_SOURCE exists only until a later turn binds a draft. turn_index is its version. */
record PendingPlan(String content, Integer duration, LocalDate start, Map<String,Object> slots,
                   String waitingFor, boolean cancelled) {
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
        return new PendingPlan(old==null?AgentWorkflowRouter.planContent(text).name():old.content,days,from,
                PlanReply.merge(old==null?Map.of():old.slots,reply.values()),question,false);
    }
}
