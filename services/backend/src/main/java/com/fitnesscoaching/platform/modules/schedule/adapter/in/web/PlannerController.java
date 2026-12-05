package com.fitnesscoaching.platform.modules.schedule.adapter.in.web;
import com.fitnesscoaching.platform.modules.schedule.application.service.PlannerService;
import com.fitnesscoaching.platform.modules.schedule.application.model.PlannerDay;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutScheduleFailure;
import com.fitnesscoaching.platform.common.exception.ErrorResponse;import com.fitnesscoaching.platform.common.web.RequestIdHolder;
import org.springframework.web.bind.annotation.*;import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;import org.springframework.security.oauth2.jwt.Jwt;
import java.util.*;import java.time.*;
@RestController
@RequestMapping("/api/v1/planner-days")
public class PlannerController {
 private final PlannerService service;public PlannerController(PlannerService service){this.service=service;}
 @GetMapping public List<PlannerDay> month(@AuthenticationPrincipal Jwt jwt,@RequestParam LocalDate from,@RequestParam LocalDate until,@RequestParam String timezone,@RequestParam(required=false) UUID studentId){UUID actor=UUID.fromString(jwt.getSubject());if(from==null||until==null||until.isBefore(from)||java.time.temporal.ChronoUnit.DAYS.between(from,until)>62)throw PlannerService.fail("PLANNER_VALIDATION_FAILED",400);return from.datesUntil(until).map(d->service.read(actor,studentId==null?actor:studentId,d,timezone)).toList();}
 @GetMapping("/{date}") public PlannerDay read(@AuthenticationPrincipal Jwt jwt,@PathVariable LocalDate date,@RequestParam String timezone,@RequestParam(required=false) UUID studentId){UUID actor=UUID.fromString(jwt.getSubject());return service.read(actor,studentId==null?actor:studentId,date,timezone);}
 @PutMapping("/{date}") public PlannerDay save(@AuthenticationPrincipal Jwt jwt,@PathVariable LocalDate date,@RequestParam String timezone,@RequestBody PlannerDay.Save body){UUID actor=UUID.fromString(jwt.getSubject());return service.save(actor,actor,date,timezone,body);}
 @PostMapping("/{date}/move") public PlannerDay move(@AuthenticationPrincipal Jwt jwt,@PathVariable LocalDate date,@RequestParam String timezone,@RequestBody PlannerService.Move command){return service.move(UUID.fromString(jwt.getSubject()),date,timezone,command);}
 @ExceptionHandler(PlannerService.Failure.class) public ResponseEntity<ErrorResponse> fail(PlannerService.Failure e){return ResponseEntity.status(e.status).body(ErrorResponse.of(e.code,e.code,Instant.now(),RequestIdHolder.get()));}
 @ExceptionHandler(WorkoutScheduleFailure.class) public ResponseEntity<ErrorResponse> workoutFail(WorkoutScheduleFailure e){return ResponseEntity.status(e.status()).body(ErrorResponse.of(e.code(),e.code(),Instant.now(),RequestIdHolder.get()));}
}
