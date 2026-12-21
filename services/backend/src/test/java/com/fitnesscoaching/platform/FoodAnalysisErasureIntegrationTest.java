package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.modules.nutrition.NutritionHistoryFixture;
import com.fitnesscoaching.platform.modules.nutrition.*;
import com.fitnesscoaching.platform.modules.user.application.service.AccountErasureService;
import com.fitnesscoaching.platform.modules.user.application.service.AccountErasureWorker;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.sql.Timestamp;
import java.time.*;
import java.util.*;

import static org.assertj.core.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("test")
@TestPropertySource(properties={"account.erasure.worker-enabled=false","account.erasure.request-enabled=true","app.scheduling.enabled=false"})
class FoodAnalysisErasureIntegrationTest {
    static final PostgreSQLContainer<?> pg=new PostgreSQLContainer<>(DockerImageName.parse("pgvector/pgvector:pg18")
            .asCompatibleSubstituteFor("postgres")).withDatabaseName("f06_erasure").withUsername("fitness_app").withPassword("testpass123");
    static {pg.start();}
    @DynamicPropertySource static void properties(DynamicPropertyRegistry r){
        r.add("spring.datasource.url",pg::getJdbcUrl);r.add("spring.datasource.username",pg::getUsername);r.add("spring.datasource.password",pg::getPassword);
        r.add("spring.datasource.driver-class-name",()->"org.postgresql.Driver");r.add("spring.flyway.enabled",()->"true");
        r.add("spring.flyway.schemas",()->"fitness");r.add("spring.flyway.default-schema",()->"fitness");r.add("spring.jpa.hibernate.ddl-auto",()->"validate");
    }
    @Autowired JdbcTemplate jdbc;
    @Autowired NutritionBasicService basic;
    @Autowired AccountErasureService erasure;
    @Autowired AccountErasureWorker worker;
    @Autowired NutritionAccountErasure nutritionErasure;
    @Autowired TransactionTemplate transactions;
    static final LocalDate DAY=LocalDate.of(2026,11,23);
    static final Instant AT=Instant.parse("2026-11-23T12:00:00Z");

    @Test void draftPartialAndFullConfirmationCopiesAreMinimizedWithoutBreakingMappings() {
        for(int confirmed=0;confirmed<=2;confirmed++){
            var f=fixture(confirmed);
            if (confirmed > 0) NutritionHistoryFixture.history(jdbc, transactions, basic, f.owner(), DAY,
                    "personal manual note", null, null);
            UUID request=request(f.owner());assertThat(worker.processOne()).isTrue();
            assertMinimized(f,request,confirmed);
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.nutrition_command_receipts WHERE actor_id=? AND response_json<>'{}'::jsonb",Long.class,f.owner())).isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.audit_logs WHERE actor_user_id=?",Long.class,f.owner())).isZero();
            assertThat(state(request)).isEqualTo("DOMAIN_REVIEW_PENDING");
        }
    }

    @Test void exclusivelyF06MealContextIsTombstonedWhileUnattributedSharedMealStaysReviewRequired(){
        var f=fixture(2);
        UUID meal=f.meal();
        UUID request=request(f.owner());assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT consumed_at FROM fitness.meals WHERE id=?",Timestamp.class,meal)).isNull();
        assertThat(jdbc.queryForObject("SELECT erasure_request_id FROM fitness.meals WHERE id=?",UUID.class,meal)).isEqualTo(request);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.daily_nutrition_log_status WHERE student_id=?",Long.class,f.owner())).isZero();
        var shared=fixture(2);
        UUID sharedMeal=shared.meal();
        jdbc.update("INSERT INTO fitness.food_log_items(meal_id,food_name_snapshot,entry_source,entry_kind,notes) VALUES (?,'counterpart name','MANUAL','DESCRIPTION_ONLY','unattributed note')",sharedMeal);
        UUID sharedRequest=request(shared.owner());assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT consumed_at FROM fitness.meals WHERE id=?",Timestamp.class,sharedMeal)).isNotNull();
        assertThat(jdbc.queryForObject("SELECT notes FROM fitness.food_log_items WHERE meal_id=? AND entry_source='MANUAL'",String.class,sharedMeal)).isEqualTo("unattributed note");
        assertThat(state(sharedRequest)).isEqualTo("DOMAIN_REVIEW_PENDING");
    }

    @Test void evidencedCorrectionRedactionPreservesProcessingHistoryAndRejectsBypass(){
        var f=fixture(1);
        UUID log=f.firstLog();
        jdbc.update("""
                INSERT INTO fitness.nutrition_item_corrections
                  (id, food_log_item_id, actor_id, from_version, to_version, before_json, after_json)
                VALUES (?,?,?,0,1,'{"name":"prior name"}','{"name":"sensitive corrected name"}')
                """, UUID.randomUUID(), log, f.owner());
        UUID correction=jdbc.queryForObject("SELECT id FROM fitness.nutrition_item_corrections WHERE food_log_item_id=?",UUID.class,log);
        assertThatThrownBy(()->jdbc.update("UPDATE fitness.nutrition_item_corrections SET before_json='{}'::jsonb WHERE id=?",correction)).isInstanceOf(org.springframework.dao.DataAccessException.class);
        UUID request=request(f.owner());assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT before_json::text FROM fitness.nutrition_item_corrections WHERE id=?",String.class,correction)).isEqualTo("{}");
        assertThat(jdbc.queryForObject("SELECT after_json::text FROM fitness.nutrition_item_corrections WHERE id=?",String.class,correction)).isEqualTo("{}");
        assertThat(jdbc.queryForObject("SELECT to_version FROM fitness.nutrition_item_corrections WHERE id=?",Long.class,correction)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT length(prior_sha256) FROM fitness.nutrition_f06_erasure_redactions WHERE request_id=? AND correction_id=?",Integer.class,request,correction)).isEqualTo(64);
        assertThatThrownBy(()->jdbc.update("DELETE FROM fitness.nutrition_item_corrections WHERE id=?",correction)).isInstanceOf(org.springframework.dao.DataAccessException.class);
        assertThatThrownBy(()->jdbc.update("UPDATE fitness.nutrition_f06_erasure_redactions SET prior_sha256=repeat('1',64) WHERE correction_id=?",correction)).isInstanceOf(org.springframework.dao.DataAccessException.class);
        assertThat(jdbc.queryForObject("SELECT confirmed_food_log_item_id FROM fitness.food_analysis_draft_items WHERE id=?",UUID.class,f.firstItem())).isEqualTo(log);
    }

    @Test void workflowRestartIsIdempotentIsolatedAndFenced(){
        var f=fixture(0);var other=fixture(0);String untouched=snapshot(other);
        UUID request=request(f.owner());assertThat(worker.processOne()).isTrue();String snapshot=snapshot(f);
        UUID stale=UUID.randomUUID();
        assertThat(erasure.minimizeCurrentScope(request,f.owner(),stale)).isNull();
        UUID claim=claim(request);
        assertThat(erasure.minimizeCurrentScope(request,f.owner(),claim)).isTrue();
        assertThat(snapshot(f)).isEqualTo(snapshot);
        assertThat(snapshot(other)).isEqualTo(untouched);
        assertThatThrownBy(()->transactions.executeWithoutResult(tx->nutritionErasure.minimizeFoodTextAnalyses(other.owner(),request))).isInstanceOf(IllegalStateException.class);
    }

    @Test void heldCleanupDoesNotMinimizeF06AndCanResumeWithNewLease(){
        var f=fixture(0);UUID request=request(f.owner());UUID claim=claim(request);UUID approver=user(false);
        jdbc.update("INSERT INTO fitness.account_erasure_holds(request_id,case_id,legal_basis,scope,approved_by,next_review_at) VALUES (?,'test','test existing hold','ALL',?,clock_timestamp()+interval '1 day')",request,approver);
        assertThat(erasure.minimizeCurrentScope(request,f.owner(),claim)).isFalse();
        assertThat(jdbc.queryForObject("SELECT detected_name FROM fitness.food_analysis_draft_items WHERE id=?",String.class,f.firstItem())).isEqualTo("sensitive detected name");
        jdbc.update("UPDATE fitness.account_erasure_holds SET released_at=clock_timestamp(),released_by=? WHERE request_id=?",approver,request);
        assertThat(erasure.minimizeCurrentScope(request,f.owner(),claim(request))).isTrue();assertMinimized(f,request,0);
    }

    @Test void failedMinimizationRollsBackAndWorkerRetryCompletesOnlyCurrentScope(){
        var f=fixture(2);UUID request=request(f.owner());
        String name="f06_fail_"+f.draft().toString().replace("-","");
        jdbc.execute("CREATE FUNCTION fitness."+name+"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.request_id='"+f.draft()+"'::uuid THEN RAISE EXCEPTION 'injected cleanup failure'; END IF; RETURN NEW; END $$");
        jdbc.execute("CREATE TRIGGER "+name+" BEFORE UPDATE ON fitness.food_analysis_previews FOR EACH ROW EXECUTE FUNCTION fitness."+name+"()");
        try{assertThat(worker.processOne()).isTrue();assertThat(state(request)).isEqualTo("RETRYABLE");
            assertThat(jdbc.queryForObject("SELECT erased_at FROM fitness.food_analysis_requests WHERE id=?",Timestamp.class,f.draft())).isNull();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.nutrition_command_receipts WHERE actor_id=? AND response_json<>'{}'::jsonb",Long.class,f.owner())).isPositive();
        }finally{jdbc.execute("DROP TRIGGER "+name+" ON fitness.food_analysis_previews");jdbc.execute("DROP FUNCTION fitness."+name+"()");}
        jdbc.update("UPDATE fitness.account_erasure_requests SET next_attempt_at=clock_timestamp() WHERE id=?",request);
        assertThat(worker.processOne()).isTrue();assertMinimized(f,request,2);
    }

    // Seed legacy rows directly. No live estimator, correction or confirmation is needed for erasure.
    record Fixture(UUID owner, UUID draft, UUID firstItem, UUID meal, UUID firstLog) {}
    private Fixture fixture(int confirmed) {
        UUID owner=user(true), draft=UUID.randomUUID(), first=UUID.randomUUID();
        UUID meal=UUID.randomUUID(), firstLog=UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.food_analysis_requests(id,student_id,input_type,input_text,status,command_key,
                  request_fingerprint,log_date,timezone,consumed_at,meal_type,draft_revision)
                VALUES (?,?,'TEXT','sensitive input','READY_FOR_CONFIRMATION',?,?,?,'Etc/UTC',?,'BREAKFAST',1)
                """,draft,owner,"generate-"+draft,"a".repeat(64),DAY,Timestamp.from(AT));
        jdbc.update("""
                INSERT INTO fitness.food_analysis_previews(id,request_id,preview_revision,draft_revision,
                  command_key,payload_hash,selection_json,nutrients_json,created_at)
                VALUES (?,?,1,1,'old-preview',?,'[{"name":"sensitive"}]','{"entry":"sensitive"}',clock_timestamp())
                """,UUID.randomUUID(),draft,"a".repeat(64));
        if (confirmed>0) {
            jdbc.update("""
                    INSERT INTO fitness.meals(id,student_id,meal_type,consumed_at,created_by,log_date,timezone)
                    VALUES (?,?,'BREAKFAST',?,?,?,'Etc/UTC')
                    """,meal,owner,Timestamp.from(AT),owner,DAY);
            jdbc.update("UPDATE fitness.food_analysis_requests SET meal_id=? WHERE id=?",meal,draft);
        }
        jdbc.update("""
                INSERT INTO fitness.nutrition_command_receipts(actor_id,command_key,command_name,payload_hash,response_json,receipt_id)
                VALUES (?,'old-preview','FOOD_ANALYSIS_PREVIEW',?,'{"name":"sensitive"}',?)
                """,owner,"a".repeat(64),UUID.randomUUID());
        for (int i=0;i<2;i++) {
            UUID log=i==0?firstLog:UUID.randomUUID();
            if (i<confirmed) {
                jdbc.update("""
                        INSERT INTO fitness.food_log_items(id,meal_id,food_name_snapshot,entry_source,entry_kind,
                          confirmed_by_user,confirmed_at,notes)
                        VALUES (?,?,'sensitive name','TEXT_AI','DESCRIPTION_ONLY',true,clock_timestamp(),'sensitive')
                        """,log,meal);
                jdbc.update("""
                        INSERT INTO fitness.food_log_item_nutrients(food_log_item_id,nutrient_id,amount,unit_id,calculation_source)
                        SELECT ?,id,50,default_unit_id,'CATALOG' FROM fitness.nutrients WHERE code='B07_ENERGY_KCAL'
                        """,log);
            }
            jdbc.update("""
                    INSERT INTO fitness.food_analysis_draft_items(id,request_id,item_order,detected_name,
                      candidate_names,missing_data,limitations,confirmed_food_log_item_id)
                    VALUES (?,?,?,'sensitive detected name','["sensitive candidate"]','["sensitive missing"]',
                      '["sensitive limitation"]',?)
                    """,i==0?first:UUID.randomUUID(),draft,i+1,i<confirmed?log:null);
        }
        return new Fixture(owner,draft,first,meal,firstLog);
    }
    private UUID user(boolean student){UUID id=UUID.randomUUID();jdbc.update("INSERT INTO fitness.users(id,email,password_hash,display_name,status,timezone) VALUES (?,?,'hash','Test','ACTIVE','Etc/UTC')",id,id+"@example.com");
        if(student)jdbc.update("INSERT INTO fitness.student_profiles(user_id) VALUES (?)",id);
        jdbc.update("INSERT INTO fitness.user_roles(user_id,role_id,assigned_by,assigned_at) SELECT ?,id,?,clock_timestamp() FROM fitness.roles WHERE code=?",id,id,student?"STUDENT":"ADMIN");return id;}
    private UUID request(UUID owner){byte[] key=new byte[32];new java.security.SecureRandom().nextBytes(key);return erasure.request(owner,UUID.randomUUID(),Base64.getUrlEncoder().withoutPadding().encodeToString(key)).id();}
    private UUID claim(UUID request){UUID token=UUID.randomUUID();jdbc.update("UPDATE fitness.account_erasure_requests SET status='PROCESSING',lease_token=?,lease_expires_at=clock_timestamp()+interval '5 minutes' WHERE id=?",token,request);return token;}
    private String state(UUID request){return jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",String.class,request);}
    private String snapshot(Fixture f){return jdbc.queryForObject("SELECT to_jsonb(a)::text FROM fitness.food_analysis_requests a WHERE id=?",String.class,f.draft());}
    private void assertMinimized(Fixture f,UUID request,int mapped){
        assertThat(jdbc.queryForObject("SELECT input_text FROM fitness.food_analysis_requests WHERE id=?",String.class,f.draft())).isEqualTo("ERASED");
        assertThat(jdbc.queryForObject("SELECT erasure_request_id FROM fitness.food_analysis_requests WHERE id=?",UUID.class,f.draft())).isEqualTo(request);
        assertThat(jdbc.queryForObject("SELECT log_date FROM fitness.food_analysis_requests WHERE id=?",java.sql.Date.class,f.draft())).isNull();
        String items=jdbc.queryForObject("SELECT jsonb_agg(to_jsonb(i))::text FROM fitness.food_analysis_draft_items i WHERE request_id=?",String.class,f.draft());assertThat(items).doesNotContain("sensitive");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.food_analysis_draft_items WHERE request_id=? AND confirmed_food_log_item_id IS NOT NULL",Long.class,f.draft())).isEqualTo(mapped);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.food_analysis_previews WHERE request_id=? AND (selection_json<>'[]'::jsonb OR nutrients_json<>'{}'::jsonb)",Long.class,f.draft())).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.food_log_item_nutrients n JOIN fitness.food_analysis_draft_items i ON i.confirmed_food_log_item_id=n.food_log_item_id WHERE i.request_id=?",Long.class,f.draft())).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.food_log_items l JOIN fitness.food_analysis_draft_items i ON i.confirmed_food_log_item_id=l.id WHERE i.request_id=? AND (l.quantity IS NOT NULL OR l.notes IS NOT NULL OR l.food_name_snapshot<>'ERASED')",Long.class,f.draft())).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.daily_nutrition_summaries WHERE student_id=?",Long.class,f.owner())).isZero();
    }
}
