package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.AiProviderException;
import com.fitnesscoaching.platform.modules.ai.adapter.out.client.HttpF02AiServiceClient;
import com.fitnesscoaching.platform.modules.ai.application.port.out.F02AiServiceClient.F02ServiceRequest;
import com.fitnesscoaching.platform.modules.exercise.application.model.ExerciseCatalogPage;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogQuery;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogDetail;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogItem;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseEquipment;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseVariation;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.mock.http.client.MockClientHttpRequest;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.ObjectMapper;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class HttpF02AiServiceClientTest {
    private final ExerciseCatalogUseCase catalog = mock(ExerciseCatalogUseCase.class);
    private final ObjectMapper mapper = new ObjectMapper();
    private final RestClient.Builder builder = RestClient.builder().baseUrl("http://localhost:8000");
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
    private final HttpF02AiServiceClient client = new HttpF02AiServiceClient(builder.build(), catalog, mapper);
    private final UUID exerciseId = UUID.randomUUID();
    private final UUID allowedId = UUID.randomUUID();

    private F02ServiceRequest request() {
        return new F02ServiceRequest(UUID.randomUUID(), null, "SELF_DIRECTED", "BEGINNER",
                "GENERAL_FITNESS", List.of("BODYWEIGHT"), Map.of("preferredDaysPerWeek", 3), List.of());
    }

    private void catalogWithCandidates() {
        catalogWithCandidates(List.of(new ExerciseEquipment("BODYWEIGHT", "Bodyweight", "REQUIRED")));
    }

    private void catalogWithCandidates(List<ExerciseEquipment> equipment) {
        var item = new ExerciseCatalogItem(exerciseId, "SQUAT", "Squat", null, null,
                "BEGINNER", "SQUAT", false, List.of(), List.of(), List.of(), 3, false);
        when(catalog.search(any())).thenReturn(new ExerciseCatalogPage(List.of(item), 0, 100, 1, 1));
        var bodyweight = new ExerciseVariation(allowedId, "BW", "Bodyweight squat", null, null,
                "BEGINNER", true, List.of(),
                equipment, List.of());
        var incompatible = new ExerciseVariation(UUID.randomUUID(), "BAR", "Barbell squat", null, null,
                "BEGINNER", false, List.of(),
                List.of(new ExerciseEquipment("BARBELL", "Barbell", "REQUIRED")), List.of());
        var tooAdvanced = new ExerciseVariation(UUID.randomUUID(), "ADV", "Advanced squat", null, null,
                "ADVANCED", false, List.of(), List.of(), List.of());
        when(catalog.getDetail(exerciseId)).thenReturn(new ExerciseCatalogDetail(exerciseId,
                "SQUAT", "Squat", null, null, null, "BEGINNER", "SQUAT", false,
                List.of(bodyweight, incompatible, tooAdvanced), List.of(), List.of(), false));
    }

    @Test
    void sendsOnlyActiveCompatibleCatalogCandidatesWithNames() {
        catalogWithCandidates();
        server.expect(requestTo("http://localhost:8000/internal/v1/workout-proposals/generate"))
                .andExpect(http -> {
                    var payload = mapper.readTree(((MockClientHttpRequest) http).getBodyAsString());
                    assertThat(payload.path("candidateVariations").size()).isEqualTo(1);
                    assertThat(payload.path("candidateVariationIds").get(0).asText()).isEqualTo(allowedId.toString());
                    assertThat(payload.path("candidateVariations").get(0).path("variationName").asText())
                            .isEqualTo("Bodyweight squat");
                    assertThat(payload.path("preferences").path("preferredDaysPerWeek").asInt()).isEqualTo(3);
                }).andRespond(withSuccess("{\"summary\":\"real proposal\"}", MediaType.APPLICATION_JSON));
        assertThat(client.generateProposalJson(request())).contains("real proposal");
        server.verify();
    }

    @Test
    void alternativeAndOptionalEquipmentAreNotMandatory() {
        catalogWithCandidates(List.of(
                new ExerciseEquipment("BODYWEIGHT", "Bodyweight", "REQUIRED"),
                new ExerciseEquipment("PULL_UP_BAR", "Pull-up bar", "ALTERNATIVE"),
                new ExerciseEquipment("DUMBBELL", "Dumbbell", "OPTIONAL")));
        server.expect(requestTo("http://localhost:8000/internal/v1/workout-proposals/generate"))
                .andExpect(http -> {
                    var payload = mapper.readTree(((MockClientHttpRequest) http).getBodyAsString());
                    var required = payload.path("candidateVariations").get(0).path("requiredEquipment");
                    assertThat(required.size()).isEqualTo(1);
                    assertThat(required.get(0).asText()).isEqualTo("BODYWEIGHT");
                }).andRespond(withSuccess("{}", MediaType.APPLICATION_JSON));
        client.generateProposalJson(request());
        server.verify();
    }

    @Test
    void equipmentFreeVariationsRemainAvailableForBodyweightTraining() {
        catalogWithCandidates(List.of());
        when(catalog.search(any())).thenAnswer(invocation -> {
            ExerciseCatalogQuery query = invocation.getArgument(0);
            var items = query.equipmentCodes().isEmpty()
                    ? List.of(new ExerciseCatalogItem(exerciseId, "SQUAT", "Squat", null, null,
                            "BEGINNER", "SQUAT", false, List.of(), List.of(), List.of(), 3, false))
                    : List.<ExerciseCatalogItem>of();
            return new ExerciseCatalogPage(items, 0, 100, items.size(), 1);
        });
        server.expect(requestTo("http://localhost:8000/internal/v1/workout-proposals/generate"))
                .andExpect(http -> {
                    var payload = mapper.readTree(((MockClientHttpRequest) http).getBodyAsString());
                    assertThat(payload.path("candidateVariations").size()).isEqualTo(1);
                    assertThat(payload.path("candidateVariations").get(0).path("requiredEquipment").size())
                            .isZero();
                }).andRespond(withSuccess("{}", MediaType.APPLICATION_JSON));
        client.generateProposalJson(request());
        server.verify();
    }

    @Test
    void emptyCatalogFailsWithoutInventingIdsOrCallingProvider() {
        when(catalog.search(any())).thenReturn(new ExerciseCatalogPage(List.of(), 0, 100, 0, 0));
        assertThatThrownBy(() -> client.generateProposalJson(request()))
                .isInstanceOf(AiProviderException.class).hasMessageContaining("No active exercise");
        server.verify();
    }

    @Test
    void providerFailureIsPropagatedWithoutSimulationFallback() {
        catalogWithCandidates();
        server.expect(requestTo("http://localhost:8000/internal/v1/workout-proposals/generate"))
                .andRespond(withStatus(HttpStatus.BAD_GATEWAY));
        assertThatThrownBy(() -> client.generateProposalJson(request())).isInstanceOf(AiProviderException.class);
        server.verify();
    }
}
