package com.fitnesscoaching.platform.modules.chat;

import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import static org.assertj.core.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("test")
class ChatContentIntegrationTest {
    static final PostgreSQLContainer<?> pg=new PostgreSQLContainer<>(DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"));
    static { pg.start(); }
    @DynamicPropertySource static void database(DynamicPropertyRegistry r){
        r.add("spring.datasource.url",pg::getJdbcUrl);r.add("spring.datasource.username",pg::getUsername);r.add("spring.datasource.password",pg::getPassword);
        r.add("spring.datasource.driver-class-name",()->"org.postgresql.Driver");r.add("spring.flyway.enabled",()->true);
        r.add("spring.flyway.schemas",()->"fitness");r.add("spring.flyway.default-schema",()->"fitness");r.add("spring.jpa.hibernate.ddl-auto",()->"validate");
    }
    @Autowired ChatContentService content;
    @Autowired SocialChatService social;
    @Autowired JdbcTemplate db;
    final ChatContentService.Channel channel=ChatContentService.Channel.SOCIAL;
    UUID user(){
        UUID id=UUID.randomUUID();
        db.update("INSERT INTO fitness.users(id,email,password_hash,display_name,status) VALUES (?,?,'synthetic','Chat fixture','ACTIVE')",id,id+"@example.test");
        db.update("INSERT INTO fitness.user_roles(user_id,role_id) SELECT ?,id FROM fitness.roles WHERE code='STUDENT'",id);
        db.update("INSERT INTO fitness.student_profiles(user_id) VALUES (?)",id);
        return id;
    }
    static String key(){return UUID.randomUUID().toString();}
    SocialChatService.Connection connect(UUID a,UUID b){
        var c=social.request(a,new SocialChatService.Contact(b,key()));
        return social.decide(b,c.id(),new SocialChatService.Decision("ACCEPT",c.version(),key()));
    }
    @Test void audienceIsFrozenAtSendAndRecipientMustStillBelong(){
        UUID a=user(),b=user(),c=user(),late=user();
        connect(a,b);connect(a,c);
        UUID thread=social.group(a,new SocialChatService.Group("Friends",List.of(b,c),key())).id();
        LocalDate day=LocalDate.of(2026,12,2);
        var source=new ChatSnapshotSource.Selection("PLAN",day,day,"Asia/Ho_Chi_Minh",false,true,null);
        var preview=content.preview(a,channel,thread,source);
        var command=new ChatContentService.Share(source,preview.version(),UUID.randomUUID());
        UUID id=content.share(a,channel,thread,command).messageId();
        assertThat(content.share(a,channel,thread,command).messageId()).isEqualTo(id);
        assertThat(content.detail(b,channel,thread,id).snapshot()).isEqualTo(preview.snapshot());
        db.update("INSERT INTO fitness.conversation_members(conversation_id,user_id) VALUES (?,?)",thread,late);
        assertThatThrownBy(()->content.detail(late,channel,thread,id)).isInstanceOf(ChatFailure.class);
        assertThatThrownBy(()->content.revoke(b,channel,thread,id)).isInstanceOf(ChatFailure.class);
        social.leave(c,thread,new SocialChatService.Leave(key()));
        assertThatThrownBy(()->content.detail(c,channel,thread,id)).isInstanceOf(ChatFailure.class);
        content.revoke(a,channel,thread,id);
        assertThatThrownBy(()->content.detail(b,channel,thread,id)).isInstanceOfSatisfying(ChatFailure.class,e->assertThat(e.status()).isEqualTo(410));
        assertThat(social.messages(b,thread,0,null).items()).singleElement().matches(m->m.revoked()&&m.id().equals(id));
        assertThat(db.queryForObject("SELECT count(*) FROM fitness.chat_message_contents WHERE message_id=?",Integer.class,id)).isZero();
    }
    @Test void changedSourceRollsBackSendAndExistingSnapshotSurvivesEdit(){
        UUID a=user(),b=user();connect(a,b);
        UUID thread=social.open(a,new SocialChatService.Open(b,key())).id();
        LocalDate date=LocalDate.of(2026,12,3);
        var selection=new ChatSnapshotSource.Selection("PLAN",date,date,"Asia/Ho_Chi_Minh",false,true,null);
        var preview=content.preview(a,channel,thread,selection);
        var command=new ChatContentService.Share(selection,preview.version(),UUID.randomUUID());
        UUID id=content.share(a,channel,thread,command).messageId();
        UUID revision=UUID.randomUUID();
        db.update("INSERT INTO fitness.planner_day_revisions(id,student_id,plan_date,timezone,revision_number,created_by,command_key,operation) VALUES (?,?,?,'Asia/Ho_Chi_Minh',1,?,?,'SAVE')",revision,a,date,a,key());
        db.update("INSERT INTO fitness.planned_meals(id,student_id,plan_date,timezone,name,food,local_time,sequence_number,created_by,planner_revision_id) VALUES (gen_random_uuid(),?,?,'Asia/Ho_Chi_Minh','Breakfast','New food','08:00',1,?,?)",a,date,a,revision);
        assertThat(content.detail(b,channel,thread,id).snapshot()).isEqualTo(preview.snapshot());
        assertThat(content.share(a,channel,thread,command).messageId()).isEqualTo(id);
        assertThatThrownBy(()->content.share(a,channel,thread,new ChatContentService.Share(selection,preview.version(),UUID.randomUUID())))
            .isInstanceOfSatisfying(ChatFailure.class,e->assertThat(e.status()).isEqualTo(409));
        assertThat(social.messages(b,thread,0,null).items()).hasSize(1);
        assertThat(db.queryForObject("SELECT count(*) FROM fitness.planned_meals WHERE student_id=?",Integer.class,b)).isZero();
    }
}
