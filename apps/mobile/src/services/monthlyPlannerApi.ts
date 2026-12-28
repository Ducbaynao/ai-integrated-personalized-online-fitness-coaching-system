import { request, getAuthSessionBinding, type AuthSessionBinding } from './apiClient';
import type { PlannerDayDraft } from '@/features/daily-diary/plannerDraft';
import type { MealPlanReferenceDetail } from '@/types/aiAgent';

export type PlannerDays = Record<string, PlannerDayDraft>;
export type PlannerTemplate = {
  id: string;
  name: string;
  version: number;
  days: PlannerDays;
  schemaVersion?: number;
  templateKind?: 'LEGACY_30_DAY' | 'DATED_RANGE';
  startDate?: string | null;
  endExclusive?: string | null;
  timezone?: string | null;
  sourceMetadata?: Record<string, unknown> | null;
  /** Domain identity used to route Apply; never submitted as editable planner content. */
  librarySource?: 'NUTRITION';
  nutritionReference?: MealPlanReferenceDetail | null;
};
export type ActivePlannerSelectionSyncStatus =
  | 'NONE'
  | 'IN_SYNC'
  | 'TEMPLATE_UPDATED'
  | 'CALENDAR_MODIFIED'
  | 'OUT_OF_SYNC';
export type ActivePlannerSelection = {
  active: boolean;
  selectionId: string | null;
  selectionVersion: number;
  templateId: string | null;
  templateName: string | null;
  templateVersion: number;
  currentTemplateVersion: number | null;
  templateKind: 'LEGACY_30_DAY' | 'DATED_RANGE' | null;
  appliedStartDate: string | null;
  appliedEndExclusive: string | null;
  appliedTimezone: string | null;
  appliedAt: string | null;
  templateModifiedAfterApply: boolean;
  calendarModifiedAfterApply: boolean;
  syncStatus: ActivePlannerSelectionSyncStatus;
  periods?: { selectionId: string; name: string; start: string; endExclusive: string }[];
};
export type PlannerMonth = {
  month: string;
  version: number;
  days: PlannerDays;
  replacesMonth: boolean;
  sourceTemplateId?: string | null;
  sourceTemplateVersion?: number | null;
  selectionId?: string | null;
  replacedDays?: string[];
  /** [] means meals-only; absent/null preserves old server semantics. */
  replacedWorkoutDays?: string[] | null;
  activeSelection?: ActivePlannerSelection | null;
  appliedMonths?: PlannerMonth[] | null;
};
export type PlannerCalendarChange = { month: string; expectedVersion: number; days: PlannerDays };
const session = (scope: AuthSessionBinding = getAuthSessionBinding()) => ({ expectedAuthEpoch: scope.authEpoch, expectedCapabilityEpoch: scope.capabilityEpoch });
export type PlannerApplyCommand = {
  expectedVersion: number;
  templateVersion: number;
  month: string;
  timezone: string;
  commandKey: string;
  expectedSelectionVersion?: number | null;
  expectedMonthVersions?: Record<string, number> | null;
  scopeMode?: 'REPLACE_ALL' | 'FULL_RANGE' | 'FROM_TODAY';
  startDate?: string;
  replaceConfirmed?: boolean;
  useSuggestedTimes?: boolean;
  previewToken?: string;
  savePersonalCopy?: boolean;
};
export const monthlyPlannerApi = {
  previewProgram: (id:string, start:string, scope:AuthSessionBinding) =>
    request<import('@/types/workoutScheduleProposal').AcceptancePreview>('/planner/templates/'+encodeURIComponent(id)+'/apply-preview?startDate='+encodeURIComponent(start),{method:'GET',...session(scope)}),
  applyNutrition: (id: string, body: PlannerApplyCommand) =>
    request<PlannerMonth>(`/planner/nutrition/${id}/apply`, { method: 'POST', body, ...session() }),
  templates: (scope?: AuthSessionBinding, options?: { includeDated?: boolean }) =>
    request<PlannerTemplate[]>(options?.includeDated ? '/planner/templates?includeDated=true' : '/planner/templates', {
      method: 'GET',
      ...session(scope),
    }),
  cancelSelection: (selectionId: string, expectedSelectionVersion: number, commandKey: string, scope: AuthSessionBinding) =>
    request<ActivePlannerSelection>('/planner/active-selection/cancel', {
      method: 'POST', body: { selectionId, expectedSelectionVersion, commandKey }, ...session(scope),
    }),
  activeSelection: (scope?: AuthSessionBinding) =>
    request<ActivePlannerSelection>('/planner/active-selection', { method: 'GET', ...session(scope) }),
  saveTemplate: (
    id: string,
    body: {
      name: string;
      expectedVersion: number;
      days: PlannerDays;
      commandKey: string;
      schemaVersion?: number;
      templateKind?: 'LEGACY_30_DAY' | 'DATED_RANGE';
      startDate?: string | null;
      endExclusive?: string | null;
      timezone?: string | null;
      sourceMetadata?: Record<string, unknown> | null;
    },
  ) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    return request<PlannerTemplate>(`/planner/templates/${id}`, { method: 'PUT', body, ...session(), signal: controller.signal })
      .finally(() => clearTimeout(timeout));
  },
  studentWorkouts: (studentId: string, month: string, scope: AuthSessionBinding & {shouldContinue: () => boolean}) =>
    request<PlannerMonth>(`/planner/students/${encodeURIComponent(studentId)}/workouts/${month}`,
      {method:'GET', ...session(scope), shouldContinue:scope.shouldContinue}),
  month: (month: string, scope?: AuthSessionBinding) => request<PlannerMonth>(`/planner/months/${month}`, { method: 'GET', ...session(scope) }),
  saveMonth: (month: string, body: { expectedVersion: number; days: PlannerDays; commandKey: string }) =>
    request<PlannerMonth>(`/planner/months/${month}`, { method: 'PUT', body, ...session() }),
  saveCalendars: (body: { calendars: PlannerCalendarChange[]; commandKey: string }) =>
    request<{ calendars: PlannerMonth[] }>('/planner/calendars', { method: 'PUT', body, ...session() }),
  apply: (
    id: string,
    body: PlannerApplyCommand,
  ) => request<PlannerMonth>(`/planner/templates/${id}/${body.startDate ? 'apply-range' : 'apply'}`, { method: 'POST', body, ...session() }),
};
