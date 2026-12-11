package com.fitnesscoaching.platform.modules.workout.application.port.in;

import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerDaySnapshot;

import java.time.LocalDate;
import java.util.Map;
import java.util.UUID;

/**
 * Domain command port for saving DATED_RANGE templates into the planner library
 * from authorized workflow handlers without exposing workout repositories.
 */
public interface MonthlyPlannerTemplateCommandPort {

    record SaveDatedTemplateCommand(
            UUID actorId,
            UUID templateId,
            String name,
            long expectedVersion,
            LocalDate startDate,
            LocalDate endExclusive,
            String timezone,
            Map<String, PlannerDaySnapshot> days,
            Map<String, Object> sourceMetadata,
            String commandKey
    ) {}

    record SavedTemplateResult(
            UUID templateId,
            String name,
            long version,
            int schemaVersion,
            String templateKind,
            LocalDate startDate,
            LocalDate endExclusive,
            String timezone
    ) {}

    SavedTemplateResult saveDatedTemplate(SaveDatedTemplateCommand command);
}
