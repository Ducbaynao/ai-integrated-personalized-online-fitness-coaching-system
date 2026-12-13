package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import java.util.concurrent.*;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.context.event.EventListener;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static com.fitnesscoaching.platform.modules.ai.application.service.QaTargets.JSON;

@RestController
@RequestMapping("/api/v1/ai/qa-plans/{chat}/jobs")
class QaJobs {
    private final JdbcTemplate db;
    private final AiAgentConversationService chatService;
    private final ExecutorService pool=Executors.newFixedThreadPool(2,Thread.ofVirtual().factory());
    QaJobs(JdbcTemplate db,AiAgentConversationService service){this.db=db;this.chatService=service;}

    @EventListener(ApplicationReadyEvent.class)
    void recover(){
        // This launcher owns one JVM per fresh DB. No automatic paid replay.
        db.update("update public.qa_job set state='FAILED',reason=case when published then 'RELOAD_CHECKPOINT' else 'RESTART' end where state in ('QUEUED','RUNNING')");
    }
    record Command(UUID turnId,String operationKey,String message,int version){}
    static QaSession session(HttpServletRequest req){
        return (QaSession)req.getAttribute(QaSession.ATTRIBUTE);
    }
    @PostMapping
    Map<String,Object> start(@PathVariable UUID chat,@RequestBody Command command,HttpServletRequest req){
        QaSession s=session(req);
        if(command.turnId()==null||command.operationKey()==null||command.operationKey().length()>120||
            command.operationKey().isBlank()||command.message()==null||command.message().isBlank()||command.message().length()>600)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        if(!s.actor().equals(chatService.getConversation(s.actor(),chat).subjectId()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        String checksum;
        try{
            checksum=HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(JSON.writeValueAsBytes(command)));
        }catch(java.security.NoSuchAlgorithmException impossible){throw new IllegalStateException(impossible);}
        int n=db.update("""
            insert into public.qa_job(id,actor,chat,sid,op,checksum,version,state)
            select ?,?,?,?,?,?,?,'QUEUED' where coalesce((select version from public.qa_preview where actor=? and chat=?),0)=?
            on conflict do nothing
            """, command.turnId(),s.actor(),chat,s.id(),command.operationKey(),checksum,command.version(),s.actor(),chat,command.version());
        if(n==1)pool.submit(()->run(s,chat,command));
        else if(db.queryForList("select id from public.qa_job where actor=? and chat=? and id=? and checksum=? and sid=?",
                s.actor(),chat,command.turnId(),checksum,s.id()).isEmpty())throw new ResponseStatusException(HttpStatus.CONFLICT);
        return get(chat,command.turnId(),req);
    }
    private void run(QaSession s,UUID chat,Command command){
        UUID id=command.turnId();
        var worker=new QaBlocks(db,s,chat,id,command.version());
        if(db.update("update public.qa_job set state='RUNNING' where id=? and state='QUEUED'",id)!=1)return;
        try{
            QaSession.WORK.set(worker);
            worker.guard();
            var turn=chatService.sendTurn(s.actor(),chat,command.message(),id,command.operationKey());
            if(!s.valid(db,false)||!turn.status().equals("SUCCEEDED")||QaPreview.STALE.equals(turn.assistantMessage())||worker.failed)
                throw new IllegalStateException("stale");
            db.update("update public.qa_job set state='DONE',answer=? where id=? and state='RUNNING'",
                JSON.writeValueAsString(turn),id);
        }catch(RuntimeException stopped){
            db.update("update public.qa_job set state='FAILED',reason=coalesce(reason,'STALE_OR_INVALID') where id=? and state='RUNNING'",id);
        }finally{QaSession.WORK.remove();}
    }
    @GetMapping({"","/{id}"})
    Map<String,Object> get(@PathVariable UUID chat,@PathVariable(required=false) UUID id,HttpServletRequest req){
        var rows=db.queryForList("""
            select id,state,progress,reason,answer,diagnostics from public.qa_job where actor=? and chat=?
            and (?::uuid is null or id=?) order by created desc limit 1
            """,session(req).actor(),chat,id,id);
        var result=rows.isEmpty()?new HashMap<String,Object>():rows.getFirst();
        if(result.get("answer") instanceof String body)result.put("answer",JSON.readTree(body));
        result.put("version",db.queryForObject("select coalesce((select version from public.qa_preview where chat=? and actor=?),0)",Integer.class,chat,session(req).actor()));
        return result;
    }
    @PostMapping("/{id}/cancel")
    Map<String,Object> cancel(@PathVariable UUID chat,@PathVariable UUID id,HttpServletRequest req){
        var s=session(req);
        if(db.update("""
            update public.qa_job set state='CANCELLED' where chat=? and actor=? and id=? and state in ('QUEUED','RUNNING')
            and not published and version=coalesce((select version from public.qa_preview where chat=?),0)
            """,chat,s.actor(),id,chat)>0){
            if(!db.queryForList("select id from fitness.ai_conversation_turns where id=? and conversation_id=? and status='PENDING'",id,chat).isEmpty())
                chatService.cancelTurn(s.actor(),chat,id);
        }
        return get(chat,id,req);
    }
}
