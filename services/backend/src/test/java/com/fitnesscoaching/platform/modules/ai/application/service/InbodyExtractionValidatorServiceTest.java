package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.ExtractionInput;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.ExtractionStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.FieldOrigin;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.InbodyDraftPayload;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.InbodySaveMode;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.NormalizedExtractionResult;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.PriorReportContext;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.ServerProvenance;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class InbodyExtractionValidatorServiceTest {

    private ObjectMapper mapper;
    private InbodyExtractionValidatorService service;
    private JsonNode fixtures;

    @BeforeEach
    void setUp() throws Exception {
        mapper = new ObjectMapper();
        service = new InbodyExtractionValidatorService(mapper);
        try (var is = new ClassPathResource("fixtures/inbody-extraction-contract-fixtures.json").getInputStream()) {
            fixtures = mapper.readTree(is);
        }
    }

    private static ServerProvenance sampleProvenance() {
        return new ServerProvenance(
                UUID.randomUUID(),
                "a".repeat(64),
                UUID.randomUUID(),
                UUID.randomUUID(),
                UUID.randomUUID(),
                UUID.randomUUID(),
                "simulated",
                "vision-v1",
                "inbody-prompt-v1",
                "inbody_extract_v1",
                Instant.parse("2026-12-08T10:00:00Z")
        );
    }

    @Test
    void sharedFixtureValidFullExtractionNormalizesUnitsDecimalsZeroAndEnumsAndDetectsPartialWhenUnreadablePresent() throws Exception {
        ExtractionInput input = mapper.treeToValue(fixtures.get("validFullExtraction"), ExtractionInput.class);
        Map<String, String> expected = mapper.convertValue(
                fixtures.get("expectedCanonicalFull"), new TypeReference<Map<String, String>>() {});

        NormalizedExtractionResult result = service.normalizeAndValidate(input, sampleProvenance());

        assertThat(result.status()).isEqualTo(ExtractionStatus.PARTIAL);
        assertThat(result.measuredAt()).isEqualTo("2026-12-06T09:15");
        assertThat(result.extractedFields()).containsAllEntriesOf(expected);
        assertThat(result.extractedFields()).containsEntry("bodyFatPercent", "0");
        assertThat(result.extractedFields()).doesNotContainKey("visceralFatLevel");
        assertThat(result.history()).hasSize(2);
        assertThat(result.history().getFirst()).containsEntry("at", "2026-11-01T08:30").containsEntry("weightKg", "73.2");
    }

    @Test
    void missingYearInDateConflictingUnitsAndUnmappedSelectAreFlaggedAndNeverDefaultToUploadDate() throws Exception {
        ExtractionInput input = mapper.treeToValue(
                fixtures.get("partialMissingYearAndAmbiguousUnits"), ExtractionInput.class);

        NormalizedExtractionResult result = service.normalizeAndValidate(input, sampleProvenance());

        assertThat(result.status()).isEqualTo(ExtractionStatus.PARTIAL);
        assertThat(result.measuredAt()).isNull();
        assertThat(result.extractedFields()).isEmpty();
        assertThat(result.unreadableFields())
                .contains("measuredAt", "bodyFatPercent", "skeletalMuscleKg", "pbfState");
        assertThat(result.warnings()).extracting(w -> w.code())
                .contains("MISSING_YEAR_IN_DATE", "CONFLICTING_UNIT", "NEGATIVE_NOT_ALLOWED", "UNMAPPED_ENUM_OPTION");
    }

    @Test
    void rejectsUnknownKeysHistoryKeysInFieldsAndEmbeddedBase64() {
        ExtractionInput unknownKey = new ExtractionInput(
                ExtractionStatus.SUCCEEDED, null,
                Map.of("unknownField", new InbodyExtractionContract.ObservedFieldInput("10", "kg", "EXTRACTED")),
                List.of(), List.of(), List.of()
        );
        assertThatThrownBy(() -> service.normalizeAndValidate(unknownKey, sampleProvenance()))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("Unknown InBody field key");

        ExtractionInput historyKeyInFields = new ExtractionInput(
                ExtractionStatus.SUCCEEDED, null,
                Map.of("smmKg", new InbodyExtractionContract.ObservedFieldInput("33.1", "kg", "EXTRACTED")),
                List.of(), List.of(), List.of()
        );
        assertThatThrownBy(() -> service.normalizeAndValidate(historyKeyInFields, sampleProvenance()))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("forbidden in report.fields");

        ExtractionInput base64InRaw = new ExtractionInput(
                ExtractionStatus.SUCCEEDED, null,
                Map.of("device", new InbodyExtractionContract.ObservedFieldInput("data:image/png;base64,AAA", "", "EXTRACTED")),
                List.of(), List.of(), List.of()
        );
        assertThatThrownBy(() -> service.normalizeAndValidate(base64InRaw, sampleProvenance()))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("Embedded image bytes");
    }

    @Test
    void enforcesStrictPrecedenceUserClearedOverEditedOverExtractedOverPreservedAndGuardsSameDateSessions() throws Exception {
        ExtractionInput input = mapper.treeToValue(fixtures.get("validFullExtraction"), ExtractionInput.class);
        NormalizedExtractionResult extraction = service.normalizeAndValidate(input, sampleProvenance());

        PriorReportContext priorSameDateDiffTime = new PriorReportContext(
                UUID.randomUUID(),
                3L,
                "2026-12-06T07:00",
                Map.of("bmi", "23.6", "weightKg", "73.0", "visceralFatLevel", "6")
        );

        InbodyDraftPayload payload = service.buildAndValidateDraftPayload(
                extraction,
                InbodySaveMode.INBODY_UPDATE_SAME_DATE,
                priorSameDateDiffTime,
                Map.of("bodyFatPercent", "16.8"),
                Set.of("weightControlKg"),
                false
        );

        assertThat(payload.sameDateSessionConfirmationRequired()).isTrue();
        assertThat(payload.warnings()).extracting(w -> w.code())
                .contains("SAME_DATE_DIFFERENT_TIME_CONFIRM_REQUIRED");
        // User cleared field is NOT restored from OCR
        assertThat(payload.mergedFields()).doesNotContainKey("weightControlKg");
        assertThat(payload.fieldOrigins().get("weightControlKg")).isEqualTo(FieldOrigin.USER_CLEARED);
        // User edit overrides OCR
        assertThat(payload.mergedFields().get("bodyFatPercent")).isEqualTo("16.8");
        assertThat(payload.fieldOrigins().get("bodyFatPercent")).isEqualTo(FieldOrigin.USER_EDITED);
        // OCR overrides prior report
        assertThat(payload.mergedFields().get("weightKg")).isEqualTo("72.4");
        assertThat(payload.fieldOrigins().get("weightKg")).isEqualTo(FieldOrigin.EXTRACTED);
        // Missing OCR field preserves prior report value
        assertThat(payload.mergedFields().get("visceralFatLevel")).isEqualTo("6");
        assertThat(payload.fieldOrigins().get("visceralFatLevel")).isEqualTo(FieldOrigin.PRESERVED_PRIOR);

        // Different date in INBODY_UPDATE_SAME_DATE is rejected
        PriorReportContext priorDiffDate = new PriorReportContext(
                UUID.randomUUID(), 2L, "2026-12-05T09:15", Map.of("bmi", "23.6"));
        assertThatThrownBy(() -> service.buildAndValidateDraftPayload(
                extraction, InbodySaveMode.INBODY_UPDATE_SAME_DATE, priorDiffDate, Map.of(), Set.of(), false))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("INBODY_DATE_MISMATCH_FOR_UPDATE");
    }

    @Test
    void detectsSchemaDriftAcrossBackendPythonAndMobileSchemas() throws Exception {
        Path repoRoot = Path.of("").toAbsolutePath().getParent().getParent();
        Path bePath = repoRoot.resolve("services/backend/src/main/resources/inbody-field-schema.json");
        Path pyPath = repoRoot.resolve("services/ai-service/app/schemas/inbody_field_schema.json");
        Path mobilePath = repoRoot.resolve("apps/mobile/src/features/measurements/inbodySchema.ts");

        JsonNode beSchema = mapper.readTree(Files.readString(bePath));
        JsonNode pySchema = mapper.readTree(Files.readString(pyPath));
        assertThat(pySchema).isEqualTo(beSchema);
        assertThat(service.schemaKeys()).hasSize(beSchema.size());

        String mobileTs = Files.readString(mobilePath);
        Matcher m = Pattern.compile("export const inbodyFields: InbodyField\\[] = (\\[.*?\\]);", Pattern.DOTALL)
                .matcher(mobileTs);
        assertThat(m.find()).isTrue();
        JsonNode mobileFields = mapper.readTree(m.group(1));

        Set<String> mobileKeys = new java.util.LinkedHashSet<>();
        for (JsonNode f : mobileFields) {
            mobileKeys.add(f.path("key").asText());
        }
        Set<String> backendOnly = new java.util.LinkedHashSet<>(service.schemaKeys());
        backendOnly.removeAll(mobileKeys);
        assertThat(backendOnly).containsExactlyInAnyOrder("weightKg", "heightCm");
    }

    @Test
    void normalizesInlineUnitsParenthesizedReferenceRangesScoreAndExplicitFourDigitDatesWhileRejectingAmbiguousNumbers() {
        ExtractionInput input = new ExtractionInput(
                ExtractionStatus.PARTIAL,
                "06.12.2026 09:15",
                Map.ofEntries(
                        Map.entry("weightKg", new InbodyExtractionContract.ObservedFieldInput("72,4 ( 60.0 ~ 75.0 )", "kg", "EXTRACTED")),
                        Map.entry("heightCm", new InbodyExtractionContract.ObservedFieldInput("175.0cm", "cm", "EXTRACTED")),
                        Map.entry("bmrKcal", new InbodyExtractionContract.ObservedFieldInput("1540 kcal", "kcal", "EXTRACTED")),
                        Map.entry("weightControlKg", new InbodyExtractionContract.ObservedFieldInput("-2.5 kg", "kg", "EXTRACTED")),
                        Map.entry("muscleControlKg", new InbodyExtractionContract.ObservedFieldInput("+1.8 kg", "kg", "EXTRACTED")),
                        Map.entry("score", new InbodyExtractionContract.ObservedFieldInput("78 / 100 Points", "", "EXTRACTED")),
                        Map.entry("bodyFatMassKg", new InbodyExtractionContract.ObservedFieldInput("0", "kg", "EXTRACTED")),
                        Map.entry("targetWeightKg", new InbodyExtractionContract.ObservedFieldInput("150 lbs", "", "EXTRACTED")),
                        Map.entry("proteinKg", new InbodyExtractionContract.ObservedFieldInput("~9.5", "kg", "EXTRACTED"))
                ),
                List.of(Map.of("at", "01.11.2026 08:30", "weightKg", "73.2", "smmKg", "32.5", "pbf", "17.5")),
                List.of(),
                List.of()
        );

        NormalizedExtractionResult result = service.normalizeAndValidate(input, sampleProvenance());

        assertThat(result.measuredAt()).isEqualTo("2026-12-06T09:15");
        assertThat(result.extractedFields())
                .containsEntry("weightKg", "72.4")
                .containsEntry("heightCm", "175")
                .containsEntry("bmrKcal", "1540")
                .containsEntry("weightControlKg", "-2.5")
                .containsEntry("muscleControlKg", "1.8")
                .containsEntry("score", "78")
                .containsEntry("bodyFatMassKg", "0")
                .doesNotContainKey("targetWeightKg")
                .doesNotContainKey("proteinKg");
        assertThat(result.unreadableFields()).contains("targetWeightKg", "proteinKg");
        assertThat(result.history()).hasSize(1);
        assertThat(result.history().getFirst()).containsEntry("at", "2026-11-01T08:30");
    }
}
