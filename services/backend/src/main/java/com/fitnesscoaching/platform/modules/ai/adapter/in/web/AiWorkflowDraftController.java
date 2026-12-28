package com.fitnesscoaching.platform.modules.ai.adapter.in.web;

import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.ClarifyWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.PatchWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowCommandResponse;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowDecisionRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.ConversationContextView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/**
 * Public read API for WF-07 persistent workflow drafts, revisions, and structured conversation context.
 * All authorization and ownership enforcement lives in {@link AiWorkflowDraftService}.
 */
@RestController
@RequestMapping("/api/v1/ai/workflows")
public class AiWorkflowDraftController {

    private final AiWorkflowDraftService draftService;
    private final AiWorkflowCommandService commandService;
    private final boolean datedPlannerEnabled;
    private final int datedPlannerMaxDays;
    private final boolean planRangeGenerateEnabled;
    private final boolean inbodyExtractEnabled;
    private final boolean inbodyConfirmSaveEnabled;
    private final boolean nutritionMealPlanEnabled;
    private final boolean nutritionMealPlanSaveEnabled;
    private final boolean datedPlannerApplyEnabled;

    @Autowired
    public AiWorkflowDraftController(
            AiWorkflowDraftService draftService,
            AiWorkflowCommandService commandService,
            @Value("${ai.workflow.dated-planner-enabled:false}") boolean datedPlannerEnabled,
            @Value("${ai.workflow.dated-planner-max-days:90}") int datedPlannerMaxDays,
            @Value("${ai.workflow.plan-range-generate-enabled:false}") boolean planRangeGenerateEnabled,
            @Value("${ai.workflow.inbody-extract-enabled:false}") boolean inbodyExtractEnabled,
            @Value("${ai.workflow.inbody-confirm-enabled:false}") boolean inbodyConfirmSaveEnabled,
            @Value("${ai.workflow.nutrition-meal-plan-enabled:false}") boolean nutritionMealPlanEnabled,
            @Value("${ai.workflow.nutrition-meal-plan-save-enabled:false}") boolean nutritionMealPlanSaveEnabled,
            @Value("${ai.workflow.dated-planner-apply-enabled:false}") boolean datedPlannerApplyEnabled
    ) {
        this.draftService = draftService;
        this.commandService = commandService;
        this.datedPlannerEnabled = datedPlannerEnabled;
        this.datedPlannerMaxDays = Math.max(1, datedPlannerMaxDays);
        this.planRangeGenerateEnabled = planRangeGenerateEnabled;
        this.inbodyExtractEnabled = inbodyExtractEnabled;
        this.inbodyConfirmSaveEnabled = inbodyConfirmSaveEnabled;
        this.nutritionMealPlanEnabled = nutritionMealPlanEnabled;
        this.nutritionMealPlanSaveEnabled = nutritionMealPlanSaveEnabled;
        this.datedPlannerApplyEnabled = datedPlannerApplyEnabled;
    }

    public AiWorkflowDraftController(
            AiWorkflowDraftService draftService,
            AiWorkflowCommandService commandService,
            boolean datedPlannerEnabled,
            int datedPlannerMaxDays,
            boolean planRangeGenerateEnabled,
            boolean inbodyExtractEnabled,
            boolean inbodyConfirmSaveEnabled,
            boolean nutritionMealPlanEnabled,
            boolean nutritionMealPlanSaveEnabled
    ) {
        this(draftService, commandService, datedPlannerEnabled, datedPlannerMaxDays,
                planRangeGenerateEnabled, inbodyExtractEnabled, inbodyConfirmSaveEnabled,
                nutritionMealPlanEnabled, nutritionMealPlanSaveEnabled, false);
    }

    public AiWorkflowDraftController(
            AiWorkflowDraftService draftService,
            AiWorkflowCommandService commandService
    ) {
        this(draftService, commandService, false, 90, false, false, false, false, false, false);
    }

    public AiWorkflowDraftController(AiWorkflowDraftService draftService) {
        this(draftService, null, false, 90, false, false, false, false, false, true);
    }

    public record WorkflowCapabilitiesView(
            boolean datedPlannerEnabled,
            boolean planDayPatchSaveEnabled,
            boolean planRangeCreateEnabled,
            boolean planRangeSaveEnabled,
            boolean inbodyExtractEnabled,
            boolean inbodyConfirmSaveEnabled,
            boolean nutritionMealPlanEnabled,
            boolean nutritionMealPlanSaveEnabled,
            boolean datedPlannerApplyEnabled,
            int datedPlannerMaxDays,
            boolean rangeBatchTimeEnabled
    ) {}

    @GetMapping("/capabilities")
    public ResponseEntity<WorkflowCapabilitiesView> getCapabilities(@AuthenticationPrincipal Jwt jwt) {
        extractActorId(jwt);
        return ResponseEntity.ok(new WorkflowCapabilitiesView(
                datedPlannerEnabled,
                datedPlannerEnabled,
                planRangeGenerateEnabled,
                datedPlannerEnabled && planRangeGenerateEnabled,
                inbodyExtractEnabled,
                inbodyConfirmSaveEnabled,
                nutritionMealPlanEnabled,
                nutritionMealPlanEnabled && nutritionMealPlanSaveEnabled,
                datedPlannerEnabled && datedPlannerApplyEnabled,
                datedPlannerMaxDays,
                planRangeGenerateEnabled && commandService != null && commandService.rangeBatchTimeEnabled()
        ));
    }

    private static UUID extractActorId(Jwt jwt) {
        if (jwt == null || jwt.getSubject() == null) {
            throw new AiRunAccessDeniedException("Authentication required.");
        }
        try {
            return UUID.fromString(jwt.getSubject());
        } catch (IllegalArgumentException e) {
            throw new AiRunAccessDeniedException("Invalid authenticated user ID in token subject.");
        }
    }

    @GetMapping("/drafts/{draftId}")
    public ResponseEntity<WorkflowDraftView> getDraft(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID draftId,
            @RequestParam(required = false) Integer revision
    ) {
        UUID actorId = extractActorId(jwt);
        return ResponseEntity.ok(draftService.getDraft(actorId, draftId, revision));
    }

    @GetMapping("/conversations/{conversationId}/drafts")
    public ResponseEntity<List<WorkflowDraftView>> listConversationDrafts(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID conversationId
    ) {
        UUID actorId = extractActorId(jwt);
        return ResponseEntity.ok(draftService.listDraftsForConversation(actorId, conversationId));
    }

    @GetMapping("/conversations/{conversationId}/contexts")
    public ResponseEntity<List<ConversationContextView>> listConversationContexts(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID conversationId
    ) {
        UUID actorId = extractActorId(jwt);
        return ResponseEntity.ok(draftService.listConversationContexts(actorId, conversationId));
    }

    @PatchMapping("/drafts/{draftId}")
    public ResponseEntity<WorkflowCommandResponse> patchDraft(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID draftId,
            @RequestBody PatchWorkflowDraftRequest request
    ) {
        UUID actorId = extractActorId(jwt);
        return toCommandResponseEntity(commandService.patchDraft(actorId, draftId, request));
    }

    @PostMapping("/drafts/{draftId}/clarify")
    public ResponseEntity<WorkflowCommandResponse> clarifyDraft(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID draftId,
            @RequestBody ClarifyWorkflowDraftRequest request
    ) {
        UUID actorId = extractActorId(jwt);
        return toCommandResponseEntity(commandService.clarifyDraft(actorId, draftId, request));
    }

    @PostMapping("/drafts/{draftId}/decision")
    public ResponseEntity<WorkflowCommandResponse> decideDraft(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID draftId,
            @RequestBody WorkflowDecisionRequest request
    ) {
        UUID actorId = extractActorId(jwt);
        return toCommandResponseEntity(commandService.decideDraft(actorId, draftId, request));
    }

    private static ResponseEntity<WorkflowCommandResponse> toCommandResponseEntity(WorkflowCommandResponse response) {
        if ("IN_FLIGHT".equals(response.operationStatus())) {
            return ResponseEntity.status(HttpStatus.ACCEPTED).body(response);
        }
        return ResponseEntity.ok(response);
    }
}
