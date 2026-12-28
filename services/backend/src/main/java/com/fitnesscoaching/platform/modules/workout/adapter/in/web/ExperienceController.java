package com.fitnesscoaching.platform.modules.workout.adapter.in.web;

import com.fitnesscoaching.platform.common.exception.ErrorResponse;
import com.fitnesscoaching.platform.common.web.RequestIdHolder;
import com.fitnesscoaching.platform.modules.workout.application.service.ExperienceService;
import com.fitnesscoaching.platform.modules.workout.application.service.ExperienceService.History;
import com.fitnesscoaching.platform.modules.workout.application.service.ExperienceService.Rank;
import com.fitnesscoaching.platform.modules.workout.application.service.ExperienceService.RankUp;
import com.fitnesscoaching.platform.modules.workout.application.service.ExperienceService.Summary;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/me/experience")
public class ExperienceController {
    private final ExperienceService experience;

    public ExperienceController(ExperienceService experience) {
        this.experience = experience;
    }

    @GetMapping
    public Summary summary(@AuthenticationPrincipal Jwt jwt) {
        return experience.summary(UUID.fromString(jwt.getSubject()));
    }

    @GetMapping("/ranks")
    public List<Rank> ranks(@AuthenticationPrincipal Jwt jwt) {
        return experience.ranks(UUID.fromString(jwt.getSubject()));
    }

    @GetMapping("/history")
    public History history(@AuthenticationPrincipal Jwt jwt,
                           @RequestParam(required = false) LocalDate before,
                           @RequestParam(defaultValue = "20") int limit) {
        return experience.history(UUID.fromString(jwt.getSubject()), before, limit);
    }

    @GetMapping("/rank-ups")
    public List<RankUp> rankUps(@AuthenticationPrincipal Jwt jwt) {
        return experience.rankUps(UUID.fromString(jwt.getSubject()));
    }

    @PostMapping("/rank-ups/{id}/acknowledgement")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void acknowledge(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        experience.acknowledge(UUID.fromString(jwt.getSubject()), id);
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<ErrorResponse> handle(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).body(ErrorResponse.of(
                "EXPERIENCE_" + error.getStatusCode().value(), error.getReason(), Instant.now(), RequestIdHolder.get()));
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ResponseEntity<ErrorResponse> invalidParameter() {
        return ResponseEntity.badRequest().body(ErrorResponse.of(
                "EXPERIENCE_400", "Tham số không hợp lệ.", Instant.now(), RequestIdHolder.get()));
    }
}
