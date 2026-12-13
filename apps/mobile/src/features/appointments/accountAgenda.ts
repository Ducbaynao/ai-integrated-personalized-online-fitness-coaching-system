import moment from 'moment-timezone';
import { useQuery } from '@tanstack/react-query';
import { appointmentApi, type Appointment, type AppointmentPage, type AppointmentRequest } from '@/services/appointmentApi';
import { coachingApi } from '@/services/coachingApi';
import { getAuthSessionBinding } from '@/services/apiClient';

async function collect<T>(load: (page: number) => Promise<AppointmentPage<T>>, signal: AbortSignal) {
  const rows: T[] = [];
  for (let page = 0; !signal.aborted; page++) {
    const result = await load(page);
    rows.push(...result.items);
    if (!result.items.length || rows.length >= result.totalItems) break;
  }
  return rows;
}

export function useAccountAgenda(actor: string, timezone: string, date: string, managing = false, showStudentRequests = false) {
  const { authEpoch, capabilityEpoch } = getAuthSessionBinding();
  const first = moment.tz(date, timezone).startOf('month');
  const from = first.toISOString();
  const until = first.clone().add(1, 'month').toISOString();
  const root = ['appointments', actor, authEpoch, capabilityEpoch];
  const options = { enabled: !!actor, staleTime: 15000, gcTime: 60000, refetchInterval: 60000, retry: false };
  const appointments = useQuery({ ...options, queryKey: [...root, 'month', from, until],
    queryFn: ({ signal }) => collect<Appointment>(page => appointmentApi.appointments(from, until, page), signal) });
  const pending = useQuery({ ...options, enabled: !!actor && (managing || showStudentRequests), queryKey: [...root, 'pending'],
    queryFn: ({ signal }) => collect<AppointmentRequest>(page => appointmentApi.requests(page, 'PENDING'), signal) });
  const people = useParticipants(actor, managing || showStudentRequests || !!appointments.data?.length);
  const relations = people.isError ? [] : people.data ?? [];
  const names = new Map(relations.map(row => [row.counterparty.userId, row.counterparty.displayName]));
  const confirmed = (appointments.isError ? [] : appointments.data ?? []).filter(row =>
    row.status === 'CONFIRMED' && (row.trainerId === actor || (!managing && row.studentId === actor)));
  return { confirmed, relations, names, requests: pending.isError ? [] : pending.data ?? [],
    error: appointments.isError || ((managing || showStudentRequests) && (pending.isError || people.isError)),
    busy: appointments.isPending || ((managing || showStudentRequests) && (pending.isPending || people.isPending)),
    retry: () => { void appointments.refetch(); if (managing || showStudentRequests) { void pending.refetch(); void people.refetch(); } } };
}

export function useParticipants(actor: string, enabled: boolean) {
  const { authEpoch, capabilityEpoch } = getAuthSessionBinding();
  const root = ['appointments', actor, authEpoch, capabilityEpoch];
  return useQuery({ gcTime: 0, staleTime: 0, retry: false, refetchInterval: 60000, enabled: !!actor && enabled,
    queryKey: [...root, 'participants'], queryFn: async ({ signal }) => {
      const result = [];
      for (let page = 0; !signal.aborted; page++) {
        const { items } = await coachingApi.getRelationships(page, 20);
        result.push(...items);
        if (items.length < 20) break;
      }
      return result;
    } });
}
