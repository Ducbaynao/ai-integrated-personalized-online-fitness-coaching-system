package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.config.JwtProperties;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.media.application.service.AiExerciseImageMediaService;
import com.fitnesscoaching.platform.modules.student.application.port.in.StudentCapabilityQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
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

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Path;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AiExerciseImageCrossLayerE2EIntegrationTest {

    private static final UUID STUDENT_ID = UUID.fromString("77777777-7777-7777-7777-777777777777");
    private static final String INTERNAL_KEY = "test-img08-e2e-internal-key-32!!";

    static final Map<String, byte[]> IN_MEMORY_S3 = new ConcurrentHashMap<>();

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("img08_e2e")
            .withUsername("fitness_app")
            .withPassword("testpass123");

    private static Process fastApiProcess;
    private static final int fastApiPort = freePort();

    static {
        postgres.start();
    }

    private static int freePort() {
        try (var socket = new java.net.ServerSocket(0)) {
            return socket.getLocalPort();
        } catch (IOException ex) {
            throw new IllegalStateException(ex);
        }
    }

    @AfterAll
    static void stopServer() throws Exception {
        if (fastApiProcess != null) {
            fastApiProcess.destroy();
            if (!fastApiProcess.waitFor(5, java.util.concurrent.TimeUnit.SECONDS)) {
                fastApiProcess.destroyForcibly();
            }
        }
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
        registry.add("ai.service.mode", () -> "http");
        registry.add("ai.service.base-url", () -> "http://127.0.0.1:" + fastApiPort);
        registry.add("ai.service.internal-service-key", () -> INTERNAL_KEY);
        registry.add("ai.exercise-image.enabled", () -> "true");
        registry.add("ai.workflow.recognition-cache-enabled", () -> "false");
    }

    @TestConfiguration
    static class InMemoryMediaConfig {
        @Bean
        @Primary
        ExerciseImageMediaPort e2eExerciseImageMediaPort(
                NamedParameterJdbcTemplate jdbc,
                UserAccountStatusQuery accounts,
                StudentCapabilityQuery students
        ) {
            return new AiExerciseImageMediaService(
                    "http://localhost:9000",
                    "e2e-bucket",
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

    @LocalServerPort private int localPort;
    @Autowired private MockMvc mockMvc;
    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private JwtEncoder jwtEncoder;
    @Autowired private JwtProperties jwtProperties;
    @Autowired private ObjectMapper objectMapper;

    private void startFastApiWithOfflineVisionReplay() throws Exception {
        if (fastApiProcess != null) {
            return;
        }
        Path service = Path.of("../ai-service").toAbsolutePath().normalize();
        String python = FastApiTestSupport.pythonExecutable(service);
        var pb = new ProcessBuilder(
                python,
                "-m", "uvicorn",
                "agent_http_fixture:app",
                "--app-dir", "tests",
                "--host", "127.0.0.1",
                "--port", String.valueOf(fastApiPort)
        );
        pb.directory(service.toFile());
        pb.environment().put("AGENT_HTTP_E2E", "true");
        pb.environment().put("INTERNAL_SERVICE_KEY", INTERNAL_KEY);
        pb.environment().put("BACKEND_BASE_URL", "http://127.0.0.1:" + localPort);
        pb.environment().put("NO_PROXY", "127.0.0.1,localhost");
        pb.environment().put("no_proxy", "127.0.0.1,localhost");
        pb.environment().put("OPENAI_API_KEY", "offline-test-key");
        pb.environment().put("RAG_RERANK_API_KEY", "offline-test-key");
        pb.environment().put("E2E_MODEL_URL", "http://127.0.0.1:" + fastApiPort + "/test/model");
        pb.environment().put("E2E_RERANK_URL", "http://127.0.0.1:" + fastApiPort + "/test/rerank");
        pb.environment().put("AI_EXERCISE_IMAGE_ENABLED", "true");
        // Exercise the local HTTP Vision replay regardless of developer .env / F01 defaults.
        pb.environment().put("EXERCISE_IMAGE_VISION_PROVIDER", "openai");
        pb.environment().put("PYTHONPATH", service.toString());
        pb.redirectErrorStream(true).redirectOutput(Path.of("target/img08-fastapi-e2e.log").toFile());
        fastApiProcess = pb.start();
        for (int i = 0; i < 120; i++) {
            try {
                if (controlRequest("/health", null).statusCode() == 200) {
                    return;
                }
            } catch (IOException ignored) {
            }
            Thread.sleep(100);
        }
        throw new IllegalStateException("Real FastAPI with vision runtime failed to start; see target/img08-fastapi-e2e.log");
    }

    private HttpResponse<String> controlRequest(String path, String body) throws Exception {
        var builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + fastApiPort + path))
                .timeout(java.time.Duration.ofSeconds(2));
        if (body == null) {
            builder.GET();
        } else {
            builder.header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body));
        }
        var response = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build()
                .send(builder.build(), HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).as("Fixture control HTTP response").isEqualTo(200);
        return response;
    }

    @BeforeEach
    void setUp() {
        IN_MEMORY_S3.clear();
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversation_turns");
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversations");
        jdbcTemplate.execute("DELETE FROM fitness.media_files");

        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, 'img08-e2e@fit.local', 'hash', 'Student E2E', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE'
                """, STUDENT_ID);
        jdbcTemplate.update("""
                INSERT INTO fitness.student_profiles (user_id, created_at, updated_at)
                VALUES (?, clock_timestamp(), clock_timestamp())
                ON CONFLICT (user_id) DO NOTHING
                """, STUDENT_ID);
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'STUDENT'
                ON CONFLICT (user_id, role_id) DO UPDATE SET revoked_at = NULL
                """, STUDENT_ID, STUDENT_ID);
    }

    private String bearer() {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(jwtProperties.getIssuer())
                .subject(STUDENT_ID.toString())
                .issuedAt(now)
                .expiresAt(now.plus(1, ChronoUnit.HOURS))
                .claim("roles", List.of("STUDENT"))
                .build();
        return "Bearer " + jwtEncoder.encode(
                JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims))
                .getTokenValue();
    }

    @Test
    void springToFastApiVisionReplayPersistenceAndMidFlightDeletionRejection() throws Exception {
        startFastApiWithOfflineVisionReplay();
        controlRequest("/test/control", "{\"vision_case_index\":0,\"vision_calls\":0,\"release\":true}");

        String token = bearer();
        var imageBytes = new java.io.ByteArrayOutputStream();
        var image = new java.awt.image.BufferedImage(128, 128, java.awt.image.BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < image.getHeight(); y++) {
            for (int x = 0; x < image.getWidth(); x++) {
                image.setRGB(x, y, (2 * x << 16) | (2 * y << 8) | ((x ^ y) * 2));
            }
        }
        javax.imageio.ImageIO.write(image, "jpeg", imageBytes);
        byte[] jpegBytes = imageBytes.toByteArray();
        MockMultipartFile file = new MockMultipartFile("file", "smoke.jpg", "image/jpeg", jpegBytes);

        // 1. Upload image through Spring Media API
        JsonNode uploaded = objectMapper.readTree(mockMvc.perform(multipart("/api/v1/ai/media/exercise-images")
                        .file(file)
                        .header("Authorization", token))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString());
        UUID mediaId = UUID.fromString(uploaded.get("mediaId").asText());

        // 2. Create Student conversation
        UUID convId = UUID.fromString(objectMapper.readTree(mockMvc.perform(post("/api/v1/ai/conversations")
                        .header("Authorization", token)
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content("{\"actorRole\":\"STUDENT\",\"title\":\"IMG-08 E2E\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString()).get("conversationId").asText());

        // 3. Real Spring -> FastAPI -> authorized image bytes; replay saved Vision response locally.
        JsonNode turn1 = objectMapper.readTree(mockMvc.perform(post("/api/v1/ai/conversations/" + convId + "/turns")
                        .header("Authorization", token)
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "message", "EXERCISE_IMAGE_E2E Nhận diện bài tập",
                                "operationKey", "e2e-img-1",
                                "mediaId", mediaId.toString()))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());

        assertThat(turn1.get("status").asText()).as("turn1=%s", turn1).isEqualTo("SUCCEEDED");
        assertThat(turn1.get("resultType").asText()).isEqualTo("INFORMATION");
        assertThat(turn1.get("citations").size()).isZero();
        assertThat(turn1.get("attachedMediaId").asText()).isEqualTo(mediaId.toString());
        assertThat(turn1.get("assistantMessage").asText())
                .contains("Ảnh cho thấy bài plank.")
                .doesNotContain("gpt-4.1")
                .doesNotContain("IMAGE-001")
                .doesNotContain("uncalibrated_softmax");
        assertThat(objectMapper.readTree(controlRequest("/test/control", null).body())
                .get("vision_calls").asInt()).as("Vision must call the local HTTP provider").isEqualTo(1);

        // Replay historical provider decisions to test persistence/rendering, not current-prompt accuracy.
        // Persist and reload both out-of-scope and ASK through the public Backend API.
        String clarification = null;
        for (int caseIndex = 1; caseIndex <= 2; caseIndex++) {
            controlRequest("/test/control", "{\"vision_case_index\":" + caseIndex + "}");
            JsonNode replay = objectMapper.readTree(mockMvc.perform(post("/api/v1/ai/conversations/" + convId + "/turns")
                            .header("Authorization", token)
                            .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of(
                                    "message", "Nhận diện ảnh bài tập",
                                    "operationKey", "e2e-replay-" + caseIndex,
                                    "mediaId", mediaId.toString()))))
                    .andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString());
            assertThat(replay.get("status").asText()).isEqualTo("SUCCEEDED");
            if (caseIndex == 1) {
                assertThat(replay.get("resultType").asText()).isEqualTo("INFORMATION");
                assertThat(replay.get("assistantMessage").asText()).contains("không cho thấy hoạt động tập luyện");
            } else {
                assertThat(replay.get("resultType").asText()).isEqualTo("CLARIFICATION_REQUIRED");
                assertThat(replay.get("reasonCode").asText()).isEqualTo("CLARIFICATION_REQUIRED");
                clarification = replay.get("clarificationQuestion").asText();
                assertThat(clarification).contains("Bạn có thể gửi ảnh khác", "vị trí tay, chân");
            }
            assertThat(objectMapper.readTree(controlRequest("/test/control", null).body())
                    .get("vision_calls").asInt()).as("Each case must reach the local Vision replay")
                    .isEqualTo(caseIndex + 1);
            JsonNode saved = objectMapper.readTree(mockMvc.perform(get("/api/v1/ai/conversations/" + convId)
                            .header("Authorization", token))
                    .andExpect(status().isOk()).andReturn().getResponse().getContentAsString())
                    .get("turns").get(caseIndex);
            assertThat(saved.get("resultType")).isEqualTo(replay.get("resultType"));
            assertThat(saved.get("assistantMessage")).isEqualTo(replay.get("assistantMessage"));
            assertThat(saved.get("clarificationQuestion")).isEqualTo(replay.get("clarificationQuestion"));
        }

        // 4. Mid-flight media deletion: revoke while the local Vision HTTP response is held.
        controlRequest("/test/control", "{\"waiting\":false,\"release\":false}");
        var pool = Executors.newSingleThreadExecutor();
        try {
            Future<MvcResult> pendingFuture = pool.submit(() -> mockMvc.perform(
                    post("/api/v1/ai/conversations/" + convId + "/turns")
                            .header("Authorization", token)
                            .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of(
                                    "message", "EXERCISE_IMAGE_REVOKE_MID_TURN",
                                    "operationKey", "e2e-img-revoke",
                                    "mediaId", mediaId.toString()))))
                    .andReturn());

            boolean reachedPause = false;
            for (int i = 0; i < 80; i++) {
                JsonNode ctrl = objectMapper.readTree(controlRequest("/test/control", null).body());
                if (ctrl.get("waiting").asBoolean()) {
                    reachedPause = true;
                    break;
                }
                Thread.sleep(50);
            }
            assertThat(reachedPause).isTrue();

            // Soft-delete the bound image mid-flight, then release FastAPI
            jdbcTemplate.update("UPDATE fitness.media_files SET deleted_at = now() WHERE id = ?", mediaId);
            controlRequest("/test/control", "{\"release\":true}");

            JsonNode turn2 = objectMapper.readTree(pendingFuture.get().getResponse().getContentAsString());
            assertThat(turn2.get("status").asText()).isEqualTo("FAILED");
            assertThat(turn2.get("resultType").asText()).isEqualTo("BLOCKED");
            assertThat(turn2.get("reasonCode").asText()).isEqualTo("WF_ACCESS_DENIED");
            assertThat(turn2.get("citations").size()).isZero();
            assertThat(turn2.get("proposalDraft").isNull()).isTrue();
            assertThat(turn2.get("recognition").isNull()).isTrue();
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.ai_conversation_contexts WHERE turn_id=?",
                    Integer.class, UUID.fromString(turn2.get("turnId").asText()))).isZero();
            assertThat(turn2.get("assistantMessage").isNull() || turn2.get("assistantMessage").asText().isBlank()).isTrue();

            // History readback MUST NOT expose the blocked/revoked answer
            JsonNode convDetail = objectMapper.readTree(mockMvc.perform(get("/api/v1/ai/conversations/" + convId)
                            .header("Authorization", token))
                    .andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString());
            assertThat(convDetail.get("turns").size()).isEqualTo(4);
            assertThat(convDetail.get("turns").get(2).get("clarificationQuestion").asText()).isEqualTo(clarification);
            assertThat(convDetail.get("turns").get(3).get("status").asText()).isEqualTo("FAILED");
            assertThat(convDetail.get("turns").get(3).get("assistantMessage").isNull()).isTrue();
            assertThat(convDetail.get("turns").get(3).get("citations").size()).isZero();
            assertThat(convDetail.get("turns").get(3).get("recognition").isNull()).isTrue();
        } finally {
            controlRequest("/test/control", "{\"waiting\":false,\"release\":true,\"vision_case_index\":0}");
            pool.shutdownNow();
        }
    }
}
