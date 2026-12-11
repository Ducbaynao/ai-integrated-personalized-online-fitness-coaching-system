package com.fitnesscoaching.platform.modules.measurement.application.port.in;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Domain port for reading prior InBody report versions and saving confirmed reports
 * with optional AI extraction/review provenance without bypassing InbodyReportService rules.
 */
public interface InbodyReportCommandPort {

    record InbodyReportSnapshot(
            UUID id,
            long version,
            Map<String, String> fields,
            List<Map<String, String>> history,
            String savedAt,
            Map<String, Object> provenance
    ) {}

    InbodyReportSnapshot latestReport(UUID ownerId);

    InbodyReportSnapshot saveConfirmedReport(
            UUID ownerId,
            long expectedVersion,
            String commandKey,
            Map<String, String> fields,
            List<Map<String, String>> history,
            Map<String, Object> provenance
    );
}
