package com.fitnesscoaching.platform.modules.exercise.adapter.in.web;

import com.fitnesscoaching.platform.modules.exercise.application.service.ExerciseImageService;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/exercises/{exerciseId}")
@PreAuthorize("hasAnyRole('STUDENT', 'TRAINER')")
public class ExerciseImageController {
    private final ExerciseImageService service;
    public ExerciseImageController(ExerciseImageService service) { this.service = service; }
    @GetMapping("/image")
    public ResponseEntity<byte[]> thumbnail(@PathVariable UUID exerciseId) {
        return response(service.read(exerciseId, null));
    }
    @GetMapping("/media/{mediaId}/content")
    public ResponseEntity<byte[]> content(@PathVariable UUID exerciseId, @PathVariable UUID mediaId) {
        return response(service.read(exerciseId, mediaId));
    }
    private ResponseEntity<byte[]> response(ExerciseImageService.ImageContent image) {
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(image.contentType()))
                .header("Cache-Control", "no-store").header("X-Content-Type-Options", "nosniff")
                .body(image.bytes());
    }
}
