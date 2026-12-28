package com.fitnesscoaching.platform.modules.schedule.application.port.in;

import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleBatchUseCase.ConfirmedBatch;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleBatchUseCase.Item;

import com.fitnesscoaching.platform.modules.workout.application.port.in.PersonalScheduleReplacementUseCase.Preview;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

public interface ScheduleProposalUseCase {
    record FromTemplate(UUID trainerId, UUID studentId, UUID templateId, long templateVersion,
                        String timezone, List<com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleBatchUseCase.TemplateSlot> slots,
                        String commandKey, LocalDate rangeOrigin, LocalDate startDate, LocalDate endExclusive) {
        public FromTemplate(UUID trainer, UUID student, UUID template, long version, String zone,
                            List<com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleBatchUseCase.TemplateSlot> slots,
                            String key) {
            this(trainer, student, template, version, zone, slots, key, null, null, null);
        }
    }
    CommandResult fromTemplate(FromTemplate command);
    CommandResult create(Create command);
    CommandResult revise(UUID proposalId, long expectedVersion, Create command);
    Page listMine(UUID studentId, String status, int page, int size);
    Page listForTrainer(UUID trainerId, UUID studentId, String status, int page, int size);
    Proposal detail(UUID actorId, UUID proposalId);
    CommandResult withdraw(Withdraw command);
    Preview preview(UUID studentId, UUID proposalId, long expectedVersion);
    DecisionResult decide(Decide command);

    record Create(UUID trainerId, UUID studentId, UUID planId, UUID sourcePlanVersionId,
                  long expectedPlanAggregateVersion, LocalDate weekAnchorDate, String timezone,
                  List<Item> items, String commandKey, LocalDate startDate, LocalDate endExclusive) {
        public Create(UUID trainer, UUID student, UUID plan, UUID source, long version, LocalDate anchor,
                      String zone, List<Item> items, String key) {
            this(trainer, student, plan, source, version, anchor, zone, items, key, null, null);
        }
    }
    record Withdraw(UUID trainerId, UUID proposalId, long expectedProposalVersion, String commandKey) {}
    record Decide(UUID studentId, UUID proposalId, long expectedProposalVersion, String decision,
                  String decisionNote, String commandKey, String previewToken, String replacementMode,
                  Boolean savePersonalCopy) {
        public Decide(UUID student, UUID proposal, long version, String decision, String note, String key) {
            this(student, proposal, version, decision, note, key, null, null, null);
        }
    }
    record ProposalItem(UUID clientItemId, UUID planSessionId, int weekNumber, int dayNumber,
                        int sequenceNumber, LocalDateTime localStart, LocalDateTime localEnd,
                        String startUtcOffset, String endUtcOffset,
                        UUID appointmentId, Long observedAppointmentVersion) {
        public ProposalItem(UUID clientItemId, UUID planSessionId, int weekNumber, int dayNumber,
                            int sequenceNumber, LocalDateTime localStart, LocalDateTime localEnd,
                            String startUtcOffset, String endUtcOffset) {
            this(clientItemId, planSessionId, weekNumber, dayNumber, sequenceNumber,
                    localStart, localEnd, startUtcOffset, endUtcOffset, null, null);
        }
        public Item asWorkoutItem() {
            return new Item(clientItemId, planSessionId, weekNumber, dayNumber, sequenceNumber,
                    localStart, localEnd, startUtcOffset, endUtcOffset,
                    appointmentId, observedAppointmentVersion);
        }
        public static ProposalItem fromWorkout(Item item, Long observedAppointmentVersion) {
            return new ProposalItem(item.clientItemId(), item.planSessionId(), item.weekNumber(),
                    item.dayNumber(), item.sequenceNumber(), item.localStart(), item.localEnd(),
                    item.startUtcOffset(), item.endUtcOffset(), item.appointmentId(),
                    observedAppointmentVersion);
        }
    }
    record Proposal(UUID proposalId, long proposalVersion, String status, UUID studentId, UUID trainerId,
                    UUID coachingPeriodId, UUID planId, UUID sourcePlanVersionId,
                    int sourcePlanVersionNumber, long observedPlanAggregateVersion,
                    LocalDate weekAnchorDate, String timezone, List<ProposalItem> items,
                    Instant proposedAt, Instant decidedAt, UUID decidedBy, String decisionNote,
                    Instant withdrawnAt, UUID withdrawnBy, LocalDate startDate, LocalDate endExclusive) {
        public Proposal(UUID id, long version, String status, UUID student, UUID trainer, UUID period, UUID plan,
                        UUID source, int number, long aggregate, LocalDate anchor, String zone, List<ProposalItem> items,
                        Instant proposed, Instant decided, UUID by, String note, Instant withdrawn, UUID withdrawnBy) {
            this(id, version, status, student, trainer, period, plan, source, number, aggregate, anchor, zone,
                    items, proposed, decided, by, note, withdrawn, withdrawnBy, null, null);
        }
    }
    record CommandResult(Proposal proposal, boolean replayed) {
        public CommandResult asReplay() { return new CommandResult(proposal, true); }
    }
    record DecisionResult(Proposal proposal, ConfirmedBatch confirmedBatch, boolean replayed, UUID savedTemplateId) {
        public DecisionResult asReplay() {
            return new DecisionResult(proposal, confirmedBatch == null ? null : confirmedBatch.asReplay(), true, savedTemplateId);
        }
    }
    record Page(List<Proposal> items, int page, int size, long totalItems, int totalPages) {}
}
