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
    @org.springframework.test.context.bean.override.mockito.MockitoSpyBean ChatMediaInspector inspector;
    @org.springframework.test.context.bean.override.mockito.MockitoSpyBean ClamdAttachmentScanner scanner;
    @org.springframework.test.context.bean.override.mockito.MockitoSpyBean ChatObjectStorage storage;
    @Autowired ChatUploadCleanup cleanup;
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
    @Test void filteredMetadataPagesKeepAudienceCurrentRightsAndStableCursor() {
        UUID a=user(),b=user(),c=user(),late=user(); connect(a,b);connect(a,c);
        UUID thread=social.group(a,new SocialChatService.Group("Content pages",List.of(b,c),key())).id();
        var selection=new ChatSnapshotSource.Selection("PLAN",LocalDate.of(2026,12,3),LocalDate.of(2026,12,3),"Asia/Ho_Chi_Minh",false,true,null);
        var preview=content.preview(a,channel,thread,selection);
        var sent=new ArrayList<UUID>();
        for(int n=0;n<23;n++) sent.add(content.share(a,channel,thread,new ChatContentService.Share(selection,preview.version(),UUID.randomUUID())).messageId());
        var first=content.items(b,channel,thread,"PLAN",null);
        assertThat(first.items()).hasSize(20);assertThat(first.nextCursor()).isNotNull();
        var second=content.items(b,channel,thread,"PLAN",first.nextCursor());
        assertThat(second.items()).hasSize(3);assertThat(second.nextCursor()).isNull();
        assertThat(second.items()).extracting(ChatContentService.ContentItem::id).doesNotContainAnyElementsOf(first.items().stream().map(ChatContentService.ContentItem::id).toList());
        assertThat(content.items(b,channel,thread,"VOICE",null).items()).isEmpty();
        assertThatThrownBy(()->content.items(b,channel,thread,"VOICE",first.nextCursor())).isInstanceOfSatisfying(ChatFailure.class,e->assertThat(e.status()).isEqualTo(400));
        UUID outsider=user();
        assertThatThrownBy(()->content.items(outsider,channel,thread,"PLAN",null)).isInstanceOf(ChatFailure.class);
        db.update("INSERT INTO fitness.conversation_members(conversation_id,user_id) VALUES (?,?)",thread,late);
        assertThat(content.items(late,channel,thread,"PLAN",null).items()).isEmpty();
        content.revoke(a,channel,thread,sent.getLast());
        assertThat(content.items(b,channel,thread,"PLAN",null).items()).extracting(ChatContentService.ContentItem::id).doesNotContain(sent.getLast());
        social.leave(c,thread,new SocialChatService.Leave(key()));
        assertThatThrownBy(()->content.items(c,channel,thread,"PLAN",null)).isInstanceOf(ChatFailure.class);
        db.update("INSERT INTO fitness.social_connections(id,user_low,user_high,status,requested_by,blocked_by) VALUES (?,least(?::uuid,?::uuid),greatest(?::uuid,?::uuid),'BLOCKED',?,?) ON CONFLICT(user_low,user_high) DO UPDATE SET status='BLOCKED',blocked_by=EXCLUDED.blocked_by",UUID.randomUUID(),a,b,a,b,a,b);
        assertThat(content.items(b,channel,thread,"PLAN",null).items()).isEmpty();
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
    @Test void scanFailureRollsBackMessageAndReceiptBeforeSafeRetry() {
        UUID author=user(),reader=user();connect(author,reader);
        UUID thread=social.open(author,new SocialChatService.Open(reader,key())).id();
        UUID command=UUID.randomUUID();byte[] bytes={1,2,3};
        org.mockito.Mockito.doReturn(new ChatMediaInspector.Media("PHOTO","image/png","photo.png",null))
            .when(inspector).inspect(org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.anyString());
        org.mockito.Mockito.doReturn("fixture-private").when(storage).bucket();
        org.mockito.Mockito.doNothing().when(storage).put(org.mockito.ArgumentMatchers.anyString(),org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.anyString());
        org.mockito.Mockito.doThrow(new ChatFailure("CHAT_ATTACHMENT_SCANNER_UNAVAILABLE",503)).doNothing()
            .when(scanner).requireClean(org.mockito.ArgumentMatchers.any());
        assertThatThrownBy(()->content.media(author,channel,thread,command,bytes,"image/png")).isInstanceOf(ChatFailure.class);
        assertThat(social.messages(reader,thread,0,null).items()).isEmpty();
        assertThat(db.queryForObject("SELECT count(*) FROM fitness.social_chat_commands WHERE actor_id=? AND command_key=?",Integer.class,author,command.toString())).isZero();
        org.mockito.Mockito.verify(storage,org.mockito.Mockito.never()).put(org.mockito.ArgumentMatchers.anyString(),org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.anyString());
        UUID message=content.media(author,channel,thread,command,bytes,"image/png").messageId();
        assertThat(content.media(author,channel,thread,command,bytes,"image/png").messageId()).isEqualTo(message);
        assertThat(social.messages(reader,thread,0,null).items()).hasSize(1);
        org.mockito.Mockito.verify(storage,org.mockito.Mockito.times(1)).put(org.mockito.ArgumentMatchers.anyString(),org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.anyString());
    }
    @Test void lostStorageResponseRetainsDurableReservationUntilCleanupRetrySucceeds() {
        UUID author=user(),reader=user();connect(author,reader);
        UUID thread=social.open(author,new SocialChatService.Open(reader,key())).id();
        var objects=new java.util.HashMap<String,byte[]>();
        var firstDelete=new java.util.concurrent.atomic.AtomicBoolean(true);
        org.mockito.Mockito.doReturn(new ChatMediaInspector.Media("PHOTO","image/png","photo.png",null))
            .when(inspector).inspect(org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.anyString());
        org.mockito.Mockito.doNothing().when(scanner).requireClean(org.mockito.ArgumentMatchers.any());
        org.mockito.Mockito.doReturn("fixture-private").when(storage).bucket();
        org.mockito.Mockito.doAnswer(call->{
            objects.put(call.getArgument(0,String.class),call.getArgument(1,byte[].class));
            throw new ChatFailure("CHAT_ATTACHMENT_STORAGE_UNAVAILABLE",503);
        }).when(storage).put(org.mockito.ArgumentMatchers.anyString(),org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.anyString());
        org.mockito.Mockito.doAnswer(call->{
            if(firstDelete.getAndSet(false))throw new ChatFailure("CHAT_ATTACHMENT_STORAGE_UNAVAILABLE",503);
            objects.remove(call.getArgument(0,String.class));return null;
        }).when(storage).deleteReserved(org.mockito.ArgumentMatchers.anyString());
        assertThatThrownBy(()->content.media(author,channel,thread,UUID.randomUUID(),new byte[]{1,2,3},"image/png")).isInstanceOf(ChatFailure.class);
        assertThat(social.messages(reader,thread,0,null).items()).isEmpty();
        assertThat(db.queryForObject("SELECT count(*) FROM fitness.media_files WHERE owner_user_id=?",Integer.class,author)).isZero();
        String object=objects.keySet().iterator().next();
        assertThat(db.queryForObject("SELECT count(*) FROM fitness.chat_upload_cleanup WHERE object_key=?",Integer.class,object)).isEqualTo(1);
        db.update("UPDATE fitness.chat_upload_cleanup SET queued_at=now()-interval '2 hours' WHERE object_key=?",object);
        assertThatThrownBy(cleanup::reconcile).isInstanceOf(ChatFailure.class);
        assertThat(db.queryForObject("SELECT count(*) FROM fitness.chat_upload_cleanup WHERE object_key=?",Integer.class,object)).isEqualTo(1);
        cleanup.reconcile();
        assertThat(objects).isEmpty();
        assertThat(db.queryForObject("SELECT count(*) FROM fitness.chat_upload_cleanup WHERE object_key=?",Integer.class,object)).isZero();
    }
}
