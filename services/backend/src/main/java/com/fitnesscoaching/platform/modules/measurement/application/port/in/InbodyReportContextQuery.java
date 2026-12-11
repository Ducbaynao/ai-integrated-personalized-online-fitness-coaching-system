package com.fitnesscoaching.platform.modules.measurement.application.port.in;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * WF-19 read-only domain port exposing confirmed InBody report metrics to AI Context Builders
 * with explicit measuredAt, quality/validation state, age/freshness metadata, conflict detection,
 * and DataScope.BODY_METRICS authorization.
 * Does NOT write to measurements or Progress Engine.
 */
public interface InbodyReportContextQuery {

    InbodyContextSnapshot queryLatestMeasuredContext(
            UUID actorId,
            UUID studentId,
            ZoneId timezone,
            Instant asOf
    );

    record InbodyContextSnapshot(
            UUID studentId,
            Instant asOf,
            ZoneId timezone,
            boolean available,
            UUID reportId,
            Long reportVersion,
            Instant savedAt,
            Instant measuredAt,
            String measuredAtRaw,
            String timePrecision,
            String originKind,
            String device,
            String sourceCode,
            String methodCode,
            Map<String, Object> provenance,
            List<InbodyMetricContext> metrics,
            List<InbodyConflictNote> conflicts,
            List<String> warnings,
            String availabilityReason,
            String sourceWatermark
    ) {}

    record InbodyMetricContext(
            String metricCode,
            String inbodyFieldKey,
            BigDecimal value,
            String unitCode,
            String availability,
            String validationState,
            Long ageDays,
            String freshnessState,
            Integer domainStaleAfterDays,
            String originKind,
            boolean conflictWithMeasurement,
            String conflictDetail,
            UUID deduplicatedMeasurementId
    ) {}

    record InbodyConflictNote(
            String metricCode,
            String reason,
            UUID measurementId,
            Instant measurementMeasuredAt,
            BigDecimal measurementValue,
            BigDecimal inbodyValue
    ) {}
}
