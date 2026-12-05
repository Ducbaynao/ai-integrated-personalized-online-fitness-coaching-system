package com.fitnesscoaching.platform;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import com.fitnesscoaching.platform.modules.measurement.InbodyReportService;
import static org.assertj.core.api.Assertions.*;
@SpringBootTest
@ActiveProfiles("test")
class SavedReportPrerequisiteIntegrationTest {
    static final PostgreSQLContainer<?> pg=new PostgreSQLContainer<>(DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"));
    static { pg.start(); }
    @DynamicPropertySource static void database(DynamicPropertyRegistry r){
        r.add("spring.datasource.url",pg::getJdbcUrl);r.add("spring.datasource.username",pg::getUsername);r.add("spring.datasource.password",pg::getPassword);
        r.add("spring.datasource.driver-class-name",()->"org.postgresql.Driver");r.add("spring.flyway.enabled",()->true);
        r.add("spring.flyway.schemas",()->"fitness");r.add("spring.flyway.default-schema",()->"fitness");r.add("spring.jpa.hibernate.ddl-auto",()->"validate");
    }

 @Autowired InbodyReportService reports;
 @Autowired JdbcTemplate db;
 UUID actor(){UUID id=UUID.randomUUID();db.update("INSERT INTO fitness.users(id,email,password_hash,display_name,status) VALUES (?,?,'fixture','Prerequisite fixture','ACTIVE')",id,id+"@example.test");return id;}
 @Test void reportReceiptReplaysAndOtherActorNeverReadsIt(){
  UUID a=actor(),b=actor();String key=UUID.randomUUID().toString();
  var command=new InbodyReportService.Save(0,key,Map.of(),List.of());
  var saved=reports.save(a,command);
  assertThat(saved.version()).isEqualTo(1);
  assertThat(reports.save(a,command)).isEqualTo(saved);
  assertThat(reports.latest(b).id()).isNull();
  assertThatThrownBy(()->reports.save(a,new InbodyReportService.Save(0,UUID.randomUUID().toString(),Map.of(),List.of()))).isInstanceOfSatisfying(InbodyReportService.Failure.class,e->assertThat(e.code).isEqualTo("INBODY_VERSION_CONFLICT"));
 }
 @Test void invalidFieldRollsBackWithoutReceipt(){
  UUID a=actor();
  assertThatThrownBy(()->reports.save(a,new InbodyReportService.Save(0,UUID.randomUUID().toString(),Map.of("not_a_field","70"),List.of()))).isInstanceOf(InbodyReportService.Failure.class);
  assertThat(reports.latest(a).version()).isZero();
  assertThat(db.queryForObject("SELECT count(*) FROM fitness.inbody_report_commands WHERE owner_id=?",Integer.class,a)).isZero();
 }
}
