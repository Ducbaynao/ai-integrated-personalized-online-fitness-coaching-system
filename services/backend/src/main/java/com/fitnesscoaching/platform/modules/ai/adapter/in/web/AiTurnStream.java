package com.fitnesscoaching.platform.modules.ai.adapter.in.web;

import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService.TurnView;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.MediaType;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/** POST SSE on the request thread, preserving the normal request security context.
 * Only persisted, validated information may be progressively disclosed.
 * A draft, blocked answer or failed turn is always delivered as a single result.
 */
final class AiTurnStream {
    private final HttpServletResponse response;
    private final ObjectMapper mapper;
    private boolean disconnected;

    AiTurnStream(HttpServletResponse response, ObjectMapper mapper) {
        this.response = response;
        this.mapper = mapper;
    }

    void prepared() {
        write("processing", Map.of());
    }

    void interrupted() {
        write("interrupted", Map.of());
    }

    void finish(TurnView turn) {
        var answer = turn.assistantMessage();
        if ("SUCCEEDED".equals(turn.status()) && "INFORMATION".equals(turn.resultType())
                && turn.workflowDraftSummary() == null && turn.proposalDraft() == null
                && turn.attachedMediaId() == null && turn.provenance() == null
                && answer != null && !answer.isBlank()) {
            // Flush bounded UTF-8 frames without artificially delaying the final record.
            for (int i = 0; !disconnected && i < answer.length();) {
                int end = Math.min(i + 64, answer.length());
                if (end < answer.length() && Character.isHighSurrogate(answer.charAt(end - 1))) end--;
                write("delta", Map.of("text", answer.substring(i, end)));
                i = end;
            }
        }
        write("turn", turn);
    }

    private void write(String event, Object data) {
        if (disconnected) return;
        if (!response.isCommitted()) {
            response.setContentType(MediaType.TEXT_EVENT_STREAM_VALUE);
            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
            response.setHeader("Cache-Control", "no-store, no-transform");
            response.setHeader("X-Accel-Buffering", "no");
        }
        try {
            String json = mapper.writeValueAsString(data).replace("\n", "\ndata: ");
            var out = response.getOutputStream();
            out.write(("event: " + event + "\ndata: " + json + "\n\n").getBytes(StandardCharsets.UTF_8));
            response.flushBuffer();
        } catch (IOException detached) {
            disconnected = true;
        }
    }
}
