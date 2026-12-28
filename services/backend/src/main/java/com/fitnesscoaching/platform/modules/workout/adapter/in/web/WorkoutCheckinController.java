package com.fitnesscoaching.platform.modules.workout.adapter.in.web;

import com.fitnesscoaching.platform.modules.workout.application.service.WorkoutCheckinService;
import com.fitnesscoaching.platform.modules.workout.application.service.WorkoutCheckinService.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/planner/daily-checkins")
public class WorkoutCheckinController {
    private final WorkoutCheckinService service;
    public WorkoutCheckinController(WorkoutCheckinService service) { this.service = service; }

    @GetMapping public List<TrainingDay> list(@AuthenticationPrincipal Jwt jwt, @RequestParam LocalDate from,
            @RequestParam(defaultValue="7") int days, @RequestParam(required=false) UUID studentId) {
        UUID actor = UUID.fromString(jwt.getSubject());
        return service.list(actor, studentId == null ? actor : studentId, from, days);
    }
    @PostMapping public Mark change(@AuthenticationPrincipal Jwt jwt, @RequestBody Change command) {
        return service.change(UUID.fromString(jwt.getSubject()), command);
    }
}
