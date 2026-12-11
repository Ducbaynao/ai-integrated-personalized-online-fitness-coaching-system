package com.fitnesscoaching.platform.modules.ai.adapter.in.web;

import com.fitnesscoaching.platform.common.exception.AiFeatureDisabledException;
import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.common.exception.AiRunValidationException;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort.AuthorizedMediaBytes;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort.UploadedExerciseImage;
import com.fitnesscoaching.platform.modules.media.application.service.AiExerciseImageMediaService;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.UUID;

/**
 * Student-own exercise image upload for AI Agent conversations (IMG-07).
 */
@RestController
@RequestMapping("/api/v1/ai/media")
public class AiExerciseImageMediaController {

    private final ObjectProvider<ExerciseImageMediaPort> mediaPortProvider;
    private final boolean exerciseImageEnabled;
    private final boolean inbodyExtractEnabled;

    @org.springframework.beans.factory.annotation.Autowired
    public AiExerciseImageMediaController(
            ObjectProvider<ExerciseImageMediaPort> mediaPortProvider,
            @Value("${ai.exercise-image.enabled:false}") boolean exerciseImageEnabled,
            @Value("${ai.workflow.inbody-extract-enabled:false}") boolean inbodyExtractEnabled
    ) {
        this.mediaPortProvider = mediaPortProvider;
        this.exerciseImageEnabled = exerciseImageEnabled;
        this.inbodyExtractEnabled = inbodyExtractEnabled;
    }

    public AiExerciseImageMediaController(
            ObjectProvider<ExerciseImageMediaPort> mediaPortProvider,
            boolean exerciseImageEnabled
    ) {
        this(mediaPortProvider, exerciseImageEnabled, false);
    }

    @PostMapping(value = "/exercise-images", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<UploadedExerciseImage> uploadExerciseImage(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam("file") MultipartFile file
    ) throws IOException {
        if (!exerciseImageEnabled) {
            throw new AiFeatureDisabledException("Exercise image recognition feature is currently disabled.");
        }
        UUID actorId = extractActorId(jwt);
        if (file == null || file.isEmpty()) {
            throw new AiRunValidationException("Uploaded image file must not be empty.");
        }
        ExerciseImageMediaPort mediaPort = mediaPortProvider.getIfAvailable();
        if (mediaPort == null) {
            throw new AiFeatureDisabledException("Exercise image media service is unavailable.");
        }
        UploadedExerciseImage uploaded = mediaPort.uploadExerciseImage(
                actorId,
                file.getBytes(),
                file.getOriginalFilename()
        );
        return ResponseEntity.status(HttpStatus.CREATED).body(uploaded);
    }

    @GetMapping("/exercise-images/{mediaId}/bytes")
    public ResponseEntity<byte[]> downloadExerciseImageBytes(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID mediaId
    ) {
        UUID actorId = extractActorId(jwt);
        ExerciseImageMediaPort mediaPort = mediaPortProvider.getIfAvailable();
        if (mediaPort == null) {
            throw new AiFeatureDisabledException("Exercise image media service is unavailable.");
        }
        AuthorizedMediaBytes loaded = mediaPort.loadCleanOwnedMediaBytes(
                mediaId,
                actorId,
                ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE,
                AiExerciseImageMediaService.MAX_FILE_SIZE
        );
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(loaded.contentType()))
                .cacheControl(CacheControl.noStore())
                .header("X-Content-Type-Options", "nosniff")
                .body(loaded.bytes());
    }

    @PostMapping(value = "/inbody-images", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<UploadedExerciseImage> uploadInbodyImage(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam("file") MultipartFile file
    ) throws IOException {
        if (!inbodyExtractEnabled) {
            throw new AiFeatureDisabledException("InBody image extraction feature is currently disabled.");
        }
        UUID actorId = extractActorId(jwt);
        if (file == null || file.isEmpty()) {
            throw new AiRunValidationException("Uploaded image file must not be empty.");
        }
        ExerciseImageMediaPort mediaPort = mediaPortProvider.getIfAvailable();
        if (mediaPort == null) {
            throw new AiFeatureDisabledException("InBody image media service is unavailable.");
        }
        UploadedExerciseImage uploaded = mediaPort.uploadInbodyImage(
                actorId,
                file.getBytes(),
                file.getOriginalFilename()
        );
        return ResponseEntity.status(HttpStatus.CREATED).body(uploaded);
    }

    @GetMapping("/inbody-images/{mediaId}/bytes")
    public ResponseEntity<byte[]> downloadInbodyImageBytes(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID mediaId
    ) {
        UUID actorId = extractActorId(jwt);
        ExerciseImageMediaPort mediaPort = mediaPortProvider.getIfAvailable();
        if (mediaPort == null) {
            throw new AiFeatureDisabledException("InBody image media service is unavailable.");
        }
        AuthorizedMediaBytes loaded = mediaPort.loadCleanOwnedMediaBytes(
                mediaId,
                actorId,
                ExerciseImageMediaPort.PURPOSE_AI_INBODY_IMAGE,
                AiExerciseImageMediaService.MAX_FILE_SIZE
        );
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(loaded.contentType()))
                .cacheControl(CacheControl.noStore())
                .header("X-Content-Type-Options", "nosniff")
                .body(loaded.bytes());
    }

    private static UUID extractActorId(Jwt jwt) {
        if (jwt == null || jwt.getSubject() == null) {
            throw new AiRunAccessDeniedException("Authentication required.");
        }
        try {
            return UUID.fromString(jwt.getSubject());
        } catch (IllegalArgumentException ex) {
            throw new AiRunAccessDeniedException("Invalid authenticated user ID in token subject.");
        }
    }
}
