package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.UUID;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import static org.assertj.core.api.Assertions.assertThat;

/** Synthetic only. Optimistic write against all authorized snapshot coordinates. */
final class ContextCheckpoint {
    record Binding(UUID actor,UUID subject,UUID conversation,UUID draft,int revision,long turn) {}
    private final JdbcTemplate db;
    ContextCheckpoint(JdbcTemplate db){this.db=db;}
    boolean commit(Binding b,String payload){
        return db.update("""
            update cv13_test_guard set payload=?,done=true
            where actor=? and subject=? and conversation=? and draft=? and revision=? and turn_no=?
              and allowed and not done and expires>clock_timestamp()
            """,payload,b.actor(),b.subject(),b.conversation(),b.draft(),b.revision(),b.turn())==1;
    }
    String read(Binding b){
        return db.query("""
            select payload from cv13_test_guard where actor=? and subject=? and conversation=? and draft=?
              and revision=? and turn_no=? and allowed and expires>clock_timestamp()
            """,(rs,n)->rs.getString(1),b.actor(),b.subject(),b.conversation(),b.draft(),b.revision(),b.turn())
            .stream().findFirst().orElse("");
    }
    static AnnotationConfigApplicationContext boot(JdbcTemplate db){
        var ctx=new AnnotationConfigApplicationContext();
        ctx.registerBean(ContextCheckpoint.class,()->new ContextCheckpoint(new JdbcTemplate(db.getDataSource())));
        ctx.refresh();
        return ctx;
    }
    static void verify(JdbcTemplate db){
        db.execute("""
            create table if not exists cv13_test_guard(actor uuid,subject uuid,conversation uuid primary key,
            draft uuid,revision int,turn_no bigint,allowed boolean,done boolean,expires timestamptz,payload text)
            """);
        for(String event:List.of("revision","removed","replaced","expiry","permission","newTurn","actor","subject","conversation","restart")){
            var b=new Binding(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),1,2);
            db.update("insert into cv13_test_guard values(?,?,?,?,1,2,true,false,now()+interval '1 minute','pending')",
                b.actor(),b.subject(),b.conversation(),b.draft());
            try(var first=boot(db)){
                var state=first.getBean(ContextCheckpoint.class);
                assertThat(state.read(b)).isEqualTo("pending");
                if(event.equals("restart")){
                    assertThat(state.commit(b,"session=2")).isTrue();
                    assertThat(state.commit(b,"duplicate")).isFalse();
                }else{
                    var change=switch(event){
                        case "revision"->"revision=revision+1";
                        case "removed"->"draft=null";
                        case "replaced"->"draft=gen_random_uuid()";
                        case "expiry"->"expires=now()";
                        case "permission"->"allowed=false";
                        case "newTurn"->"turn_no=turn_no+1";
                        case "actor"->"actor=gen_random_uuid()";
                        case "subject"->"subject=gen_random_uuid()";
                        case "conversation"->"conversation=gen_random_uuid()";
                        default->throw new IllegalStateException();
                    };
                    assertThat(db.update("update cv13_test_guard set "+change+" where conversation=?",b.conversation())).isOne();
                    assertThat(state.commit(b,"late")).isFalse();
                }
            }
            try(var restarted=boot(db)){
                assertThat(restarted.getBean(ContextCheckpoint.class).read(b)).isEqualTo(event.equals("restart")?"session=2":"");
            }
        }
    }
}
