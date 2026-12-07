package com.fitnesscoaching.platform.modules.user.adapter.in.web;

import com.fitnesscoaching.platform.modules.user.application.service.UserSocialLinksService;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/users/me/social-links")
public class UserSocialLinksController {

    private final UserSocialLinksService socialLinksService;

    public UserSocialLinksController(UserSocialLinksService socialLinksService) {
        this.socialLinksService = socialLinksService;
    }

    @GetMapping
    public ResponseEntity<SocialLinksResponse> getMySocialLinks(@AuthenticationPrincipal Jwt jwt) {
        UUID userId = UUID.fromString(jwt.getSubject());
        var view = socialLinksService.getSocialLinks(userId);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(SocialLinksResponse.from(view));
    }

    @PutMapping
    public ResponseEntity<SocialLinksResponse> updateMySocialLinks(
            @AuthenticationPrincipal Jwt jwt,
            @jakarta.validation.Valid @RequestBody UpdateSocialLinksRequest request
    ) {
        UUID userId = UUID.fromString(jwt.getSubject());
        var view = socialLinksService.updateSocialLinks(
                userId,
                new UserSocialLinksService.UpdateSocialLinksCommand(
                        request.commandKey(),
                        request.expectedVersion(),
                        request.zaloUrl(),
                        request.facebookUrl(),
                        request.instagramUrl()
                )
        );
        return ResponseEntity.ok(SocialLinksResponse.from(view));
    }

    public record UpdateSocialLinksRequest(
            @NotBlank @Size(max = 120) String commandKey,
            @Min(0) Long expectedVersion,
            @Size(max = 512) String zaloUrl,
            @Size(max = 512) String facebookUrl,
            @Size(max = 512) String instagramUrl
    ) {}

    public record SocialLinksResponse(
            long version,
            String zaloUrl,
            String facebookUrl,
            String instagramUrl,
            Instant updatedAt
    ) {
        static SocialLinksResponse from(UserSocialLinksService.SocialLinksView view) {
            return new SocialLinksResponse(
                    view.version(),
                    view.zaloUrl(),
                    view.facebookUrl(),
                    view.instagramUrl(),
                    view.updatedAt()
            );
        }
    }
}
