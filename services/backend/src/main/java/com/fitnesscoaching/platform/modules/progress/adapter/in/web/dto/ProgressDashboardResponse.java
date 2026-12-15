package com.fitnesscoaching.platform.modules.progress.adapter.in.web.dto;

import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record ProgressDashboardResponse(
        UUID studentId,
        String scope,
        LocalDate fromDate,
        LocalDate toDate,
        String timezone,
        Instant asOf,
        ProgressEngineQuery.WorkoutProgressSection workout,
        ProgressEngineQuery.MeasurementProgressSection measurement,
        ProgressEngineQuery.ContinuitySignal continuity,
        ProgressEngineQuery.HistoricalLimitsSummary historicalLimits,
        String compositeWatermark
) {
}
