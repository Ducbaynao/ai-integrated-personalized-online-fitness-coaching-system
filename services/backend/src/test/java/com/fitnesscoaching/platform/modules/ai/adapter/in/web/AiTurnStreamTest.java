package com.fitnesscoaching.platform.modules.ai.adapter.in.web;

import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService.TurnView;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.security.web.method.annotation.AuthenticationPrincipalArgumentResolver;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class AiTurnStreamTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private final MockHttpServletResponse response = new MockHttpServletResponse();
    private final UUID id = UUID.randomUUID();
    private final UUID actor = UUID.randomUUID();
    private final UUID conversation = UUID.randomUUID();
    private final Jwt jwt = Jwt.withTokenValue("test").header("alg", "none")
            .subject(actor.toString()).build();
    private final AiAgentConversationService service = mock(AiAgentConversationService.class);
    private final AiAgentConversationController controller = new AiAgentConversationController(service, mapper);
    private final AiAgentConversationController.SendTurnRequest request =
            new AiAgentConversationController.SendTurnRequest("Hỏi", id, "key", null);

    private TurnView turn(String type, String status, String answer) {
        return new TurnView(id, 1, null, "Hỏi", answer, null, type, null,
                List.of(), null, status, Instant.now(), null);
    }

    @Test
    void optInFlushesPendingThenUnicodeDeltasAndAuthoritativeTurnOnce() throws Exception {
        String answer = "a".repeat(63) + "💪\n\nevent: turn\nTập luyện";
        var result = turn("INFORMATION", "SUCCEEDED", answer);
        var headers = new HttpHeaders();
        headers.set(HttpHeaders.ACCEPT, "text/event-stream, application/json;q=0.9");
        when(service.sendTurn(eq(actor), eq(conversation), eq("Hỏi"), eq(id), eq("key"),
                isNull(), any(Runnable.class))).thenAnswer(call -> {
            call.getArgument(6, Runnable.class).run();
            assertThat(response.isCommitted()).isTrue();
            assertThat(response.getContentAsString()).isEqualTo("event: processing\ndata: {}\n\n");
            return result;
        });
        assertThat(controller.sendTurn(jwt, conversation, request, headers, response)).isNull();
        assertThat(response.getHeader("Cache-Control")).contains("no-store");
        assertThat(response.getContentType()).startsWith("text/event-stream");
        String[] frames = response.getContentAsString().split("\n\n");
        assertThat(frames).hasSize(4);
        var text = new StringBuilder();
        for (int i = 1; i <= 2; i++) {
            assertThat(frames[i]).startsWith("event: delta\ndata: ");
            text.append(mapper.readTree(frames[i].split("data: ", 2)[1]).get("text").asString());
        }
        assertThat(text.toString()).isEqualTo(answer);
        assertThat(frames[3]).isEqualTo("event: turn\ndata: " + mapper.writeValueAsString(result));
        verify(service).sendTurn(eq(actor), eq(conversation), eq("Hỏi"), eq(id), eq("key"),
                isNull(), any(Runnable.class));
        verifyNoMoreInteractions(service);
    }

    @Test
    void onlyStreamsApprovedInformationalAnswers() throws Exception {
        for (var result : List.of(turn("PROPOSAL_DRAFT", "SUCCEEDED", "Nháp"),
                turn("BLOCKED", "SUCCEEDED", "Từ chối"), turn("INFORMATION", "FAILED", "Lỗi"),
                turn("CLARIFICATION_REQUIRED", "SUCCEEDED", "Hỏi"), turn(null, "PENDING", null))) {
            var target = new MockHttpServletResponse();
            new AiTurnStream(target, mapper).finish(result);
            assertThat(target.getContentAsString()).isEqualTo("event: turn\ndata: " + mapper.writeValueAsString(result) + "\n\n");
        }
    }

    @Test
    void springDispatchDoesNotAppendJsonOrReplayThePost() throws Exception {
        var mvc = MockMvcBuilders.standaloneSetup(controller)
                .setCustomArgumentResolvers(new AuthenticationPrincipalArgumentResolver()).build();
        var result = turn("INFORMATION", "SUCCEEDED", "Trả lời");
        when(service.sendTurn(eq(actor), eq(conversation), eq("Hỏi"), eq(id), eq("key"),
                isNull(), any(Runnable.class))).thenReturn(result);
        try {
            SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwt));
            var actual = mvc.perform(post("/api/v1/ai/conversations/{id}/turns", conversation)
                            .header(HttpHeaders.ACCEPT, "text/event-stream, application/json;q=0.9")
                            .contentType("application/json").content(mapper.writeValueAsBytes(request)))
                    .andExpect(status().isOk()).andReturn().getResponse();
            assertThat(actual.getContentType()).startsWith("text/event-stream");
            assertThat(actual.getContentAsString()).isEqualTo(
                    "event: delta\ndata: {\"text\":\"Trả lời\"}\n\nevent: turn\ndata: "
                            + mapper.writeValueAsString(result) + "\n\n");
            verify(service).sendTurn(eq(actor), eq(conversation), eq("Hỏi"), eq(id), eq("key"),
                    isNull(), any(Runnable.class));
            verifyNoMoreInteractions(service);
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    @Test
    void wildcardClientsKeepJson() {
        var result = turn("INFORMATION", "SUCCEEDED", "Trả lời");
        when(service.sendTurn(actor, conversation, "Hỏi", id, "key", null)).thenReturn(result);
        var headers = new HttpHeaders();
        headers.set(HttpHeaders.ACCEPT, "*/*");
        assertThat(controller.sendTurn(jwt, conversation, request, headers, response).getBody()).isSameAs(result);
        assertThat(response.isCommitted()).isFalse();
    }
}
