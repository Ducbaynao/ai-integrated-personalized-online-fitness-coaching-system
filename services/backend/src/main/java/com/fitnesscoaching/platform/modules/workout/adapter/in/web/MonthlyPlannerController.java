package com.fitnesscoaching.platform.modules.workout.adapter.in.web;

import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/planner")
public class MonthlyPlannerController {
    private final MonthlyPlannerService service;
    public MonthlyPlannerController(MonthlyPlannerService service) { this.service = service; }
    @GetMapping("/templates") public List<Template> templates(@AuthenticationPrincipal Jwt jwt, @RequestParam(defaultValue = "false") boolean includeDated) { return service.templates(actor(jwt), includeDated); }
    @PutMapping("/templates/{id}") public Template save(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody SaveTemplate input) { return service.saveTemplate(actor(jwt),id,input); }
    @GetMapping("/students/{studentId}/workouts/{month}")
    public Month studentWorkouts(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID studentId, @PathVariable String month) {
        return service.studentWorkouts(actor(jwt), studentId, month);
    }
    @GetMapping("/months/{month}") public Month month(@AuthenticationPrincipal Jwt jwt, @PathVariable String month) { return service.month(actor(jwt),month); }
    @PutMapping("/months/{month}") public Month saveMonth(@AuthenticationPrincipal Jwt jwt, @PathVariable String month, @RequestBody SaveMonth input) { return service.saveMonth(actor(jwt),month,input); }
    @PutMapping("/calendars") public Calendars saveCalendars(@AuthenticationPrincipal Jwt jwt, @RequestBody SaveCalendars input) { return service.saveCalendars(actor(jwt), input); }
    @GetMapping("/active-selection") public ActiveSelection activeSelection(@AuthenticationPrincipal Jwt jwt) { return service.activeSelection(actor(jwt)); }
    @PostMapping("/active-selection/cancel")
    public ActiveSelection cancel(@AuthenticationPrincipal Jwt jwt, @RequestBody CancelSelection input) {
        return service.cancelSelection(actor(jwt), input);
    }
    @GetMapping("/templates/{id}/apply-preview")
    public org.springframework.http.ResponseEntity<com.fitnesscoaching.platform.modules.workout.application.port.in.PersonalScheduleReplacementUseCase.Preview>
            preview(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestParam java.time.LocalDate startDate) {
        return org.springframework.http.ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(service.previewProgram(actor(jwt),id,startDate));
    }
    @PostMapping("/templates/{id}/apply") public Month apply(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody Apply input) { return service.apply(actor(jwt),id,input); }
    @PostMapping("/templates/{id}/apply-range") public Month applyRange(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody Apply input) { return service.applyRange(actor(jwt),id,input); }
    @PostMapping("/nutrition/{id}/apply") public Month applyNutrition(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody Apply input) { return service.applyNutrition(actor(jwt),id,input); }
    private static UUID actor(Jwt jwt) { return UUID.fromString(jwt.getSubject()); }
}
