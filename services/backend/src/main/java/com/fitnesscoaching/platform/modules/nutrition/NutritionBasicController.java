package com.fitnesscoaching.platform.modules.nutrition;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1")
public class NutritionBasicController {
    private final NutritionBasicService nutrition;

    public NutritionBasicController(NutritionBasicService nutrition) { this.nutrition = nutrition; }

    @GetMapping("/nutrition/days/{day}")
    public NutritionBasicService.Day mine(@AuthenticationPrincipal Jwt jwt,
            @PathVariable @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate day,
            @RequestParam String timezone) {
        return nutrition.readMine(actor(jwt), day, timezone);
    }

    private static UUID actor(Jwt jwt) { return UUID.fromString(jwt.getSubject()); }
}
