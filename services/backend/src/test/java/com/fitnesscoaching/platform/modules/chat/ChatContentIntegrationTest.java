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
    @org.springframework.test.context.bean.override.mockito.MockitoSpyBean com.fitnesscoaching.platform.modules.trainer.application.service.TrainerEligibilityService eligibility;
    @Autowired ChatUploadCleanup cleanup;
    @Autowired ChatContentService content;
    @Autowired SocialChatService social;
    @Autowired JdbcTemplate db;
    @Autowired tools.jackson.databind.ObjectMapper json;
    @Autowired com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService library;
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
    @Test void libraryTemplateShareFreezesAllThirtyDaysAndRequiresOwnedCurrentSource() {
        UUID a=user(),b=user(),other=user(); connect(a,b);
        UUID thread=social.open(a,new SocialChatService.Open(b,key())).id();
        UUID templateId=UUID.randomUUID();
        var day=new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Day(
                "Ngày cuối", "", List.of(), List.of(new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Meal("Bữa tối","Cá và rau","19:00","600")));
        var saved=library.saveTemplate(a,templateId,new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.SaveTemplate(
                "Giáo án 30 ngày",0,Map.of("30",day),key()));
        var selection=new ChatSnapshotSource.Selection("PLAN",null,null,"Asia/Ho_Chi_Minh",null,null,null,templateId,saved.version());
        assertThat(json.readValue(json.writeValueAsString(selection),ChatSnapshotSource.Selection.class)).isEqualTo(selection);
        assertThat(json.writeValueAsString(new ChatSnapshotSource.Selection("PLAN",LocalDate.of(2026,12,3),LocalDate.of(2026,12,3),"Asia/Ho_Chi_Minh",true,true,null)))
                .doesNotContain("templateId", "templateVersion");
        var preview=content.preview(a,channel,thread,selection);
        assertThat(preview.snapshot().version()).isEqualTo(3);
        assertThat(preview.snapshot().template().days().get("30").meals().getFirst().food()).isEqualTo("Cá và rau");
        var command=new ChatContentService.Share(selection,preview.version(),UUID.randomUUID());
        UUID message=content.share(a,channel,thread,command).messageId();
        assertThat(content.detail(b,channel,thread,message).snapshot()).isEqualTo(preview.snapshot());
        library.saveTemplate(a,templateId,new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.SaveTemplate(
                "Đã sửa",saved.version(),Map.of(),key()));
        assertThat(content.detail(b,channel,thread,message).snapshot()).isEqualTo(preview.snapshot());
        assertThat(content.items(b,channel,thread,"PLAN",null).items())
                .anySatisfy(item -> {
                    assertThat(item.id()).isEqualTo(message);
                    assertThat(item.templateName()).isEqualTo(preview.snapshot().template().name());
                });
        assertThat(content.share(a,channel,thread,command).messageId()).isEqualTo(message);
        assertThatThrownBy(()->content.share(a,channel,thread,new ChatContentService.Share(selection,preview.version(),UUID.randomUUID())))
                .isInstanceOfSatisfying(ChatFailure.class,e->assertThat(e.code()).isEqualTo("CHAT_SOURCE_CHANGED"));
        var foreignSelection=new ChatSnapshotSource.Selection("PLAN",null,null,"Asia/Ho_Chi_Minh",null,null,null,templateId,saved.version()+1);
        assertThatThrownBy(()->content.preview(b,channel,thread,foreignSelection))
                .isInstanceOfSatisfying(ChatFailure.class,e->assertThat(e.status()).isEqualTo(404));
        assertThatThrownBy(()->content.detail(other,channel,thread,message)).isInstanceOf(ChatFailure.class);
        content.revoke(a,channel,thread,message);
        assertThatThrownBy(()->content.detail(b,channel,thread,message)).isInstanceOfSatisfying(ChatFailure.class,e->assertThat(e.status()).isEqualTo(410));
    }
    private void qualifyCoach(UUID coach) {
        db.update("INSERT INTO fitness.user_roles(user_id,role_id) SELECT ?,id FROM fitness.roles WHERE code='TRAINER'",coach);
        db.update("INSERT INTO fitness.trainer_profiles(user_id,verification_status,activity_status,is_active) VALUES (?,'VERIFIED','ACTIVE',true)",coach);
    }

    @Test void syntheticMetricsFreezeOnlySelectedRowsForFriendAndEligibleCoach() {
        UUID owner=user(), friend=user(), coach=user();
        List<UUID> readings=new ArrayList<>();
        for(int i=0;i<17;i++) {
            UUID id=UUID.randomUUID();
            readings.add(id);
            db.update("""
                INSERT INTO fitness.measurements(id,student_id,metric_definition_id,numeric_value,unit_id,
                    measured_at,source_id,validation_status,created_at)
                SELECT ?,?,id,?,default_unit_id,timestamptz '2025-12-08 23:00:00+00' + ? * interval '1 minute',
                    (SELECT id FROM fitness.measurement_sources LIMIT 1),'VALID',now()
                FROM fitness.metric_definitions WHERE code='WEIGHT'
                """,id,owner,70+i,i);
        }
        for(UUID peer:List.of(friend,coach)) {
            connect(owner,peer);
            if (peer.equals(coach)) qualifyCoach(coach);
            UUID thread=social.open(owner,new SocialChatService.Open(peer,key())).id();
            var tooMany=new ChatSnapshotSource.Selection("METRICS",null,null,"Asia/Ho_Chi_Minh",null,null,readings);
            assertThatThrownBy(()->content.preview(owner,channel,thread,tooMany)).isInstanceOf(ChatFailure.class);
            for(int count:List.of(1,2,16)) {
                var selection=new ChatSnapshotSource.Selection("METRICS",null,null,"Asia/Ho_Chi_Minh",null,null,readings.subList(1,count+1));
                var preview=content.preview(owner,channel,thread,selection);
                assertThat(preview.snapshot().sections()).hasSize(count);
                assertThat(preview.snapshot().sections().getFirst().items().getFirst()).contains("71","kg");
                assertThat(preview.snapshot().sections().getFirst().items().getLast()).contains("09/12/2025 06:01 +07:00");
                var command=new ChatContentService.Share(selection,preview.version(),UUID.randomUUID());
                UUID message=content.share(owner,channel,thread,command).messageId();
                assertThat(content.detail(peer,channel,thread,message).snapshot()).isEqualTo(preview.snapshot());
                assertThat(content.share(owner,channel,thread,command).messageId()).isEqualTo(message);
                assertThat(content.detail(peer,channel,thread,message).snapshot()).isEqualTo(preview.snapshot());
            }
        }
    }

    @Test void datedSnapshotKeepsExclusiveYearBoundaryTimezoneAndFrozenContent() {
        UUID a=user(),b=user();connect(a,b);qualifyCoach(b);UUID thread=social.open(a,new SocialChatService.Open(b,key())).id();
        UUID template=UUID.randomUUID();
        var day=new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Day(
            "Ngày cuối", "", List.of(), List.of(new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Meal("Bữa tối","Cá và rau","19:00","600")));
        var saved=library.saveTemplate(a,template,new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.SaveTemplate(
            "Qua năm",0,Map.of("2026-12-28",day,"2027-01-03",day),key(),2,"DATED_RANGE",LocalDate.of(2026,12,28),LocalDate.of(2027,1,4),"Asia/Ho_Chi_Minh",null));
        var selection=new ChatSnapshotSource.Selection("PLAN",null,null,"UTC",null,null,null,template,saved.version());
        var preview=content.preview(a,channel,thread,selection);
        assertThat(preview.snapshot().timezone()).isEqualTo("Asia/Ho_Chi_Minh");
        assertThat(preview.snapshot().template().endExclusive()).isEqualTo(LocalDate.of(2027,1,4));
        assertThat(preview.snapshot().template().days()).containsOnlyKeys("2026-12-28","2027-01-03");
        var command=new ChatContentService.Share(selection,preview.version(),UUID.randomUUID());
        UUID message=content.share(a,channel,thread,command).messageId();
        for(int n=0;n<2;n++)assertThat(content.detail(b,channel,thread,message).snapshot()).isEqualTo(preview.snapshot());
        library.saveTemplate(a,template,new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.SaveTemplate(
            "Sửa nguồn",saved.version(),Map.of(),key(),2,"DATED_RANGE",LocalDate.of(2026,12,28),LocalDate.of(2027,1,4),"Asia/Ho_Chi_Minh",null));
        assertThat(content.items(b,channel,thread,"PLAN",null).items())
                .anySatisfy(item -> {
                    assertThat(item.id()).isEqualTo(message);
                    assertThat(item.templateName()).isEqualTo(preview.snapshot().template().name());
                });
        assertThat(content.share(a,channel,thread,command).messageId()).isEqualTo(message);
        assertThat(content.detail(b,channel,thread,message).snapshot()).isEqualTo(preview.snapshot());
        assertThatThrownBy(()->content.share(a,channel,thread,new ChatContentService.Share(selection,preview.version(),UUID.randomUUID())))
            .isInstanceOfSatisfying(ChatFailure.class,e->assertThat(e.status()).isEqualTo(409));
        assertThatThrownBy(()->library.templateForSharing(b,template)).isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
        content.revoke(a,channel,thread,message);
        assertThatThrownBy(()->content.detail(b,channel,thread,message)).isInstanceOfSatisfying(ChatFailure.class,e->assertThat(e.status()).isEqualTo(410));
    }
    @Test void socialCoachMetadataTracksEligibilityWithoutGrantingCoachingAuthority() {
        UUID student=user(),coach=user();connect(student,coach);
        db.update("INSERT INTO fitness.user_roles(user_id,role_id) SELECT ?,id FROM fitness.roles WHERE code='TRAINER'",coach);
        db.update("INSERT INTO fitness.trainer_profiles(user_id,verification_status,activity_status,is_active) VALUES (?,'VERIFIED','ACTIVE',true)",coach);
        UUID thread=social.open(student,new SocialChatService.Open(coach,key())).id();
        assertThat(social.thread(student,thread).members()).anySatisfy(p->{assertThat(p.id()).isEqualTo(coach);assertThat(p.canCoach()).isTrue();});
        assertThat(social.connections(student)).singleElement().satisfies(c->assertThat(c.person().canCoach()).isTrue());
        org.mockito.Mockito.clearInvocations(eligibility);
        assertThat(social.threads(student,0).items()).singleElement().satisfies(t->{assertThat(t.kind()).isEqualTo("DIRECT");assertThat(t.members()).anySatisfy(p->{assertThat(p.id()).isEqualTo(coach);assertThat(p.canCoach()).isTrue();});});
        org.mockito.Mockito.verify(eligibility).canCoachAll(org.mockito.ArgumentMatchers.anyCollection());
        org.mockito.Mockito.verify(eligibility,org.mockito.Mockito.never()).canCoach(org.mockito.ArgumentMatchers.any());
        assertThat(social.thread(coach,thread).members()).anySatisfy(p->{assertThat(p.id()).isEqualTo(student);assertThat(p.canCoach()).isFalse();});
        assertThat(db.queryForObject("SELECT count(*) FROM fitness.coaching_relationships WHERE student_id=? AND trainer_id=?",Integer.class,student,coach)).isZero();
        db.update("UPDATE fitness.trainer_profiles SET verification_status='SUSPENDED' WHERE user_id=?",coach);
        assertThat(social.thread(student,thread).members()).allSatisfy(p->assertThat(p.canCoach()).isFalse());
        assertThat(social.thread(student,thread).sendAllowed()).isTrue();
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

    @Test void sendsPhotoWithCaptionAcrossDirectAndGroupThreadsWithIdempotentRetry() throws Exception {
        UUID a=user(),b=user(),c=user();
        connect(a,b); connect(a,c);
        UUID direct=social.open(a,new SocialChatService.Open(b,key())).id();
        UUID group=social.group(a,new SocialChatService.Group("Nhóm ảnh",List.of(b,c),key())).id();
        var img=new java.awt.image.BufferedImage(8,8,java.awt.image.BufferedImage.TYPE_INT_RGB);
        var out=new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(img,"png",out);
        byte[] png=out.toByteArray();
        var objects=new java.util.HashMap<String,byte[]>();
        org.mockito.Mockito.doNothing().when(scanner).requireClean(org.mockito.ArgumentMatchers.any());
        org.mockito.Mockito.doReturn("fixture-private").when(storage).bucket();
        org.mockito.Mockito.doAnswer(call->{
            objects.put(call.getArgument(0,String.class),call.getArgument(1,byte[].class));
            return null;
        }).when(storage).put(org.mockito.ArgumentMatchers.anyString(),org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.anyString());
        org.mockito.Mockito.doAnswer(call->objects.get(call.getArgument(0,String.class)))
            .when(storage).get(org.mockito.ArgumentMatchers.anyString());

        UUID directKey=UUID.randomUUID();
        UUID directMsg=content.media(a,channel,direct,directKey,png,"image/png","Bữa trưa hôm nay").messageId();
        assertThat(content.media(a,channel,direct,directKey,png,"image/png","Bữa trưa hôm nay").messageId()).isEqualTo(directMsg);
        assertThatThrownBy(()->content.media(a,channel,direct,directKey,png,"image/png","Chú thích khác"))
            .isInstanceOfSatisfying(ChatFailure.class,e->assertThat(e.status()).isEqualTo(409));
        assertThat(social.messages(b,direct,0,null).items()).singleElement()
            .satisfies(m->{assertThat(m.contentKind()).isEqualTo("PHOTO");assertThat(m.body()).isEqualTo("Bữa trưa hôm nay");});
        assertThat(content.bytes(b,channel,direct,directMsg).bytes()).isEqualTo(png);

        UUID groupMsg=content.media(a,channel,group,UUID.randomUUID(),png,"image/png",null).messageId();
        assertThat(social.messages(c,group,0,null).items()).singleElement()
            .satisfies(m->{assertThat(m.contentKind()).isEqualTo("PHOTO");assertThat(m.body()).isEqualTo("Ảnh");});
        assertThat(content.bytes(c,channel,group,groupMsg).bytes()).isEqualTo(png);
    }
}
