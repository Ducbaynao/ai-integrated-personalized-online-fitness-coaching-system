package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.modules.chat.ChatFailure;
import com.fitnesscoaching.platform.modules.chat.SocialChatService;
import com.fitnesscoaching.platform.modules.chat.ChatService;
import com.fitnesscoaching.platform.modules.chat.ChatObjectStorage;
import com.fitnesscoaching.platform.modules.chat.ClamdAttachmentScanner;
import com.fitnesscoaching.platform.modules.chat.ChatUpdatesSocket;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingLifecycleUseCase;
import com.fitnesscoaching.platform.modules.notification.InAppNotificationService;
import com.fitnesscoaching.platform.modules.notification.ExpoPushGateway;
import com.fitnesscoaching.platform.modules.notification.PushDeliveryWorker;
import com.fitnesscoaching.platform.modules.user.application.service.AccountDataExportService;
import com.fitnesscoaching.platform.modules.user.application.service.AccountErasureService;
import com.fitnesscoaching.platform.modules.user.application.service.AccountErasureWorker;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutChatResourceQuery;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.util.UUID;
import java.util.Map;
import java.io.ByteArrayOutputStream;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.zip.ZipInputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.mockito.Mockito.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {"app.scheduling.enabled=false", "push.expo.enabled=true",
        "account.erasure.request-enabled=true", "account.erasure.worker-enabled=false"})
class ChatNotificationIntegrationTest {
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("chat_b08_disposable").withUsername("fitness_app").withPassword("testpass123");
    static { postgres.start(); }
    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("spring.flyway.enabled", () -> "true");
        registry.add("spring.flyway.schemas", () -> "fitness");
        registry.add("spring.flyway.default-schema", () -> "fitness");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
    }

    @Autowired ChatService chat;
    @Autowired InAppNotificationService notifications;
    @Autowired PushDeliveryWorker pushWorker;
    @Autowired CoachingLifecycleUseCase lifecycle;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;
    @Autowired ChatUpdatesSocket socket;
    @Autowired AccountDataExportService dataExport;
    @Autowired AccountErasureService erasure;
    @Autowired AccountErasureWorker erasureWorker;
    @MockitoBean ChatObjectStorage storage;
    @MockitoBean ClamdAttachmentScanner scanner;
    @MockitoBean ExpoPushGateway expo;
    @MockitoBean WorkoutChatResourceQuery workoutLinks;

    @Test void linkedResourceRequiresBothSourceReadersAndConcealsAfterRevocation() throws Exception {
        UUID student = student(), trainer = trainer();
        UUID relationship = activate(student, trainer);
        UUID period = chat.send(student, student, "Initial", UUID.randomUUID()).conversationId();
        UUID coachingPeriod = chat.detail(student, period).coachingPeriodId();
        UUID plan = UUID.randomUUID(), version = UUID.randomUUID(), key = UUID.randomUUID();
        when(workoutLinks.canReadPublishedVersion(student, student, coachingPeriod, plan, version)).thenReturn(true);
        when(workoutLinks.canReadPublishedVersion(trainer, student, coachingPeriod, plan, version)).thenReturn(true);
        String payload = "{\"type\":\"WORKOUT_PLAN_VERSION\",\"resourceId\":\"" + version
                + "\",\"parentId\":\"" + plan + "\",\"commandKey\":\"" + key + "\"}";
        String sent = mvc.perform(post("/api/v1/chat/students/{id}/linked-resources", student)
                .with(jwt().jwt(j -> j.subject(student.toString()))).contentType("application/json")
                .content(payload)).andExpect(status().isCreated())
                .andExpect(jsonPath("$.linkedResourceAvailable").value(true))
                .andReturn().getResponse().getContentAsString();
        UUID messageId = UUID.fromString(com.jayway.jsonpath.JsonPath.read(sent, "$.id"));
        assertThat(jdbc.queryForObject("SELECT shared_entity_type FROM fitness.messages WHERE id=?",
                String.class, messageId)).isEqualTo("WORKOUT_PLAN_VERSION");
        assertThat(jdbc.queryForObject("SELECT shared_parent_id FROM fitness.messages WHERE id=?",
                UUID.class, messageId)).isEqualTo(plan);
        mvc.perform(post("/api/v1/chat/students/{id}/linked-resources", student)
                .with(jwt().jwt(j -> j.subject(student.toString()))).contentType("application/json")
                .content(payload)).andExpect(status().isCreated()).andExpect(jsonPath("$.id").value(messageId.toString()));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.messages WHERE shared_entity_id=?",
                Integer.class, version)).isEqualTo(1);
        mvc.perform(get("/api/v1/chat/messages/{id}/linked-resource", messageId)
                .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.resourceId").value(version.toString()));

        when(workoutLinks.canReadPublishedVersion(trainer, student, coachingPeriod, plan, version)).thenReturn(false);
        mvc.perform(get("/api/v1/chat/messages/{id}/linked-resource", messageId)
                .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.errorCode").value("CHAT_LINK_NOT_FOUND"));
        mvc.perform(get("/api/v1/chat/conversations/{id}/messages", period)
                .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].linkedResourceAvailable").value(false))
                .andExpect(jsonPath("$.items[0].linkedResourceId").isEmpty());
        mvc.perform(get("/api/v1/chat/conversations/{id}/messages", period)
                .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].linkedResourceAvailable").value(false))
                .andExpect(jsonPath("$.items[0].linkedResourceId").isEmpty());
        mvc.perform(get("/api/v1/chat/messages/{id}/linked-resource", messageId)
                .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.errorCode").value("CHAT_LINK_NOT_FOUND"));
        lifecycle.relationshipAction(student, relationship, "PAUSE", 1, null, UUID.randomUUID());
        mvc.perform(get("/api/v1/chat/messages/{id}/linked-resource", messageId)
                .with(jwt().jwt(j -> j.subject(trainer.toString())))).andExpect(status().isNotFound());
    }

    @Test void pushStartsOffThenQueuesOnlyAfterOptInAndTracksProviderSeparatelyFromDevice() throws Exception {
        UUID student = student(), trainer = trainer(), device = UUID.randomUUID();
        activate(student, trainer);
        mvc.perform(get("/api/v1/notifications/me/push/preferences")
                .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$").isEmpty());
        chat.send(student, student, "Before opt-in", UUID.randomUUID());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.push_delivery_attempts", Integer.class)).isZero();
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put(
                        "/api/v1/notifications/me/push/devices/{id}", device)
                .with(jwt().jwt(j -> j.subject(trainer.toString()))).contentType("application/json")
                .content("{\"expoPushToken\":\"ExpoPushToken[test-token]\"}"))
                .andExpect(status().isNoContent());
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put(
                        "/api/v1/notifications/me/push/preferences/CHAT")
                .with(jwt().jwt(j -> j.subject(trainer.toString()))).contentType("application/json")
                .content("{\"enabled\":true,\"timezone\":\"+07:00\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errorCode").value("PUSH_TIMEZONE_INVALID"));
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put(
                        "/api/v1/notifications/me/push/preferences/CHAT")
                .with(jwt().jwt(j -> j.subject(trainer.toString()))).contentType("application/json")
                .content("{\"enabled\":true,\"timezone\":\"Asia/Ho_Chi_Minh\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(true));
        UUID key = UUID.randomUUID();
        ChatService.Message message = chat.send(student, student, "After opt-in", key);
        assertThat(chat.send(student, student, "After opt-in", key).id()).isEqualTo(message.id());
        UUID notice = jdbc.queryForObject("""
                SELECT n.id FROM fitness.notifications n WHERE n.related_entity_id=? AND n.recipient_user_id=?
                """, UUID.class, message.id(), trainer);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.push_delivery_attempts WHERE notification_id=?",
                Integer.class, notice)).isEqualTo(1);
        when(expo.send("ExpoPushToken[test-token]", notice))
                .thenReturn(new ExpoPushGateway.Result(true, "expo-ticket-1", null));
        pushWorker.dispatch();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.push_delivery_attempts WHERE notification_id=?",
                String.class, notice)).isEqualTo("TICKET_ACCEPTED");
        assertThat(jdbc.queryForObject("SELECT read_at FROM fitness.notifications WHERE id=?",
                java.sql.Timestamp.class, notice)).isNull();
        jdbc.update("UPDATE fitness.push_delivery_attempts SET attempted_at=clock_timestamp()-interval '1 minute', "
                + "next_attempt_at=clock_timestamp()-interval '1 minute' "
                + "WHERE notification_id=?", notice);
        when(expo.receipt("expo-ticket-1"))
                .thenReturn(new ExpoPushGateway.Result(true, "expo-ticket-1", null));
        pushWorker.inspectReceipts();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.push_delivery_attempts WHERE notification_id=?",
                String.class, notice)).isEqualTo("PROVIDER_ACCEPTED");
        mvc.perform(get("/api/v1/notifications/me/push/deliveries/{id}", notice)
                .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].status").value("PROVIDER_ACCEPTED"));
        mvc.perform(post("/api/v1/notifications/me/push/devices/{device}/received/{notice}", device, notice)
                .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isNoContent());
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.push_delivery_attempts WHERE notification_id=?",
                String.class, notice)).isEqualTo("DEVICE_ACKNOWLEDGED");
        assertThat(jdbc.queryForObject("SELECT read_at FROM fitness.notifications WHERE id=?",
                java.sql.Timestamp.class, notice)).isNull();
    }

    @Test void pausedTrainerCannotReceiveQueuedPushOrAcknowledgeIt() throws Exception {
        UUID student = student(), trainer = trainer(), device = UUID.randomUUID();
        UUID relationship = activate(student, trainer);
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put(
                        "/api/v1/notifications/me/push/devices/{id}", device)
                .with(jwt().jwt(j -> j.subject(trainer.toString()))).contentType("application/json")
                .content("{\"expoPushToken\":\"ExpoPushToken[other-token]\"}"))
                .andExpect(status().isNoContent());
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put(
                        "/api/v1/notifications/me/push/preferences/CHAT")
                .with(jwt().jwt(j -> j.subject(trainer.toString()))).contentType("application/json")
                .content("{\"enabled\":true,\"timezone\":\"Etc/UTC\"}"))
                .andExpect(status().isOk());
        ChatService.Message message = chat.send(student, student, "Pending", UUID.randomUUID());
        UUID notice = jdbc.queryForObject("SELECT id FROM fitness.notifications WHERE related_entity_id=?",
                UUID.class, message.id());
        lifecycle.relationshipAction(student, relationship, "PAUSE", 1, null, UUID.randomUUID());
        pushWorker.dispatch();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.push_delivery_attempts WHERE notification_id=?",
                String.class, notice)).isEqualTo("SKIPPED");
        verify(expo, never()).send("ExpoPushToken[other-token]", notice);
        mvc.perform(get("/api/v1/notifications/me/push/deliveries/{id}", notice)
                .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isNotFound());
        mvc.perform(post("/api/v1/notifications/me/push/devices/{device}/received/{notice}", device, notice)
                .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isNotFound());
    }

    @Test void competingPushWorkersDoNotSubmitTheSameNoticeTwice() throws Exception {
        UUID student = student(), trainer = trainer(), device = UUID.randomUUID();
        activate(student, trainer);
        jdbc.update("INSERT INTO fitness.push_devices(user_id,device_key,expo_token) VALUES (?,?,?)",
                trainer, device, "ExpoPushToken[race-token]");
        jdbc.update("""
                INSERT INTO fitness.notification_preferences(user_id,event_type,channel,enabled,timezone)
                VALUES (?,'CHAT','PUSH',true,'Etc/UTC')
                """, trainer);
        ChatService.Message message = chat.send(student, student, "One push", UUID.randomUUID());
        UUID notice = jdbc.queryForObject("SELECT id FROM fitness.notifications WHERE related_entity_id=?",
                UUID.class, message.id());
        CountDownLatch providerEntered = new CountDownLatch(1), release = new CountDownLatch(1);
        when(expo.send("ExpoPushToken[race-token]", notice)).thenAnswer(invocation -> {
            providerEntered.countDown();
            if (!release.await(10, TimeUnit.SECONDS)) throw new IllegalStateException("test latch timed out");
            return new ExpoPushGateway.Result(true, "ticket-race", null);
        });
        try (var workers = Executors.newFixedThreadPool(2)) {
            var first = workers.submit(pushWorker::dispatch);
            assertThat(providerEntered.await(10, TimeUnit.SECONDS)).isTrue();
            var second = workers.submit(pushWorker::dispatch);
            second.get(10, TimeUnit.SECONDS); // Claimed state is committed; provider I/O holds no row lock.
            release.countDown();
            first.get(10, TimeUnit.SECONDS);
        } finally { release.countDown(); }
        verify(expo, times(1)).send("ExpoPushToken[race-token]", notice);
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.push_delivery_attempts WHERE notification_id=?",
                String.class, notice)).isEqualTo("TICKET_ACCEPTED");
    }

    @Test void attachmentUploadReplayScannerAndDownloadRecheckAuthority() throws Exception {
        UUID student = student(), trainer = trainer();
        UUID relationship = activate(student, trainer);
        byte[] png = new byte[] {(byte) 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1};
        when(storage.bucket()).thenReturn("private-chat-test");
        when(storage.get(anyString())).thenReturn(png);
        UUID key = UUID.randomUUID();
        String sent = mvc.perform(multipart("/api/v1/chat/students/{id}/attachments", student)
                        .file(new MockMultipartFile("file", "photo.png", "image/png", png))
                        .param("commandKey", key.toString())
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.attachmentName").value("photo.png"))
                .andReturn().getResponse().getContentAsString();
        UUID attachment = UUID.fromString(com.jayway.jsonpath.JsonPath.read(sent, "$.attachmentId"));
        UUID message = UUID.fromString(com.jayway.jsonpath.JsonPath.read(sent, "$.id"));
        assertThat(notifications.list(trainer, 0, 20).items()).filteredOn(item -> item.eventType().equals("CHAT_MESSAGE"))
                .singleElement().satisfies(item -> assertThat(item.body()).isEqualTo("Bạn có tin nhắn mới")
                        .doesNotContain("photo.png"));
        mvc.perform(multipart("/api/v1/chat/students/{id}/attachments", student)
                        .file(new MockMultipartFile("file", "photo.png", "image/png", png))
                        .param("commandKey", key.toString())
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.id").value(message.toString()));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.message_attachments WHERE message_id=?",
                Integer.class, message)).isEqualTo(1);
        mvc.perform(get("/api/v1/chat/attachments/{id}/content", attachment)
                        .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isOk());
        UUID outsider = user("Outsider");
        mvc.perform(get("/api/v1/chat/attachments/{id}/content", attachment)
                        .with(jwt().jwt(j -> j.subject(outsider.toString()))))
                .andExpect(status().isNotFound());
        lifecycle.relationshipAction(student, relationship, "PAUSE", 1, null, UUID.randomUUID());
        mvc.perform(get("/api/v1/chat/attachments/{id}/content", attachment)
                        .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/chat/attachments/{id}/content", attachment)
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk());
    }

    @Test void jpegAliasIsStoredCanonicallyOnlyWhenBytesHaveJpegSignature() throws Exception {
        UUID student = student(), trainer = trainer();
        activate(student, trainer);
        byte[] jpeg = new byte[] {(byte) 0xff, (byte) 0xd8, (byte) 0xff, (byte) 0xe0, 1};
        when(storage.bucket()).thenReturn("private-chat-test");
        mvc.perform(multipart("/api/v1/chat/students/{id}/attachments", student)
                        .file(new MockMultipartFile("file", "picture.jpg", "image/jpg", jpeg))
                        .param("commandKey", UUID.randomUUID().toString())
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.attachmentContentType").value("image/jpeg"));
        mvc.perform(multipart("/api/v1/chat/students/{id}/attachments", student)
                        .file(new MockMultipartFile("file", "fake.jpg", "image/jpg", "%PDF-1.7".getBytes()))
                        .param("commandKey", UUID.randomUUID().toString())
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isBadRequest());
    }

    @Test void disabledParticipantsCannotReadRetainedAttachmentOrNoticeAndQueuedPushIsSkipped() throws Exception {
        UUID student = student(), trainer = trainer(), device = UUID.randomUUID();
        activate(student, trainer);
        jdbc.update("INSERT INTO fitness.push_devices(user_id,device_key,expo_token) VALUES (?,?,?)",
                trainer, device, "ExpoPushToken[lifecycle-test]");
        jdbc.update("""
                INSERT INTO fitness.notification_preferences(user_id,event_type,channel,enabled,timezone)
                VALUES (?,'CHAT','PUSH',true,'Etc/UTC')
                """, trainer);
        byte[] png = new byte[] {(byte) 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1};
        when(storage.bucket()).thenReturn("private-chat-test");
        when(storage.get(anyString())).thenReturn(png);
        String sent = mvc.perform(multipart("/api/v1/chat/students/{id}/attachments", student)
                        .file(new MockMultipartFile("file", "photo.png", "image/png", png))
                        .param("commandKey", UUID.randomUUID().toString())
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        UUID attachment = UUID.fromString(com.jayway.jsonpath.JsonPath.read(sent, "$.attachmentId"));
        UUID message = UUID.fromString(com.jayway.jsonpath.JsonPath.read(sent, "$.id"));
        UUID notice = jdbc.queryForObject("""
                SELECT id FROM fitness.notifications WHERE recipient_user_id=? AND related_entity_id=?
                """, UUID.class, trainer, message);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.push_delivery_attempts WHERE notification_id=?",
                Integer.class, notice)).isEqualTo(1);

        jdbc.update("UPDATE fitness.users SET status='DISABLED' WHERE id=?", trainer);
        org.mockito.Mockito.clearInvocations(storage);
        mvc.perform(get("/api/v1/chat/attachments/{id}/content", attachment)
                        .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/notifications/me")
                        .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isNotFound());
        pushWorker.dispatch();
        verify(expo, never()).send(anyString(), org.mockito.ArgumentMatchers.eq(notice));
        verify(storage, never()).get(anyString());
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.push_delivery_attempts WHERE notification_id=?",
                String.class, notice)).isEqualTo("SKIPPED");

        mvc.perform(get("/api/v1/chat/attachments/{id}/content", attachment)
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk());
        jdbc.update("UPDATE fitness.users SET status='DISABLED' WHERE id=?", student);
        mvc.perform(get("/api/v1/chat/attachments/{id}/content", attachment)
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isNotFound());
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.message_attachments ma
                JOIN fitness.media_files mf ON mf.id=ma.media_id
                WHERE ma.id=? AND mf.deleted_at IS NULL
                """, Integer.class, attachment)).isEqualTo(1);
    }

    @Test void accountExportContainsOnlyOwnAuthorizedMessagesAndAttachmentBytes() throws Exception {
        UUID student = student(), trainer = trainer();
        activate(student, trainer);
        byte[] png = new byte[] {(byte) 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1};
        when(storage.bucket()).thenReturn("private-chat-test");
        when(storage.get(anyString())).thenReturn(png);
        chat.send(student, student, "My own text", UUID.randomUUID());
        ChatService.Message own = chat.sendAttachment(student, student, "mine.png", "image/png",
                png, UUID.randomUUID());
        chat.send(trainer, student, "Trainer private reply", UUID.randomUUID());
        ChatService.Message other = chat.sendAttachment(trainer, student, "theirs.png", "image/png",
                png, UUID.randomUUID());

        var archive = new ByteArrayOutputStream();
        dataExport.writeExport(student, archive);
        Map<String, byte[]> entries = new HashMap<>();
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(archive.toByteArray()))) {
            java.util.zip.ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) entries.put(entry.getName(), zip.readAllBytes());
        }
        assertThat(entries.keySet()).contains("account.json", "push-preferences.json", "sent-messages.ndjson",
                "attachments/" + own.attachmentId() + ".png")
                .doesNotContain("attachments/" + other.attachmentId() + ".png");
        assertThat(new String(entries.get("sent-messages.ndjson"), StandardCharsets.UTF_8))
                .contains("My own text", "mine.png").doesNotContain("Trainer private reply", "theirs.png");
        assertThat(entries.get("attachments/" + own.attachmentId() + ".png")).containsExactly(png);
        assertThat(new String(entries.get("account.json"), StandardCharsets.UTF_8))
                .contains(student.toString()).doesNotContain("password_hash", "expo_token");

        var streamed = mvc.perform(get("/api/v1/users/me/data-export")
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(request().asyncStarted()).andReturn();
        mvc.perform(asyncDispatch(streamed)).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"));

        jdbc.update("UPDATE fitness.users SET status='DISABLED' WHERE id=?", student);
        assertThatThrownBy(() -> dataExport.writeExport(student, new ByteArrayOutputStream()))
                .isInstanceOf(AccountDataExportService.AccountDataUnavailable.class);
        mvc.perform(get("/api/v1/users/me/data-export")
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.errorCode").value("ACCOUNT_DATA_NOT_FOUND"));
    }

    @Test void erasureKeepsOtherPartysMessageButConcealsAndDeletesOnlySendersObject() {
        UUID student = student(), trainer = trainer();
        activate(student, trainer);
        byte[] png = new byte[] {(byte) 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1};
        when(storage.bucket()).thenReturn("private-chat-test");
        ChatService.Message sent = chat.sendAttachment(student, student, "private.png", "image/png",
                png, UUID.randomUUID());
        ChatService.Message other = chat.send(trainer, student, "Retained trainer message", UUID.randomUUID());
        chat.acknowledge(student, other.id(), "READ");
        jdbc.update("""
                UPDATE fitness.conversation_members SET is_muted=true,last_read_at=clock_timestamp()
                WHERE conversation_id=? AND user_id=?
                """, sent.conversationId(), student);
        byte[] secret = new byte[32];
        new java.security.SecureRandom().nextBytes(secret);
        String key = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(secret);
        var request = erasure.request(student, UUID.randomUUID(), key);
        assertThat(jdbc.queryForObject("SELECT body FROM fitness.messages WHERE id=?",
                String.class, sent.id())).isNull();
        assertThat(jdbc.queryForObject("SELECT body FROM fitness.messages WHERE id=?",
                String.class, other.id())).isEqualTo("Retained trainer message");
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.media_files mf JOIN fitness.message_attachments ma ON ma.media_id=mf.id
                WHERE ma.id=? AND mf.deleted_at IS NOT NULL
                """, Integer.class, sent.attachmentId())).isEqualTo(1);
        assertThat(erasureWorker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request.id())).isEqualTo("DOMAIN_REVIEW_PENDING");
        var page = chat.messages(trainer, sent.conversationId(), 0, 20);
        var redacted = page.items().stream().filter(m -> m.id().equals(sent.id())).findFirst().orElseThrow();
        var retained = page.items().stream().filter(m -> m.id().equals(other.id())).findFirst().orElseThrow();
        assertThat(redacted.senderId()).isNull();
        assertThat(redacted.body()).isNull();
        assertThat(redacted.attachmentId()).isNull();
        assertThat(retained.body()).isEqualTo("Retained trainer message");
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.message_read_receipts
                WHERE user_id=? AND (delivered_at IS NOT NULL OR read_at IS NOT NULL)
                """, Integer.class, student)).isZero();
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.conversation_members
                WHERE user_id=? AND (last_read_at IS NOT NULL OR is_muted)
                """, Integer.class, student)).isZero();
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.account_erasure_objects WHERE request_id=? AND status='VERIFIED'
                """, Integer.class, request.id())).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.notifications WHERE recipient_user_id=?",
                Integer.class, student)).isZero();
    }

    @Test void erasureBlocksSendersMediaReadWhilePendingAndPreservesOtherPartysAttachment() {
        UUID student = student(), trainer = trainer();
        activate(student, trainer);
        byte[] studentPng = new byte[] {(byte) 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1};
        byte[] trainerPng = new byte[] {(byte) 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 2};
        when(storage.bucket()).thenReturn("private-chat-test");
        ChatService.Message studentSent = chat.sendAttachment(student, student, "student-erase.png", "image/png",
                studentPng, UUID.randomUUID());
        ChatService.Message trainerKept = chat.sendAttachment(trainer, student, "trainer-keep.png", "image/png",
                trainerPng, UUID.randomUUID());
        String trainerObjectKey = jdbc.queryForObject("""
                SELECT mf.object_key FROM fitness.media_files mf
                JOIN fitness.message_attachments ma ON ma.media_id=mf.id WHERE ma.id=?
                """, String.class, trainerKept.attachmentId());
        when(storage.get(trainerObjectKey)).thenReturn(trainerPng);

        byte[] secret = new byte[32];
        new java.security.SecureRandom().nextBytes(secret);
        String key = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(secret);
        var request = erasure.request(student, UUID.randomUUID(), key);

        // Before worker runs (status = REQUESTED): sender attachment download is already blocked,
        // while trainer's attachment remains intact and readable.
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request.id())).isEqualTo("REQUESTED");
        assertThatThrownBy(() -> chat.download(trainer, studentSent.attachmentId()))
                .isInstanceOf(ChatFailure.class).hasMessage("CHAT_ATTACHMENT_NOT_FOUND");
        assertThatThrownBy(() -> chat.download(student, studentSent.attachmentId()))
                .isInstanceOf(ChatFailure.class).hasMessage("CHAT_CONVERSATION_NOT_FOUND");
        assertThat(chat.download(trainer, trainerKept.attachmentId()).bytes()).containsExactly(trainerPng);

        assertThat(erasureWorker.processOne()).isTrue();
        verify(storage, never()).deleteAndVerify("private-chat-test", trainerObjectKey);
        assertThat(chat.download(trainer, trainerKept.attachmentId()).bytes()).containsExactly(trainerPng);
        assertThat(jdbc.queryForObject("""
                SELECT deleted_at FROM fitness.media_files mf
                JOIN fitness.message_attachments ma ON ma.media_id=mf.id WHERE ma.id=?
                """, java.sql.Timestamp.class, trainerKept.attachmentId())).isNull();
    }

    @Test void legacyAttachmentWithoutVerifiedOwnerIsConcealedButNotPhysicallyDeleted() {
        UUID student = student(), trainer = trainer();
        activate(student, trainer);
        byte[] png = new byte[] {(byte) 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1};
        when(storage.bucket()).thenReturn("private-chat-test");
        var sent = chat.sendAttachment(student, student, "legacy.png", "image/png", png, UUID.randomUUID());
        jdbc.update("""
                UPDATE fitness.media_files mf SET owner_user_id=NULL
                FROM fitness.message_attachments ma WHERE ma.media_id=mf.id AND ma.id=?
                """, sent.attachmentId());
        byte[] secret = new byte[32];
        new java.security.SecureRandom().nextBytes(secret);
        String key = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(secret);
        var request = erasure.request(student, UUID.randomUUID(), key);
        assertThat(jdbc.queryForObject("SELECT body FROM fitness.messages WHERE id=?",
                String.class, sent.id())).isNull();
        assertThat(jdbc.queryForObject("""
                SELECT o.status FROM fitness.account_erasure_objects o
                JOIN fitness.message_attachments ma ON ma.media_id=o.media_id
                WHERE o.request_id=? AND ma.id=?
                """, String.class, request.id(), sent.attachmentId())).isEqualTo("OWNER_REVIEW_REQUIRED");
        assertThat(chat.messages(trainer, sent.conversationId(), 0, 10).items().getFirst().attachmentId()).isNull();
        assertThat(erasureWorker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request.id())).isEqualTo("DOMAIN_REVIEW_PENDING");
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.account_erasure_objects
                WHERE request_id=? AND status='VERIFIED'
                """, Integer.class, request.id())).isZero();
    }

    @Test void mediaReferencedByTwoMessagesIsConcealedAndRequiresOwnerReview() {
        UUID student = student(), trainer = trainer();
        activate(student, trainer);
        byte[] png = new byte[] {(byte) 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1};
        when(storage.bucket()).thenReturn("private-chat-test");
        var sent = chat.sendAttachment(student, student, "shared.png", "image/png", png, UUID.randomUUID());
        var other = chat.send(trainer, student, "Keep this message", UUID.randomUUID());
        UUID media = jdbc.queryForObject("""
                SELECT media_id FROM fitness.message_attachments WHERE id=?
                """, UUID.class, sent.attachmentId());
        UUID secondLink = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.message_attachments(id,message_id,media_id)
                VALUES (?,?,?)
                """, secondLink, other.id(), media);
        String objectKey = jdbc.queryForObject("SELECT object_key FROM fitness.media_files WHERE id=?",
                String.class, media);
        byte[] secret = new byte[32];
        new java.security.SecureRandom().nextBytes(secret);
        var request = erasure.request(student, UUID.randomUUID(),
                java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(secret));
        assertThat(jdbc.queryForObject("SELECT body FROM fitness.messages WHERE id=?",
                String.class, sent.id())).isNull();
        assertThat(jdbc.queryForObject("SELECT body FROM fitness.messages WHERE id=?",
                String.class, other.id())).isEqualTo("Keep this message");

        assertThat(jdbc.queryForObject("""
                SELECT status FROM fitness.account_erasure_objects WHERE request_id=? AND media_id=?
                """, String.class, request.id(), media)).isEqualTo("OWNER_REVIEW_REQUIRED");
        assertThatThrownBy(() -> chat.download(trainer, sent.attachmentId()))
                .isInstanceOf(ChatFailure.class).hasMessage("CHAT_ATTACHMENT_NOT_FOUND");
        assertThatThrownBy(() -> chat.download(trainer, secondLink))
                .isInstanceOf(ChatFailure.class).hasMessage("CHAT_ATTACHMENT_NOT_FOUND");
        assertThat(erasureWorker.processOne()).isTrue();
        verify(storage, never()).deleteAndVerify("private-chat-test", objectKey);
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request.id())).isEqualTo("DOMAIN_REVIEW_PENDING");
        assertThat(chat.messages(trainer, other.conversationId(), 0, 10).items().stream()
                .filter(row -> row.id().equals(other.id())).findFirst().orElseThrow().body())
                .isEqualTo("Keep this message");
    }

    @Test void accountExportStopsStreamingWhenAccountIsDisabledMidResponse() {
        UUID student = student();
        java.io.OutputStream disablingClient = new java.io.OutputStream() {
            private boolean disabled;
            @Override public void write(int value) {
                if (!disabled) {
                    disabled = true;
                    jdbc.update("UPDATE fitness.users SET status='DISABLED' WHERE id=?", student);
                }
            }
            @Override public void write(byte[] bytes, int offset, int length) {
                if (length > 0) write(bytes[offset]);
            }
        };
        assertThatThrownBy(() -> dataExport.writeExport(student, disablingClient))
                .isInstanceOf(AccountDataExportService.AccountDataUnavailable.class);
    }

    @Test void formerTrainerCannotUseExportToBypassClosedPeriodReadAuthority() throws Exception {
        UUID student = student(), trainer = trainer();
        UUID relationship = activate(student, trainer);
        chat.send(trainer, student, "Former-period text", UUID.randomUUID());
        lifecycle.relationshipAction(student, relationship, "PAUSE", 1, null, UUID.randomUUID());
        var archive = new ByteArrayOutputStream();
        dataExport.writeExport(trainer, archive);
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(archive.toByteArray()))) {
            java.util.zip.ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                if ("sent-messages.ndjson".equals(entry.getName())) {
                    assertThat(new String(zip.readAllBytes(), StandardCharsets.UTF_8)).isEmpty();
                }
            }
        }
    }

    @Test void scannerDenialAndSpoofedTypeCommitNoMessageOrObject() throws Exception {
        UUID student = student(), trainer = trainer();
        activate(student, trainer);
        byte[] pdf = "%PDF-1.7".getBytes();
        mvc.perform(multipart("/api/v1/chat/students/{id}/attachments", student)
                        .file(new MockMultipartFile("file", "fake.png", "image/png", pdf))
                        .param("commandKey", UUID.randomUUID().toString())
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isBadRequest());
        org.mockito.Mockito.doThrow(new com.fitnesscoaching.platform.modules.chat.ChatFailure(
                "CHAT_ATTACHMENT_REJECTED", 400)).when(scanner).requireClean(any());
        mvc.perform(multipart("/api/v1/chat/students/{id}/attachments", student)
                        .file(new MockMultipartFile("file", "bad.pdf", "application/pdf", pdf))
                        .param("commandKey", UUID.randomUUID().toString())
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isBadRequest());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.messages WHERE sender_id=?", Integer.class,
                student)).isZero();
        verify(storage, never()).put(anyString(), any(), anyString());
    }

    @Test void inboxCountsAuthorizedUnreadBeforePagingAndAfterRead() throws Exception {
        UUID student = student(), trainer = trainer();
        UUID relationship = activate(student, trainer);
        var initial = notifications.list(trainer, 0, 20);
        initial.items().forEach(row -> notifications.markRead(trainer, row.id()));
        chat.send(student, student, "First", UUID.randomUUID());
        chat.send(student, student, "Second", UUID.randomUUID());
        var first = notifications.list(trainer, 0, 1);
        assertThat(first.unreadCount()).isEqualTo(2);
        assertThat(first.hasMore()).isTrue();
        UUID id = first.items().getFirst().id();
        mvc.perform(post("/api/v1/notifications/me/{id}/read", id)
                .with(jwt().jwt(j -> j.subject(trainer.toString())))).andExpect(status().isOk());
        mvc.perform(get("/api/v1/notifications/me").param("size", "1").param("unreadOnly", "true")
                .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.unreadCount").value(1))
                .andExpect(jsonPath("$.hasMore").value(false)).andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].readAt").isEmpty());
        assertThat(notifications.list(trainer, 0, 20).items()).hasSize(initial.items().size() + 2);
        chat.send(student, student, "Arrived after opening", UUID.randomUUID());
        var through = first.items().getFirst().createdAt();
        mvc.perform(post("/api/v1/notifications/me/read-all").param("through",through.toString())
                .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isOk()).andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.content().string("1"));
        assertThat(notifications.list(trainer,0,20,true).unreadCount()).isOne();
        assertThat(notifications.markAllRead(trainer,through)).isZero();
        lifecycle.relationshipAction(student, relationship, "PAUSE", 1, null, UUID.randomUUID());
        assertThat(notifications.list(trainer, 0, 20, true).unreadCount()).isZero();
    }

    @Test void httpChatNotificationAndPostCommitSignalRespectPeriodAuthority() throws Exception {
        UUID student = student(), trainer = trainer();
        UUID relationship = activate(student, trainer);
        WebSocketSession device = mock(WebSocketSession.class);
        when(device.getId()).thenReturn("b08-http-" + UUID.randomUUID());
        when(device.getAttributes()).thenReturn(Map.<String, Object>of("actor", trainer));
        when(device.isOpen()).thenReturn(true);
        socket.afterConnectionEstablished(device);
        try {
            socket.handleMessage(device, new TextMessage("{\"type\":\"SUBSCRIBE_INBOX\"}"));
            String sent = mvc.perform(post("/api/v1/chat/students/{id}/messages", student)
                    .with(jwt().jwt(j -> j.subject(student.toString()))).contentType("application/json")
                    .content("{\"body\":\"Xin chao\",\"commandKey\":\"" + UUID.randomUUID() + "\"}"))
                    .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("SENT"))
                    .andReturn().getResponse().getContentAsString();
            UUID messageId = UUID.fromString(com.jayway.jsonpath.JsonPath.read(sent, "$.id"));
            UUID conversationId = UUID.fromString(com.jayway.jsonpath.JsonPath.read(sent, "$.conversationId"));
            var signals = org.mockito.ArgumentCaptor.forClass(TextMessage.class);
            verify(device, times(2)).sendMessage(signals.capture());
            assertThat(signals.getAllValues().get(1).getPayload()).contains("CHAT_UPDATED", conversationId.toString())
                    .doesNotContain("Xin chao");

            mvc.perform(get("/api/v1/notifications/me").with(jwt().jwt(j -> j.subject(trainer.toString()))))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].body").value("Bạn có tin nhắn mới"));
            mvc.perform(post("/api/v1/chat/messages/{id}/receipts", messageId)
                    .with(jwt().jwt(j -> j.subject(trainer.toString()))).contentType("application/json")
                    .content("{\"kind\":\"DELIVERED\"}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("DELIVERED"));
            mvc.perform(post("/api/v1/chat/messages/{id}/receipts", messageId)
                    .with(jwt().jwt(j -> j.subject(trainer.toString()))).contentType("application/json")
                    .content("{\"kind\":\"READ\"}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("READ"));
            mvc.perform(get("/api/v1/chat/conversations/{id}/messages", conversationId)
                    .with(jwt().jwt(j -> j.subject(student.toString()))))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].status").value("READ"));

            lifecycle.relationshipAction(student, relationship, "PAUSE", 1, null, UUID.randomUUID());
            mvc.perform(get("/api/v1/chat/conversations/{id}", conversationId)
                    .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                    .andExpect(status().isNotFound()).andExpect(jsonPath("$.errorCode").value("CHAT_CONVERSATION_NOT_FOUND"));
            mvc.perform(get("/api/v1/notifications/me")
                    .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.items").isEmpty());
            mvc.perform(get("/api/v1/chat/conversations/{id}/messages", conversationId)
                    .with(jwt().jwt(j -> j.subject(student.toString()))))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].id").value(messageId.toString()));

            var resume = lifecycle.createResume(student, relationship, 2, null, UUID.randomUUID());
            lifecycle.resumeAction(trainer, relationship, resume.resume().id(), "ACCEPT", 2, 0, UUID.randomUUID());
            String next = mvc.perform(post("/api/v1/chat/students/{id}/messages", student)
                    .with(jwt().jwt(j -> j.subject(trainer.toString()))).contentType("application/json")
                    .content("{\"body\":\"Period two\",\"commandKey\":\"" + UUID.randomUUID() + "\"}"))
                    .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
            assertThat(UUID.fromString(com.jayway.jsonpath.JsonPath.read(next, "$.conversationId")))
                    .isNotEqualTo(conversationId);
            mvc.perform(get("/api/v1/chat/conversations/{id}", conversationId)
                    .with(jwt().jwt(j -> j.subject(trainer.toString())))).andExpect(status().isNotFound());
        } finally {
            socket.afterConnectionClosed(device, CloseStatus.NORMAL);
        }
    }

    @Autowired SocialChatService social;

    @Test void marksNotifyInboxOnlyAfterCommit(
            @Autowired org.springframework.transaction.PlatformTransactionManager transactions) throws Exception {
        UUID student = student(), trainer = trainer();
        activate(student, trainer);
        UUID thread = chat.send(student, student, "Hello", UUID.randomUUID()).conversationId();
        WebSocketSession device = mock(WebSocketSession.class);
        when(device.getId()).thenReturn("marks-" + UUID.randomUUID());
        when(device.getAttributes()).thenReturn(Map.of("actor", student));
        when(device.isOpen()).thenReturn(true);
        socket.afterConnectionEstablished(device);
        try {
            socket.handleMessage(device, new TextMessage("{\"type\":\"SUBSCRIBE_INBOX\"}"));
            var tx = new org.springframework.transaction.support.TransactionTemplate(transactions);
            for (boolean rollback : new boolean[]{true, false}) {
                tx.executeWithoutResult(status -> {
                    try {
                        mvc.perform(put("/api/v1/chat/marks/{id}", thread)
                                        .with(jwt().jwt(j -> j.subject(student.toString())))
                                        .contentType("application/json").content("{\"pinned\":true}"))
                                .andExpect(status().isOk());
                        verify(device, times(1)).sendMessage(any());
                    } catch (Exception e) { throw new AssertionError(e); }
                    if (rollback) status.setRollbackOnly();
                });
            }
            var signals = org.mockito.ArgumentCaptor.forClass(TextMessage.class);
            verify(device, times(2)).sendMessage(signals.capture());
            assertThat(signals.getValue().getPayload()).isEqualTo("{\"type\":\"MARKS_UPDATED\"}");
        } finally {
            socket.afterConnectionClosed(device, CloseStatus.NORMAL);
        }
    }

    @Test void simultaneousDevicesShareChatHistoryAndMarks(
            @Autowired org.springframework.security.crypto.password.PasswordEncoder encoder) throws Exception {
        UUID student = student(), trainer = trainer();
        activate(student, trainer);
        String password = UUID.randomUUID().toString();
        jdbc.update("UPDATE fitness.users SET password_hash=? WHERE id IN (?,?)",
                encoder.encode(password), student, trainer);
        var original = chat.send(student, student, "Start", UUID.randomUUID());
        UUID thread = original.conversationId();
        for (UUID actor : java.util.List.of(trainer, student)) {
            try (var pool = Executors.newFixedThreadPool(2)) {
                var phone = pool.submit(() -> deviceLogin(actor, password, "Phone"));
                var tablet = pool.submit(() -> deviceLogin(actor, password, "Tablet"));
                String first = phone.get(20, TimeUnit.SECONDS);
                String second = tablet.get(20, TimeUnit.SECONDS);
                String text = actor.equals(trainer) ? "Coach reply" : "Student reply";
                mvc.perform(post("/api/v1/chat/students/{id}/messages", student)
                                .header("Authorization", first).contentType("application/json")
                                .content("""
                                        {"body":"%s","commandKey":"%s","replyToMessageId":"%s"}
                                        """.formatted(text, UUID.randomUUID(), original.id())))
                        .andExpect(status().isCreated());
                mvc.perform(get("/api/v1/chat/conversations/{id}/messages", thread)
                                .header("Authorization", second))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.items[0].body").value(text))
                        .andExpect(jsonPath("$.items[0].replyToMessageId").value(original.id().toString()));
                mvc.perform(put("/api/v1/chat/marks/{id}", thread).header("Authorization", second)
                                .contentType("application/json").content("""
                                        {"pinned":true,"needsReply":true}
                                        """))
                        .andExpect(status().isOk());
                mvc.perform(get("/api/v1/chat/marks").header("Authorization", first))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$[0].conversationId").value(thread.toString()))
                        .andExpect(jsonPath("$[0].pinned").value(true))
                        .andExpect(jsonPath("$[0].needsReply").value(true));
            }
        }
    }

    private String deviceLogin(UUID actor, String password, String device) throws Exception {
        String json = mvc.perform(post("/api/v1/auth/sessions").contentType("application/json")
                        .content("""
                                {"email":"%s@example.com","password":"%s","deviceName":"%s"}
                                """.formatted(actor, password, device)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String accessToken = com.jayway.jsonpath.JsonPath.read(json, "$.accessToken");
        return "Bearer " + accessToken;
    }

    @Test void marksArePrivateAndRepliesStayInTheirOwnThread() throws Exception {
        UUID student=student(), trainer=trainer(), pair=UUID.randomUUID();
        // Simulate friends who predate trainer activation.
        jdbc.update("""
            INSERT INTO fitness.social_connections(id,user_low,user_high,requested_by,status)
            VALUES (?,least(?::uuid,?::uuid),greatest(?::uuid,?::uuid),?,'ACCEPTED')
            """,pair,student,trainer,student,trainer,student);
        activate(student,trainer);
        UUID direct=social.open(student,new SocialChatService.Open(trainer,"open")).id();
        var original=chat.send(student,student,"Original",UUID.randomUUID());
        UUID thread=original.conversationId(), key=UUID.randomUUID();
        var reply=chat.send(trainer,student,"Plain",key,null,original.id());
        assertThat(reply.body()).isEqualTo("Plain");
        assertThat(chat.send(trainer,student,"Plain",key,null,original.id()).id()).isEqualTo(reply.id());
        assertThatThrownBy(()->chat.send(trainer,student,"Plain",key)).hasMessage("CHAT_IDEMPOTENCY_CONFLICT");
        assertThat(chat.messages(student,thread,0,20).items()).extracting(m->m.replyToMessageId()).contains(original.id());
        var first=social.send(student,direct,new SocialChatService.Send("Hello","first"));
        social.send(trainer,direct,new SocialChatService.Send("World","reply",first.id()));
        assertThat(social.messages(student,direct,0,null).items()).anyMatch(m ->
                first.id().equals(m.replyToMessageId()) && "World".equals(m.body()));
        assertThatThrownBy(()->chat.send(student,student,"Cross",UUID.randomUUID(),null,first.id()))
                .hasMessage("CHAT_REPLY_NOT_AVAILABLE");
        assertThatThrownBy(()->social.send(student,direct,new SocialChatService.Send("Cross","cross",original.id())))
                .hasMessage("CHAT_REPLY_NOT_AVAILABLE");

        var legacy=chat.send(student,student,"Old\n↪ #"+original.id(),UUID.randomUUID());
        var literal=chat.send(student,student,"Literal\n↪ #"+first.id(),UUID.randomUUID());
        var migration = new org.springframework.core.io.ClassPathResource("db/migration/V101__chat_member_marks.sql")
                .getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
        jdbc.execute(migration.substring(migration.indexOf("WITH legacy")));
        var history=chat.messages(student,thread,0,20).items();
        assertThat(history).anyMatch(m->m.id().equals(legacy.id()) && "Old".equals(m.body())
                && original.id().equals(m.replyToMessageId()));
        assertThat(history).anyMatch(m->m.id().equals(literal.id()) && literal.body().equals(m.body())
                && m.replyToMessageId()==null);

        String path="/api/v1/chat/marks";
        var owner=jwt().jwt(j->j.subject(student.toString()));
        var peer=jwt().jwt(j->j.subject(trainer.toString()));
        for(UUID id:java.util.List.of(thread,direct)) {
            mvc.perform(put(path+"/{id}",id).with(owner).contentType("application/json").content("{\"pinned\":true}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.pinned").value(true));
            mvc.perform(put(path+"/{id}",id).with(owner).contentType("application/json").content("{\"needsReply\":true}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.pinned").value(true));
        }
        mvc.perform(get(path).with(peer)).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get(path).with(owner)).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].needsReply").value(true));
        mvc.perform(put(path+"/{id}",thread).with(owner).contentType("application/json").content("{\"pinned\":false}"))
                .andExpect(status().isOk());
        mvc.perform(put(path+"/{id}",thread).with(owner).contentType("application/json")
                .content("{\"pinned\":true,\"importOnly\":true}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.pinned").value(false))
                .andExpect(jsonPath("$.needsReply").value(true));
        UUID outsider=student();
        mvc.perform(put(path+"/{id}",direct).with(jwt().jwt(j->j.subject(outsider.toString())))
                .contentType("application/json").content("{\"pinned\":true}")).andExpect(status().isNotFound());
    }

    @Test void multipleTrainerFriendsHaveNoOfficialCoachingAccess() {
        UUID student=student(), first=trainer(), second=trainer();
        activate(student,first);
        var official=chat.send(student,student,"Private coaching",UUID.randomUUID());
        assertThat(social.search(student,second+"@example.com")).anyMatch(p->p.id().equals(second) && p.canCoach());
        assertThat(social.search(second,student+"@example.com")).anyMatch(p->p.id().equals(student));
        var a=social.request(student,new SocialChatService.Contact(first,"ask-first"));
        social.decide(first,a.id(),new SocialChatService.Decision("ACCEPT",a.version(),"accept-first"));
        var b=social.request(second,new SocialChatService.Contact(student,"ask-second"));
        assertThat(social.connections(student)).anyMatch(c->c.id().equals(b.id()) && c.incoming());
        assertThat(notifications.list(student,0,20).items()).anyMatch(n->b.id().equals(n.relatedEntityId()));
        assertThatThrownBy(()->social.open(student,new SocialChatService.Open(second,"early")))
                .isInstanceOf(SocialChatService.Failure.class);
        var accepted=social.decide(student,b.id(),new SocialChatService.Decision("ACCEPT",b.version(),"accept-second"));
        assertThat(social.connections(student)).filteredOn(c->"ACCEPTED".equals(c.status())).hasSize(2);
        for(UUID peer:java.util.List.of(first,second)) {
            UUID thread=social.open(student,new SocialChatService.Open(peer,"open-"+peer)).id();
            assertThat(thread).isNotEqualTo(official.conversationId());
            social.send(student,thread,new SocialChatService.Send("Hi","hi-"+peer));
            social.send(peer,thread,new SocialChatService.Send("Hello","hello"));
            assertThat(social.messages(student,thread,0,null).items()).hasSize(2);
        }
        var dialogue = chat.dialogues(student).stream().filter(d->d.peer().equals(first)).findFirst().orElseThrow();
        assertThat(dialogue.id()).isEqualTo(official.conversationId());
        assertThat(dialogue.sources()).hasSize(2);
        var recent = chat.timeline(student,dialogue.id(),0,2,null);
        assertThat(recent.items()).hasSize(2);
        assertThat(chat.timeline(student,dialogue.id(),1,2,recent.nextCursor()).items())
                .extracting(ChatService.Message::id).containsExactly(official.id());
        assertThatThrownBy(()->chat.timeline(second,dialogue.id(),0,2,null)).isInstanceOf(ChatFailure.class);
        assertThat(chat.timeline(first,dialogue.socialId(),0,10,null).items()).hasSize(3);
        assertThatThrownBy(()->chat.detail(second,official.conversationId())).isInstanceOf(ChatFailure.class);
        assertThatThrownBy(()->lifecycle.initiate(student,student,second,UUID.randomUUID()))
                .extracting("code").isEqualTo("COACHING_STUDENT_ALREADY_ASSIGNED");
        assertThatThrownBy(()->social.request(first,new SocialChatService.Contact(second,"trainers")))
                .isInstanceOf(SocialChatService.Failure.class);
        social.decide(student,b.id(),new SocialChatService.Decision("BLOCK",accepted.version(),"block-second"));
        assertThat(social.search(student,second+"@example.com")).isEmpty();
        assertThat(chat.detail(first,official.conversationId()).sendAllowed()).isTrue();
    }

    @Test void formerFriendsKeepIndependentCoachingChatAndNotifications() throws Exception {
        UUID student=student(), trainer=trainer(), pair=UUID.randomUUID();
        // Simulate friends who predate trainer activation.
        jdbc.update("""
            INSERT INTO fitness.social_connections(id,user_low,user_high,requested_by,status)
            VALUES (?,least(?::uuid,?::uuid),greatest(?::uuid,?::uuid),?,'ACCEPTED')
            """,pair,student,trainer,student,trainer,student);
        activate(student,trainer);
        UUID direct=social.open(student,new SocialChatService.Open(trainer,"open")).id();
        social.send(student,direct,new SocialChatService.Send("social","text"));
        assertThat(notifications.list(trainer,0,20).items()).filteredOn(n->n.eventType().equals("CHAT_MESSAGE"))
                .singleElement().satisfies(n -> {
                    assertThat(n.chat().conversationId()).isEqualTo(direct);
                    assertThat(n.chat().preview()).isEqualTo("social");
                    assertThat(n.coachingPeriodId()).isNull();
                });
        social.decide(student,pair,new SocialChatService.Decision("BLOCK",0,"block"));
        var first=chat.send(student,student,"coaching",UUID.randomUUID());
        var summary=chat.conversations(trainer,0,20).items().getFirst();
        assertThat(summary.lastMessage()).isEqualTo("coaching");
        assertThat(summary.lastMessageAt()).isEqualTo(first.sentAt());
        assertThat(summary.unread()).isEqualTo(1);
        social.decide(student,pair,new SocialChatService.Decision("UNBLOCK",1,"unblock"));
        social.decide(trainer,pair,new SocialChatService.Decision("REMOVE",2,"remove"));
        assertThat(social.threads(trainer,0).items()).isEmpty();
        assertThat(chat.send(trainer,student,"reply",UUID.randomUUID()).conversationId()).isEqualTo(first.conversationId());
        assertThat(notifications.list(trainer,0,20).items()).filteredOn(n->n.eventType().equals("CHAT_MESSAGE"))
                .singleElement().satisfies(n->assertThat(n.messageId()).isEqualTo(first.id()));
        String path="/api/v1/chat-content/COACHING/"+first.conversationId();
        var out=new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(8,8,java.awt.image.BufferedImage.TYPE_INT_RGB),"png",out);
        byte[] png=out.toByteArray();
        when(storage.bucket()).thenReturn("private-chat-test");
        when(storage.get(anyString())).thenReturn(png);
        var upload=UUID.randomUUID().toString();
        for(int attempt=0;attempt<2;attempt++) {
            var response=mvc.perform(multipart(path+"/media")
                    .file(new MockMultipartFile("file","photo.png","image/png",png))
                    .param("commandKey",upload).with(jwt().jwt(token->token.subject(student.toString()))))
                    .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
            String photo=com.jayway.jsonpath.JsonPath.read(response,"$.messageId");
            mvc.perform(get(path+"/"+photo+"/content").with(jwt().jwt(token->token.subject(trainer.toString()))))
                    .andExpect(status().isOk()).andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.content().bytes(png));
            assertThat(chat.messages(trainer,first.conversationId(),0,20).items()).hasSize(3);
        }
    }

    @Test void messageReceiptNotificationAndReplayAreAuthoritative() throws Exception {
        UUID student = student(), trainer = trainer();
        activate(student, trainer);
        UUID key = UUID.randomUUID();
        ChatService.Message sent = chat.send(student, student, "Xin chào", key);
        assertThat(sent.status()).isEqualTo("SENT");
        assertThat(chat.send(student, student, "Xin chào", key).id()).isEqualTo(sent.id());
        assertThatThrownBy(() -> chat.send(student, student, "Nội dung khác", key))
                .isInstanceOf(ChatFailure.class).hasMessage("CHAT_IDEMPOTENCY_CONFLICT");
        assertThat(chat.conversations(student, 0, 20).items()).hasSize(1);
        assertThat(chat.conversations(trainer, 0, 20).items()).hasSize(1);
        assertThat(notifications.list(trainer, 0, 20).items())
                .filteredOn(item -> item.eventType().equals("CHAT_MESSAGE"))
                .singleElement().satisfies(item -> assertThat(item.body()).isEqualTo("Bạn có tin nhắn mới"));
        assertThat(chat.acknowledge(trainer, sent.id(), "DELIVERED").status()).isEqualTo("DELIVERED");
        assertThat(chat.acknowledge(trainer, sent.id(), "READ").status()).isEqualTo("READ");
        assertThat(chat.acknowledge(trainer, sent.id(), "DELIVERED").status()).isEqualTo("READ");
        assertThatThrownBy(() -> chat.acknowledge(student, sent.id(), "READ"))
                .isInstanceOf(ChatFailure.class).hasMessage("CHAT_MESSAGE_NOT_FOUND");
        mvc.perform(get("/api/v1/chat/conversations/{id}/messages", sent.conversationId())
                .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].status").value("READ"));
        mvc.perform(post("/api/v1/chat/students/{id}/messages", student)
                .with(jwt().jwt(j -> j.subject(trainer.toString()))).contentType("application/json")
                .content("{\"body\":\"Phản hồi\",\"commandKey\":\"" + UUID.randomUUID() + "\"}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("SENT"));
    }

    @Test void historyReceiptRequiresAnExistingRecipientRowIndependentOfSendAuthority() throws Exception {
        UUID student = student(), trainer = trainer();
        UUID relationship = activate(student, trainer);
        var incoming = chat.send(trainer, student, "History", UUID.randomUUID());
        UUID thread = incoming.conversationId();
        assertThat(chat.messages(trainer, thread, 0, 30).items().getFirst().receiptAllowed()).isFalse();
        assertThat(chat.messages(student, thread, 0, 30).items().getFirst().receiptAllowed()).isTrue();
        lifecycle.relationshipAction(student, relationship, "PAUSE", 1, null, UUID.randomUUID());
        assertThat(chat.detail(student, thread).sendAllowed()).isFalse();
        assertThat(chat.messages(student, thread, 0, 30).items().getFirst().receiptAllowed()).isTrue();
        assertThat(chat.acknowledge(student, incoming.id(), "DELIVERED").readAt()).isNull();
        jdbc.update("DELETE FROM fitness.message_read_receipts WHERE message_id=?", incoming.id());
        for (String kind : java.util.List.of("READ", "DELIVERED")) {
            mvc.perform(post("/api/v1/chat/messages/{id}/receipts", incoming.id())
                    .with(jwt().jwt(j -> j.subject(student.toString()))).contentType("application/json")
                    .content("{\"kind\":\"" + kind + "\"}"))
                    .andExpect(status().isNotFound());
        }
        mvc.perform(get("/api/v1/chat/conversations/{id}/messages", thread)
                .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].receiptAllowed").value(false));
        assertThatThrownBy(() -> chat.messages(trainer, thread, 0, 30)).isInstanceOf(ChatFailure.class);
    }

    @Test void pauseConcealsTrainerAndResumeCreatesNewPeriodConversation() {
        UUID student = student(), trainer = trainer();
        UUID relationship = activate(student, trainer);
        ChatService.Message old = chat.send(student, student, "Period 1", UUID.randomUUID());
        assertThat(chat.detail(student, old.conversationId()).sendAllowed()).isTrue();
        lifecycle.relationshipAction(student, relationship, "PAUSE", 1, null, UUID.randomUUID());
        assertThat(chat.conversations(trainer, 0, 20).items()).isEmpty();
        assertThat(notifications.list(trainer, 0, 20).items()).isEmpty();
        assertThat(chat.conversations(student, 0, 20).items()).hasSize(1);
        assertThat(chat.detail(student, old.conversationId()).sendAllowed()).isFalse();
        assertThatThrownBy(() -> chat.detail(trainer, old.conversationId()))
                .isInstanceOf(ChatFailure.class).hasMessage("CHAT_CONVERSATION_NOT_FOUND");
        var resume = lifecycle.createResume(student, relationship, 2, null, UUID.randomUUID());
        lifecycle.resumeAction(trainer, relationship, resume.resume().id(), "ACCEPT", 2, 0, UUID.randomUUID());
        ChatService.Message next = chat.send(student, student, "Period 2", UUID.randomUUID());
        assertThat(next.conversationId()).isNotEqualTo(old.conversationId());
        assertThat(chat.conversations(student, 0, 20).items()).hasSize(2);
        assertThat(chat.detail(student, old.conversationId()).sendAllowed()).isFalse();
        assertThat(chat.detail(student, next.conversationId()).sendAllowed()).isTrue();
        assertThat(chat.conversations(trainer, 0, 20).items()).extracting("id")
                .containsExactly(next.conversationId());
        lifecycle.relationshipAction(trainer, relationship, "END", 3, "Đã kết thúc", UUID.randomUUID());
        assertThat(chat.conversations(student, 0, 20).items()).hasSize(2);
        assertThat(chat.conversations(trainer, 0, 20).items()).isEmpty();
        assertThat(notifications.list(trainer, 0, 20).items()).isEmpty();
    }

    @Test void concurrentFirstMessagesCreateExactlyOneConversationForThePeriod() throws Exception {
        UUID student = student(), trainer = trainer();
        activate(student, trainer);
        var start = new CountDownLatch(1);
        try (var workers = Executors.newFixedThreadPool(2)) {
            var first = workers.submit(() -> { start.await(); return chat.send(student, student, "First", UUID.randomUUID()); });
            var second = workers.submit(() -> { start.await(); return chat.send(trainer, student, "Second", UUID.randomUUID()); });
            start.countDown();
            assertThat(first.get(15, TimeUnit.SECONDS).conversationId())
                    .isEqualTo(second.get(15, TimeUnit.SECONDS).conversationId());
        }
        assertThat(chat.conversations(student, 0, 20).items()).hasSize(1);
        assertThat(chat.messages(student, chat.conversations(student, 0, 20).items().getFirst().id(), 0, 20).items())
                .hasSize(2);
    }

    @Test void notificationFailureRollsBackMessageAndReceipt() {
        UUID student = student(), trainer = trainer();
        activate(student, trainer);
        jdbc.execute("ALTER TABLE fitness.notifications ADD CONSTRAINT b08_test_reject_notice CHECK (event_type <> 'CHAT_MESSAGE') NOT VALID");
        try {
            assertThatThrownBy(() -> chat.send(student, student, "Must roll back", UUID.randomUUID()))
                    .isInstanceOf(RuntimeException.class);
            assertThat(chat.conversations(student, 0, 20).items()).isEmpty();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.messages WHERE sender_id=?", Integer.class, student))
                    .isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.chat_command_receipts WHERE actor_id=?", Integer.class, student))
                    .isZero();
        } finally {
            jdbc.execute("ALTER TABLE fitness.notifications DROP CONSTRAINT b08_test_reject_notice");
        }
    }

    @Test void expectedPeriodRejectsStaleRecipientForTextLinkAndAttachmentWithoutEffects() {
        UUID student = student(), trainer = trainer();
        UUID relationship = activate(student, trainer);
        UUID period = lifecycle.detail(student, relationship).currentPeriod().id();
        UUID wrong = UUID.randomUUID();
        assertThatThrownBy(() -> chat.send(student, student, "Old context", UUID.randomUUID(), wrong))
                .isInstanceOf(ChatFailure.class).hasMessageContaining("CHAT_CONTEXT_CHANGED");
        assertThatThrownBy(() -> chat.sendLinked(student, student, "PLANNED_WORKOUT", UUID.randomUUID(), null, UUID.randomUUID(), wrong))
                .isInstanceOf(ChatFailure.class).hasMessageContaining("CHAT_CONTEXT_CHANGED");
        byte[] pdf = "%PDF-1.4\nTest".getBytes(StandardCharsets.US_ASCII);
        assertThatThrownBy(() -> chat.sendAttachment(student, student, "test.pdf", "application/pdf", pdf, UUID.randomUUID(), wrong))
                .isInstanceOf(ChatFailure.class).hasMessageContaining("CHAT_CONTEXT_CHANGED");
        assertThat(chat.conversations(student, 0, 20).items()).isEmpty();
        verifyNoInteractions(storage);
        UUID key = UUID.randomUUID();
        var first = chat.send(student, student, "Correct context", key, period);
        assertThat(chat.send(student, student, "Correct context", key, period).id()).isEqualTo(first.id());
        assertThatThrownBy(() -> chat.send(student, student, "Correct context", key))
                .isInstanceOf(ChatFailure.class).hasMessageContaining("CHAT_IDEMPOTENCY_CONFLICT");
        lifecycle.relationshipAction(student, relationship, "PAUSE", 1, null, UUID.randomUUID());
        var resume = lifecycle.createResume(student, relationship, 2, null, UUID.randomUUID());
        lifecycle.resumeAction(trainer, relationship, resume.resume().id(), "ACCEPT", 2, 0, UUID.randomUUID());
        assertThatThrownBy(() -> chat.send(student, student, "Old context after resume", UUID.randomUUID(), period))
                .isInstanceOf(ChatFailure.class).hasMessageContaining("CHAT_CONTEXT_CHANGED");
        assertThat(chat.messages(student, first.conversationId(), 0, 20).items()).hasSize(1);
    }

    @Test void openingCurrentConversationChecksActorAndExpectedPeriodBeforeCreatingMembership() {
        UUID owner=student(), coach=trainer(), outsider=student();
        UUID relationship=activate(owner,coach);
        UUID period=lifecycle.detail(owner,relationship).currentPeriod().id();
        org.assertj.core.api.Assertions.assertThatThrownBy(()->chat.openCurrent(outsider,owner,period))
            .isInstanceOfSatisfying(com.fitnesscoaching.platform.modules.chat.ChatFailure.class,e->org.assertj.core.api.Assertions.assertThat(e.status()).isEqualTo(404));
        org.assertj.core.api.Assertions.assertThatThrownBy(()->chat.openCurrent(owner,owner,UUID.randomUUID()))
            .isInstanceOfSatisfying(com.fitnesscoaching.platform.modules.chat.ChatFailure.class,e->org.assertj.core.api.Assertions.assertThat(e.status()).isEqualTo(409));
        org.assertj.core.api.Assertions.assertThat(chat.openCurrent(owner,owner,period).id()).isEqualTo(chat.openCurrent(coach,owner,period).id());
    }

    private UUID activate(UUID student, UUID trainer) {
        var pending = lifecycle.initiate(student, student, trainer, UUID.randomUUID());
        lifecycle.relationshipAction(trainer, pending.relationship().id(), "ACCEPT", 0, null, UUID.randomUUID());
        return pending.relationship().id();
    }
    private UUID student() {
        UUID id = user("Student");
        jdbc.update("INSERT INTO fitness.student_profiles(user_id) VALUES (?)", id);
        jdbc.update("INSERT INTO fitness.user_roles(user_id,role_id,assigned_by,assigned_at) "
                + "SELECT ?,id,?,clock_timestamp() FROM fitness.roles WHERE code='STUDENT'", id, id);
        return id;
    }
    private UUID trainer() {
        UUID id = user("Trainer");
        jdbc.update("INSERT INTO fitness.user_roles(user_id,role_id,assigned_by,assigned_at) "
                + "SELECT ?,id,?,clock_timestamp() FROM fitness.roles WHERE code='TRAINER'", id, id);
        jdbc.update("INSERT INTO fitness.trainer_profiles "
                + "(user_id,verification_status,verified_at,is_accepting_students,is_active) "
                + "VALUES (?,'VERIFIED',clock_timestamp(),true,true)", id);
        return id;
    }
    private UUID user(String name) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.users(id,email,password_hash,display_name,status,preferred_locale,timezone) "
                + "VALUES (?,?,'hash',?,'ACTIVE','vi-VN','Etc/UTC')", id, id + "@example.com", name);
        return id;
    }
}
