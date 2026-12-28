package com.fitnesscoaching.platform.modules.ai.adapter.in.web;

import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.common.exception.AiRunValidationException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService.ConversationDetail;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService.ConversationPage;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService.ConversationSummary;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService.TurnView;
import org.springframework.http.ResponseEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import jakarta.servlet.http.HttpServletResponse;
import tools.jackson.databind.ObjectMapper;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PutMapping;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService.AnswerFeedback;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

/**
 * Public REST API for scoped AI Agent conversations (AG-M4).
 * Enforces JWT authentication, capability/coaching authority, and strict conversation ownership.
 */
@RestController
@RequestMapping("/api/v1/ai/conversations")
public class AiAgentConversationController {

    private final AiAgentConversationService conversationService;
    private final ObjectMapper mapper;

    public AiAgentConversationController(AiAgentConversationService conversationService, ObjectMapper mapper) {
        this.conversationService = conversationService;
        this.mapper = mapper;
    }

    public record CreateConversationRequest(String actorRole, UUID subjectId, String title) {}

    public record SendTurnRequest(String message, UUID turnId, String operationKey, UUID mediaId) {}

    private UUID extractActorId(Jwt jwt) {
        if (jwt == null || jwt.getSubject() == null) {
            throw new AiRunAccessDeniedException("Authentication required.");
        }
        try {
            return UUID.fromString(jwt.getSubject());
        } catch (IllegalArgumentException e) {
            throw new AiRunAccessDeniedException("Invalid authenticated user ID in token subject.");
        }
    }

    @PostMapping
    public ResponseEntity<ConversationSummary> createConversation(
            @AuthenticationPrincipal Jwt jwt,
            @RequestBody(required = false) CreateConversationRequest request
    ) {
        UUID actorId = extractActorId(jwt);
        String role = request != null ? request.actorRole() : "STUDENT";
        UUID subjectId = request != null ? request.subjectId() : null;
        String title = request != null ? request.title() : null;
        return ResponseEntity.ok(conversationService.createConversation(actorId, role, subjectId, title));
    }

    @GetMapping
    public ResponseEntity<ConversationPage> listConversations(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(required = false) String cursor,
            @RequestParam(defaultValue = "20") int limit
    ) {
        UUID actorId = extractActorId(jwt);
        return ResponseEntity.ok(conversationService.listConversationsPage(actorId, cursor, limit));
    }

    public record HistoryChange(String title, Boolean pinned, Boolean archived) {}

    @PatchMapping("/{conversationId}")
    public ConversationSummary updateHistory(@AuthenticationPrincipal Jwt jwt,
                                             @PathVariable UUID conversationId,
                                             @RequestBody HistoryChange change) {
        return conversationService.updateHistory(extractActorId(jwt), conversationId,
                change.title(), change.pinned(), change.archived());
    }

    @DeleteMapping("/{conversationId}")
    public ResponseEntity<Void> removeFromHistory(@AuthenticationPrincipal Jwt jwt,
                                                   @PathVariable UUID conversationId) {
        conversationService.removeFromHistory(extractActorId(jwt), conversationId);
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/{conversationId}/turns/{turnId}/feedback")
    public AnswerFeedback rateAnswer(@AuthenticationPrincipal Jwt jwt,
                                     @PathVariable UUID conversationId, @PathVariable UUID turnId,
                                     @RequestBody AnswerFeedback feedback) {
        return conversationService.rateAnswer(extractActorId(jwt), conversationId, turnId, feedback);
    }

    @GetMapping("/{conversationId}")
    public ResponseEntity<ConversationDetail> getConversation(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID conversationId,
            @RequestParam(required = false) String cursor,
            @RequestParam(defaultValue = "30") int limit
    ) {
        UUID actorId = extractActorId(jwt);
        return ResponseEntity.ok(conversationService.getConversation(actorId, conversationId, cursor, limit));
    }

    @PostMapping("/{conversationId}/turns")
    public ResponseEntity<TurnView> sendTurn(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID conversationId,
            @RequestBody SendTurnRequest request,
            @RequestHeader HttpHeaders headers,
            HttpServletResponse response
    ) {
        UUID actorId = extractActorId(jwt);
        if (request == null || request.message() == null || request.message().isBlank()) {
            throw new AiRunValidationException("message must not be blank.");
        }
        // Only explicit opt-in. Existing clients (including */*) still receive JSON.
        if (!headers.getAccept().isEmpty() &&
                MediaType.TEXT_EVENT_STREAM.equalsTypeAndSubtype(headers.getAccept().getFirst()) &&
                headers.getAccept().getFirst().getQualityValue() > 0) {
            var stream = new AiTurnStream(response, mapper);
            try {
                TurnView result = conversationService.sendTurn(actorId, conversationId, request.message(),
                        request.turnId(), request.operationKey(), request.mediaId(), stream::prepared);
                stream.finish(result);
            } catch (RuntimeException failure) {
                if (!response.isCommitted()) throw failure;
                stream.interrupted();
            }
            return null; // The servlet response has already been written.
        }
        return ResponseEntity.ok(conversationService.sendTurn(
                actorId,
                conversationId,
                request.message(),
                request.turnId(),
                request.operationKey(),
                request.mediaId()
        ));
    }

    @PostMapping("/{conversationId}/turns/{turnId}/cancel")
    public ResponseEntity<TurnView> cancelTurn(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID conversationId,
            @PathVariable UUID turnId
    ) {
        UUID actorId = extractActorId(jwt);
        return ResponseEntity.ok(conversationService.cancelTurn(actorId, conversationId, turnId));
    }
}
