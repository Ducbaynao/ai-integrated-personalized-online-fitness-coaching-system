package com.fitnesscoaching.platform.modules.ai.domain;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * WF-22 Deterministic domain validation models for {@code PLAN_RANGE_CREATE}.
 *
 * <p>Distinguishes structural/deterministic domain validation from professional coaching quality
 * evaluation and medical clearance.
 */
public final class PlanRangeValidationModels {

    private PlanRangeValidationModels() {}

    public static final String VALIDATOR_VERSION = "wf22-domain-validator-v1";
    public static final String RULE_VERSION = "2026.12.09-v1";
    public static final String VALIDATION_SCOPE = "STRUCTURAL_AND_DETERMINISTIC_DOMAIN_RULES";
    public static final String MEDICAL_CLEARANCE_DISCLAIMER =
            "Deterministic validation checks structural and sourced domain rules only; "
                    + "it is NOT medical clearance or professional coaching quality certification.";

    /**
     * Authoritative WF-22 validation outcome status.
     */
    public enum ValidationOutcomeStatus {
        PASSED,
        NEEDS_INPUT,
        BLOCKED,
        ERROR
    }

    /**
     * Severity of an individual deterministic validation finding.
     */
    public enum FindingSeverity {
        BLOCKING,
        NEEDS_INPUT,
        UNVERIFIED,
        ERROR,
        INFO
    }

    /**
     * Structured finding with rule identity, affected target, internal non-PII source reference,
     * human-readable explanation, and required user/reviewer action.
     */
    public record ValidationFinding(
            String ruleId,
            String ruleVersion,
            FindingSeverity severity,
            String reasonCode,
            String date,
            String sessionSlot,
            Integer itemSequence,
            String sourceReference,
            String message,
            String requiredAction
    ) {}

    /**
     * Complete validation report persisted per draft revision.
     */
    public record PlanRangeValidationReport(
            String validatorVersion,
            String ruleVersion,
            String validationScope,
            String medicalClearanceDisclaimer,
            ValidationOutcomeStatus status,
            boolean passed,
            String planDigest,
            String catalogMetadataDigest,
            List<String> checkedChecks,
            List<String> unverifiedChecks,
            List<ValidationFinding> findings,
            Map<String, Object> sourceVersions,
            Instant validatedAt
    ) {
        public PlanRangeValidationReport {
            checkedChecks = checkedChecks != null ? List.copyOf(checkedChecks) : List.of();
            unverifiedChecks = unverifiedChecks != null ? List.copyOf(unverifiedChecks) : List.of();
            findings = findings != null ? List.copyOf(findings) : List.of();
            sourceVersions = sourceVersions != null ? Map.copyOf(sourceVersions) : Map.of();
        }
    }
}
