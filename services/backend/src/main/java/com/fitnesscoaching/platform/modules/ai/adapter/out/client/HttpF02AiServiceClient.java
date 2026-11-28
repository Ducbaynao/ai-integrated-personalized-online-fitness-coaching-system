package com.fitnesscoaching.platform.modules.ai.adapter.out.client;

import com.fitnesscoaching.platform.common.exception.AiProviderException;
import com.fitnesscoaching.platform.common.exception.AiTimeoutException;
import com.fitnesscoaching.platform.modules.ai.application.port.out.F02AiServiceClient;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogQuery;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.net.SocketTimeoutException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public class HttpF02AiServiceClient implements F02AiServiceClient {

    private static final Logger log = LoggerFactory.getLogger(HttpF02AiServiceClient.class);
    private static final String INTERNAL_KEY_HEADER = "X-Internal-Service-Key";
    private static final String GENERATE_PATH = "/internal/v1/workout-proposals/generate";

    private final RestClient restClient;
    private final ExerciseCatalogUseCase catalog;
    private final ObjectMapper objectMapper;

    public HttpF02AiServiceClient(AiServiceProperties properties,
            ExerciseCatalogUseCase catalog, ObjectMapper objectMapper) {
        this.catalog = catalog;
        this.objectMapper = objectMapper;
        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(Duration.ofMillis(properties.connectTimeoutMs()));
        requestFactory.setReadTimeout(Duration.ofMillis(properties.readTimeoutMs()));

        this.restClient = RestClient.builder()
                .baseUrl(properties.baseUrl())
                .requestFactory(requestFactory)
                .defaultHeader(INTERNAL_KEY_HEADER, properties.internalServiceKey())
                .defaultHeader(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
                .defaultHeader(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE)
                .build();
    }

    public HttpF02AiServiceClient(RestClient restClient,
            ExerciseCatalogUseCase catalog, ObjectMapper objectMapper) {
        this.restClient = restClient;
        this.catalog = catalog;
        this.objectMapper = objectMapper;
    }

    private Map<String, Object> generationPayload(F02ServiceRequest request) {
        Set<String> available = new HashSet<>();
        if (request.equipmentAvailable() != null) {
            request.equipmentAvailable().forEach(e -> available.add(e.toUpperCase(Locale.ROOT)));
        }
        var candidates = new ArrayList<Map<String, Object>>();
        // Bound catalog context and provider input size; never substitute fixture IDs.
        var page = catalog.search(new ExerciseCatalogQuery(null, List.of(), List.of(),
                List.copyOf(available), List.of(), List.of(), List.of(), 0, 100));
        for (var exercise : page.items()) {
            var detail = catalog.getDetail(exercise.id());
            for (var variation : detail.variations()) {
                if (candidates.size() >= 80) break;
                if (request.candidateVariationIds() != null && !request.candidateVariationIds().isEmpty()
                        && !request.candidateVariationIds().contains(variation.id())) continue;
                String difficulty = variation.difficulty() != null
                        ? variation.difficulty() : detail.difficulty();
                if (difficulty == null || ("BEGINNER".equals(request.fitnessLevel())
                        && !"BEGINNER".equals(difficulty))) continue;
                var required = variation.equipment().stream()
                        .filter(e -> !"OPTIONAL".equals(e.requirement()))
                        .map(e -> e.code().toUpperCase(Locale.ROOT)).toList();
                if (!available.containsAll(required)) continue;
                if (required.isEmpty() && !available.contains("BODYWEIGHT")) continue;
                var candidate = new java.util.LinkedHashMap<String, Object>();
                candidate.put("variationId", variation.id());
                candidate.put("exerciseName", detail.name());
                candidate.put("variationName", variation.name());
                candidate.put("difficulty", difficulty);
                candidate.put("requiredEquipment", required);
                candidate.put("muscleGroups", variation.muscles().stream().map(m -> m.code()).toList());
                candidate.put("movementPattern", detail.movementPattern());
                candidates.add(candidate);
            }
            if (candidates.size() >= 80) break;
        }
        if (candidates.isEmpty()) {
            throw new AiProviderException("No active exercise candidates match equipment and experience.");
        }
        Map<String, Object> payload = objectMapper.convertValue(request, new TypeReference<>() {});
        payload.put("candidateVariations", candidates);
        payload.put("candidateVariationIds", candidates.stream().map(c -> c.get("variationId")).toList());
        return payload;
    }

    @Override
    public String generateProposalJson(F02ServiceRequest request) {
        try {
            log.info("Invoking FastAPI AI service for F02 workout proposal. StudentId: {}, Mode: {}",
                    request.studentId(), request.mode());

            return restClient.post()
                    .uri(GENERATE_PATH)
                    .body(generationPayload(request))
                    .retrieve()
                    .onStatus(HttpStatusCode::is4xxClientError, (req, resp) -> {
                        int code = resp.getStatusCode().value();
                        log.warn("FastAPI AI service returned 4xx: {}", code);
                        throw new AiProviderException("FastAPI AI service client error (" + code + ")");
                    })
                    .onStatus(HttpStatusCode::is5xxServerError, (req, resp) -> {
                        int code = resp.getStatusCode().value();
                        log.error("FastAPI AI service returned 5xx: {}", code);
                        throw new AiProviderException("FastAPI AI service server error (" + code + ")");
                    })
                    .body(String.class);

        } catch (ResourceAccessException e) {
            if (e.getCause() instanceof SocketTimeoutException) {
                log.error("Timeout invoking FastAPI AI service for F02 proposal", e);
                throw new AiTimeoutException("AI service request timed out for F02 proposal");
            }
            log.error("Connection failure communicating with FastAPI AI service", e);
            throw new AiProviderException("Unable to connect to AI Assistance Service: " + e.getMessage());
        } catch (RestClientResponseException e) {
            log.error("FastAPI AI service returned error: {} {}", e.getStatusCode(), e.getResponseBodyAsString(), e);
            throw new AiProviderException("FastAPI AI service returned error " + e.getStatusCode());
        } catch (Exception e) {
            if (e instanceof RuntimeException re) throw re;
            log.error("Unexpected error invoking FastAPI AI service for F02", e);
            throw new AiProviderException("Unexpected failure in AI service communication: " + e.getMessage());
        }
    }
}
