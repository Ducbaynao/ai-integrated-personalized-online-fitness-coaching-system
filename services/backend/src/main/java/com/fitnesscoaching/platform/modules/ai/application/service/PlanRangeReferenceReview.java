package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.*;
import java.util.*;

/** Explicit human review of advisory findings for saving a reference, never Apply or medical clearance. */
final class PlanRangeReferenceReview {
    static final Set<String> REVIEWABLE = Set.of(
            "WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN",
            "WF22_CONSECUTIVE_SAME_PRIMARY_MUSCLE_REVIEW",
            "WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW");

    private PlanRangeReferenceReview() {}

    static List<String> requestedCodes(Map<String, Object> selection) {
        Object raw = selection.get("reviewedFindingCodes");
        if (raw == null) return List.of();
        if (!Boolean.TRUE.equals(selection.get("reviewForReferenceSave"))) {
            throw new IllegalArgumentException("Review is only supported for saving a reference plan.");
        }
        if (!(raw instanceof List<?> list) || list.isEmpty() || list.size() > REVIEWABLE.size()
                || list.stream().anyMatch(c -> !(c instanceof String s) || !REVIEWABLE.contains(s))) {
            throw new IllegalArgumentException("Only advisory reference-plan findings can be reviewed.");
        }
        return list.stream().map(String::valueOf).distinct().toList();
    }

    static boolean matchesPreviousReport(Map<?, ?> prior, Map<String, Object> selection, List<String> codes) {
        if (codes.isEmpty()) return true;
        if (!Objects.equals(prior.get("planDigest"), selection.get("reviewedPlanDigest"))
                || !Objects.equals(prior.get("catalogMetadataDigest"), selection.get("reviewedCatalogDigest"))) return false;
        if (!(prior.get("findings") instanceof List<?> findings)) return false;
        Set<String> available = new HashSet<>();
        for (Object item : findings) {
            if (item instanceof Map<?, ?> f && Set.of("NEEDS_INPUT", "UNVERIFIED").contains(String.valueOf(f.get("severity")))) {
                available.add(String.valueOf(f.get("reasonCode")));
            }
        }
        return available.containsAll(codes);
    }

    static PlanRangeValidationReport apply(PlanRangeValidationReport fresh, Map<?, ?> prior, List<String> codes) {
        if (codes.isEmpty() || !Objects.equals(fresh.planDigest(), prior.get("planDigest"))
                || !Objects.equals(fresh.catalogMetadataDigest(), prior.get("catalogMetadataDigest"))) return fresh;
        if (!(prior.get("sourceVersions") instanceof Map<?, ?> rawSources)) return fresh;
        Map<String, Object> sources = new LinkedHashMap<>();
        rawSources.forEach((k, v) -> sources.put(String.valueOf(k), v));
        if (PlanRangeDomainValidator.hasSourceVersionDrift(sources, fresh.sourceVersions())) return fresh;
        List<ValidationFinding> findings = fresh.findings().stream().map(f -> {
            if (!REVIEWABLE.contains(f.reasonCode()) || !codes.contains(f.reasonCode())
                    || (f.severity() != FindingSeverity.NEEDS_INPUT && f.severity() != FindingSeverity.UNVERIFIED)) return f;
            return new ValidationFinding(f.ruleId(), f.ruleVersion(), FindingSeverity.INFO, f.reasonCode(), f.date(),
                    f.sessionSlot(), f.itemSequence(), f.sourceReference(), f.message(),
                    "Người dùng đã rà soát để lưu bản tham khảo; không xác nhận lịch rảnh hoặc đủ điều kiện y khoa.");
        }).toList();
        ValidationOutcomeStatus status = findings.stream().anyMatch(f -> f.severity() == FindingSeverity.ERROR) ? ValidationOutcomeStatus.ERROR
                : findings.stream().anyMatch(f -> f.severity() == FindingSeverity.BLOCKING) ? ValidationOutcomeStatus.BLOCKED
                : findings.stream().anyMatch(f -> f.severity() == FindingSeverity.NEEDS_INPUT || f.severity() == FindingSeverity.UNVERIFIED) ? ValidationOutcomeStatus.NEEDS_INPUT
                : ValidationOutcomeStatus.PASSED;
        List<String> checks = new ArrayList<>(fresh.checkedChecks());
        for (String code : codes) checks.add("HUMAN_REFERENCE_REVIEW:" + code);
        return new PlanRangeValidationReport(fresh.validatorVersion(), fresh.ruleVersion(), fresh.validationScope(),
                fresh.medicalClearanceDisclaimer(), status, status == ValidationOutcomeStatus.PASSED,
                fresh.planDigest(), fresh.catalogMetadataDigest(), checks, fresh.unverifiedChecks(), findings,
                fresh.sourceVersions(), fresh.validatedAt());
    }
}
