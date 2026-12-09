package com.fitnesscoaching.platform.modules.exercise.adapter.in.web;

import com.fitnesscoaching.platform.modules.exercise.application.service.ExerciseCatalogMediaService;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;

@RestController
@PreAuthorize("hasAnyRole('STUDENT','TRAINER')")
public class ExerciseCatalogMediaController {
    private final ExerciseCatalogMediaService service;
    public ExerciseCatalogMediaController(ExerciseCatalogMediaService service) { this.service=service; }
    @GetMapping("/api/v1/exercises/{exerciseId}/thumbnail")
    public ResponseEntity<byte[]> thumbnail(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID exerciseId) {
        return response(service.read(UUID.fromString(jwt.getSubject()),exerciseId,null));
    }
    @GetMapping("/api/v1/exercises/{exerciseId}/media/{mediaId}/content")
    public ResponseEntity<byte[]> content(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID exerciseId,@PathVariable UUID mediaId) {
        return response(service.read(UUID.fromString(jwt.getSubject()),exerciseId,mediaId));
    }
    private ResponseEntity<byte[]> response(ExerciseCatalogMediaService.Content content) {
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(content.contentType()))
            .header("Cache-Control","private, no-store").header("X-Content-Type-Options","nosniff").body(content.bytes());
    }
}
