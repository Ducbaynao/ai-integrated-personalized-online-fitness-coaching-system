package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.config.JwtProperties;
import com.fitnesscoaching.platform.modules.media.MediaErasureOwnership;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort.AuthorizedMediaBytes;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort.UploadedExerciseImage;
import com.fitnesscoaching.platform.modules.media.application.service.AiExerciseImageMediaService;
import com.fitnesscoaching.platform.modules.student.application.port.in.StudentCapabilityQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import software.amazon.awssdk.core.ResponseInputStream;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.AbortableInputStream;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;
import software.amazon.awssdk.services.s3.model.DeleteObjectResponse;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectResponse;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.PutObjectResponse;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AiExerciseImageMediaIntegrationTest {

    private static final UUID STUDENT_1 = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final UUID STUDENT_2 = UUID.fromString("22222222-2222-2222-2222-222222222222");
    private static final UUID TRAINER_ONLY = UUID.fromString("33333333-3333-3333-3333-333333333333");
    private static final String INTERNAL_KEY = "test-img07-internal-key-32chars!!";

    static final Map<String, byte[]> IN_MEMORY_S3 = new ConcurrentHashMap<>();

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("img07_integration")
            .withUsername("fitness_app")
            .withPassword("testpass123");

    static {
        postgres.start();
    }

    @DynamicPropertySource
    static void configureProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("spring.flyway.enabled", () -> "true");
        registry.add("spring.flyway.schemas", () -> "fitness");
        registry.add("spring.flyway.default-schema", () -> "fitness");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
        registry.add("spring.datasource.hikari.connection-init-sql", () -> "SET search_path TO fitness, public;");
        registry.add("ai.service.internal-service-key", () -> INTERNAL_KEY);
        registry.add("ai.exercise-image.enabled", () -> "true");
        registry.add("ai.workflow.inbody-extract-enabled", () -> "true");
    }

    @TestConfiguration
    static class InMemoryMediaConfig {
        @Bean
        @Primary
        ExerciseImageMediaPort testExerciseImageMediaPort(
                NamedParameterJdbcTemplate jdbc,
                UserAccountStatusQuery accounts,
                StudentCapabilityQuery students
        ) {
            return new AiExerciseImageMediaService(
                    "http://localhost:9000",
                    "test-bucket",
                    "test-key",
                    "test-secret",
                    null,
                    3310,
                    () -> {
                        S3Client s3 = mock(S3Client.class);
                        when(s3.putObject(any(PutObjectRequest.class), any(RequestBody.class))).thenAnswer(inv -> {
                            PutObjectRequest req = inv.getArgument(0);
                            RequestBody body = inv.getArgument(1);
                            try (var is = body.contentStreamProvider().newStream()) {
                                IN_MEMORY_S3.put(req.key(), is.readAllBytes());
                            } catch (IOException e) {
                                throw new RuntimeException(e);
                            }
                            return PutObjectResponse.builder().build();
                        });
                        when(s3.getObject(any(GetObjectRequest.class))).thenAnswer(inv -> {
                            GetObjectRequest req = inv.getArgument(0);
                            byte[] data = IN_MEMORY_S3.get(req.key());
                            if (data == null) {
                                throw NoSuchKeyException.builder().message("missing").build();
                            }
                            return new ResponseInputStream<>(
                                    GetObjectResponse.builder().build(),
                                    AbortableInputStream.create(new ByteArrayInputStream(data))
                            );
                        });
                        when(s3.deleteObject(any(DeleteObjectRequest.class))).thenAnswer(inv -> {
                            DeleteObjectRequest req = inv.getArgument(0);
                            IN_MEMORY_S3.remove(req.key());
                            return DeleteObjectResponse.builder().build();
                        });
                        return s3;
                    },
                    bytes -> "CLEAN",
                    jdbc,
                    accounts,
                    students
            );
        }
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private JwtEncoder jwtEncoder;
    @Autowired private JwtProperties jwtProperties;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private TransactionTemplate txTemplate;
    @Autowired private MediaErasureOwnership mediaErasureOwnership;

    @BeforeEach
    void setUp() {
        IN_MEMORY_S3.clear();
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversation_turns");
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversations");
        jdbcTemplate.execute("DELETE FROM fitness.media_files");

        for (UUID uid : List.of(STUDENT_1, STUDENT_2)) {
            jdbcTemplate.update("""
                    INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                    VALUES (?, ?, 'hash', 'Student', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                    ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE'
                    """, uid, uid + "@fit.local");
            jdbcTemplate.update("""
                    INSERT INTO fitness.student_profiles (user_id, created_at, updated_at)
                    VALUES (?, clock_timestamp(), clock_timestamp())
                    ON CONFLICT (user_id) DO NOTHING
                    """, uid);
            jdbcTemplate.update("""
                    INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                    SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'STUDENT'
                    ON CONFLICT (user_id, role_id) DO UPDATE SET revoked_at = NULL
                    """, uid, uid);
        }

        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, 'trainer-only@fit.local', 'hash', 'Trainer', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE'
                """, TRAINER_ONLY);
        jdbcTemplate.update("""
                INSERT INTO fitness.trainer_profiles (user_id, created_at, updated_at)
                VALUES (?, clock_timestamp(), clock_timestamp())
                ON CONFLICT (user_id) DO NOTHING
                """, TRAINER_ONLY);
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'TRAINER'
                ON CONFLICT (user_id, role_id) DO UPDATE SET revoked_at = NULL
                """, TRAINER_ONLY, TRAINER_ONLY);
    }

    private String jwtFor(UUID userId, String role) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(jwtProperties.getIssuer())
                .subject(userId.toString())
                .issuedAt(now)
                .expiresAt(now.plus(1, ChronoUnit.HOURS))
                .claim("roles", List.of(role))
                .build();
        return jwtEncoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims))
                .getTokenValue();
    }

    private static byte[] validPngBytes() throws Exception {
        BufferedImage img = new BufferedImage(12, 12, BufferedImage.TYPE_INT_RGB);
        for (int i = 0; i < img.getHeight(); i++) img.setRGB(i, i, 0xffffff);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(img, "png", out);
        return out.toByteArray();
    }

    @Test
    void inbodyUploadCreatesCleanDedicatedMediaAndRestrictsReadToOwner() throws Exception {
        byte[] png = validPngBytes();
        var result = mockMvc.perform(multipart("/api/v1/ai/media/inbody-images")
                        .file(new MockMultipartFile("file", "inbody-synthetic.png", "image/png", png))
                        .header("Authorization", "Bearer " + jwtFor(STUDENT_1, "STUDENT")))
                .andExpect(status().isCreated()).andReturn();
        var mediaId = UUID.fromString(objectMapper.readTree(result.getResponse().getContentAsString()).get("mediaId").asText());
        assertThat(jdbcTemplate.queryForObject("SELECT media_purpose FROM fitness.media_files WHERE id=?", String.class, mediaId))
                .isEqualTo("AI_INBODY_IMAGE");
        assertThat(jdbcTemplate.queryForObject("SELECT scan_status FROM fitness.media_files WHERE id=?", String.class, mediaId))
                .isEqualTo("CLEAN");
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(
                        "/api/v1/ai/media/inbody-images/" + mediaId + "/bytes")
                        .header("Authorization", "Bearer " + jwtFor(STUDENT_1, "STUDENT")))
                .andExpect(status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.content().bytes(png));
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(
                        "/api/v1/ai/media/inbody-images/" + mediaId + "/bytes")
                        .header("Authorization", "Bearer " + jwtFor(STUDENT_2, "STUDENT")))
                .andExpect(status().isForbidden());
    }

    @Test
    void uploadBindInternalReadAndSecurityGuards() throws Exception {
        byte[] png = validPngBytes();
        MockMultipartFile file = new MockMultipartFile("file", "bench.png", "image/png", png);

        // Trainer without Student profile is denied upload
        mockMvc.perform(multipart("/api/v1/ai/media/exercise-images")
                        .file(file)
                        .header("Authorization", "Bearer " + jwtFor(TRAINER_ONLY, "TRAINER")))
                .andExpect(status().isForbidden());

        // Student-1 uploads clean PNG
        MvcResult uploadRes = mockMvc.perform(multipart("/api/v1/ai/media/exercise-images")
                        .file(file)
                        .header("Authorization", "Bearer " + jwtFor(STUDENT_1, "STUDENT")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.contentType").value("image/png"))
                .andReturn();
        JsonNode uploaded = objectMapper.readTree(uploadRes.getResponse().getContentAsString());
        UUID mediaId = UUID.fromString(uploaded.get("mediaId").asText());

        // Owner can download clean image bytes; non-owner and unauthenticated are blocked
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(
                        "/api/v1/ai/media/exercise-images/" + mediaId + "/bytes")
                        .header("Authorization", "Bearer " + jwtFor(STUDENT_1, "STUDENT")))
                .andExpect(status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.header()
                        .string("Cache-Control", org.hamcrest.Matchers.containsString("no-store")))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.content()
                        .bytes(png));

        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(
                        "/api/v1/ai/media/exercise-images/" + mediaId + "/bytes")
                        .header("Authorization", "Bearer " + jwtFor(STUDENT_2, "STUDENT")))
                .andExpect(status().isForbidden());

        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(
                        "/api/v1/ai/media/exercise-images/" + mediaId + "/bytes"))
                .andExpect(status().isUnauthorized());

        // Upload a second clean PNG (unbound to turn 1)
        MvcResult uploadRes2 = mockMvc.perform(multipart("/api/v1/ai/media/exercise-images")
                        .file(file)
                        .header("Authorization", "Bearer " + jwtFor(STUDENT_1, "STUDENT")))
                .andExpect(status().isCreated())
                .andReturn();
        UUID unboundMediaId = UUID.fromString(
                objectMapper.readTree(uploadRes2.getResponse().getContentAsString()).get("mediaId").asText());

        // Create Student-1 conversation
        MvcResult convRes = mockMvc.perform(post("/api/v1/ai/conversations")
                        .header("Authorization", "Bearer " + jwtFor(STUDENT_1, "STUDENT"))
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content("{\"actorRole\":\"STUDENT\",\"title\":\"Image test\"}"))
                .andExpect(status().isOk())
                .andReturn();
        UUID convId = UUID.fromString(
                objectMapper.readTree(convRes.getResponse().getContentAsString()).get("conversationId").asText());

        // Student-2 cannot attach Student-1's mediaId
        MvcResult conv2Res = mockMvc.perform(post("/api/v1/ai/conversations")
                        .header("Authorization", "Bearer " + jwtFor(STUDENT_2, "STUDENT"))
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content("{\"actorRole\":\"STUDENT\",\"title\":\"Other\"}"))
                .andExpect(status().isOk())
                .andReturn();
        UUID conv2Id = UUID.fromString(
                objectMapper.readTree(conv2Res.getResponse().getContentAsString()).get("conversationId").asText());

        mockMvc.perform(post("/api/v1/ai/conversations/" + conv2Id + "/turns")
                        .header("Authorization", "Bearer " + jwtFor(STUDENT_2, "STUDENT"))
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "message", "What exercise is this?",
                                "mediaId", mediaId.toString()))))
                .andExpect(status().isForbidden());

        // Student-1 sends turn with mediaId + operationKey
        MvcResult turnRes = mockMvc.perform(post("/api/v1/ai/conversations/" + convId + "/turns")
                        .header("Authorization", "Bearer " + jwtFor(STUDENT_1, "STUDENT"))
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "message", "What exercise is this?",
                                "operationKey", "op-img-1",
                                "mediaId", mediaId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.attachedMediaId").value(mediaId.toString()))
                .andReturn();
        JsonNode turnJson = objectMapper.readTree(turnRes.getResponse().getContentAsString());
        UUID turnId = UUID.fromString(turnJson.get("turnId").asText());
        UUID runId = UUID.fromString(turnJson.get("aiRunId").asText());

        // Idempotent replay with same operationKey + message + mediaId -> 200
        mockMvc.perform(post("/api/v1/ai/conversations/" + convId + "/turns")
                        .header("Authorization", "Bearer " + jwtFor(STUDENT_1, "STUDENT"))
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "message", "What exercise is this?",
                                "operationKey", "op-img-1",
                                "mediaId", mediaId.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.turnId").value(turnId.toString()));

        // Retry with same operationKey + message + DIFFERENT mediaId -> 409 Conflict
        mockMvc.perform(post("/api/v1/ai/conversations/" + convId + "/turns")
                        .header("Authorization", "Bearer " + jwtFor(STUDENT_1, "STUDENT"))
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "message", "What exercise is this?",
                                "operationKey", "op-img-1",
                                "mediaId", unboundMediaId.toString()))))
                .andExpect(status().isConflict());

        // Erasure ownership guard classifies all known FKs and detects bound AI media reference
        Boolean referenced = txTemplate.execute(s -> mediaErasureOwnership.hasNoNonChatReferences(mediaId));
        assertThat(referenced).isFalse();

        // Simulate active PENDING turn / RUNNING run so internal tool endpoint can read bytes
        jdbcTemplate.update("UPDATE fitness.ai_conversation_turns SET status = 'PENDING' WHERE id = ?", turnId);
        jdbcTemplate.update("UPDATE fitness.ai_runs SET status = 'RUNNING', completed_at = NULL WHERE id = ?", runId);

        // Missing internal key -> 401
        mockMvc.perform(post("/internal/v1/agent/tools/exercise-image-bytes")
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "runId", runId.toString(),
                                "actorId", STUDENT_1.toString(),
                                "actorRole", "STUDENT",
                                "subjectId", STUDENT_1.toString(),
                                "arguments", Map.of("mediaId", mediaId.toString())))))
                .andExpect(status().isUnauthorized());

        // Valid bound media -> 200 with exact bytes & SHA-256 header
        MvcResult internalBytes = mockMvc.perform(post("/internal/v1/agent/tools/exercise-image-bytes")
                        .header("X-Internal-Service-Key", INTERNAL_KEY)
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "runId", runId.toString(),
                                "actorId", STUDENT_1.toString(),
                                "actorRole", "STUDENT",
                                "subjectId", STUDENT_1.toString(),
                                "arguments", Map.of("mediaId", mediaId.toString())))))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Media-Sha256", uploaded.get("sha256").asText()))
                .andReturn();
        assertThat(internalBytes.getResponse().getContentAsByteArray()).isEqualTo(png);

        // Unbound mediaId (even though owned by STUDENT_1) -> 403 DENIED
        mockMvc.perform(post("/internal/v1/agent/tools/exercise-image-bytes")
                        .header("X-Internal-Service-Key", INTERNAL_KEY)
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "runId", runId.toString(),
                                "actorId", STUDENT_1.toString(),
                                "actorRole", "STUDENT",
                                "subjectId", STUDENT_1.toString(),
                                "arguments", Map.of("mediaId", unboundMediaId.toString())))))
                .andExpect(status().isForbidden());

        // Non-CLEAN scan_status -> 403 DENIED
        jdbcTemplate.update("UPDATE fitness.media_files SET scan_status = 'PENDING' WHERE id = ?", mediaId);
        mockMvc.perform(post("/internal/v1/agent/tools/exercise-image-bytes")
                        .header("X-Internal-Service-Key", INTERNAL_KEY)
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "runId", runId.toString(),
                                "actorId", STUDENT_1.toString(),
                                "actorRole", "STUDENT",
                                "subjectId", STUDENT_1.toString(),
                                "arguments", Map.of("mediaId", mediaId.toString())))))
                .andExpect(status().isForbidden());

        // Restore CLEAN then soft-delete -> 403 DENIED
        jdbcTemplate.update("UPDATE fitness.media_files SET scan_status = 'CLEAN', deleted_at = now() WHERE id = ?", mediaId);
        mockMvc.perform(post("/internal/v1/agent/tools/exercise-image-bytes")
                        .header("X-Internal-Service-Key", INTERNAL_KEY)
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "runId", runId.toString(),
                                "actorId", STUDENT_1.toString(),
                                "actorRole", "STUDENT",
                                "subjectId", STUDENT_1.toString(),
                                "arguments", Map.of("mediaId", mediaId.toString())))))
                .andExpect(status().isForbidden());

        // Restore active media, then cancel run -> 403 DENIED
        jdbcTemplate.update("UPDATE fitness.media_files SET deleted_at = NULL WHERE id = ?", mediaId);
        jdbcTemplate.update("UPDATE fitness.ai_runs SET status = 'CANCELLED' WHERE id = ?", runId);
        mockMvc.perform(post("/internal/v1/agent/tools/exercise-image-bytes")
                        .header("X-Internal-Service-Key", INTERNAL_KEY)
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "runId", runId.toString(),
                                "actorId", STUDENT_1.toString(),
                                "actorRole", "STUDENT",
                                "subjectId", STUDENT_1.toString(),
                                "arguments", Map.of("mediaId", mediaId.toString())))))
                .andExpect(status().isForbidden());
    }

    @Test
    void concurrentBindingWithSameOperationKeyAndDifferentMediaConflicts() throws Exception {
        byte[] png = validPngBytes();
        MockMultipartFile file = new MockMultipartFile("file", "squat.png", "image/png", png);
        String token = jwtFor(STUDENT_1, "STUDENT");

        UUID mediaA = UUID.fromString(objectMapper.readTree(
                mockMvc.perform(multipart("/api/v1/ai/media/exercise-images")
                                .file(file)
                                .header("Authorization", "Bearer " + token))
                        .andExpect(status().isCreated())
                        .andReturn().getResponse().getContentAsString()).get("mediaId").asText());

        UUID mediaB = UUID.fromString(objectMapper.readTree(
                mockMvc.perform(multipart("/api/v1/ai/media/exercise-images")
                                .file(file)
                                .header("Authorization", "Bearer " + token))
                        .andExpect(status().isCreated())
                        .andReturn().getResponse().getContentAsString()).get("mediaId").asText());

        UUID convId = UUID.fromString(objectMapper.readTree(
                mockMvc.perform(post("/api/v1/ai/conversations")
                                .header("Authorization", "Bearer " + token)
                                .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                                .content("{\"actorRole\":\"STUDENT\",\"title\":\"Concurrent Media\"}"))
                        .andExpect(status().isOk())
                        .andReturn().getResponse().getContentAsString()).get("conversationId").asText());

        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch gate = new CountDownLatch(1);
        try {
            Callable<Integer> callA = () -> {
                gate.await();
                return mockMvc.perform(post("/api/v1/ai/conversations/" + convId + "/turns")
                                .header("Authorization", "Bearer " + token)
                                .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(Map.of(
                                        "message", "Concurrent image test",
                                        "operationKey", "race-op-key",
                                        "mediaId", mediaA.toString()))))
                        .andReturn().getResponse().getStatus();
            };
            Callable<Integer> callB = () -> {
                gate.await();
                return mockMvc.perform(post("/api/v1/ai/conversations/" + convId + "/turns")
                                .header("Authorization", "Bearer " + token)
                                .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(Map.of(
                                        "message", "Concurrent image test",
                                        "operationKey", "race-op-key",
                                        "mediaId", mediaB.toString()))))
                        .andReturn().getResponse().getStatus();
            };
            Future<Integer> f1 = pool.submit(callA);
            Future<Integer> f2 = pool.submit(callB);
            gate.countDown();
            List<Integer> statuses = List.of(f1.get(), f2.get()).stream().sorted().toList();
            assertThat(statuses).containsExactly(200, 409);
        } finally {
            pool.shutdownNow();
        }
    }
}
