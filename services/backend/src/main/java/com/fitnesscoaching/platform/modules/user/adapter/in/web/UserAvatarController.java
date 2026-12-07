package com.fitnesscoaching.platform.modules.user.adapter.in.web;

import com.fitnesscoaching.platform.modules.media.application.port.in.UserAvatarMediaPort;
import com.fitnesscoaching.platform.modules.user.application.service.UserAvatarService;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.time.Instant;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/users/me/avatar")
public class UserAvatarController {

    private final UserAvatarService avatarService;

    public UserAvatarController(UserAvatarService avatarService) {
        this.avatarService = avatarService;
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<AvatarUploadResponse> uploadAvatar(
            @AuthenticationPrincipal Jwt jwt,
            @RequestPart("file") MultipartFile file
    ) throws IOException {
        UUID userId = UUID.fromString(jwt.getSubject());
        var result = avatarService.uploadAvatar(userId, file.getBytes(), file.getOriginalFilename());
        return ResponseEntity.ok(new AvatarUploadResponse(
                result.mediaId(),
                result.contentType(),
                result.sizeBytes(),
                result.updatedAt()
        ));
    }

    @GetMapping
    public ResponseEntity<byte[]> getAvatar(@AuthenticationPrincipal Jwt jwt) {
        UUID userId = UUID.fromString(jwt.getSubject());
        UserAvatarMediaPort.LoadedAvatar loaded = avatarService.loadAvatar(userId);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .header("X-Content-Type-Options", "nosniff")
                .header(HttpHeaders.VARY, HttpHeaders.AUTHORIZATION)
                .contentType(MediaType.parseMediaType(loaded.contentType()))
                .body(loaded.bytes());
    }

    @DeleteMapping
    public ResponseEntity<Void> deleteAvatar(@AuthenticationPrincipal Jwt jwt) {
        UUID userId = UUID.fromString(jwt.getSubject());
        avatarService.deleteAvatar(userId);
        return ResponseEntity.noContent().build();
    }

    public record AvatarUploadResponse(UUID mediaId, String contentType, long sizeBytes, Instant updatedAt) {}
}
