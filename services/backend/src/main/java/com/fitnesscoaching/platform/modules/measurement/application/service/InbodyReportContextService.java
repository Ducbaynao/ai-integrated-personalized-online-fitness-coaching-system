package com.fitnesscoaching.platform.modules.measurement.application.service;

import com.fitnesscoaching.platform.modules.coaching.domain.DataScope;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportContextQuery;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.MeasurementProgressQuery;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.MeasurementProgressQuery.MeasurementObservationFact;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.MeasurementProgressQuery.MeasurementProgressSnapshot;
import com.fitnesscoaching.platform.modules.measurement.application.service.MeasurementAccessPolicy.MeasurementAccessDecision;
import com.fitnesscoaching.platform.modules.measurement.domain.MeasurementError;
import com.fitnesscoaching.platform.modules.measurement.domain.MeasurementFailure;
import com.fitnesscoaching.platform.modules.user.application.port.in.AccountErasureFence;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * WF-19 read-only service projecting confirmed {@code fitness.inbody_reports} into structured context metrics.
 * Never reads unconfirmed AI drafts and never writes to {@code measurements} or Progress Engine tables.
 */
@Service
public class InbodyReportContextService implements InbodyReportContextQuery {

    public static final String SOURCE_CODE_INBODY = "INBODY";
    public static final String METHOD_CODE_INBODY_BIA = "INBODY_BIA";

    private record MetricMapping(String metricCode, String inbodyFieldKey, String expectedUnitCode) {}

    private static final List<MetricMapping> SUPPORTED_MAPPINGS = List.of(
            new MetricMapping("WEIGHT", "weightKg", "KG"),
            new MetricMapping("HEIGHT", "heightCm", "CM"),
            new MetricMapping("BMI", "bmi", "SCORE"),
            new MetricMapping("BODY_FAT_PERCENTAGE", "bodyFatPercent", "PERCENT"),
            new MetricMapping("MUSCLE_MASS", "skeletalMuscleKg", "KG"),
            new MetricMapping("VISCERAL_FAT", "visceralFatLevel", "SCORE")
    );

    private static final Set<String> SUPPORTED_METRIC_CODES = Set.of(
            "WEIGHT", "HEIGHT", "BMI", "BODY_FAT_PERCENTAGE", "MUSCLE_MASS", "VISCERAL_FAT"
    );

    private record MetricCatalogRule(String code, String unitCode, BigDecimal validMin, BigDecimal validMax, Integer staleAfterDays) {}

    private record RawReportRow(
            UUID id,
            long version,
            Map<String, String> fields,
            Instant savedAt,
            Map<String, Object> provenance,
            Instant parsedMeasuredAt,
            String measuredAtRaw,
            boolean futureMeasuredAt
    ) {}

    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;
    private final MeasurementAccessPolicy accessPolicy;
    private final ObjectProvider<MeasurementProgressQuery> measurementProgressQueryProvider;
    private final ObjectProvider<AccountErasureFence> accountErasureFenceProvider;
    private final TransactionTemplate repeatableReadTx;
    private final Clock clock;

    @Autowired
    public InbodyReportContextService(
            JdbcTemplate jdbcTemplate,
            ObjectMapper objectMapper,
            MeasurementAccessPolicy accessPolicy,
            ObjectProvider<MeasurementProgressQuery> measurementProgressQueryProvider,
            ObjectProvider<AccountErasureFence> accountErasureFenceProvider,
            PlatformTransactionManager transactionManager,
            Clock clock
    ) {
        this.jdbcTemplate = jdbcTemplate;
        this.objectMapper = objectMapper;
        this.accessPolicy = accessPolicy;
        this.measurementProgressQueryProvider = measurementProgressQueryProvider;
        this.accountErasureFenceProvider = accountErasureFenceProvider;
        TransactionTemplate tx = new TransactionTemplate(transactionManager);
        tx.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
        tx.setReadOnly(false); // Allows SELECT ... FOR SHARE locks while remaining business read-only
        this.repeatableReadTx = tx;
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    private record AuthorizedReportSelection(
            MeasurementAccessDecision access,
            RawReportRow selected,
            Map<String, MetricCatalogRule> catalogRules,
            InbodyContextSnapshot earlySnapshot
    ) {}

    @Override
    public InbodyContextSnapshot queryLatestMeasuredContext(
            UUID actorId,
            UUID studentId,
            ZoneId timezone,
            Instant asOf
    ) {
        ZoneId effectiveZone = timezone != null ? timezone : ZoneOffset.UTC;
        Instant effectiveAsOf = asOf != null ? asOf : Instant.now(clock);

        // Phase 1: REPEATABLE_READ transaction holding AccountErasureFence + MeasurementAccessPolicy (FOR SHARE)
        // locks across authorization and fitness.inbody_reports read.
        AuthorizedReportSelection authSelection = repeatableReadTx.execute(status -> {
            lockAccountsInDeterministicOrder(actorId, studentId);
            MeasurementAccessDecision access = accessPolicy.evaluateAccess(actorId, studentId, DataScope.BODY_METRICS);

            List<RawReportRow> rows = loadReportRows(studentId, effectiveZone, effectiveAsOf);
            if (rows.isEmpty()) {
                return new AuthorizedReportSelection(access, null, Map.of(),
                        emptySnapshot(studentId, effectiveAsOf, effectiveZone, "NO_CONFIRMED_REPORT"));
            }

            List<RawReportRow> nonEmptyRows = rows.stream()
                    .filter(r -> r.fields() != null && !r.fields().isEmpty())
                    .toList();
            if (nonEmptyRows.isEmpty()) {
                return new AuthorizedReportSelection(access, null, Map.of(),
                        emptySnapshot(studentId, effectiveAsOf, effectiveZone, "EMPTY_AFTER_ERASURE"));
            }

            List<RawReportRow> inWindowValid = nonEmptyRows.stream()
                    .filter(r -> r.parsedMeasuredAt() != null && !r.futureMeasuredAt())
                    .filter(r -> access.historyFrom() == null || !r.parsedMeasuredAt().isBefore(access.historyFrom()))
                    .filter(r -> access.historyUntil() == null || !r.parsedMeasuredAt().isAfter(access.historyUntil()))
                    .toList();

            if (inWindowValid.isEmpty()) {
                boolean anyValidOutsideWindow = nonEmptyRows.stream()
                        .anyMatch(r -> r.parsedMeasuredAt() != null && !r.futureMeasuredAt());
                if (!access.isSelf()) {
                    // Fail closed for delegated/Trainer readers: never leak reportId/version/device/provenance/raw timestamps
                    String reason = anyValidOutsideWindow ? "OUTSIDE_SHARING_WINDOW" : "NO_AUTHORIZED_REPORT";
                    return new AuthorizedReportSelection(access, null, Map.of(),
                            emptySnapshot(studentId, effectiveAsOf, effectiveZone, reason));
                }
                if (anyValidOutsideWindow) {
                    return new AuthorizedReportSelection(access, null, Map.of(),
                            emptySnapshot(studentId, effectiveAsOf, effectiveZone, "OUTSIDE_SHARING_WINDOW"));
                }
                RawReportRow latestByVersion = nonEmptyRows.getFirst();
                boolean hasFuture = latestByVersion.futureMeasuredAt();
                return new AuthorizedReportSelection(access, null, Map.of(),
                        buildInvalidTimestampSnapshot(
                                studentId, effectiveAsOf, effectiveZone, latestByVersion,
                                hasFuture ? "FUTURE_TIMESTAMP" : "MISSING_TIMESTAMP"));
            }

            RawReportRow selected = inWindowValid.stream()
                    .max(Comparator.comparing(RawReportRow::parsedMeasuredAt)
                            .thenComparingLong(RawReportRow::version)
                            .thenComparing(RawReportRow::savedAt))
                    .orElseThrow();
            return new AuthorizedReportSelection(access, selected, loadCatalogRules(), null);
        });

        if (authSelection == null) {
            return emptySnapshot(studentId, effectiveAsOf, effectiveZone, "NO_CONFIRMED_REPORT");
        }
        if (authSelection.earlySnapshot() != null) {
            return authSelection.earlySnapshot();
        }

        RawReportRow selected = authSelection.selected();
        Map<String, MetricCatalogRule> catalogRules = authSelection.catalogRules();

        // Phase 2: Executed after releasing Phase 1 FOR SHARE locks to avoid REQUIRES_NEW self-deadlock
        // with concurrent FOR UPDATE revocation/erasure; re-evaluates access inside MeasurementProgressService.
        Map<String, List<MeasurementObservationFact>> measurementsByCode = loadMeasurementsByCode(
                actorId, studentId, selected.parsedMeasuredAt(), effectiveZone, effectiveAsOf);

        boolean aiConfirmed = selected.provenance() != null && selected.provenance().get("draftId") != null;
        String reportOriginKind = aiConfirmed ? "AI_CONFIRMED" : "MANUAL_LEGACY";
        Set<String> editedKeys = extractKeySet(selected.provenance(), "userEditedFieldKeys");
        Set<String> preservedKeys = extractKeySet(selected.provenance(), "preservedPriorFieldKeys");

        LocalDate reportLocalDate = selected.parsedMeasuredAt().atZone(effectiveZone).toLocalDate();
        long ageDays = Math.max(0L, ChronoUnit.DAYS.between(reportLocalDate, effectiveAsOf.atZone(effectiveZone).toLocalDate()));

        List<InbodyMetricContext> metricContexts = new ArrayList<>();
        List<InbodyConflictNote> conflicts = new ArrayList<>();
        List<String> warnings = new ArrayList<>();

        for (MetricMapping mapping : SUPPORTED_MAPPINGS) {
            MetricCatalogRule rule = catalogRules.get(mapping.metricCode());
            String unitCode = rule != null ? rule.unitCode() : mapping.expectedUnitCode();
            Integer staleDays = rule != null ? rule.staleAfterDays() : null;
            String rawVal = selected.fields().get(mapping.inbodyFieldKey());

            if (rawVal == null || rawVal.isBlank()) {
                metricContexts.add(new InbodyMetricContext(
                        mapping.metricCode(),
                        mapping.inbodyFieldKey(),
                        null,
                        unitCode,
                        "NOT_AVAILABLE",
                        "MISSING",
                        ageDays,
                        "UNCLASSIFIED",
                        staleDays,
                        "NOT_AVAILABLE",
                        false,
                        null,
                        null
                ));
                continue;
            }

            BigDecimal parsedVal = parseDecimal(rawVal);
            if (parsedVal == null) {
                warnings.add("INVALID_NUMBER:" + mapping.metricCode());
                metricContexts.add(new InbodyMetricContext(
                        mapping.metricCode(),
                        mapping.inbodyFieldKey(),
                        null,
                        unitCode,
                        "INVALID_VALUE",
                        "UNPARSEABLE",
                        ageDays,
                        "UNCLASSIFIED",
                        staleDays,
                        resolveFieldOrigin(reportOriginKind, mapping.inbodyFieldKey(), editedKeys, preservedKeys),
                        false,
                        null,
                        null
                ));
                continue;
            }

            if (rule != null && ((rule.validMin() != null && parsedVal.compareTo(rule.validMin()) < 0)
                    || (rule.validMax() != null && parsedVal.compareTo(rule.validMax()) > 0))) {
                warnings.add("OUT_OF_RANGE:" + mapping.metricCode());
                metricContexts.add(new InbodyMetricContext(
                        mapping.metricCode(),
                        mapping.inbodyFieldKey(),
                        null,
                        unitCode,
                        "INVALID_VALUE",
                        "OUT_OF_RANGE",
                        ageDays,
                        "UNCLASSIFIED",
                        staleDays,
                        resolveFieldOrigin(reportOriginKind, mapping.inbodyFieldKey(), editedKeys, preservedKeys),
                        false,
                        null,
                        null
                ));
                continue;
            }

            List<MeasurementObservationFact> obsList = measurementsByCode.getOrDefault(mapping.metricCode(), List.of());
            UUID deduplicatedId = null;
            boolean hasConflict = false;
            String conflictDetail = null;

            for (MeasurementObservationFact obs : obsList) {
                if (obs.supersededById() != null) {
                    continue;
                }
                if (obs.externalRecordId() != null && (obs.externalRecordId().equals(selected.id().toString())
                        || obs.externalRecordId().equals(selected.id() + ":" + mapping.inbodyFieldKey()))) {
                    deduplicatedId = obs.id();
                    break;
                }
                if (obs.numericValue() != null) {
                    boolean sameLocalDay = reportLocalDate.equals(obs.measuredLocalDate());
                    boolean newerMeasurement = obs.measuredAt() != null && obs.measuredAt().isAfter(selected.parsedMeasuredAt());
                    if (sameLocalDay && obs.numericValue().compareTo(parsedVal) != 0) {
                        hasConflict = true;
                        conflictDetail = "MEASUREMENT_DIFFERS_SAME_DAY";
                        conflicts.add(new InbodyConflictNote(
                                mapping.metricCode(),
                                conflictDetail,
                                obs.id(),
                                obs.measuredAt(),
                                obs.numericValue(),
                                parsedVal
                        ));
                    } else if (newerMeasurement) {
                        hasConflict = true;
                        conflictDetail = "NEWER_MEASUREMENT_EXISTS";
                        conflicts.add(new InbodyConflictNote(
                                mapping.metricCode(),
                                conflictDetail,
                                obs.id(),
                                obs.measuredAt(),
                                obs.numericValue(),
                                parsedVal
                        ));
                    }
                }
            }

            metricContexts.add(new InbodyMetricContext(
                    mapping.metricCode(),
                    mapping.inbodyFieldKey(),
                    parsedVal,
                    unitCode,
                    "AVAILABLE",
                    "VALID",
                    ageDays,
                    "UNCLASSIFIED",
                    staleDays,
                    resolveFieldOrigin(reportOriginKind, mapping.inbodyFieldKey(), editedKeys, preservedKeys),
                    hasConflict,
                    conflictDetail,
                    deduplicatedId
            ));
        }

        Map<String, Object> sanitizedProvenance = sanitizeProvenance(selected.provenance());
        return new InbodyContextSnapshot(
                studentId,
                effectiveAsOf,
                effectiveZone,
                true,
                selected.id(),
                selected.version(),
                selected.savedAt(),
                selected.parsedMeasuredAt(),
                selected.measuredAtRaw(),
                "MINUTE",
                reportOriginKind,
                selected.fields().get("device"),
                SOURCE_CODE_INBODY,
                METHOD_CODE_INBODY_BIA,
                sanitizedProvenance,
                List.copyOf(metricContexts),
                List.copyOf(conflicts),
                List.copyOf(warnings),
                "AVAILABLE",
                selected.id() + ":v" + selected.version()
        );
    }

    private void lockAccountsInDeterministicOrder(UUID actorId, UUID studentId) {
        if (actorId == null || studentId == null) {
            throw new MeasurementFailure(MeasurementError.VALIDATION_FAILED, "Actor ID and Student ID must not be null");
        }
        AccountErasureFence fence = accountErasureFenceProvider != null
                ? accountErasureFenceProvider.getIfAvailable()
                : null;
        if (fence == null) {
            return;
        }
        if (actorId.equals(studentId)) {
            if (!fence.lockActiveWithoutErasure(actorId)) {
                throw new MeasurementFailure(MeasurementError.MEASUREMENT_ACCESS_DENIED, "Actor account is erased or inactive");
            }
            return;
        }
        UUID first = actorId.compareTo(studentId) <= 0 ? actorId : studentId;
        UUID second = actorId.compareTo(studentId) <= 0 ? studentId : actorId;
        if (!fence.lockActiveWithoutErasure(first) || !fence.lockActiveWithoutErasure(second)) {
            throw new MeasurementFailure(MeasurementError.MEASUREMENT_ACCESS_DENIED, "Account is erased or inactive");
        }
    }

    private List<RawReportRow> loadReportRows(UUID studentId, ZoneId zone, Instant asOf) {
        return jdbcTemplate.query(
                "SELECT id, version, fields::text, saved_at, provenance_json::text " +
                        "FROM fitness.inbody_reports WHERE owner_id = ? ORDER BY version DESC",
                (rs, rowNum) -> {
                    UUID id = rs.getObject(1, UUID.class);
                    long version = rs.getLong(2);
                    Map<String, String> fields = readMap(rs.getString(3), new TypeReference<>() {});
                    Instant savedAt = rs.getTimestamp(4).toInstant();
                    String provStr = rs.getString(5);
                    Map<String, Object> prov = provStr != null ? readMap(provStr, new TypeReference<>() {}) : Map.of();
                    String rawMeasuredAt = fields.get("measuredAt");
                    Instant parsedMeasuredAt = parseMeasuredAt(rawMeasuredAt, zone);
                    boolean isFuture = parsedMeasuredAt != null && parsedMeasuredAt.isAfter(asOf);
                    return new RawReportRow(id, version, fields, savedAt, prov, parsedMeasuredAt, rawMeasuredAt, isFuture);
                },
                studentId
        );
    }

    private Map<String, MetricCatalogRule> loadCatalogRules() {
        List<MetricCatalogRule> list = jdbcTemplate.query(
                "SELECT m.code, u.code, m.valid_min, m.valid_max, m.stale_after_days " +
                        "FROM fitness.metric_definitions m " +
                        "JOIN fitness.measurement_units u ON u.id = m.default_unit_id " +
                        "WHERE m.code IN ('WEIGHT','HEIGHT','BMI','BODY_FAT_PERCENTAGE','MUSCLE_MASS','VISCERAL_FAT')",
                (rs, rowNum) -> new MetricCatalogRule(
                        rs.getString(1),
                        rs.getString(2),
                        rs.getBigDecimal(3),
                        rs.getBigDecimal(4),
                        rs.getObject(5, Integer.class)
                )
        );
        Map<String, MetricCatalogRule> map = new LinkedHashMap<>();
        for (MetricCatalogRule r : list) {
            map.put(r.code(), r);
        }
        return map;
    }

    private Map<String, List<MeasurementObservationFact>> loadMeasurementsByCode(
            UUID actorId,
            UUID studentId,
            Instant reportMeasuredAt,
            ZoneId zone,
            Instant asOf
    ) {
        MeasurementProgressQuery progressQuery = measurementProgressQueryProvider != null
                ? measurementProgressQueryProvider.getIfAvailable()
                : null;
        if (progressQuery == null) {
            return Map.of();
        }
        LocalDate fromDate = reportMeasuredAt.atZone(zone).toLocalDate();
        LocalDate toDate = asOf.atZone(zone).toLocalDate();
        if (toDate.isBefore(fromDate)) {
            toDate = fromDate;
        }
        MeasurementProgressSnapshot snap = progressQuery.query(
                actorId, studentId, SUPPORTED_METRIC_CODES, fromDate, toDate, zone, asOf);
        Map<String, List<MeasurementObservationFact>> byCode = new LinkedHashMap<>();
        if (snap != null && snap.observations() != null) {
            for (MeasurementObservationFact obs : snap.observations()) {
                byCode.computeIfAbsent(obs.metricCode(), k -> new ArrayList<>()).add(obs);
            }
        }
        return byCode;
    }

    private InbodyContextSnapshot buildInvalidTimestampSnapshot(
            UUID studentId,
            Instant asOf,
            ZoneId zone,
            RawReportRow row,
            String validationReason
    ) {
        boolean aiConfirmed = row.provenance() != null && row.provenance().get("draftId") != null;
        List<InbodyMetricContext> invalidMetrics = SUPPORTED_MAPPINGS.stream()
                .map(m -> new InbodyMetricContext(
                        m.metricCode(), m.inbodyFieldKey(), null, m.expectedUnitCode(),
                        "NOT_AVAILABLE", validationReason, null, "UNCLASSIFIED", null,
                        aiConfirmed ? "AI_CONFIRMED" : "MANUAL_LEGACY", false, null, null))
                .toList();
        return new InbodyContextSnapshot(
                studentId, asOf, zone, false,
                row.id(), row.version(), row.savedAt(), null, row.measuredAtRaw(),
                "UNKNOWN", aiConfirmed ? "AI_CONFIRMED" : "MANUAL_LEGACY",
                row.fields().get("device"), SOURCE_CODE_INBODY, METHOD_CODE_INBODY_BIA,
                sanitizeProvenance(row.provenance()),
                invalidMetrics, List.of(), List.of(validationReason),
                validationReason, row.id() + ":v" + row.version()
        );
    }

    private InbodyContextSnapshot emptySnapshot(UUID studentId, Instant asOf, ZoneId zone, String reason) {
        List<InbodyMetricContext> missingMetrics = SUPPORTED_MAPPINGS.stream()
                .map(m -> new InbodyMetricContext(
                        m.metricCode(), m.inbodyFieldKey(), null, m.expectedUnitCode(),
                        "NOT_AVAILABLE", "MISSING", null, "UNCLASSIFIED", null,
                        "NOT_AVAILABLE", false, null, null))
                .toList();
        return new InbodyContextSnapshot(
                studentId, asOf, zone, false,
                null, null, null, null, null,
                "UNKNOWN", "NONE", null,
                SOURCE_CODE_INBODY, METHOD_CODE_INBODY_BIA,
                Map.of(), missingMetrics, List.of(), List.of(),
                reason, null
        );
    }

    private <T> Map<String, T> readMap(String jsonStr, TypeReference<Map<String, T>> ref) {
        if (jsonStr == null || jsonStr.isBlank()) {
            return Map.of();
        }
        try {
            return objectMapper.readValue(jsonStr, ref);
        } catch (Exception ex) {
            return Map.of();
        }
    }

    private static Instant parseMeasuredAt(String raw, ZoneId zone) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return LocalDateTime.parse(raw.trim()).atZone(zone).toInstant();
        } catch (DateTimeParseException ex) {
            return null;
        }
    }

    private static BigDecimal parseDecimal(String raw) {
        try {
            return new BigDecimal(raw.trim().replace(',', '.'));
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private static Set<String> extractKeySet(Map<String, Object> prov, String field) {
        if (prov == null || !(prov.get(field) instanceof Collection<?> c)) {
            return Set.of();
        }
        Set<String> set = new LinkedHashSet<>();
        c.forEach(item -> {
            if (item != null) set.add(String.valueOf(item));
        });
        return set;
    }

    private static String resolveFieldOrigin(
            String reportOriginKind,
            String fieldKey,
            Set<String> editedKeys,
            Set<String> preservedKeys
    ) {
        if ("MANUAL_LEGACY".equals(reportOriginKind)) {
            return "MANUAL_LEGACY";
        }
        if (editedKeys.contains(fieldKey)) {
            return "USER_EDITED";
        }
        if (preservedKeys.contains(fieldKey)) {
            return "PRESERVED_PRIOR";
        }
        return "EXTRACTED";
    }

    private static Map<String, Object> sanitizeProvenance(Map<String, Object> raw) {
        if (raw == null || raw.isEmpty()) {
            return Map.of();
        }
        Map<String, Object> safe = new LinkedHashMap<>();
        for (String key : List.of("draftId", "draftRevision", "saveMode", "mediaId", "mediaSha256",
                "provider", "model", "promptVersion", "schemaVersion", "extractedAt", "confirmedAt",
                "sourceReportId", "sourceReportVersion", "sameDateSessionConfirmed")) {
            if (raw.containsKey(key) && raw.get(key) != null) {
                safe.put(key, raw.get(key));
            }
        }
        return safe;
    }
}
