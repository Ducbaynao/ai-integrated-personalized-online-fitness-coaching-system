package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.util.Map;

/** One bounded internal request, no tools, identity, history or draft payload. */
@Component
@ConditionalOnProperty(name = "ai.workflow.semantic-classifier-enabled", havingValue = "true")
final class HttpStructuredIntentClassifier implements StructuredIntentClassifier {
    private final AiServiceProperties config;

    HttpStructuredIntentClassifier(AiServiceProperties config) {
        this.config = config;
    }

    @Override
    public String classifyText(String message, long remainingMs) {
        if (!config.enabled() || remainingMs < 100 || config.internalServiceKey().isBlank()) {
            throw new IllegalStateException("Classifier unavailable");
        }
        int deadline = (int) Math.min(remainingMs, 2500);
        var factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Math.min(500, deadline));
        factory.setReadTimeout(deadline);
        return RestClient.builder().baseUrl(config.baseUrl()).requestFactory(factory).build()
                .post().uri("/internal/v1/workflows/intent/classify")
                .header("X-Internal-Service-Key", config.internalServiceKey())
                .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                .body(Map.of("message", message, "remainingMs", deadline))
                .retrieve().body(String.class);
    }
}
