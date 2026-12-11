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
  /** Read adapter metadata; never submitted to planner save/apply commands. */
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
  activeSelection?: ActivePlannerSelection | null;
  appliedMonths?: PlannerMonth[] | null;
};
export type PlannerCalendarChange = { month: string; expectedVersion: number; days: PlannerDays };
const session = (scope: AuthSessionBinding = getAuthSessionBinding()) => ({ expectedAuthEpoch: scope.authEpoch, expectedCapabilityEpoch: scope.capabilityEpoch });
export const monthlyPlannerApi = {
  templates: (scope?: AuthSessionBinding, options?: { includeDated?: boolean }) =>
    request<PlannerTemplate[]>(options?.includeDated ? '/planner/templates?includeDated=true' : '/planner/templates', {
      method: 'GET',
      ...session(scope),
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
  ) => request<PlannerTemplate>(`/planner/templates/${id}`, { method: 'PUT', body, ...session() }),
  month: (month: string, scope?: AuthSessionBinding) => request<PlannerMonth>(`/planner/months/${month}`, { method: 'GET', ...session(scope) }),
  saveMonth: (month: string, body: { expectedVersion: number; days: PlannerDays; commandKey: string }) =>
    request<PlannerMonth>(`/planner/months/${month}`, { method: 'PUT', body, ...session() }),
  saveCalendars: (body: { calendars: PlannerCalendarChange[]; commandKey: string }) =>
    request<{ calendars: PlannerMonth[] }>('/planner/calendars', { method: 'PUT', body, ...session() }),
  apply: (
    id: string,
    body: {
      expectedVersion: number;
      templateVersion: number;
      month: string;
      timezone: string;
      commandKey: string;
      expectedSelectionVersion?: number | null;
      expectedMonthVersions?: Record<string, number> | null;
      scopeMode?: 'FULL_RANGE' | 'FROM_TODAY';
    },
  ) => request<PlannerMonth>(`/planner/templates/${id}/apply`, { method: 'POST', body, ...session() }),
};
