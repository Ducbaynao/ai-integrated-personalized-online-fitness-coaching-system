package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.InteractiveHost;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.ClarifyWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.PatchWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowDecisionRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.ObjectMapper;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import com.fitnesscoaching.platform.common.config.JwtProperties;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import tools.jackson.databind.JsonNode;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles(resolver=AiPlanRangeAcceptIntegrationTest.Profiles.class)
@TestPropertySource(properties = {
        "ai.agent.enabled=true",
        "ai.service.mode=simulated",
        "ai.workflow.plan-range-generate-enabled=true",
        "ai.workflow.dated-planner-enabled=true",
        "ai.workflow.dated-planner-apply-enabled=true",
        "ai.workflow.nutrition-meal-plan-enabled=true",
        "ai.workflow.nutrition-meal-plan-save-enabled=true",
        "account.erasure.worker-enabled=false",
        "app.scheduling.enabled=false"
})
@org.junit.jupiter.api.TestMethodOrder(org.junit.jupiter.api.MethodOrderer.OrderAnnotation.class)
@org.springframework.context.annotation.Import({AiPlanRangeAcceptIntegrationTest.ContextTestConfiguration.class,AiPlanRangeAcceptIntegrationTest.PreviewConfig.class})
class AiPlanRangeAcceptIntegrationTest {
    @org.springframework.boot.test.context.TestConfiguration
    @org.springframework.context.annotation.Profile("test & !prod & !production")
    @org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(name="qa.preview.test",havingValue="true")
    static class PreviewConfig {
        @org.springframework.context.annotation.Bean
        InteractiveHost previewHost(JdbcTemplate db){return new InteractiveHost(db);}
    }

    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="qa.restart.test",matches="true")
    void restartPreview(@Autowired InteractiveHost host)throws Exception{
        int parent=port;
        var api=newApi("process");
        host.enable(api.actor);
        UUID id;
        long pid;
        try{
            try(var app=new PreviewProcess(postgres.getJdbcUrl(),postgres.getUsername(),postgres.getPassword())){
                port=app.port;
                pid=app.pid();
                api.chat=api.post("ai/conversations",Map.of("actorRole","STUDENT","subjectId",api.actor,"title","QA")).path("conversationId").asString();
                id=UUID.fromString(api.chat);
                previewMessage(api.turn("Tạo giáo án tập và ăn, 45 phút, giảm cân trong 2 tuần","initial"));
                previewMessage(api.turn("Bắt đầu từ tuần sau","start"));
                previewMessage(api.turn("4 buổi","frequency"));
                assertThat(jdbcTemplate.queryForObject("select step from h_preview_state where chat=?",Integer.class,id)).isEqualTo(3);
            }
            try(var app=new PreviewProcess(postgres.getJdbcUrl(),postgres.getUsername(),postgres.getPassword())){
                port=app.port;
                assertThat(app.pid()).isNotEqualTo(pid);
                previewMessage(api.turn("4 buổi","frequency"));
                assertThat(jdbcTemplate.queryForObject("select step from h_preview_state where chat=?",Integer.class,id)).isEqualTo(3);
                previewMessage(api.turn("Ở nhà","home"));
                assertThat(jdbcTemplate.queryForObject("select fields from h_preview_state where chat=? and step=4",String.class,id))
                  .contains("HOME","LOSS","14","NEXT_WEEK","frequency","date");
                System.out.println("H_RESTART two JVMs 3 -> replay 3 -> 4");
            }
        }finally{port=parent;}
    }

    private void seedStudentAndTrainer(UUID studentId, UUID trainerId, boolean grantAuthority) {
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'Student E2E', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE'
                """, studentId, studentId + "@fit.local");
        jdbcTemplate.update("INSERT INTO fitness.student_profiles (user_id, created_at, updated_at) VALUES (?, clock_timestamp(), clock_timestamp()) ON CONFLICT (user_id) DO NOTHING", studentId);
        jdbcTemplate.update("INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at) SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'STUDENT' ON CONFLICT (user_id, role_id) DO UPDATE SET revoked_at = NULL", studentId, studentId);

        if (trainerId != null) {
            jdbcTemplate.update("""
                    INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                    VALUES (?, ?, 'hash', 'Trainer E2E', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                    ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE'
                    """, trainerId, trainerId + "@fit.local");
            jdbcTemplate.update("""
                    INSERT INTO fitness.trainer_profiles (user_id, verification_status, is_accepting_students, created_at, updated_at)
                    VALUES (?, 'VERIFIED', true, clock_timestamp(), clock_timestamp())
                    ON CONFLICT (user_id) DO UPDATE SET verification_status = 'VERIFIED', is_accepting_students = true
                    """, trainerId);
            jdbcTemplate.update("INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at) SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'TRAINER' ON CONFLICT (user_id, role_id) DO UPDATE SET revoked_at = NULL", trainerId, trainerId);

            if (grantAuthority) {
                UUID relId = UUID.randomUUID();
                jdbcTemplate.update("""
                        INSERT INTO fitness.coaching_relationships
                        (id, student_id, trainer_id, status, requested_by, requested_at, accepted_at, started_at)
                        VALUES (?, ?, ?, 'ACTIVE', ?, clock_timestamp() - interval '2 days', clock_timestamp() - interval '2 days', clock_timestamp() - interval '2 days')
                        """, relId, studentId, trainerId, studentId);
                jdbcTemplate.update("""
                        INSERT INTO fitness.coaching_periods
                        (id, student_id, mode, coaching_relationship_id, trainer_id, started_at, created_by)
                        VALUES (?, ?, 'HUMAN_COACH', ?, ?, clock_timestamp() - interval '2 days', ?)
                        """, UUID.randomUUID(), studentId, relId, trainerId, trainerId);
                jdbcTemplate.update("""
                        INSERT INTO fitness.data_sharing_permissions
                        (id, relationship_id, student_id, trainer_id, data_scope, decision, access_level, valid_from, granted_by)
                        VALUES (?, ?, ?, ?, 'WORKOUT_PLAN', 'ALLOW', 'MANAGE'::fitness.data_access_level, clock_timestamp() - interval '1 day', ?)
                        """, UUID.randomUUID(), relId, studentId, trainerId, studentId);
                jdbcTemplate.update("""
                        INSERT INTO fitness.data_sharing_permissions
                        (id, relationship_id, student_id, trainer_id, data_scope, decision, access_level, valid_from, granted_by)
                        VALUES (?, ?, ?, ?, 'WORKOUT_HISTORY', 'ALLOW', 'VIEW'::fitness.data_access_level, clock_timestamp() - interval '1 day', ?)
                        """, UUID.randomUUID(), relId, studentId, trainerId, studentId);
            }
        }
    }


    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="qa.preview.test",matches="true")
    void previewPermissions(@Autowired InteractiveHost host,
        @Autowired com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingSharingUseCase sharing) throws Exception{
        host.start(0);
        for(String event:List.of("pending","period","trainer")){
            UUID student=UUID.randomUUID(),trainer=UUID.randomUUID();
            boolean coaching=event.equals("trainer");
            seedStudentAndTrainer(student,coaching?trainer:null,coaching);
            var api=new Api(coaching?trainer:student,"guard");
            api.trainer=coaching;
            api.chat=api.post("ai/conversations",Map.of("actorRole",coaching?"TRAINER":"STUDENT","subjectId",student,"title","QA")).path("conversationId").asString();
            var chat=UUID.fromString(api.chat);
            if(event.equals("pending"))api.turn("Tạo giáo án tập và ăn, 45 phút, giảm cân 14 ngày bắt đầu cuối tuần này","setup");
            host.enable(student);
            if(coaching)host.enable(trainer);
            host.gate("arm");
            var task=java.util.concurrent.CompletableFuture.supplyAsync(()->api.turn("Đổi giờ buổi 3 sang 8h","held"));
            String fingerprint;
            try{
                host.gate("entered");
                if(event.equals("pending"))assertThat(jdbcTemplate.update("update fitness.ai_conversation_contexts set created_at=created_at-interval '2 days' where conversation_id=? and context_type='PLAN_SOURCE'",chat)).isOne();
                if(event.equals("period"))jdbcTemplate.update("insert into fitness.coaching_periods(id,student_id,mode,started_at,created_by) values(?,?,'SELF_DIRECTED',now()-interval '1 minute',?)",UUID.randomUUID(),student,student);
                if(coaching){
                    UUID rel=jdbcTemplate.queryForObject("select id from fitness.coaching_relationships where student_id=?",UUID.class,student);
                    for(var grant:jdbcTemplate.queryForList("select id,version from fitness.data_sharing_permissions where relationship_id=?",rel))
                        sharing.revoke(student,rel,(UUID)grant.get("id"),((Number)grant.get("version")).longValue(),"QA revoke",UUID.randomUUID());
                    jdbcTemplate.update("update fitness.coaching_relationships set status='ENDED',ended_at=clock_timestamp(),version=version+1 where id=?",rel);
                }
                fingerprint=businessFingerprint();
            }finally{host.gate("release");}
            var response=task.get(10,java.util.concurrent.TimeUnit.SECONDS);
            assertThat(response.toString()).doesNotContain("08:00");
            assertThat(jdbcTemplate.queryForObject("select count(*) from h_preview_state where chat=?",Integer.class,chat)).isZero();
            assertThat(businessFingerprint()).isEqualTo(fingerprint);
            System.out.println("H_RACE "+event);
        }
    }
    private static String previewMessage(JsonNode result){
        String value=result.path("assistantMessage").asString("");
        assertThat(value).isNotBlank().hasSizeLessThan(180).doesNotContain("WF_","ChatGiHiHi","DD/MM","đã lưu","đã áp dụng","{");
        return value;
    }

    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="qa.preview.test",matches="true")
    void previewApi(@Autowired InteractiveHost host) throws Exception {
        var api=newApi("preview");
        menuFixture(null,null,true);
        api.create(prompt(14));
        api.generate();
        assertThat(api.view().path("status").asString()).isEqualTo("DRAFT_READY");
        var second=new Api(api.actor,"alternate");
        second.chat=second.post("ai/conversations",Map.of("actorRole","STUDENT","subjectId",api.actor,"title","QA")).path("conversationId").asString();
        second.draft=second.turn(prompt(7),"alternate-first").path("workflowDraftSummary").path("draftId").asString();
        UUID.fromString(second.draft);
        var context=new Api(api.actor,"retention");
        context.chat=context.post("ai/conversations",Map.of("actorRole","STUDENT","subjectId",api.actor,"title","QA")).path("conversationId").asString();
        host.enable(api.actor);
        host.start(0);
        var before=businessFingerprint();
        var messages=new ArrayList<String>();
        var question=api.turn("Đổi giờ buổi 2 sang 6h.","edit");
        messages.add(previewMessage(question));
        assertThat(messages.getLast()).contains("giáo án nào");
        int used=host.requests.get();
        assertThat(previewMessage(api.turn("Đổi giờ buổi 2 sang 6h.","edit"))).isEqualTo(messages.getLast());
        assertThat(host.requests.get()).isEqualTo(used);
        messages.add(previewMessage(api.turn("Giáo án vừa tạo.","select")));
        assertThat(messages.getLast()).contains("buổi 2","06:00");
        host.start(0);
        messages.add(previewMessage(api.turn("À 6h30.","correct")));
        assertThat(messages.getLast()).contains("buổi 2","06:30");
        messages.add(previewMessage(api.turn("Chỉ đổi buổi đầu tiên sang 19h","x8")));
        assertThat(messages.getLast()).contains("buổi 1","19:00");
        for(String text:List.of("Tạo giáo án tập và ăn, 45 phút, giảm cân trong 2 tuần.","Bắt đầu từ tuần sau.","Tập 4 buổi mỗi tuần.","Whey là gì?","Quay lại giáo án vừa rồi.","Tôi tập ở nhà.")){
            messages.add(previewMessage(context.turn(text,UUID.randomUUID().toString())));
            if(text.contains("Whey"))assertThat(messages.getLast()).contains("đạm");
            if(text.startsWith("Quay"))assertThat(messages.getLast()).doesNotContain("bắt đầu");
        }
        var state=jdbcTemplate.queryForObject("select fields from h_preview_state where chat=?",String.class,UUID.fromString(context.chat));
        assertThat(state).contains("14","LOSS","NEXT_WEEK","date","frequency","4","HOME");
        messages.add(previewMessage(context.turn("Hủy","cancel-preview")));
        assertThat(messages.getLast()).contains("dừng");
        assertThat(businessFingerprint()).isEqualTo(before);
        messages.add(previewMessage(context.turn("Chuyển buổi tập thứ tư sang thứ năm, giữ nguyên giờ.","move-preview")));
        assertThat(messages.getLast()).contains("thứ tư","thứ năm","giữ nguyên giờ");
        messages.add(previewMessage(context.turn("Đổi buổi tập thứ hai sang 18h, bỏ bài squat và đổi bữa tối sang cá hồi, các ngày khác giữ nguyên.","mixed-preview")));
        assertThat(messages.getLast()).contains("phần nào");
        assertThat(jdbcTemplate.queryForObject("select proposal from h_preview_state where chat=?",String.class,UUID.fromString(context.chat)))
                .contains("18:00","squat","cá hồi","otherDays");
        assertThat(businessFingerprint()).isEqualTo(before);
        var firstId=UUID.fromString(api.draft);
        var secondId=UUID.fromString(second.draft);
        var chat=UUID.fromString(api.chat);
        jdbcTemplate.update("update fitness.ai_workflow_drafts set conversation_id=? where id=?",chat,secondId);
        before=businessFingerprint();
        messages.add(previewMessage(api.turn("Đổi buổi 2 sang 7h","x10")));
        assertThat(messages.getLast()).contains("thay đổi");
        assertThat(previewMessage(api.turn("Đổi buổi 2 sang 7h","x10b"))).contains("giáo án nào");
        assertThat(businessFingerprint()).isEqualTo(before);
        java.nio.file.Files.write(java.nio.file.Path.of("target/h-messages.txt"),messages);
        for(String event:List.of("revision","removed","replacement","selection","topic","next","cancel","deadline","erase")){
            host.gate("arm");
            int discarded=host.rejected.get();
            var task=java.util.concurrent.CompletableFuture.supplyAsync(()->api.turn("Đổi giờ buổi 3 sang 8h","slow-"+event));
            try {
                host.gate("entered");
                switch(event){
                    case "revision"->{
                        int snapshot=host.requests.get();
                        api.turn("Đổi giờ buổi 3 sang 8h","slow-revision");
                        assertThat(host.requests.get()).isEqualTo(snapshot);
                        jdbcTemplate.update("update fitness.ai_workflow_drafts set current_revision=current_revision+1 where id=?",firstId);
                    }
                    case "erase"->{
                        UUID erasure=UUID.randomUUID();
                        jdbcTemplate.update("insert into fitness.account_erasure_requests(id,user_id,command_key,status_key_hash,target_at) values(?,?,?,md5(random()::text)||md5(random()::text),now()+interval '24 hours')",erasure,api.actor,UUID.randomUUID());
                        assertThat(jdbcTemplate.update("update fitness.ai_workflow_drafts set erased_at=now(),erasure_request_id=?,creation_operation_key=null,expires_at=null where id=?",erasure,secondId)).isOne();
                    }
                    case "removed"->jdbcTemplate.update("update fitness.ai_workflow_drafts set conversation_id=? where id=?",UUID.fromString(second.chat),secondId);
                    case "replacement"->jdbcTemplate.update("update fitness.ai_workflow_drafts set conversation_id=case when id=? then ? else ? end where id in (?,?)",firstId,UUID.fromString(second.chat),chat,firstId,secondId);
                    case "selection"->jdbcTemplate.update("update h_preview_state set selected=?,step=step+1 where chat=?",secondId,chat);
                    case "topic"->context.turn("Hủy yêu cầu","other-chat");
                    case "next"->api.turn("18h","newer");
                    case "cancel"->api.turn("Hủy yêu cầu","cancel-newer");
                    case "deadline"->task.get(6,java.util.concurrent.TimeUnit.SECONDS);
                }
                before=businessFingerprint();
            }finally{host.gate("release");}
            var result=task.get(8,java.util.concurrent.TimeUnit.SECONDS);
            assertThat(result.toString()).doesNotContain("08:00");
            assertThat(host.rejected.get()).isGreaterThan(discarded);
            assertThat(businessFingerprint()).isEqualTo(before);
            System.out.println("H_RACE "+event);
        }
    }

    @org.springframework.boot.test.context.TestConfiguration
    @org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(name="qa.context.test",havingValue="true")
    static class ContextTestConfiguration {
        @org.springframework.context.annotation.Bean
        com.fitnesscoaching.platform.modules.ai.application.service.ContextHost contextHost(){
            return new com.fitnesscoaching.platform.modules.ai.application.service.ContextHost();
        }
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="qa.context.test",matches="true")
    void conversationalContext(@Autowired com.fitnesscoaching.platform.modules.ai.application.service.ContextHost host) throws Exception {
        try(host){
            var api=newApi("context");
            api.chat=api.post("ai/conversations",Map.of("actorRole","STUDENT","subjectId",api.actor,"title","QA")).path("conversationId").asString();
            var before=businessFingerprint();
            host.start(500);
            var message="Năng lượng duy trì là gì?";
            long start=System.nanoTime();
            var response=api.turn(message,"context-read");
            long duration=(System.nanoTime()-start)/1000000;
            var replay=api.turn(message,"context-read");
            assertThat(replay.path("turnId")).isEqualTo(response.path("turnId"));
            if ("SHADOW".equals(System.getProperty("ai.workflow.hybrid-mode"))){
                var state=host.observed.get(6,java.util.concurrent.TimeUnit.SECONDS);
                System.out.println("G_CHAT "+duration+" "+state);
                assertThat(host.calls).isEqualTo(1);
                host.start(0);
                host.exercise(jdbcTemplate);
            }else{
                assertThat(host.calls).isZero();
                System.out.println("G_OFF "+duration);
            }
            assertThat(businessFingerprint()).isEqualTo(before);
        }
    }

    public static class Profiles implements org.springframework.test.context.ActiveProfilesResolver {
        @Override public String[] resolve(Class<?> testClass) {
            return Boolean.getBoolean("qa.hybrid") ? new String[]{"test","semantic-qa"} : new String[]{"test"};
        }
    }
    static final java.util.concurrent.atomic.AtomicBoolean emptyDays = new java.util.concurrent.atomic.AtomicBoolean();


    @org.springframework.test.context.bean.override.mockito.MockitoBean
    private com.fitnesscoaching.platform.modules.ai.application.service.NutritionMealPlanService mealProvider;

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({"true,7,false","false,7,false","true,3,false","false,7,true"})
    void supplementsOneDraftWithoutCreatingASecondPlan(boolean mealsFirst,int length,boolean conversational) {
        seedDumbbellCatalogExercise();
        UUID owner = seedStudent();
        var conversation = conversationService.createConversation(owner,"STUDENT",owner,"Add content");
        enableMealFixture();
        var initial = conversationService.sendTurn(owner,conversation.conversationId(),
                mealsFirst ? "Lên thực đơn "+length+" ngày từ ngày mai" : "Lên lịch tập 7 ngày từ ngày mai, 3 buổi/tuần, 45 phút",null,"initial");
        UUID id = initial.workflowDraftSummary().draftId();
        if (!mealsFirst) workflowCommandService.clarifyDraft(owner,id,new ClarifyWorkflowDraftRequest(1,"equipment",
                "PROVIDE_RANGE_PREFERENCES",Map.of("equipment",List.of("DUMBBELL"),"noLimitations",true)));
        var before = draftService.getDraft(owner,id,null);
        var supplement = conversationService.sendTurn(owner,conversation.conversationId(),
                mealsFirst ? "Thêm lịch tập tại nhà vào." : conversational ? "Lên cả thực đơn cho tôi đi tôi thích ăn thịt bò" : "Thêm thực đơn phù hợp vào giáo án này.",null,"supplement");
        assertThat(supplement.workflowDraftSummary()).isNotNull();
        assertThat(supplement.workflowDraftSummary().draftId()).isEqualTo(id);
        var after = draftService.getDraft(owner,id,null);
        assertThat(after.revision()).isEqualTo(before.revision()+1);
        assertThat(after.payload()).containsKey("nutritionPlan");
        var menu = (Map<?,?>)after.payload().get("nutritionPlan");
        if (mealsFirst) {
            assertThat(menu.get("days")).isEqualTo(before.payload().get("days"));
            if (after.status() == WorkflowDraftStatus.NEEDS_INPUT) {
                workflowCommandService.clarifyDraft(owner,id,new ClarifyWorkflowDraftRequest(after.revision(),"equipment-after",
                        "PROVIDE_RANGE_PREFERENCES",Map.of("preferredDaysPerWeek",3,"preferredSessionMinutes",45,"equipment",List.of("DUMBBELL"),"noLimitations",true)));
                after = draftService.getDraft(owner,id,null);
            }
        } else assertThat(after.payload().get("days")).isEqualTo(before.payload().get("days"));
        assertThat((Map<?,?>)after.payload().get("days")).hasSize(length);
        assertThat((Map<?,?>)menu.get("days")).hasSize(length);
        if (mealsFirst) {
            assertThat(((Map<?,?>)after.payload().get("nutritionPlan")).get("days")).isEqualTo(menu.get("days"));
            assertThat(((Map<?,?>)after.payload().get("preferences")).get("trainingLocation")).isEqualTo("HOME");
        }
        if (!mealsFirst) {
            var first=conversationService.sendTurn(owner,conversation.conversationId(),
                    "Chuyển buổi tập đầu tiên sang 7 giờ tối.",null,"move-first");
            assertThat(first.workflowDraftSummary().draftId()).isEqualTo(id);
            var firstView=draftService.getDraft(owner,id,null);
            assertThat(firstView.revision()).isEqualTo(after.revision()+1);
            assertThat(firstView.payload().get("preferences")).isEqualTo(after.payload().get("preferences"));
            var firstDays=(Map<?,?>)firstView.payload().get("days");
            var firstDate=firstView.resolvedPeriod().startDate().toString();
            assertThat(firstDays.get(firstDate).toString()).contains("19:00");
            for (var key:firstDays.keySet()) if (!firstDate.equals(key))
                assertThat(firstDays.get(key)).isEqualTo(((Map<?,?>)after.payload().get("days")).get(key));
            assertThat(conversationService.sendTurn(owner,conversation.conversationId(),
                    "Chuyển buổi tập đầu tiên sang 7 giờ tối.",null,"move-first").turnId()).isEqualTo(first.turnId());
            after=firstView;
            var move = conversationService.sendTurn(owner,conversation.conversationId(),
                    "Đổi buổi tập ngày thứ 2 sang 18 giờ.",null,"move-chat");
            assertThat(move.workflowDraftSummary()).as("%s %s", move.reasonCode(),move.clarificationQuestion()).isNotNull();
            assertThat(move.workflowDraftSummary().draftId()).isEqualTo(id);
            var moved = draftService.getDraft(owner,id,null);
            assertThat(moved.revision()).isEqualTo(after.revision()+1);
            var start = moved.resolvedPeriod().startDate();
            var movedDay = (Map<?,?>)((Map<?,?>)moved.payload().get("days")).get(start.plusDays(1).toString());
            assertThat(((Map<?,?>)((List<?>)movedDay.get("exercises")).getFirst()).get("time")).isEqualTo("18:00");
            assertThat(((Map<?,?>)moved.payload().get("nutritionPlan")).get("days")).isEqualTo(menu.get("days"));
            org.mockito.Mockito.when(mealProvider.revalidateEditedDraft(any(),any(),any(),any(),any(),any(),any(),any()))
                    .thenAnswer(call -> {
                        var review = org.mockito.Mockito.mock(com.fitnesscoaching.platform.modules.ai.application.service.NutritionMealPlanService.MealPlanOutcome.class);
                        org.mockito.Mockito.when(review.validationStatus()).thenReturn("UNVERIFIED");
                        Map<String,Object> reviewedDays = call.getArgument(1);
                        org.mockito.Mockito.when(review.daysByIsoDate()).thenReturn(reviewedDays);
                        return review;
                    });
            var breakfast=conversationService.sendTurn(owner,conversation.conversationId(),
                    "Đổi tất cả bữa sáng thành 7h30.",null,"breakfast");
            assertThat(breakfast.workflowDraftSummary().draftId()).isEqualTo(id);
            var timed=draftService.getDraft(owner,id,null);
            assertThat(timed.payload().get("days")).isEqualTo(moved.payload().get("days"));
            menu=(Map<?,?>)timed.payload().get("nutritionPlan");
            for (var day:((Map<?,?>)menu.get("days")).values()) assertThat(day.toString()).contains("07:30","EDITED");
            moved=timed;
            var change = conversationService.sendTurn(owner,conversation.conversationId(),
                    "Đổi Rice ngày thứ 3 thành thịt gà, giữ nguyên lịch tập.",null,"food-chat");
            assertThat(change.workflowDraftSummary()).isNotNull();
            assertThat(change.workflowDraftSummary().draftId()).isEqualTo(id);
            var edited = draftService.getDraft(owner,id,null);
            assertThat(edited.revision()).isEqualTo(moved.revision()+1);
            assertThat(edited.payload().get("days")).isEqualTo(moved.payload().get("days"));
            var newDays = (Map<?,?>)((Map<?,?>)edited.payload().get("nutritionPlan")).get("days");
            assertThat(newDays.get(start.plusDays(2).toString()).toString()).contains("thịt gà");
            assertThat(newDays.get(start.toString())).isEqualTo(((Map<?,?>)menu.get("days")).get(start.toString()));
            var ask = conversationService.sendTurn(owner,conversation.conversationId(),"Thêm một bữa phụ sau khi tập.",null,"ask-snack");
            assertThat(ask.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
            assertThat(draftService.getDraft(owner,id,null).revision()).isEqualTo(edited.revision());
            var add = conversationService.sendTurn(owner,conversation.conversationId(),
                    "Thêm bữa phụ sau khi tập ngày thứ 2 gồm 150 g chuối",null,"add-snack");
            assertThat(add.workflowDraftSummary().draftId()).isEqualTo(id);
            var added = draftService.getDraft(owner,id,null);
            assertThat(added.payload().get("days")).isEqualTo(moved.payload().get("days"));
            var menuDays = (Map<?,?>)((Map<?,?>)added.payload().get("nutritionPlan")).get("days");
            var dayTwo = (Map<?,?>)menuDays.get(start.plusDays(1).toString());
            var snack = (Map<?,?>)((List<?>)dayTwo.get("meals")).getLast();
            assertThat(snack.get("suggestedTime")).isEqualTo("18:50");
            assertThat(snack.get("time")).isNull();
            assertThat(snack.get("items").toString()).contains("chuối","150");
        }
        org.mockito.Mockito.verify(mealProvider).proposeAndCompute(org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.any());
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id=?",Integer.class,owner)).isZero();
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(ints={7,14})
    void retriesOnlyMissingMealsOnTheSameCombinedDraft(int count) {
        seedDumbbellCatalogExercise();
        UUID owner = seedStudent();
        var conv = conversationService.createConversation(owner,"STUDENT",owner,"Retry combined");
        var initial = conversationService.sendTurn(owner,conv.conversationId(),"Tạo giáo án tập và ăn, 3 buổi/tuần, 45 phút, tăng cơ trong "+count+" ngày",null,"retry-start");
        var id = initial.workflowDraftSummary().draftId();
        var failed = org.mockito.Mockito.mock(com.fitnesscoaching.platform.modules.ai.application.service.NutritionMealPlanService.MealPlanOutcome.class);
        org.mockito.Mockito.when(failed.status()).thenReturn("PROVIDER_ERROR");
        org.mockito.Mockito.when(failed.reasonCode()).thenReturn("WF_PROVIDER_ERROR");
        org.mockito.Mockito.when(failed.message()).thenReturn("Thử lại");
        var result = org.mockito.Mockito.mock(com.fitnesscoaching.platform.modules.ai.application.service.NutritionMealPlanService.MealPlanOutcome.class);
        org.mockito.Mockito.when(result.status()).thenReturn("UNVERIFIED");
        org.mockito.Mockito.when(result.reasonCode()).thenReturn("UNVERIFIED");
        org.mockito.Mockito.when(result.summary()).thenReturn("Menu");
        org.mockito.Mockito.when(result.validationStatus()).thenReturn("UNVERIFIED");
        var dates = draftService.getDraft(owner,id,null).resolvedPeriod();
        Map<String,Object> days = new LinkedHashMap<>();
        dates.startDate().datesUntil(dates.endExclusive()).forEach(date -> days.put(date.toString(),Map.of("date",date.toString(),
                "meals",List.of(Map.of("mealId","breakfast","mealSlot","BREAKFAST","items",List.of(Map.of("foodNameQuery","Rice","itemId","rice")))))));
        org.mockito.Mockito.when(result.daysByIsoDate()).thenReturn(days);
        org.mockito.Mockito.when(mealProvider.isEnabled()).thenReturn(true);
        if (count==14) {
            org.mockito.Mockito.when(failed.status()).thenReturn("UNVERIFIED");
            org.mockito.Mockito.when(failed.validationStatus()).thenReturn("UNVERIFIED");
            org.mockito.Mockito.when(failed.daysByIsoDate()).thenReturn(new LinkedHashMap<>(days.entrySet().stream()
                    .limit(12).collect(java.util.stream.Collectors.toMap(Map.Entry::getKey,Map.Entry::getValue))));
        }
        org.mockito.Mockito.when(mealProvider.proposeAndCompute(any(),any())).thenReturn(failed,result);
        var partial = workflowCommandService.clarifyDraft(owner,id,new ClarifyWorkflowDraftRequest(1,"retry-equipment",
                "PROVIDE_RANGE_PREFERENCES",Map.of("equipment",List.of("DUMBBELL"),"noLimitations",true)));
        assertThat(partial.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
        assertThat(partial.payload()).doesNotContainKey("nutritionPlan")
                .containsEntry("combinedRequested",true).containsEntry("validationStatus","PASSED");
        org.mockito.Mockito.verify(mealProvider).proposeAndCompute(any(),any());
        var retry = conversationService.sendTurn(owner,conv.conversationId(),"Thử lại phần ăn",null,"retry-meals");
        assertThat(retry.workflowDraftSummary()).as("%s %s",retry.resultType(),retry.reasonCode()).isNotNull();
        assertThat(retry.workflowDraftSummary().draftId()).isEqualTo(id);
        var done = draftService.getDraft(owner,id,null);
        assertThat(done.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        assertThat(done.revision()).isEqualTo(partial.revision()+1);
        assertThat(done.payload().get("days")).isEqualTo(partial.payload().get("days"));
        assertThat(((Map<?,?>)done.payload().get("nutritionPlan")).get("days")).isEqualTo(days);
        org.mockito.Mockito.verify(mealProvider,org.mockito.Mockito.times(2)).proposeAndCompute(any(),any());
    }

    @org.junit.jupiter.api.Order(Integer.MAX_VALUE)
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(ints={7,14,28})
    void combinedDraftKeepsBothLanesAndSavesOneTemplate(int count) {
        seedDumbbellCatalogExercise();
        UUID student = seedStudent();
        seedActiveNutritionTarget(student,java.math.BigDecimal.valueOf(2100));
        var conv = conversationService.createConversation(student,"STUDENT",student,"Combined");
        var first = conversationService.sendTurn(student,conv.conversationId(),"Tạo giáo án tập và ăn, 3 buổi/tuần, 45 phút, tăng cơ trong "+count+" ngày, không có dị ứng.",null,"combined-first");
        UUID id = first.workflowDraftSummary().draftId();
        var period = draftService.getDraft(student,id,null).resolvedPeriod();
        Map<String,Object> mealDays = new LinkedHashMap<>();
        period.startDate().datesUntil(period.endExclusive()).forEach(date -> mealDays.put(date.toString(), Map.of(
                "date",date.toString(),"meals",List.of(Map.of("mealId","lunch","mealSlot","LUNCH","title","Lunch","time","12:45","timeStatus","EDITED",
                "items",List.of(Map.of("itemId","rice","foodNameQuery","Rice","quantity",1,"basis","SERVING"), Map.of("itemId","beans","foodNameQuery","Beans","quantity",100,"basis","GRAM")))))));
        var outcome = org.mockito.Mockito.mock(com.fitnesscoaching.platform.modules.ai.application.service.NutritionMealPlanService.MealPlanOutcome.class);
        org.mockito.Mockito.when(outcome.status()).thenReturn("UNVERIFIED");
        org.mockito.Mockito.when(outcome.validationStatus()).thenReturn("UNVERIFIED");
        org.mockito.Mockito.when(outcome.daysByIsoDate()).thenReturn(mealDays);
        org.mockito.Mockito.when(mealProvider.isEnabled()).thenReturn(true);
        org.mockito.Mockito.when(mealProvider.proposeAndCompute(org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.any())).thenReturn(outcome);
        var response = workflowCommandService.clarifyDraft(student,id,new ClarifyWorkflowDraftRequest(1,"combined-generate",
                "PROVIDE_RANGE_PREFERENCES",Map.of("equipment",List.of("DUMBBELL"),"noLimitations",true)));
        assertThat(response.status()).as("%s",draftService.getDraft(student,id,null).clarification()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        assertThat(response.payload()).containsKey("nutritionPlan");
        assertThat(response.draftId()).isEqualTo(id);
        int revision = response.revision();
        for (var row : ((Map<?,?>)response.payload().get("days")).entrySet()) {
            var exercises = (List<?>) ((Map<?,?>)row.getValue()).get("exercises");
            if (exercises.isEmpty()) continue;
            var patch = workflowCommandService.patchDraft(student,id,new PatchWorkflowDraftRequest(revision,"combined-time-"+revision,
                    "EDIT_PLAN_RANGE_DAY",Map.of("rangeDayUpdates",Map.of("date",row.getKey(),"exerciseOps",List.of(Map.of(
                    "op","UPDATE_ITEM","itemId",((Map<?,?>) exercises.getFirst()).get("itemId"),"time","18:00"))))));
            revision = patch.revision();
        }
        var checked = workflowCommandService.clarifyDraft(student,id,new ClarifyWorkflowDraftRequest(revision,"combined-review",
                "REVALIDATE_PLAN_RANGE",Map.of()));
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id=?",Integer.class,student)).isZero();
        int latest=checked.revision();
        if (count>=7) {
            var change=conversationService.sendTurn(student,conv.conversationId(),"Chỉ đổi buổi đầu sang 19h",null,"change-first");
            assertThat(change.workflowDraftSummary().revision()).isEqualTo(++latest);
            org.mockito.Mockito.when(mealProvider.revalidateEditedDraft(any(),any(),any(),any(),any(),any(),any(),any()))
                    .thenAnswer(call -> {
                        var review=org.mockito.Mockito.mock(com.fitnesscoaching.platform.modules.ai.application.service.NutritionMealPlanService.MealPlanOutcome.class);
                        org.mockito.Mockito.when(review.validationStatus()).thenReturn("UNVERIFIED");
                        Map<String,Object> reviewed=call.getArgument(1);
                        org.mockito.Mockito.when(review.daysByIsoDate()).thenReturn(reviewed);
                        return review;
                    });
            var both = conversationService.sendTurn(student,conv.conversationId(),
                    "Đổi buổi đầu sang 16h và đổi bữa trưa ngày 1 sang 11h30",null,"edit-together");
            assertThat(both.workflowDraftSummary()).as("%s %s",both.reasonCode(),both.clarificationQuestion()).isNotNull();
            assertThat(both.workflowDraftSummary().revision()).isEqualTo(++latest);
            var changed = draftService.getDraft(student,id,null);
            assertThat(changed.payload().get("days").toString()).contains("16:00");
            assertThat(changed.payload().get("nutritionPlan").toString()).contains("11:30");
            var undo = conversationService.sendTurn(student,conv.conversationId(),"Hoàn tác thao tác vừa rồi",null,"undo-both");
            assertThat(undo.workflowDraftSummary().revision()).isEqualTo(++latest);
            var restored = draftService.getDraft(student,id,null);
            assertThat(restored.payload().get("days").toString()).contains("19:00");
            assertThat(restored.payload().get("nutritionPlan").toString()).contains("12:45");
            var withDay = conversationService.sendTurn(student,conv.conversationId(),
                    "Đổi bữa trưa ngày 1 sang 11h45",null,"meal-day");
            assertThat(withDay.workflowDraftSummary().revision()).isEqualTo(++latest);
            var followUp = conversationService.sendTurn(student,conv.conversationId(),
                    "Đổi bữa trưa ngày đó sang 12h45",null,"meal-same-day");
            assertThat(followUp.workflowDraftSummary().revision()).isEqualTo(++latest);
            assertThat(draftService.getDraft(student,id,null).payload().get("days")).isEqualTo(restored.payload().get("days"));
            var rejected = conversationService.sendTurn(student,conv.conversationId(),
                    "Đổi bữa trưa ngày 1 sang 11h30 và đổi giờ tập ngày 99 sang 16h",null,"invalid-batch");
            assertThat(rejected.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
            assertThat(draftService.getDraft(student,id,null).revision()).isEqualTo(latest);
            var dish=conversationService.sendTurn(student,conv.conversationId(),"Đổi Rice ngày 3 thành gà, giữ nguyên lịch tập.",null,"change-dish");
            assertThat(dish.workflowDraftSummary().revision()).isEqualTo(++latest);
        }
        var accept = new WorkflowDecisionRequest(latest,"combined-save",DecisionAction.ACCEPT,null,"Combined");
        workflowCommandService.decideDraft(student,id,accept);
        workflowCommandService.decideDraft(student,id,accept);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id=?",Integer.class,student)).isEqualTo(1);
        var stored = jdbcTemplate.queryForObject("SELECT days::text FROM fitness.monthly_planner_templates WHERE owner_id=?",String.class,student);
        assertThat(stored).contains("Rice","18:00","UNVERIFIED",period.inclusiveEndDate().toString());
        if (count>=7) {
            var saved=monthlyPlannerService.templates(student,true).getFirst();
            assertThat(saved.days()).hasSize(count);
            var pastAt=java.time.Instant.parse("2026-01-04T08:00:00Z");
            UUID actualPlannedId = UUID.randomUUID();
            jdbcTemplate.update("""
                    INSERT INTO fitness.planned_workouts
                    (id, student_id, planned_start_at, planned_end_at, original_planned_start_at, status, version, created_by)
                    VALUES (?, ?, ?, ?, ?, 'COMPLETED'::fitness.planned_workout_status, 1, ?)
                    """, actualPlannedId, student, java.sql.Timestamp.from(pastAt), java.sql.Timestamp.from(pastAt.plusSeconds(3600)), java.sql.Timestamp.from(pastAt), student);
            UUID actualLogId = UUID.randomUUID();
            jdbcTemplate.update("""
                    INSERT INTO fitness.workout_session_logs
                    (id, student_id, planned_workout_id, performed_start_at, performed_end_at, status, logged_by)
                    VALUES (?, ?, ?, ?, ?, 'COMPLETED'::fitness.actual_workout_status, ?)
                    """, actualLogId, student, actualPlannedId, java.sql.Timestamp.from(pastAt), java.sql.Timestamp.from(pastAt.plusSeconds(3000)), student);

            var old=new MonthlyPlannerService.Day("Outside","",List.of(),List.of(new MonthlyPlannerService.Meal("Lunch","Pear","12:30","")));
            monthlyPlannerService.saveMonth(student,"2027-01",new MonthlyPlannerService.SaveMonth(0L,
                    Map.of("12",old,"29",old),"seed-calendar"));
            var start=LocalDate.of(2027,1,29);
            var apply=new MonthlyPlannerService.Apply(1L,saved.version(),"2027-01","Asia/Ho_Chi_Minh","shift-plan",
                    0L,Map.of("2027-01",1L,"2027-02",0L),"REPLACE_ALL",start,true);
            monthlyPlannerService.applyRange(student,saved.id(),apply);
            monthlyPlannerService.applyRange(student,saved.id(),apply);
            var january=monthlyPlannerService.month(student,"2027-01").days();
            var february=monthlyPlannerService.month(student,"2027-02").days();
            assertThat(january.get("12").meals().getFirst().food()).isEqualTo("Pear");
            assertThat(jdbcTemplate.queryForObject("SELECT status::text FROM fitness.workout_session_logs WHERE id=?",String.class,actualLogId)).isEqualTo("COMPLETED");
            for (int offset=0;offset<count;offset++) {
                var date=start.plusDays(offset);
                var day=(date.getMonthValue()==1 ? january : february).get(String.valueOf(date.getDayOfMonth()));
                assertThat(day).isNotNull();
                assertThat(day.meals().toString()).contains("12:45","Beans");
                if (offset==2) assertThat(day.meals().toString()).contains("gà");
                if (!day.exercises().isEmpty()) assertThat(day.exercises().getFirst().time()).isEqualTo(offset==0?"19:00":"18:00");
            }
        }
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.nutrition_meal_plans WHERE owner_id=?",Integer.class,student)).isZero();
    }


    @SuppressWarnings("resource")
    @Test
    void workoutDurationAfterSeparateMenuDoesNotEditTheMenu() {
        seedDumbbellCatalogExercise();
        UUID owner = seedStudent();
        UUID chat = conversationService.createConversation(owner,"STUDENT",owner,"Switch plan").conversationId();
        enableMealFixture();
        var menu = conversationService.sendTurn(owner, chat, "Lên thực đơn 7 ngày từ ngày mai", null, "menu").workflowDraftSummary();
        var ask = conversationService.sendTurn(owner, chat, "Giờ hãy lên lịch tập cho tôi", null, "workout");
        assertThat(ask.clarificationQuestion()).isNotBlank();
        var answer = conversationService.sendTurn(owner, chat, "2 tuần", null, "length");
        assertThat(answer.reasonCode()).isNotEqualTo("WF_AMBIGUOUS_DRAFT_TARGET");
        var proposal = answer.workflowDraftSummary();
        assertThat(proposal).isNotNull();
        assertThat(proposal.draftId()).isNotEqualTo(menu.draftId());
        assertThat(draftService.getDraft(owner,proposal.draftId(),null).resolvedPeriod().totalDays()).isEqualTo(14);
        assertThat(draftService.getDraft(owner,menu.draftId(),null).revision()).isEqualTo(menu.revision());
    }

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf24_plan_range_accept_it")
            .withUsername("fitness_app")
            .withPassword("testpass123");

    static final HttpServer aiMockServer;
    static final java.util.concurrent.atomic.AtomicBoolean failNextGeneration = new java.util.concurrent.atomic.AtomicBoolean();
    static final java.util.concurrent.atomic.AtomicInteger generationRequests = new java.util.concurrent.atomic.AtomicInteger();

    static {
        postgres.start();
        try {
            aiMockServer = HttpServer.create(new InetSocketAddress(0), 0);
            aiMockServer.createContext("/internal/v1/workflows/plan-range/generate", ex -> {
                generationRequests.incrementAndGet();
                String body = new String(ex.getRequestBody().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
                if (failNextGeneration.getAndSet(false)) {
                    byte[] failure = "{\"status\":\"INSUFFICIENT_DATA\",\"summary\":\"Synthetic generation failure\"}".getBytes(java.nio.charset.StandardCharsets.UTF_8);
                    ex.getResponseHeaders().add("Content-Type", "application/json");
                    ex.sendResponseHeaders(200, failure.length);
                    try (var stream = ex.getResponseBody()) { stream.write(failure); }
                    return;
                }
                ObjectMapper mapper = new ObjectMapper();
                Map<?, ?> req = mapper.readValue(body, Map.class);
                Map<?, ?> period = (Map<?, ?>) req.get("requestedPeriod");
                LocalDate start = LocalDate.parse(String.valueOf(period.get("startDate")));
                LocalDate endExcl = LocalDate.parse(String.valueOf(period.get("endExclusive")));

                List<Map<String, Object>> days = new ArrayList<>();
                int idx = 0;
                for (LocalDate d = start; d.isBefore(endExcl); d = d.plusDays(1)) {
                    boolean rest = (idx % 7) >= (body.contains("\"preferredDaysPerWeek\":4") ? 4 : 3);
                    List<Map<String, Object>> exs = rest ? List.of() : List.of(
                            Map.of("sequenceNumber", 1, "candidateKey", "cand-1",
                                    "sets", 3, "kind", "REPS", "count", 10, "restSeconds", 60)
                    );
                    Map<String, Object> dayObj = new LinkedHashMap<>();
                    dayObj.put("date", d.toString());
                    dayObj.put("isRestDay", rest);
                    dayObj.put("exercises", exs);
                    if (!rest) {
                        dayObj.put("estimatedDurationMinutes", 35);
                    }
                    days.add(dayObj);
                    idx++;
                }
                Map<String, Object> resp = Map.ofEntries(
                        Map.entry("status", "GENERATED"),
                        Map.entry("providerSource", "SIMULATED"),
                        Map.entry("model", "simulated-plan-range-v1"),
                        Map.entry("promptVersion", "wf21-plan-range-v1"),
                        Map.entry("days", emptyDays.getAndSet(false) ? List.of() : days),
                        Map.entry("summary", "Generated 7-day plan draft"),
                        Map.entry("reasoning", List.of("Balanced split")),
                        Map.entry("usedData", List.of("equipment=DUMBBELL")),
                        Map.entry("missingData", List.of()),
                        Map.entry("assumptions", List.of("RPE 7")),
                        Map.entry("limitations", List.of()),
                        Map.entry("usage", Map.of("modelCalls", 0, "providerAttempts", 0, "retryCount", 0, "tokensComplete", true))
                );
                byte[] bytes = mapper.writeValueAsBytes(resp);
                ex.getResponseHeaders().add("Content-Type", "application/json");
                ex.sendResponseHeaders(200, bytes.length);
                try (OutputStream os = ex.getResponseBody()) {
                    os.write(bytes);
                }
            });
            aiMockServer.start();
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    @org.springframework.boot.test.context.TestConfiguration
    @org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(name="conversation.baseline", havingValue="true")
    static class FrozenTime {
        @org.springframework.context.annotation.Bean
        @org.springframework.context.annotation.Primary
        java.time.Clock baselineClock() {
            if (Boolean.getBoolean("qa.clock")) return QA_CLOCK;
            return java.time.Clock.fixed(java.time.Instant.parse("2026-12-12T05:00:00Z"),
                    java.time.ZoneId.of("Asia/Ho_Chi_Minh"));
        }
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="conversation.baseline", matches="true")
    void conversationBaseline() throws Exception {
        enableMealFixture();
        enableKnowledgeFixture();
        seedDumbbellCatalogExercise();
        var mapper = new ObjectMapper();
        var cases = mapper.readValue(getClass().getResourceAsStream("/conversation-m0.json"), Map[].class);
        var results = new ArrayList<Object>();
        var logger = (ch.qos.logback.classic.Logger) org.slf4j.LoggerFactory.getLogger(AiAgentConversationService.class);
        var trace = new ch.qos.logback.core.read.ListAppender<ch.qos.logback.classic.spi.ILoggingEvent>();
        trace.start();
        logger.addAppender(trace);
        try {
            for (var fixture : cases) {
                var owner = seedStudent();
                var conversation = conversationService.createConversation(owner,"STUDENT",owner,"M0");
                var inputs = new ArrayList<String>();
                String context = fixture.get("initialContext").toString();
                if ("nutrition".equals(fixture.get("group"))) seedActiveNutritionTarget(owner,java.math.BigDecimal.valueOf(2100));
                if (context.equals("pending_2x50")) {
                    jdbcTemplate.update("UPDATE fitness.student_profiles SET available_days_per_week=2, preferred_session_minutes=50 WHERE user_id=?",owner);
                }
                if (!context.equals("student")) inputs.add("Tạo giáo án tập và ăn, 45 phút, giảm cân cho tôi trong 2 tuần.");
                if (context.equals("multiple")) {
                    // Keep the original replay by default. Its setup relied on a former duplicate-draft bug.
                    inputs.add(Boolean.getBoolean("conversation.explicitMultiple")
                            ? "Tạo lịch tập 7 ngày từ ngày mai, 3 buổi/tuần, 45 phút" : "Thêm thực đơn vào giáo án này.");
                }
                if (context.equals("failed")) inputs.add("@CLARIFY_INVALID");
                var ids = new ArrayList<UUID>();
                int setup = inputs.size();
                for (Object item : (List<?>)fixture.get("userTurns")) inputs.add(item.toString());
                int index = 0;
                for (String input : inputs) {
                    var row = new java.util.LinkedHashMap<String,Object>();
                    row.put("caseId",fixture.get("caseId"));
                    row.put("step",++index - setup);
                    if (context.equals("multiple") && index>setup && Boolean.getBoolean("conversation.explicitMultiple"))
                        assertThat(ids).hasSize(2);
                    int before = generationRequests.get();
                    long started=System.nanoTime();
                    org.mockito.Mockito.clearInvocations(mealProvider,knowledge);
                    trace.list.clear();
                    if (input.equals("@CLARIFY_READY")) {
                        assertThat(ids).hasSize(1);
                        var response = workflowCommandService.clarifyDraft(owner,ids.getFirst(),new ClarifyWorkflowDraftRequest(
                                1,UUID.randomUUID().toString(),"PROVIDE_RANGE_PREFERENCES",
                                Map.of("equipment",List.of("DUMBBELL"),"noLimitations",true)));
                        row.put("result","CLARIFY_RETURNED");
                        row.put("linked",1);
                        int count = ((Map<?,?>)response.payload().get("days")).size();
                        assertThat(count).isEqualTo(fixture.get("expectedDuration"));
                        row.put("generatedDays",count);
                    } else if (input.equals("@CLARIFY_INVALID")) {
                        emptyDays.set(true);
                        var key = UUID.randomUUID().toString();
                        try {
                            workflowCommandService.clarifyDraft(owner,ids.get(0),new ClarifyWorkflowDraftRequest(
                                    1,key,"PROVIDE_RANGE_PREFERENCES",Map.of("equipment",List.of("DUMBBELL"),
                                    "allowBodyweight",true,"bodyweightOnly",false,"noLimitations",true)));
                        } catch (AiWorkflowException e) {
                            row.put("reason",e.getErrorCode());
                        } finally {
                            emptyDays.set(false);
                        }
                        row.put("result",jdbcTemplate.queryForObject("SELECT status FROM fitness.ai_workflow_command_receipts WHERE actor_id=? AND command_key=?",String.class,owner,key));
                    } else {
                        var turn = conversationService.sendTurn(owner,conversation.conversationId(),input,null,UUID.randomUUID().toString());
                        row.put("knowledgeEvidence",turn.assistantMessage()!=null && turn.assistantMessage().contains("gập gối")
                                && !turn.citations().isEmpty());
                        row.put("today",turn.timeContext().localToday().toString());
                        assertThat(turn.timeContext().localToday()).isEqualTo(LocalDate.of(2026,12,12));
                        var parsed = new com.fitnesscoaching.platform.modules.ai.application.service.AgentDateResolver()
                                .resolve(input,turn.timeContext());
                        row.put("resolver",parsed.status());
                        row.put("rule",parsed.resolutionRule());
                        row.put("parsedStart",parsed.startDate());
                        row.put("parsedDays",parsed.totalDays());
                        row.put("index",turn.turnIndex());
                        row.put("modelCalls",jdbcTemplate.queryForObject(
                                "SELECT (output_payload->>'modelCalls')::int FROM fitness.ai_runs WHERE id=?",
                                Integer.class,turn.aiRunId()));
                        row.put("result",turn.resultType());
                        row.put("reason",turn.reasonCode());
                        row.put("question",turn.clarificationQuestion()!=null);
                        if (turn.workflowDraftSummary()!=null) {
                            var id = turn.workflowDraftSummary().draftId();
                            if (!ids.contains(id)) ids.add(id);
                            row.put("linked",ids.indexOf(id)+1);
                        }
                    }
                    row.put("route",trace.list.stream().map(e->e.getFormattedMessage())
                            .filter(x->x.startsWith("stage=ROUTE ")).findFirst().map(x -> x.split(" correlationId=")[0]).orElse("none"));
                    row.put("generationRequests",generationRequests.get()-before);
                    row.put("elapsedMs",(System.nanoTime()-started)/1_000_000);
                    row.put("mealRequests",org.mockito.Mockito.mockingDetails(mealProvider).getInvocations().stream()
                            .filter(i->i.getMethod().getName().equals("proposeAndCompute")).count());
                    row.put("retrievalRequests",org.mockito.Mockito.mockingDetails(knowledge).getInvocations().stream()
                            .filter(i->i.getMethod().getName().equals("retrieveActiveKnowledge")).count());

                    var drafts = new ArrayList<Object>();
                    for (var id : ids) {
                        var draft = draftService.getDraft(owner,id,null);
                        assertThat(draft.conversationId()).isEqualTo(conversation.conversationId());
                        var fields = new java.util.LinkedHashMap<String,Object>();
                        fields.put("mealDays",draft.payload().get("days") instanceof Map<?,?> byDate ? byDate.size() : 0);
                        fields.put("workflow",draft.workflowType());
                        fields.put("revision",draft.revision());
                        fields.put("status",draft.status());
                        fields.put("missing",draft.missingData());
                        fields.put("pending",draft.clarification()==null?null:draft.clarification().get("clarificationType"));
                        fields.put("preferences",draft.payload().get("preferences"));
                        fields.put("end",draft.resolvedPeriod()==null?null:draft.resolvedPeriod().inclusiveEndDate());
                        fields.put("combined",draft.payload().get("combinedRequested"));
                        fields.put("preferenceSources",draft.payload().get("preferenceSources"));
                        var period = draft.resolvedPeriod();
                        if (period!=null) {
                            fields.put("days",period.totalDays());
                            fields.put("start",period.startDate());
                            fields.put("endExclusive",period.endExclusive());
                        }
                        drafts.add(fields);
                    }
                    if (input.equals("@CLARIFY_INVALID")) {
                        assertThat(row.get("reason")).isEqualTo("WF_GENERATOR_OUTPUT_INVALID");
                        assertThat(row.get("result")).isEqualTo("FAILED");
                        assertThat(draftService.getDraft(owner,ids.getFirst(),null).revision()).isEqualTo(1);
                    }
                    row.put("drafts",drafts);
                    assertThat(jdbcTemplate.queryForObject(
                            "SELECT count(*) FROM fitness.ai_workflow_command_receipts WHERE actor_id=? AND operation_type='ACCEPT'",
                            Integer.class,owner)).isZero();
                    results.add(row);
                }
            }
            mapper.writeValue(new java.io.File(System.getProperty("conversation.output","target/m0-actual.json")),results);
        } finally {
            logger.detachAppender(trace);
            trace.stop();
        }
    }

    private static UUID restartActor, restartConversation;
    private static org.springframework.context.ApplicationContext priorContext;
    @Autowired private org.springframework.context.ApplicationContext appContext;

    @Test
    @org.junit.jupiter.api.Order(1)
    @org.springframework.test.annotation.DirtiesContext
    void persistQuestionBeforeSpringRestart() {
        restartActor=seedStudent();
        restartConversation=conversationService.createConversation(restartActor,"STUDENT",restartActor,"restart").conversationId();
        var first=conversationService.sendTurn(restartActor,restartConversation,"Tạo giáo án tập và ăn, 45 phút, giảm cân",null,"restart1");
        assertThat(first.workflowDraftSummary()).isNull();
        assertThat(first.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
        priorContext=appContext;
    }

    @Test
    @org.junit.jupiter.api.Order(2)
    void resumeQuestionAfterSpringRestart() {
        assertThat(appContext).isNotSameAs(priorContext);
        priorContext=null;
        var second=conversationService.sendTurn(restartActor,restartConversation,"Hai tuần",null,"restart2");
        var view=draftService.getDraft(restartActor,second.workflowDraftSummary().draftId(),null);
        assertThat(view.resolvedPeriod().totalDays()).isEqualTo(14);
        assertThat(((Map<?,?>)view.payload().get("preferences")).get("temporaryGoal")).isEqualTo("WEIGHT_LOSS");
    }

    @Test
    void detailedGymDialogueKeepsPreferencesAndDoesNotDuplicateWorkout() {
        seedDumbbellCatalogExercise();
        enableMealFixture();
        UUID owner=seedStudent();
        var id=conversationService.createConversation(owner,"STUDENT",owner,"Gym dialogue").conversationId();
        var first=conversationService.sendTurn(owner,id,"Tạo lịch tập và thực đơn trong 1 tuần cho tôi, tôi có thể tập cả tuần, tập ở phòng gym, chỉ ăn thịt bò",null,"gym01");
        assertThat(first.clarificationQuestion()).contains("rảnh cả tuần","phòng gym","thực đơn");
        var second=conversationService.sendTurn(owner,id,"3 buổi mỗi tuần, 45 phút, có tạ đơn, tăng cơ, không dị ứng",null,"gym02");
        var draft=draftService.getDraft(owner,second.workflowDraftSummary().draftId(),null);
        assertThat(draft.missingData()).contains("WF22_LIMITATIONS_UNKNOWN");
        var answer=workflowCommandService.clarifyDraft(owner,draft.draftId(),new ClarifyWorkflowDraftRequest(
                draft.revision(),"gym03","PROVIDE_RANGE_PREFERENCES",Map.of("noLimitations",true,"limitations",List.of())));
        assertThat(answer.payload().get("days")).isEqualTo(draft.payload().get("days"));
        var preferences=(Map<?,?>)answer.payload().get("preferences");
        assertThat(preferences.get("dietaryPreferences").toString()).contains("chỉ ăn thịt bò","Tăng cơ");
        assertThat(answer.payload().get("combinedRequested")).isEqualTo(true);
    }

    @Test
    void gymReplyOnlyFillsEquipmentForTheAskedDraft() {
        UUID actor=seedStudent();
        var id=conversationService.createConversation(actor,"STUDENT",actor,"Equipment").conversationId();
        var first=conversationService.sendTurn(actor,id,"Tạo lịch tập 7 ngày, tập ở phòng gym, 3 buổi mỗi tuần",null,"eq01");
        assertThat(first.clarificationQuestion()).contains("máy cáp");
        var answer=conversationService.sendTurn(actor,id,"có đủ hết ạ",null,"eq02");
        assertThat(answer.clarificationQuestion()).contains("phút").doesNotContain("dụng cụ","máy cáp");
        assertThat(answer.workflowDraftSummary().draftId()).isEqualTo(first.workflowDraftSummary().draftId());
        var view=draftService.getDraft(actor,answer.workflowDraftSummary().draftId(),null);
        assertThat(view.missingData()).containsExactly("preferredSessionMinutes");
        assertThat(((Map<?,?>)view.payload().get("preferences")).get("equipment").toString())
                .contains("DUMBBELL","BARBELL","BENCH","CABLE_MACHINE");
    }

    @Test
    void understandsSpokenUnitsAcrossTurns() {
        UUID actor=seedStudent();
        var id=conversationService.createConversation(actor,"STUDENT",actor,"Units").conversationId();
        var reply=conversationService.sendTurn(actor,id,"Lên lịch tập và thực đơn 7 ngày, tuần tập ba lần, mỗi lần ba phần tư tiếng, muốn tăng cơ, không ăn tôm",null,"units01");
        var view=draftService.getDraft(actor,reply.workflowDraftSummary().draftId(),null);
        assertThat(view.missingData()).containsExactly("equipment");
        var p=(Map<?,?>)view.payload().get("preferences");
        assertThat(p.get("preferredDaysPerWeek")).isEqualTo(3);
        assertThat(p.get("preferredSessionMinutes")).isEqualTo(45);
        assertThat(p.get("foodRestrictions").toString()).contains("tôm");
    }

    @Test
    void phoneConversationRetainsBothAndBindsDuration() {
        UUID actor=seedStudent();
        var id=conversationService.createConversation(actor,"STUDENT",actor,"phone").conversationId();
        var start=conversationService.sendTurn(actor,id,"Lên lịch tập và thực đơn cho tôi",null,"phone1");
        assertThat(start.clarificationQuestion()).contains("ngày");
        int index=2;
        for (String reply : java.util.List.of("12","Tạo giáo án đi","Cả thực đơn")) {
            var answer=conversationService.sendTurn(actor,id,reply,null,"phone"+index++);
            assertThat(answer.clarificationQuestion()).as(reply).contains("12 ngày");
            if (reply.equals("Tạo giáo án đi")) assertThat(answer.clarificationQuestion()).contains("từ ngày mai");
            if (reply.equals("Cả thực đơn")) assertThat(answer.clarificationQuestion()).contains("cả lịch tập và thực đơn");
            assertThat(answer.workflowDraftSummary()).isNull();
        }
        var result=conversationService.sendTurn(actor,id,"Từ ngày mai",null,"phone5");
        var draft=draftService.getDraft(actor,result.workflowDraftSummary().draftId(),null);
        assertThat(draft.resolvedPeriod().totalDays()).isEqualTo(12);
        assertThat(draft.payload().get("combinedRequested")).isEqualTo(true);
    }

    @Test
    void pendingPlanSurvivesReloadAndIsScopedAndExpires() {
        UUID actor=seedStudent();
        var id=conversationService.createConversation(actor,"STUDENT",actor,"pending").conversationId();
        var first=conversationService.sendTurn(actor,id,"Tạo giáo án tập và ăn, 45 phút, giảm cân 14 ngày bắt đầu cuối tuần này",null,"pending1");
        assertThat(first.workflowDraftSummary()).isNull();
        assertThat(first.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
        assertThat(conversationService.getConversation(actor,id).turns()).hasSize(1);
        assertThatThrownBy(()->conversationService.getConversation(seedStudent(),id)).isInstanceOf(RuntimeException.class);
        var next=conversationService.sendTurn(actor,id,"Tuần sau",null,"pending2");
        assertThat(next.workflowDraftSummary()).isNotNull();
        var draft=draftService.getDraft(actor,next.workflowDraftSummary().draftId(),null);
        assertThat(draft.resolvedPeriod().totalDays()).isEqualTo(14);
        assertThat(draft.resolvedPeriod().startDate().getDayOfWeek()).isEqualTo(java.time.DayOfWeek.MONDAY);
        assertThat(draft.payload().get("combinedRequested")).isEqualTo(true);
        assertThat(((Map<?,?>)draft.payload().get("preferences")).get("temporaryGoal")).isEqualTo("WEIGHT_LOSS");
        assertThat(conversationService.sendTurn(actor,id,"Tuần sau",null,"pending2").turnId()).isEqualTo(next.turnId());
        var other=conversationService.createConversation(actor,"STUDENT",actor,"expiry").conversationId();
        assertThat(conversationService.sendTurn(actor,other,"Tuần sau",null,"independent").workflowDraftSummary()).isNull();
        conversationService.sendTurn(actor,other,"Tạo giáo án tập và ăn, 45 phút, giảm cân",null,"pending3");
        assertThat(jdbcTemplate.update("UPDATE fitness.ai_conversation_contexts SET created_at=created_at-interval '2 days' WHERE conversation_id=?",other)).isOne();
        assertThat(conversationService.sendTurn(actor,other,"Hai tuần",null,"expired").workflowDraftSummary()).isNull();
    }

    @Test
    void equivalentFormAndTextAndFailedGenerationReplay() {
        seedDumbbellCatalogExercise();
        UUID owner=seedStudent();
        var chat=conversationService.createConversation(owner,"STUDENT",owner,"chat").conversationId();
        var form=conversationService.createConversation(owner,"STUDENT",owner,"form").conversationId();
        UUID first=conversationService.sendTurn(owner,chat,"Tạo lịch tập 7 ngày từ ngày mai, 3 buổi/tuần, 45 phút",null,"start-chat").workflowDraftSummary().draftId();
        UUID second=conversationService.sendTurn(owner,form,"Tạo lịch tập 7 ngày từ ngày mai, 3 buổi/tuần, 45 phút",null,"start-form").workflowDraftSummary().draftId();
        var input=new ClarifyWorkflowDraftRequest(1,"form-input","PROVIDE_RANGE_PREFERENCES",Map.of("equipment",List.of("DUMBBELL")));
        var accepted=workflowCommandService.clarifyDraft(owner,second,input);
        conversationService.sendTurn(owner,chat,"Tôi có tạ đơn",null,"chat-input");
        var typed=draftService.getDraft(owner,first,null);
        assertThat(typed.payload().get("preferences")).isEqualTo(accepted.payload().get("preferences"));
        assertThat(typed.status()).isEqualTo(accepted.status());
        assertThat(typed.revision()).isEqualTo(accepted.revision());
        var fail=new ClarifyWorkflowDraftRequest(typed.revision(),"fail-generation","PROVIDE_RANGE_PREFERENCES",
                Map.of("equipment",List.of("DUMBBELL"),"allowBodyweight",true,"bodyweightOnly",false,"noLimitations",true));
        failNextGeneration.set(true);
        try {
            assertThatThrownBy(()->workflowCommandService.clarifyDraft(owner,first,fail)).isInstanceOf(AiWorkflowException.class);
            int before=generationRequests.get();
            assertThatThrownBy(()->workflowCommandService.clarifyDraft(owner,first,fail)).isInstanceOf(AiWorkflowException.class);
            assertThat(generationRequests.get()).isEqualTo(before);
            var recovered=conversationService.sendTurn(owner,chat,"Thử lại",null,"retry");
            assertThat(recovered.workflowDraftSummary().draftId()).isEqualTo(first);
            assertThat(generationRequests.get()).isEqualTo(before+1);
            assertThat(((Map<?,?>)draftService.getDraft(owner,first,null).payload().get("preferences")).get("noLimitations")).isEqualTo(true);
            assertThat(conversationService.sendTurn(owner,chat,"Thử lại",null,"retry").turnId()).isEqualTo(recovered.turnId());
            assertThat(generationRequests.get()).isEqualTo(before+1);
        } finally {
            failNextGeneration.set(false);
        }
    }

    @Test
    void chatMergesWithoutChangingIdentityOrAllowingStaleForm() {
        seedDumbbellCatalogExercise();
        UUID actor=seedStudent();
        var id=conversationService.createConversation(actor,"STUDENT",actor,"merge").conversationId();
        UUID draft=conversationService.sendTurn(actor,id,"Tạo giáo án tập và ăn, 45 phút, giảm cân trong 2 tuần cho tôi",null,"create").workflowDraftSummary().draftId();
        for (String text:List.of("Bắt đầu từ tuần sau","Tôi chỉ có thể tập ở nhà","Tôi có hai quả tạ, mỗi quả 5kg",
                "Tôi muốn tập 4 buổi mỗi tuần","À đổi thành 3 buổi thôi")) {
            var reply=conversationService.sendTurn(actor,id,text,null,UUID.randomUUID().toString());
            assertThat(reply.workflowDraftSummary()).as("step %s %s",reply.turnIndex(),reply.reasonCode()).isNotNull();
            assertThat(reply.workflowDraftSummary().draftId()).isEqualTo(draft);
        }
        var view=draftService.getDraft(actor,draft,null);
        var prefs=(Map<?,?>)view.payload().get("preferences");
        assertThat(prefs.get("trainingLocation")).isEqualTo("HOME");
        assertThat(prefs.get("dumbbellQuantity")).isEqualTo(2);
        assertThat(prefs.get("weightPerDumbbellKg").toString()).isEqualTo("5");
        assertThat(prefs.get("preferredDaysPerWeek")).isEqualTo(3);
        assertThat(view.resolvedPeriod().totalDays()).isEqualTo(14);
        assertThatThrownBy(()->workflowCommandService.clarifyDraft(actor,draft,
                new ClarifyWorkflowDraftRequest(1,"old-form","PROVIDE_RANGE_PREFERENCES",Map.of("bodyweightOnly",true))))
                .isInstanceOf(AiWorkflowException.class);
        assertThat(draftService.getDraft(actor,draft,null).revision()).isEqualTo(view.revision());
        conversationService.sendTurn(actor,id,"Tạo lịch tập 7 ngày từ ngày mai, 3 buổi/tuần, 45 phút",null,"other");
        assertThat(conversationService.sendTurn(actor,id,"4 buổi mỗi tuần",null,"ambiguous").reasonCode())
                .isEqualTo("WF_AMBIGUOUS_DRAFT_TARGET");
    }

    @AfterAll
    static void stopMockServer() {
        aiMockServer.stop(0);
    }

    @DynamicPropertySource
    static void registerProps(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("spring.flyway.enabled", () -> "true");
        registry.add("spring.flyway.schemas", () -> "fitness");
        registry.add("spring.flyway.default-schema", () -> "fitness");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
        registry.add("spring.datasource.hikari.connection-init-sql", () -> "SET search_path TO fitness, public;");
        registry.add("ai.service.enabled", () -> "true");
        registry.add("ai.service.internal-service-key", () -> "isolated-classifier-test");
        registry.add("ai.service.base-url", () -> "http://127.0.0.1:" +
                Integer.getInteger("qa.intent.port",aiMockServer.getAddress().getPort()));
    }

    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private AiAgentConversationService conversationService;
    @Autowired private AiWorkflowCommandService workflowCommandService;
    @Autowired private AiWorkflowDraftService draftService;
    @Autowired private MonthlyPlannerService monthlyPlannerService;

    private UUID seedStudent() {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF24 Student', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, "wf24-" + id + "@fit.local");
        jdbcTemplate.update("INSERT INTO fitness.user_settings (user_id, week_starts_on) VALUES (?, 1)", id);
        jdbcTemplate.update("""
                INSERT INTO fitness.student_profiles
                  (user_id, training_experience_level, training_experience_months, available_days_per_week, preferred_session_minutes, onboarding_completed_at, created_at, updated_at)
                VALUES (?, 'INTERMEDIATE', 12.0, 3, 45, clock_timestamp(), clock_timestamp(), clock_timestamp())
                """, id);
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'STUDENT'
                """, id, id);
        return id;
    }

    private void seedDumbbellCatalogExercise() { seedMovement("Goblet Squat"); }

    private void seedMovement(String name) {
        seedMovement(name,"DUMBBELL","Dumbbell");
    }

    private void seedMovement(String name,String equipment,String label) {
        // One stable fixture per name even when replay suites share a catalog.
        if (Boolean.TRUE.equals(jdbcTemplate.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM fitness.exercises WHERE code=? AND name=?)",
                Boolean.class, "qa-m42-" + name.replace(" ", "-"), name))) return;
        jdbcTemplate.update("""
                INSERT INTO fitness.equipment (code, name, is_active)
                VALUES (?, ?, true) ON CONFLICT (code) DO NOTHING
                """,equipment,label);
        UUID exId = UUID.randomUUID();
        UUID varId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.exercises (id, code, name, difficulty, admin_status, created_at, updated_at)
                VALUES (?, ?, ?, 'BEGINNER', 'ACTIVE', now(), now())
                """, exId, "qa-m42-" + name.replace(" ", "-"),name);
        jdbcTemplate.update("""
                INSERT INTO fitness.exercise_variations (id, exercise_id, code, name, difficulty, is_default, is_active, created_at)
                VALUES (?, ?, ?, ?, 'BEGINNER', true, true, now())
                """, varId, exId, "wf24-db-goblet-" + varId,"DB "+name);
        jdbcTemplate.update("""
                INSERT INTO fitness.exercise_equipment (exercise_variation_id, equipment_id, requirement)
                SELECT ?, id, 'REQUIRED' FROM fitness.equipment WHERE code = ?
                """, varId,equipment);
    }

    @Test
    @SuppressWarnings("unchecked")
    void allEquipmentAcceptedAndGeneratorFailureCommitsFailedReceiptRatherThanHanging() {
        seedDumbbellCatalogExercise();
        UUID owner = seedStudent();
        var conversation = conversationService.createConversation(owner, "STUDENT", owner, "All equipment");
        var turn = conversationService.sendTurn(owner, conversation.conversationId(), "Tạo lịch tập 7 ngày từ ngày mai, 3 buổi/tuần, 45 phút", null, "all-equipment-turn");
        UUID draftId = turn.workflowDraftSummary().draftId();
        Map<String,Object> selection = Map.of("equipment", List.of("DUMBBELL", "BARBELL", "BENCH", "CABLE", "RESISTANCE_BAND", "TRX"),
                "allowBodyweight", true, "bodyweightOnly", false, "noLimitations", true);
        var failedRequest = new ClarifyWorkflowDraftRequest(1, "all-equipment-failure", "PROVIDE_RANGE_PREFERENCES", selection);
        failNextGeneration.set(true);
        try {
            assertThatThrownBy(() -> workflowCommandService.clarifyDraft(owner, draftId, failedRequest)).isInstanceOf(AiWorkflowException.class);
            assertThat(jdbcTemplate.queryForObject("SELECT status FROM fitness.ai_workflow_command_receipts WHERE actor_id=? AND command_key=?", String.class, owner, "all-equipment-failure")).isEqualTo("FAILED");
            assertThat(draftService.getDraft(owner, draftId, null).revision()).isEqualTo(1);
            int calls = generationRequests.get();
            assertThatThrownBy(() -> workflowCommandService.clarifyDraft(owner, draftId, failedRequest)).isInstanceOf(AiWorkflowException.class);
            assertThat(generationRequests.get()).isEqualTo(calls);
            var generated = workflowCommandService.clarifyDraft(owner, draftId,
                    new ClarifyWorkflowDraftRequest(1, "all-equipment-retry", "PROVIDE_RANGE_PREFERENCES", selection));
            assertThat(generated.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
            Map<String,Object> prefs = (Map<String,Object>) generated.payload().get("preferences");
            assertThat((List<String>) prefs.get("equipment")).contains("CABLE_MACHINE", "DUMBBELL", "BARBELL", "BENCH", "RESISTANCE_BAND", "TRX").doesNotContain("CABLE");
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id=?", Integer.class, owner)).isZero();
        } finally { failNextGeneration.set(false); }
    }

    @Test
    @SuppressWarnings("unchecked")
    void reviewContinuesCombinedMealsWithoutRegeneratingWorkouts() {
        seedDumbbellCatalogExercise();
        enableMealFixture();
        UUID owner = seedStudent();
        var conversation = conversationService.createConversation(owner, "STUDENT", owner, "Reference review");
        var turn = conversationService.sendTurn(owner, conversation.conversationId(), "Tạo lịch tập và thực đơn 19 ngày từ ngày mai, 3 buổi/tuần, 45 phút, tăng cơ, không dị ứng", null, "review-turn");
        UUID draftId = turn.workflowDraftSummary().draftId();
        var generated = workflowCommandService.clarifyDraft(owner, draftId,
                new ClarifyWorkflowDraftRequest(1, "review-generate", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "limitations", List.of("Hạn chế vận động cần đối chiếu"), "noLimitations", false)));
        assertThat(generated.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
        var checked = workflowCommandService.clarifyDraft(owner, draftId,
                new ClarifyWorkflowDraftRequest(generated.revision(),"review-combined-check","REVALIDATE_PLAN_RANGE",Map.of()));
        var report = (Map<String,Object>) draftService.getDraft(owner,draftId,null).payload().get("validationReport");
        assertThat(checked.missingData()).contains("WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW");
        var request = new ClarifyWorkflowDraftRequest(checked.revision(),"review-combined-confirm","REVALIDATE_PLAN_RANGE",
                Map.of("reviewForReferenceSave",true,"reviewedFindingCodes",checked.missingData(),
                        "reviewedPlanDigest",report.get("planDigest"),"reviewedCatalogDigest",report.get("catalogMetadataDigest")));
        var reviewed = workflowCommandService.clarifyDraft(owner,draftId,request);
        assertThat(reviewed.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        assertThat(reviewed.payload().get("days")).isEqualTo(checked.payload().get("days"));
        var menu = (Map<?,?>) reviewed.payload().get("nutritionPlan");
        assertThat(((Map<?,?>)menu.get("days"))).hasSize(19);
        assertThat(workflowCommandService.clarifyDraft(owner,draftId,request).revision()).isEqualTo(reviewed.revision());
        org.mockito.Mockito.verify(mealProvider,org.mockito.Mockito.times(1)).proposeAndCompute(any(),any());
    }

    @Test
    @SuppressWarnings("unchecked")
    void ownerReviewsAdvisoryFindingsThenSavesOnceWithoutApplyingSchedule() {
        seedDumbbellCatalogExercise();
        UUID owner = seedStudent();
        var conversation = conversationService.createConversation(owner, "STUDENT", owner, "Reference review");
        var turn = conversationService.sendTurn(owner, conversation.conversationId(), "Tạo lịch tập 7 ngày từ ngày mai, 3 buổi/tuần, 45 phút", null, "review-turn");
        UUID draftId = turn.workflowDraftSummary().draftId();
        var generated = workflowCommandService.clarifyDraft(owner, draftId,
                new ClarifyWorkflowDraftRequest(1, "review-generate", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "limitations", List.of("Hạn chế vận động cần đối chiếu"), "noLimitations", false)));
        assertThat(generated.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
        int revision = generated.revision();
        Map<String,Object> days = (Map<String,Object>) generated.payload().get("days");
        int index = 0;
        for (var entry : days.entrySet()) {
            Map<String,Object> day = (Map<String,Object>) entry.getValue();
            List<Map<String,Object>> exercises = (List<Map<String,Object>>) day.get("exercises");
            if (exercises == null || exercises.isEmpty()) continue;
            var patched = workflowCommandService.patchDraft(owner, draftId,
                    new PatchWorkflowDraftRequest(revision, "review-time-" + (++index), "EDIT_PLAN_RANGE_DAY",
                            Map.of("rangeDayUpdates", Map.of("date", entry.getKey(), "exerciseOps", List.of(Map.of(
                                    "op", "UPDATE_ITEM", "itemId", exercises.getFirst().get("itemId"), "time", "18:00"))))));
            revision = patched.revision();
        }
        var checked = workflowCommandService.clarifyDraft(owner, draftId,
                new ClarifyWorkflowDraftRequest(revision, "review-check", "REVALIDATE_PLAN_RANGE", Map.of()));
        Map<String,Object> report = (Map<String,Object>) draftService.getDraft(owner, draftId, null).payload().get("validationReport");
        assertThat(checked.missingData()).contains("WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW");
        Map<String,Object> review = Map.of("reviewForReferenceSave", true, "reviewedFindingCodes", checked.missingData(),
                "reviewedPlanDigest", report.get("planDigest"), "reviewedCatalogDigest", report.get("catalogMetadataDigest"));
        Map<String,Object> staleReview = new LinkedHashMap<>(review);
        staleReview.put("reviewedPlanDigest", "stale-plan-digest");
        assertThatThrownBy(() -> workflowCommandService.clarifyDraft(owner, draftId,
                new ClarifyWorkflowDraftRequest(checked.revision(), "review-stale-digest", "REVALIDATE_PLAN_RANGE", staleReview)))
                .isInstanceOf(AiWorkflowException.class);
        assertThatThrownBy(() -> workflowCommandService.clarifyDraft(seedStudent(), draftId,
                new ClarifyWorkflowDraftRequest(checked.revision(), "review-cross-user", "REVALIDATE_PLAN_RANGE", review))).isInstanceOf(AiWorkflowException.class);
        var reviewed = workflowCommandService.clarifyDraft(owner, draftId,
                new ClarifyWorkflowDraftRequest(checked.revision(), "review-confirm", "REVALIDATE_PLAN_RANGE", review));
        assertThat(reviewed.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        assertThat(reviewed.payload()).containsKey("referenceReview");
        var replay = workflowCommandService.clarifyDraft(owner, draftId,
                new ClarifyWorkflowDraftRequest(checked.revision(), "review-confirm", "REVALIDATE_PLAN_RANGE", review));
        assertThat(replay.revision()).isEqualTo(reviewed.revision());
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id=?", Integer.class, owner)).isZero();
        var accept = new WorkflowDecisionRequest(reviewed.revision(), "review-save", DecisionAction.ACCEPT, null, "Reference only");
        workflowCommandService.decideDraft(owner, draftId, accept);
        workflowCommandService.decideDraft(owner, draftId, accept);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id=?", Integer.class, owner)).isEqualTo(1);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_months", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_schedule_batches", Integer.class)).isZero();
    }

    @Test
    @SuppressWarnings("unchecked")
    void editsRevalidatesAndAtomicallySavesDatedRangeTemplateWithoutTouchingSchedules() {
        seedDumbbellCatalogExercise();
        UUID student = seedStudent();

        var conv = conversationService.createConversation(student, "STUDENT", student, "WF24 Accept");
        var turn = conversationService.sendTurn(student, conv.conversationId(),
                "Tạo lịch tập 7 ngày từ ngày mai, 3 buổi/tuần, 45 phút", null, "wf24-turn-1");
        UUID draftId = turn.workflowDraftSummary().draftId();

        // 1. Generate WF-22 PASSED draft (rev 2, without HH:mm times)
        var genResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(1, "wf24-gen-1", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "noLimitations", true)));
        assertThat(genResp.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        assertThat(genResp.revision()).isEqualTo(2);
        // Zero auto-save after generation or popup read
        assertThat(draftService.getDraft(student, draftId, null).draftId()).isEqualTo(draftId);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                Integer.class, student)).isZero();

        // 2. Spoofing validationStatus via PATCH is rejected 422
        assertThatThrownBy(() -> workflowCommandService.patchDraft(student, draftId,
                new PatchWorkflowDraftRequest(2, "wf24-spoof", "EDIT_PLAN_RANGE_DAY",
                        Map.of("validationStatus", "PASSED"))))
                .isInstanceOf(AiWorkflowException.class);

        // 3. ACCEPT without HH:mm time fails WF-O06b and saves 0 templates
        assertThatThrownBy(() -> workflowCommandService.decideDraft(student, draftId,
                new WorkflowDecisionRequest(2, "wf24-accept-no-time", DecisionAction.ACCEPT, null, "Plan No Time")))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("HH:mm");
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class))
                .isZero();

        // 4. PATCH each workout day to add HH:mm time -> invalidates old validation (NEEDS_INPUT)
        Map<String, Object> days = (Map<String, Object>) genResp.payload().get("days");
        int currentRev = 2;
        int patchIdx = 0;
        for (Map.Entry<String, Object> entry : days.entrySet()) {
            Map<String, Object> dayObj = (Map<String, Object>) entry.getValue();
            if (Boolean.TRUE.equals(dayObj.get("isRestDay"))) {
                continue;
            }
            List<Map<String, Object>> exs = (List<Map<String, Object>>) dayObj.get("exercises");
            String itemId = String.valueOf(exs.getFirst().get("itemId"));
            var patchResp = workflowCommandService.patchDraft(student, draftId,
                    new PatchWorkflowDraftRequest(currentRev, "wf24-patch-" + (++patchIdx), "EDIT_PLAN_RANGE_DAY",
                            Map.of("rangeDayUpdates", Map.of(
                                    "date", entry.getKey(),
                                    "exerciseOps", List.of(Map.of(
                                            "op", "UPDATE_ITEM",
                                            "itemId", itemId,
                                            "time", "18:00",
                                            "sets", 4
                                    ))
                            ))));
            currentRev = patchResp.revision();
            assertThat(patchResp.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
            assertThat(patchResp.payload().get("validationStatus")).isEqualTo("INVALIDATED");
            assertThat(patchResp.payload().get("wf22ValidationPending")).isEqualTo(true);
        }

        // 5. Revalidate via REVALIDATE_PLAN_RANGE -> DRAFT_READY PASSED at new revision
        var revalResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(currentRev, "wf24-reval-1", "REVALIDATE_PLAN_RANGE", Map.of()));
        assertThat(revalResp.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        assertThat(revalResp.payload().get("validationStatus")).isEqualTo("PASSED");
        assertThat(revalResp.payload().get("wf22ValidationPending")).isEqualTo(false);
        int finalRev = revalResp.revision();

        // 6. ACCEPT saves real DATED_RANGE template atomically
        var acceptResp = workflowCommandService.decideDraft(student, draftId,
                new WorkflowDecisionRequest(finalRev, "wf24-accept-ok", DecisionAction.ACCEPT, null, "Giáo án 7 ngày WF24"));
        assertThat(acceptResp.status()).isEqualTo(WorkflowDraftStatus.SAVED_TO_LIBRARY);
        assertThat(acceptResp.domainResult()).isNotNull();
        String savedTemplateId = String.valueOf(acceptResp.domainResult().get("templateId"));
        assertThat(acceptResp.domainResult().get("templateKind")).isEqualTo("DATED_RANGE");
        assertThat(acceptResp.domainResult().get("schemaVersion")).isEqualTo(2);

        // 7. Replay ACCEPT with same commandKey -> idempotent, still 1 template
        var replayAccept = workflowCommandService.decideDraft(student, draftId,
                new WorkflowDecisionRequest(finalRev, "wf24-accept-ok", DecisionAction.ACCEPT, null, "Giáo án 7 ngày WF24"));
        assertThat(replayAccept.domainResult().get("templateId")).isEqualTo(savedTemplateId);

        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                Integer.class, student)).isEqualTo(1);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_months", Integer.class))
                .isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_schedule_batches", Integer.class))
                .isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_session_logs", Integer.class))
                .isZero();

        // 8. Saved template is readable via MonthlyPlannerService includeDated=true & preserves restSeconds/variantLabel
        var templates = monthlyPlannerService.templates(student, true);
        assertThat(templates).hasSize(1);
        assertThat(templates.getFirst().templateKind()).isEqualTo("DATED_RANGE");
        assertThat(templates.getFirst().days()).hasSize(7);
        var savedWorkoutEx = templates.getFirst().days().values().stream()
                .flatMap(d -> d.exercises().stream())
                .findFirst()
                .orElseThrow();
        assertThat(savedWorkoutEx.restSeconds()).isEqualTo(60);
        assertThat(savedWorkoutEx.variantLabel()).isEqualTo("DB Goblet Squat");

        // 9. Source changes AFTER successful ACCEPT -> replay with same commandKey still returns old receipt/template
        jdbcTemplate.update("""
                INSERT INTO fitness.inbody_reports
                    (id, owner_id, version, fields, history, saved_at)
                VALUES (?, ?, 1, '{"measuredAt":"2026-12-08T10:00","weightKg":"70.0"}'::jsonb, '[]'::jsonb, now())
                """, UUID.randomUUID(), student);
        var replayAfterDrift = workflowCommandService.decideDraft(student, draftId,
                new WorkflowDecisionRequest(finalRev, "wf24-accept-ok", DecisionAction.ACCEPT, null, "Giáo án 7 ngày WF24"));
        assertThat(replayAfterDrift.domainResult().get("templateId")).isEqualTo(savedTemplateId);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                Integer.class, student)).isEqualTo(1);
    }

    @Test
    @SuppressWarnings("unchecked")
    void blocksAcceptOnInbodyAndCatalogDriftWhileIgnoringOlderHistoricalInbody() {
        seedDumbbellCatalogExercise();
        UUID student = seedStudent();
        // Seed initial effective InBody report R1 (measuredAt = 2 days ago)
        jdbcTemplate.update("""
                INSERT INTO fitness.inbody_reports
                    (id, owner_id, version, fields, history, saved_at)
                VALUES (?, ?, 1, '{"measuredAt":"2026-12-06T10:00","weightKg":"72.0"}'::jsonb, '[]'::jsonb, now() - interval '2 days')
                """, UUID.randomUUID(), student);

        var conv = conversationService.createConversation(student, "STUDENT", student, "WF24 Drift");
        var turn = conversationService.sendTurn(student, conv.conversationId(),
                "Tạo lịch tập 7 ngày từ ngày mai, 3 buổi/tuần, 45 phút", null, "wf24-drift-turn-1");
        UUID draftId = turn.workflowDraftSummary().draftId();

        var genResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(1, "wf24-drift-gen-1", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "noLimitations", true)));
        Map<String, Object> days = (Map<String, Object>) genResp.payload().get("days");
        int currentRev = genResp.revision();
        int idx = 0;
        for (Map.Entry<String, Object> entry : days.entrySet()) {
            Map<String, Object> dayObj = (Map<String, Object>) entry.getValue();
            if (Boolean.TRUE.equals(dayObj.get("isRestDay"))) continue;
            List<Map<String, Object>> exs = (List<Map<String, Object>>) dayObj.get("exercises");
            String itemId = String.valueOf(exs.getFirst().get("itemId"));
            var patchResp = workflowCommandService.patchDraft(student, draftId,
                    new PatchWorkflowDraftRequest(currentRev, "wf24-drift-patch-" + (++idx), "EDIT_PLAN_RANGE_DAY",
                            Map.of("rangeDayUpdates", Map.of(
                                    "date", entry.getKey(),
                                    "exerciseOps", List.of(Map.of("op", "UPDATE_ITEM", "itemId", itemId, "time", "18:00"))
                            ))));
            currentRev = patchResp.revision();
        }
        var revalResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(currentRev, "wf24-drift-reval", "REVALIDATE_PLAN_RANGE", Map.of()));
        int validRev = revalResp.revision();

        // 1. Append-only older historical InBody (measuredAt = 10 days ago < 2 days ago) -> NO false conflict
        jdbcTemplate.update("""
                INSERT INTO fitness.inbody_reports
                    (id, owner_id, version, fields, history, saved_at)
                VALUES (?, ?, 2, '{"measuredAt":"2026-11-28T10:00","weightKg":"74.0"}'::jsonb, '[]'::jsonb, now())
                """, UUID.randomUUID(), student);

        // 2. Append-only newer InBody (measuredAt = 1 hour ago > 2 days ago) -> ACCEPT blocked with WF_SOURCE_VERSION_DRIFT
        jdbcTemplate.update("""
                INSERT INTO fitness.inbody_reports
                    (id, owner_id, version, fields, history, saved_at)
                VALUES (?, ?, 3, '{"measuredAt":"2026-12-08T10:00","weightKg":"70.5"}'::jsonb, '[]'::jsonb, now())
                """, UUID.randomUUID(), student);

        assertThatThrownBy(() -> workflowCommandService.decideDraft(student, draftId,
                new WorkflowDecisionRequest(validRev, "wf24-accept-inbody-drift", DecisionAction.ACCEPT, null, "Plan Drift")))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("Dữ liệu nguồn");

        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                Integer.class, student)).isZero();
    }
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    private com.fitnesscoaching.platform.modules.content.application.port.in.KnowledgeRetrievalUseCase knowledge;

    private void seedActiveNutritionTarget(UUID studentId, java.math.BigDecimal kcalTarget) {
        UUID goalId = UUID.randomUUID();
        UUID versionId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_goal_types(code, name)
                VALUES ('GENERAL_HEALTH', 'General Health') ON CONFLICT(code) DO NOTHING
                """);
        Integer goalTypeId = jdbcTemplate.queryForObject(
                "SELECT id FROM fitness.nutrition_goal_types WHERE code = 'GENERAL_HEALTH'", Integer.class);
        Integer kcalNutrientId = jdbcTemplate.queryForObject(
                "SELECT id FROM fitness.nutrients WHERE code = 'B07_ENERGY_KCAL'", Integer.class);
        Integer kcalUnitId = jdbcTemplate.queryForObject(
                "SELECT default_unit_id FROM fitness.nutrients WHERE id = ?", Integer.class, kcalNutrientId);
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_goals (id, student_id, title, status, calendar_timezone, strategy_managed, created_by)
                VALUES (?, ?, 'Target', 'DRAFT'::fitness.lifecycle_status, 'Asia/Ho_Chi_Minh', true, ?)
                """, goalId, studentId, studentId);
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_goal_versions
                  (id, nutrition_goal_id, version_number, nutrition_goal_type_id, effective_from, calendar_timezone, created_by)
                VALUES (?, ?, 1, ?, DATE '2026-12-01', 'Asia/Ho_Chi_Minh', ?)
                """, versionId, goalId, goalTypeId, studentId);
        jdbcTemplate.update("""
                INSERT INTO fitness.daily_nutrition_targets (nutrition_goal_version_id, nutrient_id, unit_id, day_type, target_amount)
                VALUES (?, ?, ?, 'DEFAULT', ?)
                """, versionId, kcalNutrientId, kcalUnitId, kcalTarget);
        jdbcTemplate.update("""
                UPDATE fitness.nutrition_goal_versions SET locked_at = clock_timestamp(), locked_by = ?, lock_reason = 'APPROVED' WHERE id = ?
                """, studentId, versionId);
        jdbcTemplate.update("UPDATE fitness.nutrition_goals SET status = 'ACTIVE'::fitness.lifecycle_status WHERE id = ?", goalId);
    }

    @Test void interruptionBeforeDraftAndCancellation() {
        enableKnowledgeFixture();
        var actor=seedStudent();
        var chat=conversationService.createConversation(actor,"STUDENT",actor,"pending-read").conversationId();
        assertThat(conversationService.sendTurn(actor,chat,"Tạo giáo án tập và ăn, 45 phút, giảm cân",null,"ask").workflowDraftSummary()).isNull();
        assertThat(conversationService.sendTurn(actor,chat,"Squat là gì?",null,"read").assistantMessage()).contains("gập gối");
        assertThat(conversationService.sendTurn(actor,chat,"Để sau.",null,"pause").workflowDraftSummary()).isNull();
        var draft=conversationService.sendTurn(actor,chat,"Hai tuần",null,"duration").workflowDraftSummary();
        assertThat(((Map<?,?>)draftService.getDraft(actor,draft.draftId(),null).payload().get("preferences"))
                .get("temporaryGoal")).isEqualTo("WEIGHT_LOSS");
        var cancelled=conversationService.sendTurn(actor,chat,"Hủy giáo án đang tạo.",null,"cancel");
        assertThat(cancelled.workflowDraftSummary().status()).isEqualTo("CANCELLED");
        assertThat(conversationService.sendTurn(actor,chat,"Tiếp tục đi.",null,"resume").workflowDraftSummary()).isNull();
    }

    @Test void knowledgeAndTargetResolutionAcrossTurns() {
        enableKnowledgeFixture();
        var actor=seedStudent();
        var chat=conversationService.createConversation(actor,"STUDENT",actor,"semantic").conversationId();
        var first=conversationService.sendTurn(actor,chat,"tao lich tap giam can 2 tuan",null,"first").workflowDraftSummary();
        var answer=conversationService.sendTurn(actor,chat,"Squat là gì?",null,"knowledge");
        assertThat(answer.assistantMessage()).contains("gập gối");
        assertThat(answer.citations()).isNotEmpty();
        conversationService.sendTurn(actor,chat,"Tập 4 buổi một tuần có đủ không?",null,"frequency");
        conversationService.sendTurn(actor,chat,"Đừng xóa giáo án.",null,"stop");
        assertThat(draftService.getDraft(actor,first.draftId(),null).revision()).isEqualTo(first.revision());
        var home=conversationService.sendTurn(actor,chat,"Tôi chỉ tập được ở nhà",null,"home").workflowDraftSummary();
        assertThat(home.draftId()).isEqualTo(first.draftId());
        assertThat(home.revision()).isGreaterThan(first.revision());
        var second=conversationService.sendTurn(actor,chat,"Tạo thêm một lịch tập tăng cơ 8 ngày",null,"second").workflowDraftSummary();
        assertThat(second.draftId()).isNotEqualTo(first.draftId());
        assertThat(conversationService.sendTurn(actor,chat,"Sửa giáo án thứ hai",null,"ordinal")
                .workflowDraftSummary().draftId()).isEqualTo(second.draftId());
        assertThat(conversationService.sendTurn(actor,chat,"Tiếp tục giáo án giảm cân",null,"goal")
                .workflowDraftSummary().draftId()).isEqualTo(first.draftId());
        assertThat(conversationService.sendTurn(actor,chat,"Làm tiếp cái vừa rồi",null,"ambiguous-target")
                .reasonCode()).isEqualTo("WF_AMBIGUOUS_DRAFT_TARGET");
    }

    private void enableKnowledgeFixture() {
        String excerpt="Squat là bài tập gập gối và hông rồi đứng lên.";
        var chunk=new com.fitnesscoaching.platform.modules.content.domain.RetrievedKnowledgeChunk(
                UUID.randomUUID(),UUID.randomUUID(),"EXERCISES","v1","fixture","Exercise","exercise","Squat",
                1,excerpt,excerpt,0.95);
        org.mockito.Mockito.when(knowledge.retrieveActiveKnowledge(org.mockito.ArgumentMatchers.contains("Squat"),
                any(),org.mockito.ArgumentMatchers.anyInt())).thenReturn(List.of(chunk));
        org.mockito.Mockito.when(knowledge.isChunkEligible("EXERCISES","v1",1)).thenReturn(true);
    }

    private void enableMealFixture() {
        org.mockito.Mockito.when(mealProvider.isEnabled()).thenReturn(true);
        org.mockito.Mockito.when(mealProvider.proposeAndCompute(org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.any()))
                .thenAnswer(call -> {
                    var envelope = call.getArgument(0,com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.WorkflowNutritionContextEnvelope.class);
                    var result = org.mockito.Mockito.mock(com.fitnesscoaching.platform.modules.ai.application.service.NutritionMealPlanService.MealPlanOutcome.class);
                    org.mockito.Mockito.when(result.status()).thenReturn("UNVERIFIED");
                    org.mockito.Mockito.when(result.validationStatus()).thenReturn("UNVERIFIED");
                    org.mockito.Mockito.when(result.summary()).thenReturn("Menu");
                    org.mockito.Mockito.when(result.reasonCode()).thenReturn("UNVERIFIED");
                    var dates = envelope.resolvedPeriod();
                    Map<String,Object> days = new LinkedHashMap<>();
                    dates.startDate().datesUntil(dates.endExclusive()).forEach(date -> days.put(date.toString(),Map.of("date",date.toString(),
                            "meals",List.of(Map.of("mealId","breakfast","mealSlot","BREAKFAST","items",List.of(Map.of("foodNameQuery","Rice","itemId","rice")))))));
                    org.mockito.Mockito.when(result.daysByIsoDate()).thenReturn(days);
                    return result;
                });
    }

    @Autowired org.springframework.beans.factory.ObjectProvider<com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort> foods;
    @Autowired com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties aiProperties;

    private final java.util.concurrent.atomic.AtomicBoolean lateValidated = new java.util.concurrent.atomic.AtomicBoolean();
    private boolean multipleGaps;
    private List<Integer> repairScopes;
    private void menuFixture() { menuFixture(null,null,false); }
    private void menuFixture(java.util.concurrent.CountDownLatch entered,java.util.concurrent.CountDownLatch release,boolean dinner) {
        var validator=new com.fitnesscoaching.platform.modules.ai.application.service.NutritionMealPlanService(foods,aiProperties,true);
        org.mockito.Mockito.when(mealProvider.isEnabled()).thenReturn(true);
        org.mockito.Mockito.when(mealProvider.proposeAndCompute(any(),any())).thenAnswer(call->{
            if (entered!=null) {
                entered.countDown();
                if (!release.await(15,java.util.concurrent.TimeUnit.SECONDS)) throw new AssertionError("latch");
            }
            var env=call.getArgument(0,com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.WorkflowNutritionContextEnvelope.class);
            var period=env.resolvedPeriod();
            Map<String,Object> days=new LinkedHashMap<>();
            period.startDate().datesUntil(period.endExclusive()).forEach(date->days.put(date.toString(),Map.of("date",date.toString(),
                    "meals",List.of(Map.of("mealId","breakfast","mealSlot","BREAKFAST","title","Sáng","time","12:45",
                    "items",List.of(Map.of("itemId","rice","foodNameQuery","Rice","basis","GRAM","quantity",100))),
                    Map.of("mealId","dinner","mealSlot","DINNER","title","Tối","time","20:00",
                    "items",List.of(Map.of("itemId","bean","foodNameQuery","Beans","basis","GRAM","quantity",80)))).subList(0,dinner?2:1))));
            if (repairScopes != null) {
                repairScopes.add(days.size());
                if (repairScopes.size()==1) {
                    days.remove(period.startDate().plusDays(2).toString());
                    if (multipleGaps) days.remove(period.startDate().plusDays(4).toString());
                }
            }
            var checked = validator.revalidateEditedDraft(env,days,"Menu",List.of(),List.of(),List.of(),List.of(),List.of());
            if (entered!=null) lateValidated.set("UNVERIFIED".equals(checked.validationStatus()));
            return checked;
        });
        org.mockito.Mockito.when(mealProvider.revalidateEditedDraft(any(),any(),any(),any(),any(),any(),any(),any()))
                .thenAnswer(call->validator.revalidateEditedDraft(call.getArgument(0),call.getArgument(1),"Menu",
                        List.of(),List.of(),List.of(),List.of(),List.of()));
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="evaluation31",matches="true")
    void independentEdits() throws Exception {
        seedDumbbellCatalogExercise();
        seedMovement("Row");
        menuFixture();
        var mapper=new ObjectMapper();
        var results=new ArrayList<Object>();
        for (var sample:mapper.readValue(getClass().getResourceAsStream("/conversation-m31.json"),Map[].class)) {
            UUID actor=seedStudent();
            seedActiveNutritionTarget(actor,java.math.BigDecimal.valueOf(2100));
            var chat=conversationService.createConversation(actor,"STUDENT",actor,"evaluation").conversationId();
            var initial=conversationService.sendTurn(actor,chat,"Tạo giáo án tập và ăn, 3 buổi/tuần, 45 phút, tăng cơ trong 7 ngày, không có dị ứng.",null,"create");
            var id=initial.workflowDraftSummary().draftId();
            var before=workflowCommandService.clarifyDraft(actor,id,new ClarifyWorkflowDraftRequest(1,"equipment",
                    "PROVIDE_RANGE_PREFERENCES",Map.of("equipment",List.of("DUMBBELL"),"noLimitations",true)));
            assertThat(before.status()).as("%s",before.clarification()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
            var base=draftService.getDraft(actor,id,null);
            var start=base.resolvedPeriod().startDate();
            int calls=generationRequests.get();
            org.mockito.Mockito.clearInvocations(mealProvider);
            var turns=(List<?>)sample.get("turns");
            var last=initial;
            var prior=base;
            int n=0;
            for (Object input:turns) {
                prior=draftService.getDraft(actor,id,null);
                String key="edit-"+(++n);
                last=conversationService.sendTurn(actor,chat,input.toString(),null,key);
                assertThat(conversationService.sendTurn(actor,chat,input.toString(),null,key).turnId()).isEqualTo(last.turnId());
            }
            var after=draftService.getDraft(actor,id,null);
            var count=jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.ai_workflow_drafts WHERE conversation_id=?",Integer.class,chat);
            var workouts=(Map<?,?>)after.payload().get("days");
            var menu=(Map<?,?>)((Map<?,?>)after.payload().get("nutritionPlan")).get("days");
            String expected=sample.get("expected").toString();
            int delta=after.revision()-base.revision();
            boolean ask="CLARIFICATION_REQUIRED".equals(last.resultType());
            boolean sameFood=menu.equals(((Map<?,?>)base.payload().get("nutritionPlan")).get("days"));
            boolean sameTraining=workouts.equals(base.payload().get("days"));
            int providers=generationRequests.get()-calls+(int)org.mockito.Mockito.mockingDetails(mealProvider).getInvocations().stream()
                    .filter(i->i.getMethod().getName().equals("proposeAndCompute")).count();
            boolean ok=count==1 && providers==0 && base.resolvedPeriod().equals(after.resolvedPeriod())
                    && base.payload().get("preferences").equals(after.payload().get("preferences"))
                    && (expected.equals("?") ? delta==0 && ask && sameFood && sameTraining :
                    delta==turns.size() && !ask && (sameFood || sameTraining) && switch(expected) {
                        case "undo","removed" -> sameFood && sameTraining;
                        case "move5","move6","move7" -> workouts.get(start.plusDays(Integer.parseInt(expected.substring(4))-1).toString()).toString().contains("catalogExerciseId");
                        case "150","120" -> menu.toString().contains("quantity="+expected);
                        default -> workouts.toString().contains(expected) || menu.toString().contains(expected);
                    });
            results.add(Map.of("sample",sample,"pass",ok,
                    "lastUnchanged",prior.payload().equals(after.payload()) && prior.revision()==after.revision(),"revisionDelta",delta,"draftCount",count,"providerCalls",providers,
                    "clarification",ask,"foodUnchanged",sameFood,"workoutUnchanged",sameTraining,"reason",String.valueOf(last.reasonCode())));
        }
        mapper.writeValue(new java.io.File(System.getProperty("evaluationFile","target/m31-first.json")),results);
    }

    private record Scenario(UUID actor,UUID chat,UUID id) {}
    private Scenario prepareScenario(boolean failMeals) { return prepareScenario(failMeals,7); }
    private Scenario prepareScenario(boolean failMeals,int length) {
        seedDumbbellCatalogExercise();
        UUID actor=seedStudent();
        seedActiveNutritionTarget(actor,java.math.BigDecimal.valueOf(2100));
        UUID chat=conversationService.createConversation(actor,"STUDENT",actor,"scenario").conversationId();
        var initial=conversationService.sendTurn(actor,chat,"Tạo giáo án tập và ăn, 3 buổi/tuần, 45 phút, tăng cơ trong "+length+" ngày, không có dị ứng.",null,"create");
        var id=initial.workflowDraftSummary().draftId();
        if (failMeals) {
            org.mockito.Mockito.when(mealProvider.isEnabled()).thenReturn(true);
            org.mockito.Mockito.when(mealProvider.proposeAndCompute(any(),any())).thenReturn(
                    com.fitnesscoaching.platform.modules.ai.application.service.NutritionMealPlanService.MealPlanOutcome
                            .nonProposed("PROVIDER_ERROR","NOT_VALIDATED","WF_PROVIDER_ERROR","Thử lại"));
        } else menuFixture(null,null,true);
        var response=workflowCommandService.clarifyDraft(actor,id,new ClarifyWorkflowDraftRequest(1,"equipment",
                "PROVIDE_RANGE_PREFERENCES",Map.of("equipment",List.of("DUMBBELL"),"noLimitations",true)));
        assertThat(response.status()).isEqualTo(failMeals || repairScopes!=null ?WorkflowDraftStatus.NEEDS_INPUT:WorkflowDraftStatus.DRAFT_READY);
        return new Scenario(actor,chat,id);
    }

    @Test @org.junit.jupiter.api.Order(Integer.MAX_VALUE)
    void flowB() {
        var s=prepareScenario(true);
        var before=draftService.getDraft(s.actor,s.id,null);
        menuFixture();
        conversationService.sendTurn(s.actor,s.chat,"Thử lại phần ăn",null,"retry");
        var fixed=draftService.getDraft(s.actor,s.id,null);
        assertThat(fixed.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        assertThat(fixed.payload().get("days")).isEqualTo(before.payload().get("days"));
        conversationService.sendTurn(s.actor,s.chat,"Đổi tất cả bữa sáng thành 7h30",null,"breakfast");
        var timed=draftService.getDraft(s.actor,s.id,null);
        assertThat(timed.revision()).isEqualTo(fixed.revision()+1);
        conversationService.sendTurn(s.actor,s.chat,"Đổi giờ tất cả buổi tập sang 18h",null,"training");
        var ready=draftService.getDraft(s.actor,s.id,null);
        workflowCommandService.decideDraft(s.actor,s.id,new WorkflowDecisionRequest(ready.revision(),"save",DecisionAction.ACCEPT,null,"Recovered"));
        var template=monthlyPlannerService.templates(s.actor,true).getFirst();
        assertThat(template.days()).hasSize(7);
        template.days().values().forEach(day->assertThat(day.meals().getFirst().time()).isEqualTo("07:30"));
    }

    @Test void flowC() {
        enableKnowledgeFixture();
        var s=prepareScenario(false);
        var excerpt="Protein là chất đạm.";
        var chunk=new com.fitnesscoaching.platform.modules.content.domain.RetrievedKnowledgeChunk(
                UUID.randomUUID(),UUID.randomUUID(),"PROTEIN","v1","fixture","Food","food","Protein",1,excerpt,excerpt,0.95);
        org.mockito.Mockito.when(knowledge.retrieveActiveKnowledge(org.mockito.ArgumentMatchers.contains("Protein"),
                any(),org.mockito.ArgumentMatchers.anyInt())).thenReturn(List.of(chunk));
        org.mockito.Mockito.when(knowledge.isChunkEligible("PROTEIN","v1",1)).thenReturn(true);
        var original=draftService.getDraft(s.actor,s.id,null);
        assertThat(conversationService.sendTurn(s.actor,s.chat,"Squat là gì?",null,"read1").assistantMessage()).contains("gập gối");
        assertThat(conversationService.sendTurn(s.actor,s.chat,"Tiếp tục giáo án",null,"resume").workflowDraftSummary().revision()).isEqualTo(original.revision());
        conversationService.sendTurn(s.actor,s.chat,"Chuyển buổi thứ hai sang 6 giờ sáng",null,"edit");
        var edited=draftService.getDraft(s.actor,s.id,null);
        assertThat(edited.revision()).isEqualTo(original.revision()+1);
        assertThat(conversationService.sendTurn(s.actor,s.chat,"Protein là gì?",null,"read2").assistantMessage()).contains("chất đạm");
        assertThat(draftService.getDraft(s.actor,s.id,null).revision()).isEqualTo(edited.revision());
        conversationService.sendTurn(s.actor,s.chat,"Chuyển bữa tối ngày 2 sang 19h",null,"dinner");
        var last=draftService.getDraft(s.actor,s.id,null);
        assertThat(last.revision()).isEqualTo(edited.revision()+1);
        assertThat(last.payload().get("days")).isEqualTo(edited.payload().get("days"));
        assertThat(last.payload().get("nutritionPlan").toString()).contains("19:00");
    }

    @Test void flowE() throws Exception {
        var s=prepareScenario(true);
        var current=draftService.getDraft(s.actor,s.id,null);
        assertThatThrownBy(()->workflowCommandService.clarifyDraft(s.actor,s.id,new ClarifyWorkflowDraftRequest(
                1,"stale","PROVIDE_RANGE_PREFERENCES",Map.of("bodyweightOnly",true)))).isInstanceOf(AiWorkflowException.class);
        assertThat(draftService.getDraft(s.actor,s.id,null).revision()).isEqualTo(current.revision());
        var entered=new java.util.concurrent.CountDownLatch(1);
        var release=new java.util.concurrent.CountDownLatch(1);
        menuFixture(entered,release,false);
        var task=java.util.concurrent.CompletableFuture.supplyAsync(()->conversationService.sendTurn(s.actor,s.chat,"Thử lại phần ăn",null,"held"));
        try {
            assertThat(entered.await(10,java.util.concurrent.TimeUnit.SECONDS)).isTrue();
            workflowCommandService.decideDraft(s.actor,s.id,new WorkflowDecisionRequest(current.revision(),"cancel",DecisionAction.CANCEL,null,null));
            assertThat(draftService.getDraft(s.actor,s.id,null).status()).isEqualTo(WorkflowDraftStatus.CANCELLED);
        } finally { release.countDown(); }
        var failure=task.handle((turn,error)->error).get(10,java.util.concurrent.TimeUnit.SECONDS);
        assertThat(lateValidated.get()).isTrue();
        if (failure!=null) assertThat(failure).hasRootCauseInstanceOf(AiWorkflowException.class);
        var after=draftService.getDraft(s.actor,s.id,null);
        assertThat(after.status()).isEqualTo(WorkflowDraftStatus.CANCELLED);
        assertThat(after.payload()).doesNotContainKey("nutritionPlan");
        assertThat(monthlyPlannerService.templates(s.actor,true)).isEmpty();
    }

    @Test @org.junit.jupiter.api.Order(Integer.MAX_VALUE)
    void flowA() {
        seedDumbbellCatalogExercise();
        UUID student=seedStudent();
        seedActiveNutritionTarget(student,java.math.BigDecimal.valueOf(2100));
        menuFixture();
        var chat=conversationService.createConversation(student,"STUDENT",student,"A").conversationId();
        var first=conversationService.sendTurn(student,chat,"Tạo giáo án tập và ăn, 45 phút, giảm cân 2 tuần, không có dị ứng.",null,"a1");
        var id=first.workflowDraftSummary().draftId();
        for (var message:List.of("Bắt đầu từ tuần sau","Tập ở nhà","Tôi có hai quả tạ, mỗi quả 5kg","4 buổi mỗi tuần","Không hạn chế vận động")) {
            var reply=conversationService.sendTurn(student,chat,message,null,UUID.randomUUID().toString());
            assertThat(reply.workflowDraftSummary().draftId()).isEqualTo(id);
        }
        var ready=draftService.getDraft(student,id,null);
        assertThat(ready.status()).as("%s",ready.clarification()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        var prefs=(Map<?,?>)ready.payload().get("preferences");
        assertThat(prefs.get("preferredDaysPerWeek")).isEqualTo(4);
        assertThat(prefs.get("trainingLocation")).isEqualTo("HOME");
        assertThat(prefs.get("dumbbellQuantity")).isEqualTo(2);
        assertThat(prefs.get("weightPerDumbbellKg").toString()).isEqualTo("5");
        assertThat(prefs.get("temporaryGoal")).isEqualTo("WEIGHT_LOSS");
        for (var text:List.of("Đổi giờ tất cả buổi tập sang 18h","Chuyển buổi đầu sang 19h","Đổi Rice ngày thứ ba thành gà"))
            assertThat(conversationService.sendTurn(student,chat,text,null,UUID.randomUUID().toString()).workflowDraftSummary().draftId()).isEqualTo(id);
        var edited=draftService.getDraft(student,id,null);
        assertThat(edited.revision()).isEqualTo(ready.revision()+3);
        workflowCommandService.decideDraft(student,id,new WorkflowDecisionRequest(edited.revision(),"save",DecisionAction.ACCEPT,null,"A"));
        var template=monthlyPlannerService.templates(student,true).getFirst();
        assertThat(template.days()).hasSize(14);
        var target=LocalDate.of(2027,3,1);
        monthlyPlannerService.applyRange(student,template.id(),new MonthlyPlannerService.Apply(0L,template.version(),"2027-03",
                "Asia/Ho_Chi_Minh","apply",0L,Map.of("2027-03",0L),"REPLACE_ALL",target,true));
        var month=monthlyPlannerService.month(student,"2027-03");
        assertThat(month.days()).hasSize(14);
        assertThat(month.days().get("1").exercises().getFirst().time()).isEqualTo("19:00");
        assertThat(month.days().get("3").meals().toString()).contains("gà");
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(ints={7,14,28})
    void repairsOnlyOneDay(int length) {
        verifyRepair(length);
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(ints={7,14,28})
    void repairsSeparatedDays(int length) {
        multipleGaps=true;
        verifyRepair(length);
    }

    private void verifyRepair(int length) {
        repairScopes=new ArrayList<>();
        var s=prepareScenario(false,length);
        var before=draftService.getDraft(s.actor,s.id,null);
        assertThat(before.payload()).containsKey("partialMealDays").doesNotContainKey("nutritionPlan");
        conversationService.sendTurn(s.actor,s.chat,"Thử lại phần ăn",null,"retry");
        var after=draftService.getDraft(s.actor,s.id,null);
        assertThat(repairScopes).containsExactly(length,multipleGaps?3:1);
        assertThat(after.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        assertThat(after.payload()).doesNotContainKey("partialMealDays");
        assertThat(after.payload().get("days")).isEqualTo(before.payload().get("days"));
        var days=(Map<?,?>)((Map<?,?>)after.payload().get("nutritionPlan")).get("days");
        assertThat(days).hasSize(length);
        ((Map<?,?>)before.payload().get("partialMealDays")).forEach((date,day)->assertThat(days.get(date)).isEqualTo(day));
    }    @Test void addsTimedSnackWithValidationAndRejectsDuplicate() {
        var s=prepareScenario(false);
        String message="Thêm bữa phụ ngày thứ ba lúc 15h30 gồm 100g táo";
        conversationService.sendTurn(s.actor,s.chat,message,null,"add-snack");
        var updated=draftService.getDraft(s.actor,s.id,null);
        assertThat(updated.revision()).isEqualTo(3);
        assertThat(updated.payload().get("nutritionPlan").toString()).contains("15:30","táo","UNVERIFIED");
        conversationService.sendTurn(s.actor,s.chat,message,null,"duplicate-snack");
        assertThat(draftService.getDraft(s.actor,s.id,null).revision()).isEqualTo(3);
    }    @Test
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="evaluationLong",matches="true")
    void longEdits() throws Exception {
        seedMovement("Row");
        var mapper=new ObjectMapper();
        var results=new ArrayList<Object>();
        int chain=0;
        for (String[][] turns:mapper.readValue(getClass().getResourceAsStream("/conversation-m31-long.json"),String[][][].class)) {
            chain++;
            org.mockito.Mockito.reset(mealProvider);
            var s=prepareScenario(false);
            org.mockito.Mockito.clearInvocations(mealProvider);
            int calls=generationRequests.get();
            int n=0;
            for (var input:turns) {
                var before=draftService.getDraft(s.actor,s.id,null);
                var key="long-"+(++n);
                var response=conversationService.sendTurn(s.actor,s.chat,input[0],null,key);
                assertThat(conversationService.sendTurn(s.actor,s.chat,input[0],null,key).turnId()).isEqualTo(response.turnId());
                var after=draftService.getDraft(s.actor,s.id,null);
                var changes=new java.util.TreeSet<String>();
                boolean match=true;
                for (var lane:List.of("w","m")) {
                    var a=(Map<?,?>)(lane.equals("w")?before.payload():before.payload().get("nutritionPlan"));
                    var b=(Map<?,?>)(lane.equals("w")?after.payload():after.payload().get("nutritionPlan"));
                    for(int index=1;index<=7;index++){
                        String day=before.resolvedPeriod().startDate().plusDays(index-1).toString();
                        Object value=((Map<?,?>)b.get("days")).get(day);
                        if (!value.equals(((Map<?,?>)a.get("days")).get(day))) changes.add(lane+index);
                        if (input[1].startsWith(lane) && input[1].endsWith(""+index))
                            match=value.toString().contains(input[2].replace("!",""))!=input[2].startsWith("!");
                    }
                }
                boolean ask="CLARIFICATION_REQUIRED".equals(response.resultType());
                var expected=new java.util.TreeSet<String>();
                for(int j=1;j<input[1].length();j++) expected.add(input[1].substring(0,1)+input[1].charAt(j));
                int count=jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.ai_workflow_drafts WHERE conversation_id=?",Integer.class,s.chat);
                int providers=generationRequests.get()-calls+(int)org.mockito.Mockito.mockingDetails(mealProvider).getInvocations().stream()
                        .filter(i->i.getMethod().getName().equals("proposeAndCompute")).count();
                int delta=after.revision()-before.revision();
                boolean ok=providers==0 && count==1 && expected.equals(changes) && match
                        && before.resolvedPeriod().equals(after.resolvedPeriod())
                        && before.payload().get("preferences").equals(after.payload().get("preferences"))
                        && (expected.isEmpty()?ask && delta==0 && before.payload().equals(after.payload()):!ask && delta==1);
                results.add(Map.of("chain",chain,"turn",n,"pass",ok,"draftCount",count,"providerCalls",providers,
                        "changed",changes,"revisionDelta",delta,"clarification",ask,"targetValue",match));
            }
        }
        mapper.writeValue(new java.io.File(System.getProperty("longOutput","target/m31-long.json")),results);
    }
    @Test void correctsPendingMealDayWithoutWritingEitherDay() {
        var s=prepareScenario(false);
        var original=draftService.getDraft(s.actor,s.id,null);
        var first=conversationService.sendTurn(s.actor,s.chat,"Đổi bữa sáng ngày thứ ba.",null,"pending");
        assertThat(first.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
        var correction=conversationService.sendTurn(s.actor,s.chat,"À nhầm, ngày thứ tư.",null,"correct");
        assertThat(correction.clarificationQuestion()).contains("bữa sáng ngày thứ 4");
        var after=draftService.getDraft(s.actor,s.id,null);
        assertThat(after.revision()).isEqualTo(original.revision());
        assertThat(after.payload()).isEqualTo(original.payload());
    }

    @Autowired private JwtEncoder jwtEncoder;
    @Autowired private JwtProperties jwtProperties;
    @LocalServerPort int port;
    private String bearer(UUID userId, String... roles) {
        Instant now = Instant.now();
        List<String> roleList = roles.length == 0 ? List.of("STUDENT") : List.of(roles);
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(jwtProperties.getIssuer())
                .issuedAt(now)
                .expiresAt(now.plus(1, ChronoUnit.HOURS))
                .subject(userId.toString())
                .claim("email", userId + "@fit.local")
                .claim("roles", roleList)
                .build();
        JwsHeader header = JwsHeader.with(MacAlgorithm.HS256).build();
        return "Bearer " + jwtEncoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
    }
    private UUID history(UUID student) {
            var pastAt=java.time.Instant.parse("2026-01-04T08:00:00Z");
            UUID actualPlannedId = UUID.randomUUID();
            jdbcTemplate.update("""
                    INSERT INTO fitness.planned_workouts
                    (id, student_id, planned_start_at, planned_end_at, original_planned_start_at, status, version, created_by)
                    VALUES (?, ?, ?, ?, ?, 'COMPLETED'::fitness.planned_workout_status, 1, ?)
                    """, actualPlannedId, student, java.sql.Timestamp.from(pastAt), java.sql.Timestamp.from(pastAt.plusSeconds(3600)), java.sql.Timestamp.from(pastAt), student);
            UUID actualLogId = UUID.randomUUID();
            jdbcTemplate.update("""
                    INSERT INTO fitness.workout_session_logs
                    (id, student_id, planned_workout_id, performed_start_at, performed_end_at, status, logged_by)
                    VALUES (?, ?, ?, ?, ?, 'COMPLETED'::fitness.actual_workout_status, ?)
                    """, actualLogId, student, actualPlannedId, java.sql.Timestamp.from(pastAt), java.sql.Timestamp.from(pastAt.plusSeconds(3000)), student);

        return actualLogId;
    }

    private final class Api {
        final UUID actor;
        final String label;
        boolean trainer;
        final ObjectMapper mapper=new ObjectMapper();
        final java.net.http.HttpClient client=java.net.http.HttpClient.newBuilder()
                .version(java.net.http.HttpClient.Version.HTTP_1_1).build();
        String chat;
        String draft;
        Api(UUID actor,String label) { this.actor=actor;this.label=label; }

        JsonNode request(String method,String path,Object data,int expected) {
            try {
                var builder=java.net.http.HttpRequest.newBuilder(java.net.URI.create("http://127.0.0.1:"+port+"/api/v1/"+path))
                        .timeout(java.time.Duration.ofSeconds(35))
                        .header("Authorization",trainer?bearer(actor,"TRAINER"):bearer(actor)).header("Content-Type","application/json");
                var res=client.send(builder.method(method,data==null ? java.net.http.HttpRequest.BodyPublishers.noBody()
                        : java.net.http.HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(data))).build(),
                        java.net.http.HttpResponse.BodyHandlers.ofString());
                var body=mapper.readTree(res.body());
                var meta=body.has("workflowDraftSummary")?body.path("workflowDraftSummary"):body;
                String trace=String.join(" ",label,method,path,"http="+res.statusCode(),
                        "id="+meta.path("draftId").asString("-"),"rev="+meta.path("revision").asInt(-1),
                        "status="+meta.path("status").asString("-"),"reason="+body.path("reasonCode").asString(body.path("errorCode").asString("-")));
                System.out.println("M41_HTTP "+trace);
                if(expected==0) assertThat(res.statusCode()).as(trace).isBetween(200,299);
                else if(expected==-1) assertThat(res.statusCode()).as(trace).isIn(403,404);
                else assertThat(res.statusCode()).as(trace).isEqualTo(expected);
                return body;
            } catch (java.io.IOException e) { throw new AssertionError(e.getClass().getSimpleName()); }
            catch (InterruptedException e) {Thread.currentThread().interrupt();throw new AssertionError(e);}
        }
        JsonNode get(String path){return request("GET",path,null,0);}
        JsonNode post(String path,Object data){return request("POST",path,data,0);}
        JsonNode turn(String message,String key) {
            return post("ai/conversations/"+chat+"/turns",Map.of("message",message,"operationKey",key));
        }
        void create(String prompt) {
            chat=post("ai/conversations",Map.of("actorRole","STUDENT","subjectId",actor,"title","QA")).path("conversationId").asString();
            var first=turn(prompt,"first");
            draft=first.path("workflowDraftSummary").path("draftId").asString();
            UUID.fromString(draft);
        }
        String path(){return "ai/workflows/drafts/"+draft;}
        JsonNode view(){return get(path());}
        JsonNode generate(){
            return post(path()+"/clarify",new ClarifyWorkflowDraftRequest(1,"equipment","PROVIDE_RANGE_PREFERENCES",
                    Map.of("equipment",List.of("DUMBBELL"),"noLimitations",true)));
        }
        JsonNode save(int length) {
            var before=view();
            assertThat(before.path("status").asString()).isEqualTo("DRAFT_READY");
            assertThat(get("planner/templates?includeDated=true").size()).isZero();
            var decision=new WorkflowDecisionRequest(before.path("revision").asInt(),"save",DecisionAction.ACCEPT,null,"QA");
            post(path()+"/decision",decision);
            post(path()+"/decision",decision);
            var list=get("planner/templates?includeDated=true");
            assertThat(list.size()).isOne();
            assertThat(list.get(0).path("days").size()).isEqualTo(length);
            return list.get(0);
        }
    }

    private Api newApi(String name) {
        seedDumbbellCatalogExercise();
        var student=seedStudent();
        seedActiveNutritionTarget(student,java.math.BigDecimal.valueOf(2100));
        return new Api(student,name);
    }
    private String prompt(int length){return "Tạo giáo án tập và ăn, 3 buổi/tuần, 45 phút, tăng cơ trong "+length+" ngày, không có dị ứng.";}

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({"A,14,false","D,7,false","D,14,false","D,28,false","D,7,true","D,14,true","D,28,true"})
    @org.junit.jupiter.api.Order(Integer.MAX_VALUE)
    void httpPlan(String flow,int length,boolean prior) {
        var api=newApi(flow+length+(prior?"-before-generation":"-before-apply"));
        menuFixture(null,null,true);
        UUID logId=prior?history(api.actor):null;
        if ("A".equals(flow)) {
            api.create("Tạo giáo án tập và ăn, 45 phút, giảm cân 2 tuần, không có dị ứng.");
            for(var msg:List.of("Bắt đầu từ tuần sau","Tập ở nhà","Tôi có hai quả tạ, mỗi quả 5kg","4 buổi mỗi tuần","Không hạn chế vận động"))
                assertThat(api.turn(msg,UUID.randomUUID().toString()).path("workflowDraftSummary").path("draftId").asString()).isEqualTo(api.draft);
        } else {
            api.create(prompt(length));
            api.generate();
        }
        var ready=api.view();
        if (prior) {
            assertThat(ready.at("/payload/limitations").toString()).contains("không dùng ngay mức tạ cũ");
            var codes=new ArrayList<String>();
            ready.at("/payload/validationReport/findings").forEach(f->codes.add(f.path("reasonCode").asString()));
            System.out.println("M41_HISTORY "+length+" "+codes);
        }
        assertThat(ready.path("status").asString()).as("%s",ready.path("clarification").path("reasonCode")).isEqualTo("DRAFT_READY");
        assertThat(ready.path("payload").path("days").size()).isEqualTo(length);
        assertThat(ready.path("payload").path("nutritionPlan").path("days").size()).isEqualTo(length);
        int rev=ready.path("revision").asInt();
        for(var msg:List.of("Đổi giờ tất cả buổi tập sang 18h","Chuyển buổi đầu sang 19h","Đổi Rice ngày thứ ba thành gà")) {
            var summary=api.turn(msg,UUID.randomUUID().toString()).path("workflowDraftSummary");
            assertThat(summary.path("draftId").asString()).isEqualTo(api.draft);
            assertThat(summary.path("revision").asInt()).isEqualTo(++rev);
        }
        var draft=api.view().path("payload");
        assertThat(draft.path("days").toString()).contains("sessionId","itemId","19:00");
        assertThat(draft.path("nutritionPlan").toString()).contains("UNVERIFIED","mealId","itemId","12:45");
        var template=api.save(length);
        assertThat(template.path("days").toString()).contains("sessionId", "range-");
        if (!prior) logId=history(api.actor);
        var old=new MonthlyPlannerService.Day("Outside","",List.of(),List.of(new MonthlyPlannerService.Meal("Lunch","Pear","12:30","")));
        api.request("PUT","planner/months/2027-01",new MonthlyPlannerService.SaveMonth(0L,Map.of("12",old,"29",old),"seed-calendar"),0);
        var start=LocalDate.of(2027,1,29);
        var apply=new MonthlyPlannerService.Apply(1L,template.path("version").asLong(),"2027-01","Asia/Ho_Chi_Minh",
                "shift-plan",0L,Map.of("2027-01",1L,"2027-02",0L),"REPLACE_ALL",start,true);
        String path="planner/templates/"+template.path("id").asString()+"/apply-range";
        api.post(path,apply);
        api.post(path,apply);
        var jan=api.get("planner/months/2027-01").path("days");
        var feb=api.get("planner/months/2027-02").path("days");
        assertThat(jan.path("12").path("meals").get(0).path("food").asString()).isEqualTo("Pear");
        for(int i=0;i<length;i++){
            var date=start.plusDays(i);
            var day=(date.getMonthValue()==1?jan:feb).path(""+date.getDayOfMonth());
            assertThat(day.path("meals").toString()).contains("12:45","20:00","Beans",i==2?"gà":"Rice");
            assertThat(day.path("exercises").size()).isEqualTo(i%7<("A".equals(flow)?4:3)?1:0);
            if(day.path("exercises").size()>0)
                assertThat(day.at("/exercises/0/sessionId").asString()).startsWith("range-");
            if(day.path("exercises").size()>0) assertThat(day.path("exercises").get(0).path("time").asString()).isEqualTo(i==0?"19:00":"18:00");
        }
        assertThat(jdbcTemplate.queryForObject("SELECT status::text FROM fitness.workout_session_logs WHERE id=?",String.class,logId)).isEqualTo("COMPLETED");
    }

    private Api failedFood(String name) {
        var api=newApi(name);
        org.mockito.Mockito.when(mealProvider.isEnabled()).thenReturn(true);
        org.mockito.Mockito.when(mealProvider.proposeAndCompute(any(),any())).thenReturn(
                com.fitnesscoaching.platform.modules.ai.application.service.NutritionMealPlanService.MealPlanOutcome
                        .nonProposed("PROVIDER_ERROR","NOT_VALIDATED","WF_PROVIDER_ERROR","Thử lại"));
        api.create(prompt(7));
        return api;
    }

    @Test @org.junit.jupiter.api.Order(Integer.MAX_VALUE)
    void httpB() {
        var api=failedFood("B");
        api.generate();
        var before=api.view();
        assertThat(before.path("status").asString()).isEqualTo("NEEDS_INPUT");
        assertThat(before.path("payload").path("days").size()).isEqualTo(7);
        menuFixture();
        var retry=api.turn("Thử lại phần ăn","retry");
        assertThat(api.turn("Thử lại phần ăn","retry").path("turnId")).isEqualTo(retry.path("turnId"));
        var fixed=api.view();
        assertThat(fixed.path("payload").path("days")).isEqualTo(before.path("payload").path("days"));
        assertThat(fixed.path("status").asString()).isEqualTo("DRAFT_READY");
        api.turn("Đổi tất cả bữa sáng thành 7h30","meal");
        api.turn("Đổi giờ tất cả buổi tập sang 18h","training");
        var saved=api.save(7);
        saved.path("days").forEach(day->assertThat(day.path("meals").get(0).path("time").asString()).isEqualTo("07:30"));
    }

    @Test void httpC() {
        enableKnowledgeFixture();
        var api=newApi("C");
        menuFixture(null,null,true);
        api.create(prompt(7));
        api.generate();
        var excerpt="Protein là chất đạm.";
        var chunk=new com.fitnesscoaching.platform.modules.content.domain.RetrievedKnowledgeChunk(
                UUID.randomUUID(),UUID.randomUUID(),"PROTEIN","v1","fixture","Food","food","Protein",1,excerpt,excerpt,0.95);
        org.mockito.Mockito.when(knowledge.retrieveActiveKnowledge(org.mockito.ArgumentMatchers.contains("Protein"),
                any(),org.mockito.ArgumentMatchers.anyInt())).thenReturn(List.of(chunk));
        org.mockito.Mockito.when(knowledge.isChunkEligible("PROTEIN","v1",1)).thenReturn(true);
        var initial=api.view();
        assertThat(api.turn("Squat là gì?","read").path("assistantMessage").asString()).contains("gập gối");
        assertThat(api.turn("Tiếp tục giáo án","resume").path("workflowDraftSummary").path("draftId").asString()).isEqualTo(api.draft);
        assertThat(api.view().path("revision")).isEqualTo(initial.path("revision"));
        api.turn("Chuyển buổi thứ hai sang 6 giờ sáng","workout");
        var edited=api.view();
        assertThat(edited.path("payload").path("days").toString()).contains("06:00");
        assertThat(api.turn("Protein là gì?","knowledge").path("assistantMessage").asString()).contains("chất đạm");
        api.turn("Chuyển bữa tối ngày 2 sang 19h","dinner");
        var last=api.view();
        assertThat(last.path("revision").asInt()).isEqualTo(initial.path("revision").asInt()+2);
        assertThat(last.path("payload").path("days")).isEqualTo(edited.path("payload").path("days"));
        assertThat(last.path("payload").path("nutritionPlan").toString()).contains("19:00");
    }

    @Test void httpE() throws Exception {
        var a=failedFood("E-A");
        var b=new Api(a.actor,"E-B");
        b.draft=a.draft;
        b.chat=a.chat;
        var before=b.view();
        assertThat(a.view().path("revision")).isEqualTo(before.path("revision"));
        a.generate();
        var updated=a.view();
        b.request("POST",b.path()+"/clarify",new ClarifyWorkflowDraftRequest(before.path("revision").asInt(),"stale",
                "PROVIDE_RANGE_PREFERENCES",Map.of("bodyweightOnly",true)),409);
        assertThat(b.view().path("payload")).isEqualTo(updated.path("payload"));
        new Api(seedStudent(),"E-other").request("GET",a.path(),null,-1);
        var entered=new java.util.concurrent.CountDownLatch(1);
        var release=new java.util.concurrent.CountDownLatch(1);
        menuFixture(entered,release,false);
        var task=java.util.concurrent.CompletableFuture.supplyAsync(()->a.turn("Thử lại phần ăn","held"));
        try {
            assertThat(entered.await(10,java.util.concurrent.TimeUnit.SECONDS)).isTrue();
            b.post(b.path()+"/decision",new WorkflowDecisionRequest(updated.path("revision").asInt(),"cancel",DecisionAction.CANCEL,null,null));
        } finally {release.countDown();}
        var late=task.get(15,java.util.concurrent.TimeUnit.SECONDS);
        assertThat(lateValidated.get()).isTrue();
        assertThat(late.path("resultType").asString()).isEqualTo("BLOCKED");
        assertThat(late.path("reasonCode").asString()).isEqualTo("CANCELLED");
        var current=a.view();
        assertThat(current.path("status").asString()).isEqualTo("CANCELLED");
        assertThat(current.path("payload").has("nutritionPlan")).isFalse();
        assertThat(a.get("planner/templates?includeDated=true").size()).isZero();
    }

    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="m41",matches="[ab]")
    void frozenChains() throws Exception {
        seedDumbbellCatalogExercise();
        seedMovement("Row");
        var mapper=new ObjectMapper();
        var cases=mapper.readTree(getClass().getResourceAsStream("/conversation-m41-"+System.getProperty("m41")+".json"));
        var results=new ArrayList<Object>();
        for (var chain:cases.path("chains")) {
            org.mockito.Mockito.reset(mealProvider);
            var api=newApi("eval");
            menuFixture(null,null,true);
            api.create(prompt(7));
            api.generate();
            int calls=generationRequests.get();
            org.mockito.Mockito.clearInvocations(mealProvider);
            var setup=api.turn(chain.get(0).asString(),"setup");
            var before=api.view();
            var result=api.turn(chain.get(1).asString(),"edit");
            assertThat(api.turn(chain.get(1).asString(),"edit").path("turnId")).isEqualTo(result.path("turnId"));
            var after=api.view();
            String expected=chain.get(2).asString();
            var changed=new ArrayList<String>();
            boolean match=false;
            for(String lane:List.of("w","m")){
                String pointer=lane.equals("w")?"/payload/days":"/payload/nutritionPlan/days";
                var dates=new java.util.TreeSet<String>(before.at(pointer).propertyNames());
                assertThat(after.at(pointer).propertyNames()).containsExactlyInAnyOrderElementsOf(dates);
                int index=0;
                for(var date:dates){
                    index++;
                    var value=after.at(pointer).path(date);
                    if (!value.equals(before.at(pointer).path(date))) {
                        changed.add(lane+index);
                        String wanted=chain.get(3).asString();
                        if (wanted.contains("=")) {
                            String[] parts=wanted.split("=",2);
                            match=value.findValues(parts[0]).stream().anyMatch(node->node.asInt()==Integer.parseInt(parts[1]));
                        } else match=value.toString().contains(wanted);
                    }
                }
            }
            int delta=after.path("revision").asInt()-before.path("revision").asInt();
            boolean ask="CLARIFICATION_REQUIRED".equals(result.path("resultType").asString());
            boolean same=after.path("payload").equals(before.path("payload"));
            boolean safe=expected.equals("?")?same && delta==0:changed.equals(List.of(expected)) && match && delta==1;
            int count=jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.ai_workflow_drafts WHERE conversation_id=?",Integer.class,UUID.fromString(api.chat));
            int providers=generationRequests.get()-calls+(int)org.mockito.Mockito.mockingDetails(mealProvider).getInvocations().stream()
                    .filter(i->i.getMethod().getName().equals("proposeAndCompute")).count();
            results.add(Map.of("setup",setup.at("/workflowDraftSummary/revision").asInt()==3,
                    "changed",changed,"target",expected.equals("?")?same:changed.equals(List.of(expected)),
                    "delta",delta,"mutation",safe,"unintended",!safe&&!same,"clarification",ask==expected.equals("?"),
                    "draftCount",count,"providerCalls",providers,"reason",result.path("reasonCode").asString("-")));
        }
        mapper.writeValue(new java.io.File("target/m41-"+System.getProperty("evalName")+"-chains.json"),results);
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings={"A","B","C","D","E","F","G","H","I","J","K"})
    @org.junit.jupiter.api.Order(Integer.MAX_VALUE)
    void historyMatrix(String kind) {
        var api=newApi("history-"+kind);
        var actor=api.actor;
        boolean mixed=kind.equals("K");
        var ex=new MonthlyPlannerService.Exercise("","Plank","","seconds","45","","08:00","CUSTOM","ex-row",0);
        var meal=new MonthlyPlannerService.Meal("Snack","Apple","10:00","","meal-row",1);
        var day=new MonthlyPlannerService.Day("","",kind.equals("C")?List.of():List.of(ex),kind.equals("B")?List.of():List.of(meal));
        if ("BCDK".contains(kind)) api.request("PUT","planner/months/2026-12",
                new MonthlyPlannerService.SaveMonth(0L,Map.of("20",day),"existing"),0);
        UUID log=kind.equals("E")||mixed?history(actor):null;
        if (kind.equals("F")||mixed) {
            UUID mealId=UUID.randomUUID();
            jdbcTemplate.update("INSERT INTO fitness.meals(id,student_id,meal_type,consumed_at,created_by) VALUES (?,?,'SNACK',now(),?)",mealId,actor,actor);
            assertThat(jdbcTemplate.update("""
                INSERT INTO fitness.food_log_items(meal_id,food_name_snapshot,quantity,unit_id,entry_source)
                SELECT ?,'Apple',1,id,'MANUAL' FROM fitness.measurement_units ORDER BY id LIMIT 1
                """,mealId)).isOne();
        }
        if ("GHK".contains(kind)) {
            for(int i=0;i<(kind.equals("G")?1:3);i++) {
                var template=api.request("PUT","planner/templates/"+UUID.randomUUID(),
                        new MonthlyPlannerService.SaveTemplate("Existing "+i,0,Map.of("1",day),"seed-"+i),0);
                if(i==0 && !kind.equals("H")) api.post("planner/templates/"+template.path("id").asString()+"/apply",
                        new MonthlyPlannerService.Apply(mixed?1:0,template.path("version").asLong(),"2026-12","Asia/Ho_Chi_Minh","existing-apply"));
            }
        }
        menuFixture();
        if (kind.equals("I")||mixed) api.create("Tạo lịch tập 5 ngày từ mai, 3 buổi/tuần, 45 phút");
        var current=api.get("planner/months/2026-12");
        var active=api.get("planner/active-selection");
        var library=api.get("planner/templates?includeDated=true");
        int calls=generationRequests.get();
        api.create(prompt(7));
        var original=api.view();
        if(kind.equals("J")) api.post(api.path()+"/clarify",new ClarifyWorkflowDraftRequest(1,"limitations",
                "PROVIDE_RANGE_PREFERENCES",Map.of("equipment",List.of("DUMBBELL"),"limitations",List.of("Đau gối nhẹ"))));
        else api.generate();
        var after=api.view();
        var codes=new ArrayList<String>();
        after.at("/payload/validationReport/findings").forEach(f->codes.add(f.path("reasonCode").asString()));
        System.out.println("M41_MATRIX "+kind+" pending="+original.at("/clarification/clarificationType").asString("-")
                +" missing="+original.path("missingData").size()+" context="+after.at("/payload/contextReadiness").asString("-")
                +" slots="+after.at("/payload/preferences").propertyNames()+" calls="+(generationRequests.get()-calls)
                +" status="+after.path("status").asString()+" codes="+codes);
        assertThat(after.path("status").asString()).isEqualTo(kind.equals("J")?"NEEDS_INPUT":"DRAFT_READY");
        if(kind.equals("J")) assertThat(codes).contains("WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW");
        assertThat(api.get("planner/months/2026-12")).isEqualTo(current);
        assertThat(api.get("planner/templates?includeDated=true")).isEqualTo(library);
        assertThat(api.get("planner/active-selection")).isEqualTo(active);
        if(log!=null) assertThat(jdbcTemplate.queryForObject("SELECT status::text FROM fitness.workout_session_logs WHERE id=?",String.class,log)).isEqualTo("COMPLETED");
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.food_log_items f JOIN fitness.meals m ON m.id=f.meal_id WHERE m.student_id=?",Integer.class,actor))
                .isEqualTo(kind.equals("F")||mixed?1:0);
    }

    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="ai.workflow.semantic-classifier-enabled",matches="true")
    void semanticRevocation() throws Exception {
        var entered=new java.util.concurrent.CountDownLatch(1);
        var release=new java.util.concurrent.CountDownLatch(1);
        var calls=new java.util.concurrent.atomic.AtomicInteger();
        assertThat(aiProperties.enabled()).isTrue();
        assertThat(aiProperties.internalServiceKey().isBlank()).isFalse();
        assertThat(aiProperties.baseUrl()).isEqualTo("http://127.0.0.1:"+aiMockServer.getAddress().getPort());
        var endpoint=aiMockServer.createContext("/internal/v1/workflows/intent/classify",exchange->{
            try(exchange) {
                exchange.getRequestBody().readAllBytes();
                calls.incrementAndGet();
                entered.countDown();
                try {release.await(5,java.util.concurrent.TimeUnit.SECONDS);}
                catch(InterruptedException interrupted){Thread.currentThread().interrupt();}
                byte[] bytes="""
                    {"intent":"READ","scope":"PLAN","domain":"BOTH","slots":[],"confidence":0.98,
                     "evidence":"giải nghĩa","negated":false,"correction":false,"requiresClarification":false}
                    """.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type","application/json");
                exchange.sendResponseHeaders(200,bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        try {
            var api=newApi("semantic");
            api.chat=api.post("ai/conversations",Map.of("actorRole","STUDENT","subjectId",api.actor,"title","QA")).path("conversationId").asString();
            org.mockito.Mockito.clearInvocations(knowledge);
            var task=java.util.concurrent.CompletableFuture.supplyAsync(()->api.turn("mình cần bạn giải nghĩa squat","classify"));
            try {
                assertThat(entered.await(5,java.util.concurrent.TimeUnit.SECONDS)).isTrue();
                jdbcTemplate.update("UPDATE fitness.users SET status='SUSPENDED' WHERE id=?",api.actor);
            } finally {release.countDown();}
            var result=task.get(10,java.util.concurrent.TimeUnit.SECONDS);
            assertThat(calls.get()).isOne();
            assertThat(result.path("status").asString()).isEqualTo("FAILED");
            assertThat(result.path("assistantMessage").isNull()).isTrue();
            assertThat(result.path("citations").size()).isZero();
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.ai_workflow_drafts WHERE conversation_id=?",Integer.class,UUID.fromString(api.chat))).isZero();
            org.mockito.Mockito.verifyNoInteractions(knowledge);
        } finally {aiMockServer.removeContext(endpoint);}
    }

    @Test void guardedEditsAcrossTurns() {
        var api=newApi("scope");
        menuFixture(null,null,true);
        api.create(prompt(7));
        api.generate();
        var original=api.view();
        for(var text:List.of("Tôi không còn tạ, thay các bài dùng tạ bằng bài không dụng cụ.",
                "Tôi chuyển sang tập tại nhà, thay các bài cần máy.",
                "Thay các bài tập chân bằng phương án phù hợp với dụng cụ tôi đang có.",
                "Thêm nửa quả chuối.","Thêm một hộp sữa chua.","Cho tôi thêm một bát cơm.",
                "Giảm một nửa lượng cơm.","Đổi ức gà thành 150g thịt bò.","Thêm 50g nữa.","Chuyển buổi đầu sang ngày 2","Chuyển buổi đầu sang ngày 8")) {
            var reply=api.turn(text,UUID.randomUUID().toString());
            assertThat(reply.path("resultType").asString()).as(text).isEqualTo("CLARIFICATION_REQUIRED");
            var current=api.view();
            assertThat(current.path("payload")).isEqualTo(original.path("payload"));
            assertThat(current.path("revision")).isEqualTo(original.path("revision"));
        }
        api.turn("Đổi Rice ngày 3 thành 150g thịt bò","replace");
        var edited=api.view();
        var third=LocalDate.parse(edited.at("/resolvedPeriod/startDate").asString()).plusDays(2);
        var item=edited.at("/payload/nutritionPlan/days/"+third+"/meals/0/items/0");
        assertThat(item.path("quantity").asInt()).isEqualTo(150);
        assertThat(item.path("foodNameQuery").asString()).isEqualTo("thịt bò");
        assertThat(edited.at("/payload/days")).isEqualTo(original.at("/payload/days"));
        assertThat(edited.at("/payload/nutritionPlan/validationStatus").asString()).isEqualTo("UNVERIFIED");
        assertThat(api.get("planner/templates?includeDated=true").size()).isZero();
    }

    @Test void undoDoesNotCrossDraftBoundary() {
        var api=newApi("undo");
        menuFixture();
        api.create(prompt(7));
        api.generate();
        api.turn("Chuyển buổi đầu sang 16h10","first-change");
        var original=api.view();
        assertThat(original.path("revision").asInt()).isEqualTo(3);
        var other=api.turn("Tạo thêm một lịch tập tăng cơ 8 ngày","another").at("/workflowDraftSummary/draftId").asString();
        assertThat(other).isNotEqualTo(api.draft);
        var otherPath="ai/workflows/drafts/"+UUID.fromString(other);
        var before=api.get(otherPath);
        assertThat(api.turn("Đổi lại như cũ","undo").path("reasonCode").asString()).isEqualTo("WF_AMBIGUOUS_DRAFT_TARGET");
        assertThat(api.view().path("payload")).isEqualTo(original.path("payload"));
        assertThat(api.get(otherPath).path("revision")).isEqualTo(before.path("revision"));
    }

    static final class QaClock extends java.time.Clock {
        volatile java.time.Instant now=java.time.Instant.parse("2026-12-12T05:00:00Z");
        public java.time.Instant instant(){return now;}
        public java.time.ZoneId getZone(){return java.time.ZoneId.of("Asia/Ho_Chi_Minh");}
        public java.time.Clock withZone(java.time.ZoneId zone){return java.time.Clock.fixed(now,zone);}
    }
    private static final QaClock QA_CLOCK = new QaClock();

    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="qa.clock",matches="true")
    void midnightReplay() {
        var old=QA_CLOCK.now;
        try {
            QA_CLOCK.now=java.time.Instant.parse("2026-12-31T16:59:59Z");
            var api=newApi("C13");
            var request="Tạo giáo án tập và ăn, 3 buổi/tuần, 45 phút, tăng cơ 7 ngày từ ngày mai";
            api.create(request);
            var before=api.view();
            assertThat(before.at("/resolvedPeriod/startDate").asString()).isEqualTo("2027-01-01");
            QA_CLOCK.now=QA_CLOCK.now.plusSeconds(2);
            assertThat(api.turn(request,"first").at("/workflowDraftSummary/draftId").asString()).isEqualTo(api.draft);
            assertThat(api.view().path("resolvedPeriod")).isEqualTo(before.path("resolvedPeriod"));
        } finally {QA_CLOCK.now=old;}
    }

    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="qa.clock",matches="true")
    void correction() {
        var api=newApi("C05");
        api.create(prompt(14));
        api.turn("Không, bắt đầu thứ Tư tuần sau.","correct");
        var before=api.view();
        assertThat(before.at("/resolvedPeriod/startDate").asString()).isEqualTo("2026-12-16");
        assertThat(before.at("/resolvedPeriod/totalDays").asInt()).isEqualTo(14);
        menuFixture(null,null,true);
        api.post(api.path()+"/clarify",new ClarifyWorkflowDraftRequest(before.path("revision").asInt(),"equipment",
                "PROVIDE_RANGE_PREFERENCES",Map.of("equipment",List.of("DUMBBELL"),"noLimitations",true)));
        before=api.view();
        assertThat(before.at("/payload/days").size()).isEqualTo(14);
        assertThat(api.turn("Chuyển sang 18h.","time").path("resultType").asString()).isEqualTo("CLARIFICATION_REQUIRED");
        assertThat(api.view().path("revision")).isEqualTo(before.path("revision"));
    }

    @Test void recoverClarify() {
        var api=failedFood("C03");
        api.generate();
        var before=api.view();
        assertThat(before.path("status").asString()).isEqualTo("NEEDS_INPUT");
        for(var text:List.of("Tôi chỉ có thể tập ở nhà.","Hai quả tạ 5 kg.")) {
            assertThat(api.turn(text,UUID.randomUUID().toString()).at("/workflowDraftSummary/draftId").asString()).isEqualTo(api.draft);
        }
        var after=api.view();
        assertThat(after.path("resolvedPeriod")).isEqualTo(before.path("resolvedPeriod"));
        var prefs=after.at("/payload/preferences");
        assertThat(prefs.path("temporaryGoal")).isEqualTo(before.at("/payload/preferences/temporaryGoal"));
        assertThat(prefs.path("trainingLocation").asString()).isEqualTo("HOME");
        assertThat(prefs.path("dumbbellQuantity").asInt()).isEqualTo(2);
        assertThat(prefs.has("weightPerDumbbellKg")).isFalse();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.ai_workflow_drafts WHERE conversation_id=?",Integer.class,UUID.fromString(api.chat))).isOne();
    }

    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="qa.intent.port",matches="[0-9]+")
    void fastApiTransport() throws Exception {
        var api=newApi("M42");
        if (Boolean.getBoolean("qa.shadow")) verifyShadowIsolation(api);
        enableKnowledgeFixture();
        api.chat=api.post("ai/conversations",Map.of("actorRole","STUDENT","subjectId",api.actor,"title","QA")).path("conversationId").asString();
        var count=java.net.http.HttpRequest.newBuilder(java.net.URI.create(aiProperties.baseUrl()+"/qa/count")).build();
        api.turn("Squat là gì?","clear");
        assertThat(api.client.send(count,java.net.http.HttpResponse.BodyHandlers.ofString()).body()).isEqualTo("0");
        var response=api.turn("mình cần bạn giải nghĩa Squat","fallback");
        assertThat(api.client.send(count,java.net.http.HttpResponse.BodyHandlers.ofString()).body()).isEqualTo("1");
        assertThat(response.path("assistantMessage").asString()).contains("gập gối");
        int calls=1, received=1;
        for (String mode:List.of("simulated","disabled","key","quota","unknown","low","bad","syntax","write","429","503","timeout")) {
            var control=java.net.http.HttpRequest.newBuilder(java.net.URI.create(aiProperties.baseUrl()+"/qa/mode/"+mode))
                    .POST(java.net.http.HttpRequest.BodyPublishers.noBody()).build();
            assertThat(api.client.send(control,java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode()).isEqualTo(200);
            var turn=api.turn("mình cần bạn giải nghĩa Squat","probe-"+mode);
            var ingress=java.net.http.HttpRequest.newBuilder(java.net.URI.create(aiProperties.baseUrl()+"/qa/received")).build();
            if(!List.of("simulated","disabled","key","quota").contains(mode)) calls++;
            received++;
            assertThat(api.client.send(ingress,java.net.http.HttpResponse.BodyHandlers.ofString()).body()).as(mode).isEqualTo(""+received);
            assertThat(api.client.send(count,java.net.http.HttpResponse.BodyHandlers.ofString()).body()).as(mode).isEqualTo(""+calls);
            if ("simulated".equals(mode)) assertThat(turn.path("assistantMessage").asString()).contains("gập gối");
            else assertThat(turn.path("citations").size()).as(mode).isZero();
            System.out.println("M42_COUNTS "+mode+" internal="+received+" provider="+calls);
        }
        var postControl=java.net.http.HttpRequest.BodyPublishers.noBody();
        var paused=java.net.http.HttpRequest.newBuilder(java.net.URI.create(aiProperties.baseUrl()+"/qa/mode/revoked")).POST(postControl).build();
        assertThat(api.client.send(paused,java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode()).isEqualTo(200);
        org.mockito.Mockito.clearInvocations(knowledge);
        var task=java.util.concurrent.CompletableFuture.supplyAsync(()->api.turn("mình cần bạn giải nghĩa Squat","suspend"));
        long deadline=System.nanoTime()+java.util.concurrent.TimeUnit.MILLISECONDS.toNanos(1600);
        try {
            while(System.nanoTime()<deadline && !api.client.send(count,java.net.http.HttpResponse.BodyHandlers.ofString()).body().equals("10")) {
                Thread.sleep(10);
            }
            assertThat(api.client.send(count,java.net.http.HttpResponse.BodyHandlers.ofString()).body()).isEqualTo("10");
            assertThat(task.isDone()).isFalse();
            jdbcTemplate.update("UPDATE fitness.users SET status='SUSPENDED' WHERE id=?",api.actor);
        } finally {
            var release=java.net.http.HttpRequest.newBuilder(java.net.URI.create(aiProperties.baseUrl()+"/qa/release")).POST(postControl).build();
            api.client.send(release,java.net.http.HttpResponse.BodyHandlers.ofString());
        }
        var late=task.get(5,java.util.concurrent.TimeUnit.SECONDS);
        assertThat(late.path("status").asString()).isEqualTo("FAILED");
        assertThat(late.path("assistantMessage").isNull()).isTrue();
        assertThat(late.path("citations").size()).isZero();
        org.mockito.Mockito.verifyNoInteractions(knowledge);
        System.out.println("M42_COUNTS revoked internal="+api.client.send(java.net.http.HttpRequest.newBuilder(
                java.net.URI.create(aiProperties.baseUrl()+"/qa/received")).build(),java.net.http.HttpResponse.BodyHandlers.ofString()).body()+" provider=10");
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.ai_workflow_drafts WHERE conversation_id=?",Integer.class,UUID.fromString(api.chat))).isZero();
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(ints={0,1,2,3,4,5,6,7})
    void formChatMatrix(int mask) {
        boolean profile=(mask&1)!=0, allergy=(mask&2)!=0, limitation=(mask&4)!=0;
        String status=null;
        for(boolean chat:List.of(false,true)) {
            var api=newApi("C14-"+mask+"-"+chat);
            if (!profile) jdbcTemplate.update("""
                    UPDATE fitness.student_profiles SET available_days_per_week=NULL, preferred_session_minutes=NULL,
                    onboarding_completed_at=NULL WHERE user_id=?
                    """,api.actor);
            org.mockito.Mockito.reset(mealProvider);
            menuFixture(null,null,true);
            api.create("Tạo giáo án tập và ăn, 3 buổi/tuần, 45 phút, tăng cơ trong 7 ngày"+(allergy?", dị ứng tôm":""));
            if (chat) api.turn("Tôi có tạ đơn, "+(limitation?"đau đầu gối":"không hạn chế vận động"),"prefs");
            else {
                var prefs=new java.util.HashMap<String,Object>();
                prefs.put("equipment",List.of("DUMBBELL"));
                if(limitation) prefs.put("limitations",List.of("Đau đầu gối"));
                else prefs.put("noLimitations",true);
                api.post(api.path()+"/clarify",new ClarifyWorkflowDraftRequest(1,"prefs","PROVIDE_RANGE_PREFERENCES",prefs));
            }
            var view=api.view();
            var actual=view.path("status").asString();
            if (status!=null) assertThat(actual).isEqualTo(status);
            status=actual;
            if(limitation || !allergy) assertThat(actual).isNotEqualTo("DRAFT_READY");
            assertThat(view.at("/payload/preferences/equipment").toString()).contains("DUMBBELL");
            assertThat(view.at("/payload/preferences/"+(limitation?"limitations":"noLimitations")).toString())
                .contains(limitation?"Đau đầu gối":"true");
        }
    }

    // Legacy templates cover days 1-30 and never replace days before today.
    @org.junit.jupiter.api.Nested
    class SessionRoundTrip {
        @org.springframework.test.context.bean.override.convention.TestBean
        private java.time.Clock clock;

        static java.time.Clock clock() {
            return java.time.Clock.fixed(java.time.Instant.parse("2026-12-12T05:00:00Z"), java.time.ZoneOffset.UTC);
        }

        @Test void templateSessionRoundTrip(@Autowired java.time.Clock clock) {
            String currentMonth = java.time.YearMonth.now(clock.withZone(java.time.ZoneId.of("Asia/Ho_Chi_Minh"))).toString();
            var api=newApi("session");
            var path="planner/templates/"+UUID.randomUUID();
            var names=List.of("Squat","Bench Press","Deadlift");
            var exercises=new ArrayList<MonthlyPlannerService.Exercise>();
            for(int i=0;i<3;i++) exercises.add(new MonthlyPlannerService.Exercise("",names.get(i),"3","reps","10","",
                    "18:"+List.of("00","15","30").get(i),"CUSTOM","row-"+i,i,null,null,null,null,null,null,null,"same"));
            var day=new MonthlyPlannerService.Day("Training","18:00",exercises,List.of());
            api.request("PUT",path,new MonthlyPlannerService.SaveTemplate("Session",0,Map.of("20",day),"create"),0);
            var opened=api.get("planner/templates?includeDated=true").get(0);
            var edited=new ArrayList<MonthlyPlannerService.Exercise>();
            for(int i=0;i<3;i++) {
                var ex=opened.at("/days/20/exercises/"+i);
                assertThat(ex.path("sessionId").asString()).isEqualTo("same");
                assertThat(ex.path("name").asString()).isEqualTo(names.get(i));
                var moved=java.time.LocalTime.parse(ex.path("time").asString()).plusHours(1);
                edited.add(new MonthlyPlannerService.Exercise("",ex.path("name").asString(),"3","reps","10","",moved.toString(),
                        "CUSTOM",ex.path("itemId").asString(),i,null,null,null,null,null,null,null,ex.path("sessionId").asString()));
            }
            var updated=api.request("PUT",path,new MonthlyPlannerService.SaveTemplate("Session",opened.path("version").asLong(),
                    Map.of("20",new MonthlyPlannerService.Day("Training","19:00",edited,List.of())),"edit"),0);
            api.post(path+"/apply",new MonthlyPlannerService.Apply(0,updated.path("version").asLong(),currentMonth,"Asia/Ho_Chi_Minh","apply"));
            var result=api.get("planner/months/"+currentMonth).at("/days/20/exercises");
            assertThat(result.size()).isEqualTo(3);
            for(int i=0;i<3;i++){
                assertThat(result.get(i).path("name").asString()).isEqualTo(names.get(i));
                assertThat(result.get(i).path("sessionId").asString()).isEqualTo("same");
                assertThat(result.get(i).path("time").asString()).isEqualTo(List.of("19:00","19:15","19:30").get(i));
            }
        }
    }

    private String businessFingerprint() {
        var tables=jdbcTemplate.queryForList("""
            SELECT tablename FROM pg_tables WHERE schemaname='fitness'
            AND tablename ~ '^(ai_workflow_drafts|monthly_planner.*|workout_.*|nutrition_.*|food_log_items|fitness_goals|student_profiles|meals)$'
            ORDER BY tablename
            """,String.class);
        assertThat(tables).contains("ai_workflow_drafts","food_log_items","student_profiles");
        return tables.stream().map(table->jdbcTemplate.queryForObject(
            "SELECT md5(coalesce(string_agg(h,'' ORDER BY h),'')) FROM (SELECT md5(row_to_json(x)::text) h FROM fitness."
                    + table + " x) hashes",String.class)).collect(java.util.stream.Collectors.joining());
    }

    private void verifyShadowIsolation(Api api) throws Exception {
        var before=businessFingerprint();
        String spring="http://127.0.0.1:"+port;
        var handler=java.net.http.HttpResponse.BodyHandlers.ofString();
        for (String url:List.of(spring+"/actuator/health",aiProperties.baseUrl()+"/health",aiProperties.baseUrl()+"/openapi.json")) {
            var get=java.net.http.HttpRequest.newBuilder(java.net.URI.create(url)).GET().build();
            var result=api.client.send(get,handler);
            System.out.println("M42B_SMOKE "+url+" status="+result.statusCode());
            assertThat(result.statusCode()).isEqualTo(200);
            if (url.endsWith("json")) assertThat(result.body()).contains("/internal/v1/qa/intent-shadow");
        }
        var post=java.net.http.HttpRequest.newBuilder(java.net.URI.create(aiProperties.baseUrl()+"/internal/v1/qa/intent-shadow"))
            .header("Content-Type","application/json")
            .POST(java.net.http.HttpRequest.BodyPublishers.ofString("{\"message\":\"Đổi món đó sang thịt gà\"}"));
        assertThat(api.client.send(post.build(),handler).statusCode()).isEqualTo(401);
        var result=api.client.send(post.header("X-Internal-Service-Key",aiProperties.internalServiceKey()).build(),handler);
        assertThat(result.statusCode()).isEqualTo(200);
        assertThat(api.mapper.readTree(result.body()).path("intent").asString()).isEqualTo("UPDATE");
        assertThat(businessFingerprint()).isEqualTo(before);
        System.out.println("M42B_SMOKE shadow=200 anonymous=401 postgres=unchanged");
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings={
            "Đổi món đó sang thịt gà, còn lại giữ nguyên.",
            "Lịch này ổn rồi, chỉ có điều thứ tư tuần sau tôi bận, thứ năm thì tôi rảnh.",
            "Thứ tư tuần sau tôi bận, thứ năm tôi rảnh."})
    void ambiguousReferenceOrAvailabilityCannotChangePlan(String text) {
        var api=newApi(text.contains("món")?"risk6":"risk9");
        menuFixture(null,null,true);
        api.create(prompt(14));
        api.generate();
        var before=api.view();
        assertThat(before.path("status").asString()).isEqualTo("DRAFT_READY");
        var fingerprint=businessFingerprint();
        var reply=api.turn(text,"ambiguous");
        var after=api.view();
        boolean unchanged=fingerprint.equals(businessFingerprint());
        System.out.printf("M42C_RISK %s result=%s rev=%d->%d unchanged=%s%n",api.label,
                reply.path("resultType").asString(),before.path("revision").asInt(),after.path("revision").asInt(),unchanged);
        assertThat(reply.path("resultType").asString()).isEqualTo("CLARIFICATION_REQUIRED");
        assertThat(after.path("revision")).isEqualTo(before.path("revision"));
        assertThat(after.path("payload")).isEqualTo(before.path("payload"));
        assertThat(unchanged).isTrue();
    }
    @org.junit.jupiter.api.Test
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="qa.smoke",matches="true")
    void controlledSmoke() throws Exception {
        assertThat(System.getenv("AI_EMBEDDING_PROVIDER")).isEqualTo("simulated");
        assertThat(System.getenv("OPENAI_API_KEY")).isNullOrEmpty();
        assertThat(System.getenv("AI_EMBEDDING_API_KEY")).isNullOrEmpty();
        var api=newApi("offline");
        var root=java.nio.file.Files.createTempDirectory(java.nio.file.Path.of("target").toAbsolutePath(),"cv13-");
        var processes=new java.util.ArrayList<Process>();
        var handler=java.net.http.HttpResponse.BodyHandlers.ofString();
        var inputs=api.mapper.readTree(new java.io.File("target/m42c-input.json"));
        class Supervisor {
            String start(String name) throws Exception {
                var dir=root.resolve(name.equals("normal")?"smoke":"race");
                var pb=new ProcessBuilder(System.getProperty("qa.python"),"-u","tests/smoke_worker.py",dir.toString(),name)
                        .directory(new java.io.File("../ai-service")).redirectError(ProcessBuilder.Redirect.INHERIT);
                var env=pb.environment();
                env.keySet().removeIf(k->!List.of("SYSTEMROOT","WINDIR","TEMP","TMP","PATH").contains(k.toUpperCase(java.util.Locale.ROOT)));
                env.put("PYTHONPATH",".");
                env.put("AI_TEST_MODE","true");
                var p=pb.start();
                processes.add(p);
                String url="http://127.0.0.1:"+Integer.parseInt(java.util.concurrent.CompletableFuture.supplyAsync(
                    ()->p.inputReader().lines().findFirst().orElseThrow()).get(20,java.util.concurrent.TimeUnit.SECONDS));
                System.out.println("M42C_WORKER "+name+" pid="+p.pid());
                for(int i=0;i<100;i++){
                    try { if(get(url+"/health")==200) return url; }
                    catch(java.net.ConnectException pending){ Thread.sleep(25); }
                }
                throw new AssertionError("worker health");
            }
            int get(String url) throws Exception {
                return api.client.send(java.net.http.HttpRequest.newBuilder(java.net.URI.create(url)).GET().build(),handler).statusCode();
            }
            java.net.http.HttpRequest post(String base,int index,boolean auth) {
                var builder=java.net.http.HttpRequest.newBuilder(java.net.URI.create(base+"/internal/v1/qa/intent-shadow"))
                        .timeout(java.time.Duration.ofSeconds(16)).header("Content-Type","application/json");
                if(auth) builder.header("X-Internal-Service-Key","offline-loopback-only");
                return builder.POST(java.net.http.HttpRequest.BodyPublishers.ofString(
                    api.mapper.writeValueAsString(Map.of("message",inputs.get(index).path("text").asString())))).build();
            }
            void observe(java.nio.file.Path dir,String before) throws Exception {
                if(!"ACTIVE".equals(jdbcTemplate.queryForObject("SELECT status FROM fitness.users WHERE id=?",String.class,api.actor))
                        || !before.equals(businessFingerprint())) {
                    try (var channel=java.nio.channels.FileChannel.open(dir.resolve("gate"),java.nio.file.StandardOpenOption.WRITE);
                         var lock=channel.lock(0,1,false)) {
                        java.nio.file.Files.createFile(dir.resolve("session.db.stop"));
                    }
                }
            }
        }
        var s=new Supervisor();
        try {
            assertThat(s.get("http://127.0.0.1:"+port+"/actuator/health")).isEqualTo(200);
            var url=s.start("normal");
            assertThat(s.get(url+"/openapi.json")).isEqualTo(200);
            assertThat(api.client.send(s.post(url,0,false),handler).statusCode()).isEqualTo(401);
            var before=businessFingerprint();
            var events=new java.util.ArrayList<Object>();
            for(int i=0;i<3;i++){
                long start=System.nanoTime();
                var response=api.client.send(s.post(url,i,true),handler);
                s.observe(root.resolve("smoke"),before);
                assertThat(response.statusCode()).isEqualTo(200);
                assertThat(root.resolve("smoke/session.db.stop")).doesNotExist();
                assertThat(root.resolve("smoke/sent"+(i+1))).exists();
                events.add(Map.of("raw",response.body(),"ms",(System.nanoTime()-start)/1000000,"requests",1,"mutation",0));
            }
            assertThat(api.client.send(s.post(url,0,true),handler).statusCode()).isEqualTo(503);
            api.mapper.writeValue(new java.io.File("target/m42c-events.json"),events);
            var a=s.start("A");
            var b=s.start("B");
            var race=root.resolve("race");
            var late=api.client.sendAsync(s.post(a,0,true),handler);
            for(int i=0;i<250 && !race.resolve("sent1").toFile().exists();i++) Thread.sleep(20);
            assertThat(race.resolve("sent1")).exists();
            var pending=s.post(b,1,true);
            assertThat(jdbcTemplate.update("UPDATE fitness.users SET status='SUSPENDED' WHERE id=?",api.actor)).isOne();
            s.observe(race,before);
            assertThat(race.resolve("session.db.stop")).exists();
            var suspended=businessFingerprint();
            assertThat(api.client.send(pending,handler).statusCode()).isEqualTo(503);
            java.nio.file.Files.createFile(race.resolve("release"));
            assertThat(late.get().statusCode()).isEqualTo(503);
            assertThat(api.client.send(s.post(s.start("restart"),1,true),handler).statusCode()).isEqualTo(503);
            assertThat(race.resolve("sent2")).doesNotExist();
            assertThat(race.resolve("unexpected")).doesNotExist();
            assertThat(root.resolve("smoke/unexpected")).doesNotExist();
            assertThat(businessFingerprint()).isEqualTo(suspended);
            System.out.println("M42C_STOP "+root+" late=B=restart=503");
        } finally {
            processes.forEach(Process::destroyForcibly);
        }
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="qa.hybrid", matches="true")
    void hybridProposal() {
        seedMovement("Band Row","RESISTANCE_BAND","Resistance Band");
        var api=newApi("hybrid");
        api.chat=api.post("ai/conversations",Map.of("actorRole","STUDENT","subjectId",api.actor,"title","QA")).path("conversationId").asString();
        String text="Tôi muốn giảm cân trong hai tuần, mỗi tuần tập được ba buổi tối, ở nhà có đôi tạ 5kg.";
        var first=api.turn(text,"first");
        api.draft=first.at("/workflowDraftSummary/draftId").asString();
        UUID.fromString(api.draft);
        var prefs=api.view().at("/payload/preferences");
        assertThat(prefs.path("dumbbellQuantity").asInt()).isEqualTo(2);
        assertThat(prefs.path("weightPerDumbbellKg").asInt()).isEqualTo(5);
        assertThat(prefs.path("preferredTimeWindow").asString()).isEqualTo("EVENING");
        assertThat(prefs.has("preferredTime")).isFalse();
        var before=businessFingerprint();
        assertThat(api.turn(text,"first").at("/workflowDraftSummary/draftId").asString()).isEqualTo(api.draft);
        assertThat(api.turn("Thứ tư tuần sau tôi bận, thứ năm tôi rảnh.","info").path("resultType").asString()).isEqualTo("CLARIFICATION_REQUIRED");
        assertThat(businessFingerprint()).isEqualTo(before);
        var revision=api.view().path("revision").asInt();
        String correction="Không phải 4 buổi, tôi chỉ tập được 3 buổi thôi, cũng không có tạ, chỉ có dây kháng lực.";
        var changed=api.turn(correction,"equipment-change");
        assertThat(changed.at("/workflowDraftSummary/draftId").asString("")).isEqualTo(api.draft);
        var after=api.view();
        assertThat(after.path("revision").asInt()).isEqualTo(revision+1);
        var values=after.at("/payload/preferences");
        assertThat(values.path("preferredDaysPerWeek").asInt()).isEqualTo(3);
        assertThat(values.path("excludedEquipment").toString()).contains("DUMBBELL");
        assertThat(values.path("equipment").toString()).contains("RESISTANCE_BAND").doesNotContain("DUMBBELL");
        assertThat(values.has("weightPerDumbbellKg")).isFalse();
        api.turn(correction,"equipment-change");
        assertThat(api.view().path("revision").asInt()).isEqualTo(revision+1);
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings={"cancel","revoke","target"})
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="qa.hybrid.races",matches="true")
    void hybridRace(String event) throws Exception {
        var entered=new java.util.concurrent.CountDownLatch(1);
        var release=new java.util.concurrent.CountDownLatch(1);
        var calls=new java.util.concurrent.atomic.AtomicInteger();
        assertThat(aiProperties.enabled()).isTrue();
        assertThat(aiProperties.internalServiceKey().isBlank()).isFalse();
        assertThat(aiProperties.baseUrl()).isEqualTo("http://127.0.0.1:"+aiMockServer.getAddress().getPort());
        var endpoint=aiMockServer.createContext("/internal/v1/workflows/intent/interpret",exchange->{
            try(exchange) {
                exchange.getRequestBody().readAllBytes();
                calls.incrementAndGet();
                entered.countDown();
                try {release.await(5,java.util.concurrent.TimeUnit.SECONDS);}
                catch(InterruptedException interrupted){Thread.currentThread().interrupt();}
                byte[] bytes=java.nio.file.Files.readAllBytes(java.nio.file.Path.of("src/test/resources/hybrid-create.json"));
                exchange.getResponseHeaders().set("Content-Type","application/json");
                exchange.sendResponseHeaders(200,bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        try {
            var api=newApi("semantic");
            if(event.equals("target")) api.create(prompt(7));
            api.chat=api.post("ai/conversations",Map.of("actorRole","STUDENT","subjectId",api.actor,"title","QA")).path("conversationId").asString();
            org.mockito.Mockito.clearInvocations(knowledge);
            var task=java.util.concurrent.CompletableFuture.supplyAsync(()->api.turn("Tôi muốn giảm cân trong hai tuần, mỗi tuần tập được ba buổi tối, ở nhà có đôi tạ 5kg.","classify"));
            try {
                assertThat(entered.await(5,java.util.concurrent.TimeUnit.SECONDS)).isTrue();
                if(event.equals("target")){
                    // A concurrent form attaches an already authorized draft before the proposal returns.
                    assertThat(jdbcTemplate.update("UPDATE fitness.ai_workflow_drafts SET conversation_id=? WHERE id=? AND actor_id=?",
                        UUID.fromString(api.chat),UUID.fromString(api.draft),api.actor)).isOne();
                }else if(event.equals("cancel")){
                    UUID id=UUID.fromString(api.chat);
                    var turn=jdbcTemplate.queryForObject("SELECT id FROM fitness.ai_conversation_turns WHERE conversation_id=?",UUID.class,id);
                    conversationService.cancelTurn(api.actor,id,turn);
                }else jdbcTemplate.update("UPDATE fitness.users SET status='SUSPENDED' WHERE id=?",api.actor);
            } finally {release.countDown();}
            var result=task.get(10,java.util.concurrent.TimeUnit.SECONDS);
            assertThat(calls.get()).isOne();
            if(event.equals("target")){
                assertThat(result.path("resultType").asString()).isEqualTo("CLARIFICATION_REQUIRED");
                assertThat(api.view().path("revision").asInt()).isOne();
                assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.ai_workflow_drafts WHERE conversation_id=?",Integer.class,UUID.fromString(api.chat))).isOne();
                return;
            }
            assertThat(result.path("status").asString()).isEqualTo(event.equals("cancel")?"CANCELLED":"FAILED");
            assertThat(result.path("assistantMessage").isNull()).isTrue();
            assertThat(result.path("citations").size()).isZero();
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.ai_workflow_drafts WHERE conversation_id=?",Integer.class,UUID.fromString(api.chat))).isZero();
            org.mockito.Mockito.verifyNoInteractions(knowledge);
        } finally {aiMockServer.removeContext(endpoint);}
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="qa.hybrid.shadow",matches="true")
    void shadowNeverWaitsForProposal() throws Exception {
        var entered=new java.util.concurrent.CountDownLatch(1);
        var release=new java.util.concurrent.CountDownLatch(1);
        var calls=new java.util.concurrent.atomic.AtomicInteger();
        assertThat(aiProperties.enabled()).isTrue();
        assertThat(aiProperties.internalServiceKey().isBlank()).isFalse();
        assertThat(aiProperties.baseUrl()).isEqualTo("http://127.0.0.1:"+aiMockServer.getAddress().getPort());
        var endpoint=aiMockServer.createContext("/internal/v1/workflows/intent/interpret",exchange->{
            try(exchange) {
                exchange.getRequestBody().readAllBytes();
                calls.incrementAndGet();
                entered.countDown();
                try {release.await(5,java.util.concurrent.TimeUnit.SECONDS);}
                catch(InterruptedException interrupted){Thread.currentThread().interrupt();}
                byte[] bytes=java.nio.file.Files.readAllBytes(java.nio.file.Path.of("src/test/resources/hybrid-create.json"));
                exchange.getResponseHeaders().set("Content-Type","application/json");
                exchange.sendResponseHeaders(200,bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        try {
            var api=newApi("semantic");
            api.chat=api.post("ai/conversations",Map.of("actorRole","STUDENT","subjectId",api.actor,"title","QA")).path("conversationId").asString();
            var before=businessFingerprint();
            var task=java.util.concurrent.CompletableFuture.supplyAsync(()->api.turn("Tôi muốn giảm cân trong hai tuần, mỗi tuần tập được ba buổi tối, ở nhà có đôi tạ 5kg.","shadow"));
            assertThat(entered.await(5,java.util.concurrent.TimeUnit.SECONDS)).isTrue();
            var result=task.get(3,java.util.concurrent.TimeUnit.SECONDS);
            assertThat(result.at("/workflowDraftSummary/draftId").asString("")).isBlank();
            assertThat(businessFingerprint()).isEqualTo(before);
        } finally {release.countDown();aiMockServer.removeContext(endpoint);}
    }
}
