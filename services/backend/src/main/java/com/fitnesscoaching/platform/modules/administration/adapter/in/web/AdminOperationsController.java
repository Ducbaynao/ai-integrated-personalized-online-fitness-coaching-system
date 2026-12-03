package com.fitnesscoaching.platform.modules.administration.adapter.in.web;
import com.fitnesscoaching.platform.modules.administration.application.service.AdminOperationsService;
import com.fitnesscoaching.platform.common.operations.OperationalPage;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;
@RestController
@RequestMapping("/api/v1/admin/operations")
@PreAuthorize("hasRole('ADMIN')")
public class AdminOperationsController {
 private final AdminOperationsService service;
 public AdminOperationsController(AdminOperationsService service) { this.service = service; }
 @GetMapping("/{kind}")
 public OperationalPage list(@AuthenticationPrincipal Jwt jwt, @PathVariable String kind,
   @RequestParam(required = false) String status, @RequestParam(defaultValue = "0") int page,
   @RequestParam(defaultValue = "20") int size) {
  return service.list(UUID.fromString(jwt.getSubject()), kind, status, page, size);
 }
}
