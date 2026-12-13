package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

record QaSession(UUID id, UUID actor, UUID subject) {
    static final String ATTRIBUTE=QaSession.class.getName();

    boolean valid(JdbcTemplate db, boolean lock){
        return !db.queryForList("""
            select s.id from public.qa_session s join public.qa_actor a on s.actor=a.id
            where s.id=? and s.actor=? and s.subject=? and a.enabled and not s.revoked
            and s.expires>clock_timestamp()
            """+(lock?" for share of s":""), UUID.class,id,actor,subject).isEmpty();
    }

    static boolean permits(JdbcTemplate db,UUID actor,UUID subject,boolean lock){
        if(!(RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs))return false;
        return attrs.getRequest().getAttribute(ATTRIBUTE) instanceof QaSession s &&
            s.actor.equals(actor)&&s.subject.equals(subject)&&s.valid(db,lock);
    }
}
