import { request, getAuthSessionBinding, type AuthSessionBinding } from './apiClient';
import type { PlannerDayDraft } from '@/features/daily-diary/plannerDraft';

export type PlannerDays = Record<string, PlannerDayDraft>;
export type PlannerTemplate = { id: string; name: string; version: number; days: PlannerDays };
export type PlannerMonth = { month: string; version: number; days: PlannerDays; replacesMonth: boolean; sourceTemplateId?: string | null };
export type PlannerCalendarChange = { month: string; expectedVersion: number; days: PlannerDays };
const session = (scope: AuthSessionBinding = getAuthSessionBinding()) => ({ expectedAuthEpoch: scope.authEpoch, expectedCapabilityEpoch: scope.capabilityEpoch });
export const monthlyPlannerApi = {
  templates: (scope?: AuthSessionBinding) => request<PlannerTemplate[]>('/planner/templates', { method: 'GET', ...session(scope) }),
  saveTemplate: (id: string, body: { name: string; expectedVersion: number; days: PlannerDays; commandKey: string }) =>
    request<PlannerTemplate>(`/planner/templates/${id}`, { method: 'PUT', body, ...session() }),
  month: (month: string, scope?: AuthSessionBinding) => request<PlannerMonth>(`/planner/months/${month}`, { method: 'GET', ...session(scope) }),
  saveMonth: (month: string, body: { expectedVersion: number; days: PlannerDays; commandKey: string }) =>
    request<PlannerMonth>(`/planner/months/${month}`, { method: 'PUT', body, ...session() }),
  saveCalendars: (body: { calendars: PlannerCalendarChange[]; commandKey: string }) =>
    request<{ calendars: PlannerMonth[] }>('/planner/calendars', { method: 'PUT', body, ...session() }),
  apply: (id: string, body: { expectedVersion: number; templateVersion: number; month: string; timezone: string; commandKey: string }) =>
    request<PlannerMonth>(`/planner/templates/${id}/apply`, { method: 'POST', body, ...session() }),
};
