package com.fitnesscoaching.platform.common.operations;
import java.time.Instant;
import java.util.List;
public record OperationalPage(List<OperationalRecord> items, long total, int page, int size,
        int totalPages, Instant observedAt) {}
