package com.fitnesscoaching.platform.modules.trainer.adapter.in.web;

import com.fitnesscoaching.platform.modules.coaching.application.port.in.TrainerPromotionUseCase;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
public class TrainerApprovalImpactController {
    private final TrainerPromotionUseCase promotion;

    public TrainerApprovalImpactController(TrainerPromotionUseCase promotion) {
        this.promotion = promotion;
    }

    @GetMapping("/api/v1/trainer-applications/me/approval-impact")
    public TrainerPromotionUseCase.Impact impact(@AuthenticationPrincipal Jwt jwt) {
        return promotion.impact(UUID.fromString(jwt.getSubject()));
    }
}
