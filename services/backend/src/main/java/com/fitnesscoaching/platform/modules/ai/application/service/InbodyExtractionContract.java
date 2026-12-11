package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * WF-15 canonical InBody extraction contract: statuses, observed/normalized fields,
 * server-verified provenance, save modes, and draft payload structure.
 * Never persists domain InBody reports or Measurement time-series.
 */
public final class InbodyExtractionContract {

    private InbodyExtractionContract() {}

    public enum ExtractionStatus {
        SUCCEEDED,
        PARTIAL,
        NEEDS_BETTER_IMAGE,
        NOT_INBODY_REPORT,
        OPERATIONAL_ERROR
    }

    public enum FieldOrigin {
        EXTRACTED,
        USER_EDITED,
        USER_CLEARED,
        PRESERVED_PRIOR
    }

    public enum InbodySaveMode {
        INBODY_NEW_VERSION,
        INBODY_UPDATE_SAME_DATE
    }

    public record ExtractionWarning(
            String code,
            String fieldKey,
            String message
    ) {}

    public record ObservedFieldInput(
            String rawText,
            String rawUnit,
            String origin
    ) {}

    public record NormalizedFieldView(
            String rawText,
            String rawUnit,
            String canonicalValue,
            FieldOrigin origin,
            boolean needsReview,
            String reviewReason
    ) {}

    public record ExtractionInput(
            ExtractionStatus status,
            String measuredAtRaw,
            Map<String, ObservedFieldInput> fields,
            List<Map<String, String>> history,
            List<String> unreadableFields,
            List<ExtractionWarning> warnings
    ) {}

    public record ServerProvenance(
            UUID mediaId,
            String mediaSha256,
            UUID actorId,
            UUID subjectId,
            UUID conversationId,
            UUID turnId,
            String provider,
            String modelVersion,
            String promptVersion,
            String schemaVersion,
            Instant extractedAt
    ) {}

    public record NormalizedExtractionResult(
            ExtractionStatus status,
            String measuredAt,
            Map<String, String> extractedFields,
            Map<String, NormalizedFieldView> observedFields,
            List<Map<String, String>> history,
            List<String> unreadableFields,
            List<ExtractionWarning> warnings,
            ServerProvenance provenance
    ) {}

    public record PriorReportContext(
            UUID reportId,
            long version,
            String measuredAt,
            Map<String, String> fields
    ) {}

    public record InbodyDraftPayload(
            ExtractionStatus extractionStatus,
            InbodySaveMode saveMode,
            String measuredAt,
            boolean sameDateSessionConfirmationRequired,
            boolean sameDateSessionConfirmed,
            Map<String, String> extractedFields,
            Map<String, String> userEditedFields,
            Set<String> userClearedFields,
            Map<String, String> preservedPriorFields,
            Map<String, String> mergedFields,
            Map<String, FieldOrigin> fieldOrigins,
            Map<String, NormalizedFieldView> observedFields,
            List<Map<String, String>> history,
            List<String> unreadableFields,
            List<ExtractionWarning> warnings,
            ServerProvenance provenance
    ) {}
}
