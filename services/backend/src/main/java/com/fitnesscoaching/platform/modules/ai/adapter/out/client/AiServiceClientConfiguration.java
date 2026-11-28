package com.fitnesscoaching.platform.modules.ai.adapter.out.client;

import tools.jackson.databind.ObjectMapper;
import com.fitnesscoaching.platform.modules.ai.application.port.out.F01AiServiceClient;
import com.fitnesscoaching.platform.modules.ai.application.port.out.F02AiServiceClient;
import com.fitnesscoaching.platform.modules.ai.application.port.out.F03AiServiceClient;
import com.fitnesscoaching.platform.modules.ai.application.port.out.F04AiServiceClient;
import com.fitnesscoaching.platform.modules.ai.application.port.out.F05AiServiceClient;
import com.fitnesscoaching.platform.modules.ai.application.port.out.F06AiServiceClient;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseReferenceQuery;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties(AiServiceProperties.class)
public class AiServiceClientConfiguration {

    @Bean
    @ConditionalOnProperty(name = "ai.service.mode", havingValue = "http")
    public F01AiServiceClient httpAiServiceClient(AiServiceProperties properties) {
        return new HttpF01AiServiceClient(properties);
    }

    @Bean
    @ConditionalOnProperty(name = "ai.service.mode", havingValue = "simulated", matchIfMissing = true)
    public F01AiServiceClient simulatedAiServiceClient(
            org.springframework.beans.factory.ObjectProvider<com.fitnesscoaching.platform.modules.content.application.port.in.KnowledgeRetrievalUseCase> retrievalUseCaseProvider,
            org.springframework.beans.factory.ObjectProvider<com.fitnesscoaching.platform.modules.content.application.service.F01RunEvidenceTracker> evidenceTrackerProvider
    ) {
        return new SimulatedF01AiServiceClient(retrievalUseCaseProvider.getIfAvailable(), evidenceTrackerProvider.getIfAvailable());
    }

    @Bean
    @ConditionalOnProperty(name = "ai.service.mode", havingValue = "http")
    public F02AiServiceClient httpF02AiServiceClient(AiServiceProperties properties,
            ExerciseCatalogUseCase catalog, ObjectMapper objectMapper) {
        return new HttpF02AiServiceClient(properties, catalog, objectMapper);
    }

    @Bean
    @ConditionalOnProperty(name = "ai.service.mode", havingValue = "simulated", matchIfMissing = true)
    public F02AiServiceClient simulatedF02AiServiceClient(ObjectMapper objectMapper) {
        return new SimulatedF02AiServiceClient(objectMapper);
    }

    @Bean
    @ConditionalOnProperty(name = "ai.service.mode", havingValue = "http")
    public F03AiServiceClient httpF03AiServiceClient(AiServiceProperties properties) {
        return new HttpF03AiServiceClient(properties);
    }

    @Bean
    @ConditionalOnProperty(name = "ai.service.mode", havingValue = "simulated", matchIfMissing = true)
    public F03AiServiceClient simulatedF03AiServiceClient(ObjectMapper objectMapper,
                                                          org.springframework.beans.factory.ObjectProvider<ExerciseReferenceQuery> exerciseReferenceQueryProvider) {
        return new SimulatedF03AiServiceClient(objectMapper, exerciseReferenceQueryProvider.getIfAvailable());
    }

    @Bean
    @ConditionalOnProperty(name = "ai.service.mode", havingValue = "http")
    public F04AiServiceClient httpF04AiServiceClient(AiServiceProperties properties) {
        return new HttpF04AiServiceClient(properties);
    }

    @Bean
    @ConditionalOnProperty(name = "ai.service.mode", havingValue = "simulated", matchIfMissing = true)
    public F04AiServiceClient simulatedF04AiServiceClient() {
        return new SimulatedF04AiServiceClient();
    }

    @Bean
    @ConditionalOnProperty(name = "ai.service.mode", havingValue = "http")
    public F05AiServiceClient httpF05AiServiceClient(AiServiceProperties properties) {
        return new HttpF05AiServiceClient(properties);
    }

    @Bean
    @ConditionalOnProperty(name = "ai.service.mode", havingValue = "simulated", matchIfMissing = true)
    public F05AiServiceClient simulatedF05AiServiceClient(ObjectMapper objectMapper) {
        return new SimulatedF05AiServiceClient(objectMapper);
    }

    @Bean
    @ConditionalOnProperty(name = "ai.service.mode", havingValue = "http")
    public F06AiServiceClient httpF06AiServiceClient(AiServiceProperties properties) {
        return new HttpF06AiServiceClient(properties);
    }

    @Bean
    @ConditionalOnProperty(name = "ai.service.mode", havingValue = "simulated", matchIfMissing = true)
    public F06AiServiceClient simulatedF06AiServiceClient(ObjectMapper objectMapper) {
        return new SimulatedF06AiServiceClient(objectMapper);
    }
}
