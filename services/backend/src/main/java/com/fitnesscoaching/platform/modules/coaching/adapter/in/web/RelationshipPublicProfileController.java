package com.fitnesscoaching.platform.modules.coaching.adapter.in.web;

import com.fitnesscoaching.platform.modules.coaching.application.service.RelationshipPublicProfileService;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

@RestController
public class RelationshipPublicProfileController {
    private final RelationshipPublicProfileService profiles;
    public RelationshipPublicProfileController(RelationshipPublicProfileService profiles) { this.profiles = profiles; }
    public record TrainerSummary(String verificationStatus, List<String> specialties, BigDecimal yearsExperience,
                                 boolean isAcceptingStudents) {}
    public record Profile(String displayName, String role, TrainerSummary trainerSummary) {}

    @GetMapping("/api/v1/coaching/relationships/{relationshipId}/counterparty-profile")
    public ResponseEntity<Profile> get(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID relationshipId) {
        var profile = profiles.get(UUID.fromString(jwt.getSubject()), relationshipId);
        var trainer = profile.trainerSummary();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new Profile(profile.displayName(),
                profile.role(), trainer == null ? null : new TrainerSummary(trainer.verificationStatus().name(),
                trainer.specialties(), trainer.yearsExperience(), trainer.isAcceptingStudents())));
    }
}
