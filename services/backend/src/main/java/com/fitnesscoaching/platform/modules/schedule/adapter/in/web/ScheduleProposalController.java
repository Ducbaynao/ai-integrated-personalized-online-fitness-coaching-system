package com.fitnesscoaching.platform.modules.schedule.adapter.in.web;

import com.fitnesscoaching.platform.modules.schedule.application.port.in.ScheduleProposalUseCase;
import com.fitnesscoaching.platform.modules.schedule.application.service.ScheduleProposalPresentationService;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleBatchUseCase.Item;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

@RestController
public class ScheduleProposalController {
    private final ScheduleProposalUseCase proposals;
    private final ScheduleProposalPresentationService presentation;
    public ScheduleProposalController(ScheduleProposalUseCase proposals,
                                      ScheduleProposalPresentationService presentation) {
        this.proposals = proposals;
        this.presentation = presentation;
    }

    @PostMapping("/api/v1/students/{studentId}/planned-workout-schedule-proposals")
    public ResponseEntity<ScheduleProposalPresentationService.CommandView> create(@AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID studentId, @Valid @RequestBody CreateRequest request) {
        var result = proposals.create(new ScheduleProposalUseCase.Create(UUID.fromString(jwt.getSubject()),
                studentId, request.planId(), request.sourcePlanVersionId(),
                request.expectedPlanAggregateVersion() == null ? -1 : request.expectedPlanAggregateVersion(),
                request.weekAnchorDate(), request.timezone(),
                request.items().stream().map(ProposalItemInput::toCommand).toList(), request.commandKey(),
                request.startDate(), request.endExclusive()));
        return ResponseEntity.status(201).body(presentation.present(result));
    }

    @PostMapping("/api/v1/students/{studentId}/planned-workout-schedule-proposals/{proposalId}/revisions")
    public ResponseEntity<ScheduleProposalPresentationService.CommandView> revise(@AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID studentId, @PathVariable UUID proposalId,
            @org.springframework.web.bind.annotation.RequestParam long expectedVersion, @Valid @RequestBody CreateRequest request) {
        var result = proposals.revise(proposalId, expectedVersion, new ScheduleProposalUseCase.Create(UUID.fromString(jwt.getSubject()),
                studentId, request.planId(), request.sourcePlanVersionId(),
                request.expectedPlanAggregateVersion() == null ? -1 : request.expectedPlanAggregateVersion(),
                request.weekAnchorDate(), request.timezone(),
                request.items().stream().map(ProposalItemInput::toCommand).toList(), request.commandKey(),
                request.startDate(), request.endExclusive()));
        return ResponseEntity.status(201).body(presentation.present(result));
    }

    @GetMapping("/api/v1/students/{studentId}/planned-workout-schedule-proposals")
    public ScheduleProposalPresentationService.PageView listForTrainer(@AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID studentId, @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        return presentation.present(proposals.listForTrainer(
                UUID.fromString(jwt.getSubject()), studentId, status, page, size));
    }

    @GetMapping("/api/v1/planned-workout-schedule-proposals/me")
    public ScheduleProposalPresentationService.PageView listMine(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(required = false) String status, @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return presentation.present(proposals.listMine(UUID.fromString(jwt.getSubject()), status, page, size));
    }

    @GetMapping("/api/v1/planned-workout-schedule-proposals/{proposalId}")
    public ScheduleProposalPresentationService.ProposalView detail(@AuthenticationPrincipal Jwt jwt,
                                                   @PathVariable UUID proposalId) {
        return presentation.present(proposals.detail(UUID.fromString(jwt.getSubject()), proposalId));
    }

    @PostMapping("/api/v1/planned-workout-schedule-proposals/{proposalId}/withdraw")
    public ScheduleProposalPresentationService.CommandView withdraw(@AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID proposalId, @Valid @RequestBody WithdrawRequest request) {
        return presentation.present(proposals.withdraw(new ScheduleProposalUseCase.Withdraw(
                UUID.fromString(jwt.getSubject()), proposalId,
                request.expectedProposalVersion() == null ? -1 : request.expectedProposalVersion(),
                request.commandKey())));
    }

    @GetMapping("/api/v1/planned-workout-schedule-proposals/{proposalId}/acceptance-preview")
    public ResponseEntity<com.fitnesscoaching.platform.modules.workout.application.port.in.PersonalScheduleReplacementUseCase.Preview> preview(
            @AuthenticationPrincipal Jwt jwt, @PathVariable UUID proposalId,
            @org.springframework.web.bind.annotation.RequestParam long expectedProposalVersion) {
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(proposals.preview(UUID.fromString(jwt.getSubject()), proposalId, expectedProposalVersion));
    }

    @PostMapping("/api/v1/planned-workout-schedule-proposals/{proposalId}/decisions")
    public ScheduleProposalPresentationService.DecisionView decide(@AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID proposalId, @Valid @RequestBody DecisionRequest request) {
        return presentation.present(proposals.decide(new ScheduleProposalUseCase.Decide(UUID.fromString(jwt.getSubject()), proposalId,
                request.expectedProposalVersion() == null ? -1 : request.expectedProposalVersion(),
                request.decision(), request.decisionNote(), request.commandKey(),
                request.previewToken(), request.replacementMode(), request.savePersonalCopy())));
    }

    public record TemplateRequest(@NotNull UUID templateId, @NotNull Long templateVersion,
                                  @NotBlank String timezone,
                                  @NotEmpty List<com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleBatchUseCase.TemplateSlot> slots,
                                  @NotBlank String commandKey, LocalDate rangeOrigin, LocalDate startDate, LocalDate endExclusive) {}

    @PostMapping("/api/v1/students/{studentId}/planned-workout-schedule-proposals/from-template")
    public ResponseEntity<ScheduleProposalPresentationService.CommandView> fromTemplate(@AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID studentId, @Valid @RequestBody TemplateRequest request) {
        var result = proposals.fromTemplate(new ScheduleProposalUseCase.FromTemplate(
                UUID.fromString(jwt.getSubject()), studentId, request.templateId(), request.templateVersion(),
                request.timezone(), request.slots(), request.commandKey(), request.rangeOrigin(), request.startDate(), request.endExclusive()));
        return ResponseEntity.status(201).body(presentation.present(result));
    }

    public record CreateRequest(@NotNull UUID planId, @NotNull UUID sourcePlanVersionId,
                                @NotNull Long expectedPlanAggregateVersion, @NotNull LocalDate weekAnchorDate,
                                @NotBlank String timezone, @NotEmpty List<@Valid ProposalItemInput> items,
                                @NotBlank String commandKey, LocalDate startDate, LocalDate endExclusive) {}
    public record ProposalItemInput(@NotNull UUID clientItemId, @NotNull UUID planSessionId,
                                    int weekNumber, int dayNumber, int sequenceNumber,
                                    @NotNull LocalDateTime localStart, @NotNull LocalDateTime localEnd,
                                    @NotBlank String startUtcOffset, @NotBlank String endUtcOffset,
                                    UUID appointmentId) {
        public ProposalItemInput(UUID clientItemId, UUID planSessionId, int weekNumber, int dayNumber,
                                 int sequenceNumber, LocalDateTime localStart, LocalDateTime localEnd,
                                 String startUtcOffset, String endUtcOffset) {
            this(clientItemId, planSessionId, weekNumber, dayNumber, sequenceNumber,
                    localStart, localEnd, startUtcOffset, endUtcOffset, null);
        }
        Item toCommand() { return new Item(clientItemId, planSessionId, weekNumber, dayNumber, sequenceNumber,
                localStart, localEnd, startUtcOffset, endUtcOffset, appointmentId); }
    }
    public record WithdrawRequest(@NotNull Long expectedProposalVersion, @NotBlank String commandKey) {}
    public record DecisionRequest(@NotNull Long expectedProposalVersion, @NotBlank String decision,
                                  String decisionNote, @NotBlank String commandKey, String previewToken,
                                  String replacementMode, Boolean savePersonalCopy) {}
}
