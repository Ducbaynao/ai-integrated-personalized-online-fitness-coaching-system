package com.fitnesscoaching.platform.modules.measurement;
import org.springframework.web.bind.annotation.*;import org.springframework.http.ResponseEntity;import org.springframework.security.core.annotation.AuthenticationPrincipal;import org.springframework.security.oauth2.jwt.Jwt;import com.fitnesscoaching.platform.common.exception.ErrorResponse;import com.fitnesscoaching.platform.common.web.RequestIdHolder;import java.util.*;import java.time.Instant;
@RestController @RequestMapping("/api/v1/inbody-reports/latest")
public class InbodyReportController {
 private final InbodyReportService service;public InbodyReportController(InbodyReportService service){this.service=service;}
 @GetMapping public InbodyReportService.Report latest(@AuthenticationPrincipal Jwt jwt){return service.latest(UUID.fromString(jwt.getSubject()));}
 @PutMapping public InbodyReportService.Report save(@AuthenticationPrincipal Jwt jwt,@RequestBody InbodyReportService.Save body){return service.save(UUID.fromString(jwt.getSubject()),body);}
 @ExceptionHandler(InbodyReportService.Failure.class) public ResponseEntity<ErrorResponse> failure(InbodyReportService.Failure f){return ResponseEntity.status(f.status).body(ErrorResponse.of(f.code,f.code,Instant.now(),RequestIdHolder.get()));}
}
