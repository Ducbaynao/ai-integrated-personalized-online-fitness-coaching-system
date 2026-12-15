package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.*;
import org.junit.jupiter.api.Test;
import java.time.Instant;
import java.util.*;
import static org.assertj.core.api.Assertions.*;

class PlanRangeReferenceReviewTest {
    private static final String CODE = "WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW";
    private static ValidationFinding finding(String code, FindingSeverity severity) {
        return new ValidationFinding("rule", "v1", severity, code, null, null, null, "source", "Review", "Review");
    }
    private static PlanRangeValidationReport report(List<ValidationFinding> findings, String plan, String catalog, Map<String,Object> sources) {
        return new PlanRangeValidationReport("v1", "v1", "STRUCTURAL", "Not medical clearance", ValidationOutcomeStatus.NEEDS_INPUT,
                false, plan, catalog, List.of(), List.of("MEDICAL_CONTRAINDICATION_NOT_EVALUATED"), findings, sources, Instant.EPOCH);
    }
    private static Map<String,Object> prior() { return Map.of("planDigest", "plan", "catalogMetadataDigest", "catalog", "sourceVersions", Map.of("activePlanVersion", 1)); }
    @Test void explicitReviewOnlyResolvesAdvisoryFindingsAndPreservesUncertainty() {
        var result = PlanRangeReferenceReview.apply(report(List.of(finding(CODE, FindingSeverity.NEEDS_INPUT)), "plan", "catalog", Map.of("activePlanVersion", 1)), prior(), List.of(CODE));
        assertThat(result.status()).isEqualTo(ValidationOutcomeStatus.PASSED);
        assertThat(result.findings().getFirst().severity()).isEqualTo(FindingSeverity.INFO);
        assertThat(result.unverifiedChecks()).contains("MEDICAL_CONTRAINDICATION_NOT_EVALUATED");
    }
    @Test void removingAPreviouslyReviewedActivePlanInvalidatesReview() {
        var fresh = report(List.of(finding(CODE, FindingSeverity.NEEDS_INPUT)), "plan", "catalog",
                Map.of("activePlanVersion", "NONE"));
        assertThat(PlanRangeReferenceReview.apply(fresh, prior(), List.of(CODE)).status())
                .isEqualTo(ValidationOutcomeStatus.NEEDS_INPUT);
    }

    @Test void planCatalogAndSourceChangesInvalidateReview() {
        for (var fresh : List.of(report(List.of(finding(CODE, FindingSeverity.NEEDS_INPUT)), "changed", "catalog", Map.of("activePlanVersion", 1)),
                report(List.of(finding(CODE, FindingSeverity.NEEDS_INPUT)), "plan", "changed", Map.of("activePlanVersion", 1)),
                report(List.of(finding(CODE, FindingSeverity.NEEDS_INPUT)), "plan", "catalog", Map.of("activePlanVersion", 2)))) {
            assertThat(PlanRangeReferenceReview.apply(fresh, prior(), List.of(CODE)).status()).isEqualTo(ValidationOutcomeStatus.NEEDS_INPUT);
        }
    }
    @Test void reviewNeverClearsBlockingErrorsOrOtherMissingInputs() {
        var result = PlanRangeReferenceReview.apply(report(List.of(finding(CODE, FindingSeverity.BLOCKING),
                finding("WF22_EQUIPMENT_NOT_AVAILABLE", FindingSeverity.BLOCKING)), "plan", "catalog", Map.of("activePlanVersion", 1)), prior(), List.of(CODE));
        assertThat(result.status()).isEqualTo(ValidationOutcomeStatus.BLOCKED);
        assertThat(result.findings()).allMatch(f -> f.severity() == FindingSeverity.BLOCKING);
        assertThatThrownBy(() -> PlanRangeReferenceReview.requestedCodes(Map.of("reviewForReferenceSave", true,
                "reviewedFindingCodes", List.of("WF22_EQUIPMENT_NOT_AVAILABLE")))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> PlanRangeReferenceReview.requestedCodes(Map.of("reviewedFindingCodes", List.of(CODE)))).isInstanceOf(IllegalArgumentException.class);
    }
}
