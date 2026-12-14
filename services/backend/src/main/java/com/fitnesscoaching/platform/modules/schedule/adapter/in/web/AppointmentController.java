package com.fitnesscoaching.platform.modules.schedule.adapter.in.web;

import com.fitnesscoaching.platform.modules.schedule.application.service.AppointmentService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.UUID;

@RestController
public class AppointmentController {
    private final AppointmentService service;

    public AppointmentController(AppointmentService service) { this.service = service; }

    @GetMapping("/api/v1/appointment-requests/{requestId}")
    public AppointmentService.RequestView detail(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID requestId) {
        return service.detail(UUID.fromString(jwt.getSubject()), requestId);
    }

    @GetMapping("/api/v1/appointment-requests/me")
    public AppointmentService.Page<AppointmentService.RequestView> requests(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(required = false) String status, @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return service.listRequests(UUID.fromString(jwt.getSubject()), status, page, size);
    }

    @GetMapping("/api/v1/appointments/me")
    public AppointmentService.Page<AppointmentService.AppointmentView> appointments(@AuthenticationPrincipal Jwt jwt,
            @RequestParam Instant from, @RequestParam Instant until, @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return service.listAppointments(UUID.fromString(jwt.getSubject()), from, until, page, size);
    }

    @GetMapping("/api/v1/appointments/{appointmentId}")
    public AppointmentService.AppointmentView appointment(@AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID appointmentId) {
        return service.appointmentDetail(UUID.fromString(jwt.getSubject()), appointmentId);
    }

    @GetMapping("/api/v1/appointments/{appointmentId}/history")
    public AppointmentService.Page<AppointmentService.EventView> history(@AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID appointmentId, @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return service.history(UUID.fromString(jwt.getSubject()), appointmentId, page, size);
    }

    @PostMapping("/api/v1/appointments/{appointmentId}/cancel")
    public AppointmentService.AppointmentCommandResult cancel(@AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID appointmentId, @Valid @RequestBody CancelRequest input) {
        return service.cancel(new AppointmentService.CancelCommand(UUID.fromString(jwt.getSubject()),
                appointmentId, input.expectedAppointmentVersion(), input.reason(), input.commandKey()));
    }

    public record CancelRequest(@NotNull Long expectedAppointmentVersion, @NotBlank String reason,
                                @NotNull UUID commandKey) {}
}
