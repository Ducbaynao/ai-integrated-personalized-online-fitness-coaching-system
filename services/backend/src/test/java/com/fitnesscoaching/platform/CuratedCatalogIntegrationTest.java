package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.storage.BinaryMediaStorage;
import com.fitnesscoaching.platform.modules.exercise.application.service.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import software.amazon.awssdk.auth.credentials.*;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;
import java.nio.file.Path;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@org.springframework.test.annotation.DirtiesContext(classMode=org.springframework.test.annotation.DirtiesContext.ClassMode.AFTER_CLASS)
class CuratedCatalogIntegrationTest {
    static final PostgreSQLContainer<?> pg=new PostgreSQLContainer<>(DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"));
    static final GenericContainer<?> s3=new GenericContainer<>("rustfs/rustfs:latest")
        .withEnv("RUSTFS_ACCESS_KEY","catalog-test").withEnv("RUSTFS_SECRET_KEY","catalog-test-only-secret")
        .withCommand("/data").withExposedPorts(9000).withStartupTimeout(Duration.ofMinutes(3));
    static final GenericContainer<?> clam=new GenericContainer<>("clamav/clamav:1.4.6")
        .withExposedPorts(3310).withStartupTimeout(Duration.ofMinutes(8));
    static {
        pg.start();s3.start();clam.start();
        try(var client=S3Client.builder().endpointOverride(java.net.URI.create(endpoint())).region(Region.US_EAST_1)
            .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create("catalog-test","catalog-test-only-secret")))
            .forcePathStyle(true).build()) { client.createBucket(b->b.bucket("curated-catalog-test")); }
    }
    static String endpoint() { return "http://"+s3.getHost()+":"+s3.getMappedPort(9000); }
    @DynamicPropertySource static void properties(DynamicPropertyRegistry r) {
        r.add("spring.datasource.url",pg::getJdbcUrl);r.add("spring.datasource.username",pg::getUsername);r.add("spring.datasource.password",pg::getPassword);
        r.add("spring.datasource.driver-class-name",()->"org.postgresql.Driver");r.add("spring.flyway.enabled",()->true);
        r.add("spring.flyway.schemas",()->"fitness");r.add("spring.flyway.default-schema",()->"fitness");r.add("spring.jpa.hibernate.ddl-auto",()->"validate");
        r.add("chat.attachments.s3.endpoint",CuratedCatalogIntegrationTest::endpoint);r.add("chat.attachments.s3.bucket",()->"curated-catalog-test");
        r.add("chat.attachments.s3.access-key",()->"catalog-test");r.add("chat.attachments.s3.secret-key",()->"catalog-test-only-secret");
        r.add("chat.attachments.clamd.host",clam::getHost);r.add("chat.attachments.clamd.port",()->clam.getMappedPort(3310));
    }
    @Autowired CuratedCatalogImporter importer;
    @Autowired ObjectMapper mapper;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;
    @MockitoSpyBean(name="binaryMediaStorage") BinaryMediaStorage storage;
    @org.junit.jupiter.api.AfterAll static void releaseOwnContainers() { clam.stop();s3.stop();pg.stop(); }

    @Test void cloneBootstrapRetryUpdatesAndAdminOverridesWithRealScannerAndStorage() throws Exception {
        var dataset=CuratedCatalogDataset.load(Path.of("../../data/exercise-catalog/tamadu"),mapper);
        UUID legacy=UUID.randomUUID(),legacyVariation=UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.exercises(id,code,name) VALUES (?,'legacy-bench','Bench press')",legacy);
        jdbc.update("INSERT INTO fitness.exercise_variations(id,exercise_id,code,name) VALUES (?,?,'legacy-bench-default','Legacy bench')",legacyVariation,legacy);
        assertThat(importer.run(dataset,true)).allMatch(v->v.outcome().equals("WOULD_CREATE"));
        assertThat(count("exercise_catalog_sources")).isZero();assertThat(count("media_files")).isZero();
        doThrow(new com.fitnesscoaching.platform.common.exception.ScannerUnavailableException("simulated scanner outage"))
            .when(storage).scanAndVerifyClean(any(byte[].class));
        assertThatThrownBy(()->importer.run(dataset,false)).hasMessageContaining("simulated scanner outage");
        assertThat(count("exercise_catalog_sources")).isZero();assertThat(count("media_files")).isZero();
        reset(storage);
        AtomicInteger writes=new AtomicInteger();
        doAnswer(call->{if(writes.incrementAndGet()==4) throw new IllegalStateException("simulated interruption");return call.callRealMethod();})
            .when(storage).storeFile(anyString(),any(byte[].class),anyString());
        assertThatThrownBy(()->importer.run(dataset,false)).hasMessageContaining("simulated interruption");
        assertThat(count("exercise_catalog_sources")).isEqualTo(1);
        reset(storage);
        importer.run(dataset,false);
        assertThat(count("exercise_catalog_sources")).isEqualTo(42);
        assertThat(count("media_files")).isEqualTo(79);
        assertThat(count("exercise_media")).isEqualTo(79);
        assertThat(importer.run(dataset,false)).allMatch(v->v.outcome().equals("UNCHANGED"));
        assertThat(count("media_files")).isEqualTo(79);
        assertThat(jdbc.queryForObject("SELECT exercise_id FROM fitness.exercise_variations WHERE id=?",UUID.class,legacyVariation)).isEqualTo(legacy);

        UUID student=UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.users(id,email,password_hash,display_name,status) VALUES (?,?,'test','Fixture Student','ACTIVE')",student,student+"@example.com");
        var actor=jwt().jwt(j->j.subject(student.toString())).authorities(new SimpleGrantedAuthority("ROLE_STUDENT"));
        mvc.perform(get("/api/v1/exercises").param("tagCodes","GYMSTAR_CURATED_42").param("size","100").with(actor))
            .andExpect(status().isOk()).andExpect(jsonPath("$.totalItems").value(42))
            .andExpect(jsonPath("$.items.length()").value(42))
            .andExpect(jsonPath("$.items[*].mediaAvailable").value(org.hamcrest.Matchers.everyItem(org.hamcrest.Matchers.is(true))));
        for(var entry:dataset.entries()) {
            mvc.perform(get("/api/v1/exercises/{id}/thumbnail",entry.exerciseId()).with(actor))
                .andExpect(status().isOk()).andExpect(content().contentType("image/jpeg"));
            mvc.perform(get("/api/v1/exercises/{id}",entry.exerciseId()).with(actor))
                .andExpect(status().isOk()).andExpect(jsonPath("$.mediaAvailable").value(true))
                .andExpect(jsonPath("$.variations[0].media.length()").value(entry.assets().size()));
        }
        UUID coach=UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.users(id,email,password_hash,display_name,status) VALUES (?,?,'test','Fixture Coach','ACTIVE')",coach,coach+"@example.com");
        jdbc.update("INSERT INTO fitness.trainer_profiles(user_id,verification_status,is_active) VALUES (?,'VERIFIED',true)",coach);
        mvc.perform(get("/api/v1/exercises/{id}/thumbnail",dataset.entries().getFirst().exerciseId())
            .with(jwt().jwt(j->j.subject(coach.toString())).authorities(new SimpleGrantedAuthority("ROLE_TRAINER"))))
            .andExpect(status().isOk()).andExpect(content().contentType("image/jpeg"));

        var first=dataset.entries().getFirst();var second=dataset.entries().get(1);var third=dataset.entries().get(2);
        jdbc.update("UPDATE fitness.exercises SET name='Admin custom title',version=version+1 WHERE id=?",first.exerciseId());
        jdbc.update("UPDATE fitness.exercises SET admin_status='ARCHIVED',version=version+1 WHERE id=?",second.exerciseId());
        // Detect even an external admin update that forgot to increment the optimistic version.
        jdbc.update("UPDATE fitness.exercise_variations SET instructions='Admin custom cue' WHERE id=?",third.variationId());
        var repeat=importer.run(dataset,false);
        assertThat(repeat.stream().filter(v->v.outcome().equals("ADMIN_OVERRIDE_PRESERVED"))).hasSize(3);
        assertThat(jdbc.queryForObject("SELECT name FROM fitness.exercises WHERE id=?",String.class,first.exerciseId())).isEqualTo("Admin custom title");
        assertThat(jdbc.queryForObject("SELECT admin_status FROM fitness.exercises WHERE id=?",String.class,second.exerciseId())).isEqualTo("ARCHIVED");
        var fourth=dataset.entries().get(3);ObjectNode changed=(ObjectNode)fourth.data().deepCopy();changed.put("description","Versioned upstream clarification");
        var updated=new CuratedCatalogDataset.Entry(changed,CuratedCatalogDataset.sha(mapper.writeValueAsBytes(changed)),fourth.assets());
        assertThat(importer.run(new CuratedCatalogDataset("test-update",List.of(updated)),false).getFirst().outcome()).isEqualTo("UPDATED");
        assertThat(count("media_files")).isEqualTo(79);assertThat(count("exercise_media")).isEqualTo(79);

        UUID mediaId=jdbc.queryForObject("SELECT media_id FROM fitness.exercise_media WHERE exercise_variation_id=? ORDER BY sort_order LIMIT 1",UUID.class,first.variationId());
        mvc.perform(get("/api/v1/exercises/{id}/thumbnail",first.exerciseId()).with(actor)).andExpect(status().isOk()).andExpect(header().string("Cache-Control","private, no-store")).andExpect(content().contentType("image/jpeg"));
        mvc.perform(get("/api/v1/exercises/{id}/media/{media}/content",first.exerciseId(),mediaId).with(actor)).andExpect(status().isOk());
        mvc.perform(get("/api/v1/exercises/{id}/media/{media}/content",fourth.exerciseId(),mediaId).with(actor)).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/exercises/{id}/thumbnail",second.exerciseId()).with(actor)).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/exercises/{id}/thumbnail",first.exerciseId())).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/exercises/{id}/thumbnail",first.exerciseId()).with(jwt().authorities(new SimpleGrantedAuthority("ROLE_ADMIN")))).andExpect(status().isForbidden());
        jdbc.update("UPDATE fitness.media_files SET media_purpose='PROGRESS_PHOTO' WHERE id=?",mediaId);
        mvc.perform(get("/api/v1/exercises/{id}/media/{media}/content",first.exerciseId(),mediaId).with(actor)).andExpect(status().isNotFound());
    }
    private int count(String table) { return jdbc.queryForObject("SELECT count(*) FROM fitness."+table,Integer.class); }
}
