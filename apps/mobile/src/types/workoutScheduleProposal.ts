export type WorkoutScheduleProposalStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN';
export type WorkoutScheduleDecision = 'ACCEPT' | 'REJECT';

export interface CreateWorkoutScheduleProposalRequest {
  startDate?: string | null;
  endExclusive?: string | null;
  planId: string;
  sourcePlanVersionId: string;
  expectedPlanAggregateVersion: number;
  weekAnchorDate: string;
  timezone: string;
  items: (Pick<WorkoutScheduleProposalItem, 'clientItemId' | 'planSessionId' | 'weekNumber' | 'dayNumber' | 'sequenceNumber' | 'localStart' | 'localEnd' | 'startUtcOffset' | 'endUtcOffset'> & { appointmentId?: string | null })[];
  commandKey: string;
}

export interface WorkoutScheduleProposalItem {
  clientItemId: string;
  planSessionId: string;
  weekNumber: number;
  dayNumber: number;
  sequenceNumber: number;
  localStart: string;
  localEnd: string;
  startUtcOffset: string;
  endUtcOffset: string;
  appointmentId: string | null;
  observedAppointmentVersion: number | null;
  sourceSessionName: string | null;
  sourceSessionFocus: string | null;
  coachRequired?: boolean;
}

export interface WorkoutScheduleProposal {
  libraryProgram?: boolean;
  applied?: boolean;
  startDate?: string | null;
  endExclusive?: string | null;
  endedSessions?: {
    occurrenceId: string; clientItemId: string; occurredAt: string;
    status: 'MISSED' | 'COMPLETED' | 'SKIPPED' | 'ATTEMPTED' | 'RESCHEDULED' | 'CANCELLED';
  }[];
  supersededByProposalId?: string | null;
  latestProposalStatus?: WorkoutScheduleProposalStatus | null;
  proposalId: string;
  proposalVersion: number;
  status: WorkoutScheduleProposalStatus;
  studentId: string;
  trainerId: string;
  trainerDisplayName: string | null;
  coachingPeriodId: string;
  planId: string;
  sourcePlanName: string | null;
  sourcePlanVersionId: string;
  sourcePlanVersionNumber: number;
  observedPlanAggregateVersion: number;
  weekAnchorDate: string;
  timezone: string;
  items: WorkoutScheduleProposalItem[];
  proposedAt: string;
  decidedAt?: string | null;
  decidedBy?: string | null;
  decisionNote?: string | null;
  withdrawnAt?: string | null;
  withdrawnBy?: string | null;
}

export interface WithdrawWorkoutScheduleProposalRequest {
  expectedProposalVersion: number;
  commandKey: string;
}

export interface WorkoutScheduleProposalCommandResult {
  proposal: WorkoutScheduleProposal;
  replayed: boolean;
}

export interface WorkoutScheduleProposalPage {
  items: WorkoutScheduleProposal[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

export type ImpactSession = {name:string|null; start:string; end?:string|null; clientItemId?:string|null};
export type DayImpact = {date:string; current:ImpactSession[]; incoming:ImpactSession[]; retained:ImpactSession[]};
export interface AcceptancePreview {
  proposalId:string;
  proposalVersion:number;
  startDate:string;
  endExclusive:string;
  timezone:string;
  sessionCount:number;
  replacedDays:number;
  restDays:number;
  days:DayImpact[];
  blocker?:{date:string; time:string; code:string}|null;
  canSaveCopy:boolean;
  previewToken:string;
}

export interface DecideWorkoutScheduleProposalRequest {
  previewToken?:string;
  replacementMode?:'REPLACE_PERSONAL_RANGE';
  savePersonalCopy?:boolean;
  expectedProposalVersion: number;
  decision: WorkoutScheduleDecision;
  decisionNote?: string | null;
  commandKey: string;
}

export interface WorkoutScheduleProposalDecisionResult {
  savedTemplateId?:string|null;
  proposal: WorkoutScheduleProposal;
  confirmedBatch: {
    batchId: string;
    studentId: string;
    planId: string;
    planVersionId: string;
    planVersionNumber: number;
    weekAnchorDate: string;
    timezone: string;
    confirmationSource: 'STUDENT_DIRECT' | 'TRAINER_PROPOSAL';
    sourceProposalId: string | null;
    confirmedBy: string;
    confirmedAt: string;
    items: (Omit<WorkoutScheduleProposalItem, 'sourceSessionName' | 'sourceSessionFocus' | 'observedAppointmentVersion'> & {
      occurrenceId: string;
      occurrenceVersion: number;
      plannedStartAt: string;
      plannedEndAt: string;
      supervisionRequirement: 'SELF_PERFORMABLE' | 'COACH_OPTIONAL' | 'COACH_REQUIRED';
    })[];
    replayed: boolean;
  } | null;
  replayed: boolean;
}
