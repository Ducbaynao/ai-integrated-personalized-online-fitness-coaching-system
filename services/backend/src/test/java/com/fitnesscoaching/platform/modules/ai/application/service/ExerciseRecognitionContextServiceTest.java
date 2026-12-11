package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.common.exception.AiRunValidationException;
import com.fitnesscoaching.platform.modules.ai.application.service.ExerciseRecognitionContextService.RecognitionSummary;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort.UploadedExerciseImage;
import com.fitnesscoaching.platform.modules.user.application.port.in.AccountErasureFence;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ExerciseRecognitionContextServiceTest {

    private static final Clock FIXED_CLOCK = Clock.fixed(Instant.parse("2026-12-08T09:00:00Z"), ZoneOffset.UTC);

    private ExerciseRecognitionContextService newService(ExerciseImageMediaPort mediaPort) {
        StaticListableBeanFactory bf = new StaticListableBeanFactory();
        if (mediaPort != null) {
            bf.addBean("mediaPort", mediaPort);
        }
        return new ExerciseRecognitionContextService(
                mock(JdbcTemplate.class),
                new ObjectMapper(),
                FIXED_CLOCK,
                mock(AccountErasureFence.class),
                bf.getBeanProvider(ExerciseImageMediaPort.class),
                "gpt-4.1-mini-2025-04-14",
                ExerciseRecognitionContextService.DEFAULT_PROMPT_VERSION,
                ExerciseRecognitionContextService.DEFAULT_SCHEMA_VERSION,
                0L
        );
    }

    @Test
    void validatesRecognitionPayloadRejectsCatalogIdEmbeddedBytesAndHashMismatch() {
        UUID actorId = UUID.randomUUID();
        UUID convId = UUID.randomUUID();
        UUID turnId = UUID.randomUUID();
        UUID mediaId = UUID.randomUUID();
        String serverSha = "a".repeat(64);

        ExerciseImageMediaPort mediaPort = mock(ExerciseImageMediaPort.class);
        when(mediaPort.findOwnedCleanMediaMetadata(mediaId, actorId, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE))
                .thenReturn(Optional.of(new UploadedExerciseImage(mediaId, serverSha, "image/jpeg", 2048)));

        ExerciseRecognitionContextService svc = newService(mediaPort);

        Map<String, Object> valid = new LinkedHashMap<>();
        valid.put("mediaId", mediaId.toString());
        valid.put("decision", "SUPPORTED");
        valid.put("predictedLabel", "Bulgarian Split Squat");
        valid.put("observedExercise", "Single-leg split squat with rear foot elevated");
        valid.put("model", "gpt-4.1-mini-2025-04-14");
        valid.put("promptVersion", ExerciseRecognitionContextService.DEFAULT_PROMPT_VERSION);
        valid.put("schemaVersion", ExerciseRecognitionContextService.DEFAULT_SCHEMA_VERSION);
        valid.put("imageSha256", serverSha);
        valid.put("resultSource", "PROVIDER");

        RecognitionSummary normalized = svc.validateAndNormalizeFastApiRecognition(actorId, convId, turnId, mediaId, valid);
        assertEquals("SUPPORTED", normalized.decision());
        assertEquals("Bulgarian Split Squat", normalized.predictedLabel());
        assertEquals(serverSha, normalized.mediaSha256());
        assertFalse(normalized.catalogMapped());

        // Reject catalogExerciseId assignment
        Map<String, Object> withCatalog = new LinkedHashMap<>(valid);
        withCatalog.put("catalogExerciseId", UUID.randomUUID().toString());
        assertThrows(AiRunValidationException.class,
                () -> svc.validateAndNormalizeFastApiRecognition(actorId, convId, turnId, mediaId, withCatalog));

        // Reject embedded base64 / data URI
        Map<String, Object> withBytes = new LinkedHashMap<>(valid);
        withBytes.put("observedExercise", "data:image/jpeg;base64,/9j/4AAQ");
        assertThrows(AiRunValidationException.class,
                () -> svc.validateAndNormalizeFastApiRecognition(actorId, convId, turnId, mediaId, withBytes));

        // Reject mismatched SHA-256
        Map<String, Object> badSha = new LinkedHashMap<>(valid);
        badSha.put("imageSha256", "b".repeat(64));
        assertThrows(AiRunValidationException.class,
                () -> svc.validateAndNormalizeFastApiRecognition(actorId, convId, turnId, mediaId, badSha));

        // Reject ASK with non-null predictedLabel
        Map<String, Object> badAsk = new LinkedHashMap<>(valid);
        badAsk.put("decision", "ASK");
        assertThrows(AiRunValidationException.class,
                () -> svc.validateAndNormalizeFastApiRecognition(actorId, convId, turnId, mediaId, badAsk));

        // Valid ASK sets predictedLabel = null
        badAsk.put("predictedLabel", null);
        badAsk.put("askReason", "Heavy occlusion");
        RecognitionSummary askSummary = svc.validateAndNormalizeFastApiRecognition(actorId, convId, turnId, mediaId, badAsk);
        assertEquals("ASK", askSummary.decision());
        assertNull(askSummary.predictedLabel());

        // Revoked / missing media fails closed
        UUID revokedMedia = UUID.randomUUID();
        Map<String, Object> revokedPayload = new LinkedHashMap<>(valid);
        revokedPayload.put("mediaId", revokedMedia.toString());
        assertThrows(AiRunAccessDeniedException.class,
                () -> svc.validateAndNormalizeFastApiRecognition(actorId, convId, turnId, revokedMedia, revokedPayload));
    }

    @Test
    void detectsReRecognizeAndExerciseReferencePhrases() {
        ExerciseRecognitionContextService svc = newService(null);
        assertTrue(svc.isReRecognizeRequest("Nhận diện lại ảnh này giúp tôi"));
        assertTrue(svc.isReRecognizeRequest("re-analyze this photo"));
        assertFalse(svc.isReRecognizeRequest("Đây là bài gì?"));

        assertTrue(svc.isExerciseReferencePhrase("Thêm bài này vào ngày mai"));
        assertTrue(svc.isExerciseReferencePhrase("Bài này tên gì?"));
        assertFalse(svc.isExerciseReferencePhrase("Ngủ 8 tiếng có tốt không?"));
    }

    @Test
    void cacheHitRequiresOriginalAndRequestedMediaToBeOwnedAndClean() {
        UUID actorId = UUID.randomUUID();
        UUID originalMediaId = UUID.randomUUID();
        UUID requestedMediaId = UUID.randomUUID();
        UUID convId = UUID.randomUUID();
        UUID turnId = UUID.randomUUID();
        String sha = "c".repeat(64);

        ExerciseImageMediaPort mediaPort = mock(ExerciseImageMediaPort.class);
        when(mediaPort.findOwnedCleanMediaMetadata(requestedMediaId, actorId, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE))
                .thenReturn(Optional.of(new UploadedExerciseImage(requestedMediaId, sha, "image/jpeg", 1024)));
        when(mediaPort.isOwnedCleanMediaWithPurpose(originalMediaId, actorId, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE))
                .thenReturn(false);

        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        RecognitionSummary cachedCandidate = new RecognitionSummary(
                UUID.randomUUID(), convId, turnId, originalMediaId, sha,
                "SUPPORTED", "Plank", "Forearm plank", "brief",
                null, null, "PROVIDER", null,
                "gpt-4.1-mini-2025-04-14",
                ExerciseRecognitionContextService.DEFAULT_PROMPT_VERSION,
                ExerciseRecognitionContextService.DEFAULT_SCHEMA_VERSION,
                false, Instant.parse("2026-12-08T08:00:00Z")
        );
        when(jdbc.query(
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.<org.springframework.jdbc.core.RowMapper<RecognitionSummary>>any(),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.any()))
                .thenReturn(java.util.List.of(cachedCandidate));

        StaticListableBeanFactory bf = new StaticListableBeanFactory();
        bf.addBean("mediaPort", mediaPort);
        ExerciseRecognitionContextService svc = new ExerciseRecognitionContextService(
                jdbc, new ObjectMapper(), FIXED_CLOCK, mock(AccountErasureFence.class),
                bf.getBeanProvider(ExerciseImageMediaPort.class),
                "gpt-4.1-mini-2025-04-14",
                ExerciseRecognitionContextService.DEFAULT_PROMPT_VERSION,
                ExerciseRecognitionContextService.DEFAULT_SCHEMA_VERSION,
                0L
        );

        assertTrue(svc.findReusableCacheHit(actorId, actorId, null, requestedMediaId, "PROVIDER").isEmpty());

        when(mediaPort.isOwnedCleanMediaWithPurpose(originalMediaId, actorId, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE))
                .thenReturn(true);
        assertTrue(svc.findReusableCacheHit(actorId, actorId, null, requestedMediaId, "PROVIDER").isPresent());
    }
}
