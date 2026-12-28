import { request } from '@/services/apiClient';
import type {
  AcceptancePreview, CreateWorkoutScheduleProposalRequest,
  DecideWorkoutScheduleProposalRequest,
  WorkoutScheduleProposal,
  WorkoutScheduleProposalDecisionResult,
  WorkoutScheduleProposalPage,
  WorkoutScheduleProposalStatus,
  WithdrawWorkoutScheduleProposalRequest,
  WorkoutScheduleProposalCommandResult,
} from '@/types/workoutScheduleProposal';

export const WORKOUT_SCHEDULE_PROPOSAL_PAGE_SIZE = 20;

export const workoutScheduleProposalApi = {
  preview(id:string, version:number, scope:{authEpoch:number; capabilityEpoch:number}) {
    return request<AcceptancePreview>('/planned-workout-schedule-proposals/'+encodeURIComponent(id)+
      '/acceptance-preview?expectedProposalVersion='+version, {
      method:'GET', expectedAuthEpoch:scope.authEpoch, expectedCapabilityEpoch:scope.capabilityEpoch,
    });
  },
  fromTemplate(studentId: string, body: {
    rangeOrigin?:string; startDate?:string; endExclusive?:string;
    templateId: string; templateVersion: number; commandKey: string; timezone: string;
    slots: {day: string; sessionId?: string; localStart: string; localEnd: string; startUtcOffset: string; endUtcOffset: string}[];
  }) {
    return request<WorkoutScheduleProposalCommandResult>(
      '/students/' + encodeURIComponent(studentId) + '/planned-workout-schedule-proposals/from-template',
      {method: 'POST', body});
  },
  revise(studentId: string, id: string, expectedVersion: number, body: CreateWorkoutScheduleProposalRequest) {
    const path = '/students/' + encodeURIComponent(studentId) + '/planned-workout-schedule-proposals/' + encodeURIComponent(id);
    return request<WorkoutScheduleProposalCommandResult>(path + '/revisions?expectedVersion=' + expectedVersion, { method: 'POST', body });
  },
  create(studentId: string, body: CreateWorkoutScheduleProposalRequest) {
    return request<WorkoutScheduleProposalCommandResult>(`/students/${encodeURIComponent(studentId)}/planned-workout-schedule-proposals`, { method: 'POST', body });
  },
  listMine(page = 0, size = WORKOUT_SCHEDULE_PROPOSAL_PAGE_SIZE, scope?: { authEpoch: number; capabilityEpoch: number; shouldContinue: () => boolean }) {
    const params = new URLSearchParams({ page: String(page), size: String(size) });
    return request<WorkoutScheduleProposalPage>(`/planned-workout-schedule-proposals/me?${params}`, { method: 'GET', ...(scope ? { expectedAuthEpoch: scope.authEpoch, expectedCapabilityEpoch: scope.capabilityEpoch, shouldContinue: scope.shouldContinue } : {}) });
  },
  listTrainer(studentId: string, page = 0, status?: WorkoutScheduleProposalStatus, size = WORKOUT_SCHEDULE_PROPOSAL_PAGE_SIZE) {
    const params = new URLSearchParams({ page: String(page), size: String(size) });
    if (status) params.set('status', status);
    return request<WorkoutScheduleProposalPage>(`/students/${encodeURIComponent(studentId)}/planned-workout-schedule-proposals?${params}`, { method: 'GET' });
  },
  detail(proposalId: string, scope?: { authEpoch: number; capabilityEpoch: number; shouldContinue: () => boolean }) {
    return request<WorkoutScheduleProposal>(`/planned-workout-schedule-proposals/${encodeURIComponent(proposalId)}`, {
      method: 'GET', ...(scope ? { expectedAuthEpoch: scope.authEpoch, expectedCapabilityEpoch: scope.capabilityEpoch,
        shouldContinue: scope.shouldContinue } : {}),
    });
  },
  decide(proposalId: string, body: DecideWorkoutScheduleProposalRequest, shouldContinue?: () => boolean) {
    return request<WorkoutScheduleProposalDecisionResult>(
      `/planned-workout-schedule-proposals/${encodeURIComponent(proposalId)}/decisions`,
      { method: 'POST', body, ...(shouldContinue ? { shouldContinue } : {}) },
    );
  },
  withdraw(proposalId: string, body: WithdrawWorkoutScheduleProposalRequest) {
    return request<WorkoutScheduleProposalCommandResult>(`/planned-workout-schedule-proposals/${encodeURIComponent(proposalId)}/withdraw`, { method: 'POST', body });
  },
};
