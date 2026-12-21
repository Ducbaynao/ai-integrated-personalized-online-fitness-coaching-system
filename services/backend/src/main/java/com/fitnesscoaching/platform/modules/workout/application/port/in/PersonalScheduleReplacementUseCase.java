package com.fitnesscoaching.platform.modules.workout.application.port.in;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public interface PersonalScheduleReplacementUseCase {
    record Request(UUID proposalId, long version, UUID trainer, LocalDate startDate, LocalDate endExclusive,
                   WorkoutScheduleBatchUseCase.ConfirmBatch batch) {}
    record Session(String name, String start, String end, UUID clientItemId) {}
    record DayImpact(LocalDate date, List<Session> current, List<Session> incoming, List<Session> retained) {}
    record Block(LocalDate date, String time, String code) {}
    record Preview(UUID proposalId, long proposalVersion, LocalDate startDate, LocalDate endExclusive, String timezone,
                   int sessionCount, long replacedDays, long restDays, List<DayImpact> days, Block blocker,
                   boolean canSaveCopy, String previewToken) {}

    UUID receiveProgram(Request request);
    Preview preview(Request request);
    UUID replace(Request request, String previewToken, String replacementMode, Boolean savePersonalCopy);
}
