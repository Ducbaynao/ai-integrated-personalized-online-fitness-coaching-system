package com.fitnesscoaching.platform.modules.exercise.adapter.in.web;
import com.fitnesscoaching.platform.modules.exercise.application.service.AdminExerciseMediaService;
import com.fitnesscoaching.platform.modules.exercise.domain.AdminExerciseMedia;
import jakarta.validation.constraints.Min;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.validation.annotation.Validated;
import java.io.IOException;
import java.util.*;
@RestController
@Validated
@RequestMapping("/api/v1/admin/exercises/{exerciseId}/media")
@PreAuthorize("hasRole('ADMIN')")
public class AdminExerciseMediaController {
    private final AdminExerciseMediaService service;
    public AdminExerciseMediaController(AdminExerciseMediaService service) { this.service=service; }
    @GetMapping
    public List<AdminExerciseMedia> list(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID exerciseId) {
        return service.list(UUID.fromString(jwt.getSubject()),exerciseId);
    }
    @PostMapping(consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Void> upload(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID exerciseId,
            @RequestParam UUID variationId,@RequestParam @Min(0) long expectedVersion,
            @RequestParam MultipartFile file) throws IOException {
        service.replace(UUID.fromString(jwt.getSubject()),exerciseId,variationId,expectedVersion,file.getOriginalFilename(),file.getBytes());
        return ResponseEntity.noContent().build();
    }
    @DeleteMapping("/{variationId}")
    public ResponseEntity<Void> remove(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID exerciseId,
            @PathVariable UUID variationId,@RequestParam @Min(0) long expectedVersion) {
        service.remove(UUID.fromString(jwt.getSubject()),exerciseId,variationId,expectedVersion);
        return ResponseEntity.noContent().build();
    }
    @GetMapping("/{mediaId}/content")
    public ResponseEntity<byte[]> content(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID exerciseId,@PathVariable UUID mediaId) {
        var image=service.read(UUID.fromString(jwt.getSubject()),exerciseId,mediaId);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(image.contentType()))
            .header("Cache-Control","no-store").header("X-Content-Type-Options","nosniff").body(image.bytes());
    }
}
