import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import moment from 'moment-timezone';
import { request, getAuthSessionBinding } from '@/services/apiClient';
import { createCommandKey } from '@/services/coachingApi';
import { weekOf } from './plannerDates';
import type { WeeklyProgress } from './homeWeeklyProgress';

export type Outcome = 'DONE' | 'UNCONFIRMED';
export type Session = {
  sessionKey: string;
  day: string;
  time: string;
  start: string;
  end: string | null;
  name: string;
  exerciseCount: number;
  occurrenceId: string | null;
  source: 'PERSONAL' | 'SCHEDULE' | 'EXECUTION';
};
export type TrainingDay = {
  day: string;
  today: string;
  timezone: string;
  sessions: Session[];
  revision: number;
  result: Outcome;
  recordedAt: string | null;
  editable: boolean;
};

export function resultLabel(row: TrainingDay) {
  if (row.result === 'DONE') return 'Đã tập';
  return row.day > row.today ? 'Sắp tới' : row.day < row.today ? 'Chưa ghi nhận' : 'Chưa xác nhận';
}

export function completedDays(rows: TrainingDay[]) {
  return new Set(rows.filter((r) => r.result === 'DONE').map((r) => r.day));
}

// Count only full weeks covered by the 42-day query. Never label a rest week a failure.
export function completedWeeks(rows: TrainingDay[], day: string) {
  const monday = moment.utc(weekOf(day)[0]);
  let streak = 0;
  for (let i = 0; i < 4; ++i) {
    const start = monday.clone().subtract(i, 'weeks');
    const from = start.format('YYYY-MM-DD');
    const until = start.add(7, 'days').format('YYYY-MM-DD');
    const week = rows.filter((row) => row.day >= from && row.day < until);
    if (!week.length || !week.every((row) => row.result === 'DONE')) break;
    ++streak;
  }
  return streak;
}

export function weeklySummary(base: WeeklyProgress, sessions: TrainingDay[]): WeeklyProgress {
  const rows = sessions.filter((s) => base.dates.includes(s.day));
  const total = rows.length;
  const completed = rows.filter((s) => s.result === 'DONE').length;
  const upcoming = rows.filter((r) => r.day > r.today).length;
  const waiting = total - completed - upcoming;
  const ratio = total ? completed / total : null;
  return {
    ...base,
    personal: false,
    completed,
    total,
    ratio,
    percent: Math.round(100 * (ratio ?? 0)),
    empty: 'Chưa có lịch tập tuần này',
    notes: [waiting && waiting + ' ngày chưa ghi nhận', upcoming && upcoming + ' ngày sắp tới'].filter(
      (n): n is string => typeof n === 'string',
    ),
  };
}

export function checkinOptions(actor: string, from: string, days: number, subject?: string) {
  const { authEpoch, capabilityEpoch } = getAuthSessionBinding();
  const scope = { expectedAuthEpoch: authEpoch, expectedCapabilityEpoch: capabilityEpoch };
  return {
    queryKey: ['workout-checkins', actor, authEpoch, capabilityEpoch, subject ?? actor, from, days],
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const path =
        '/planner/daily-checkins?from=' +
        from +
        '&days=' +
        days +
        (subject ? '&studentId=' + encodeURIComponent(subject) : '');
      const rows = await request<TrainingDay[]>(path, { method: 'GET', signal, ...scope });
      if (!Array.isArray(rows)) throw new Error('Không thể đọc kết quả tập.');
      return rows;
    },
    gcTime: 0,
    retry: false,
    refetchInterval: 30000,
  };
}

export function useWorkoutCheckins(actor: string, day: string, enabled: boolean) {
  const client = useQueryClient();
  const binding = getAuthSessionBinding();
  const from = moment.utc(weekOf(day)[0]).subtract(21, 'days').format('YYYY-MM-DD');
  const query = useQuery({ ...checkinOptions(actor, from, 42), enabled });
  const refresh = query.refetch;
  useFocusEffect(
    useCallback(() => {
      if (enabled) void refresh({ cancelRefetch: false });
    }, [enabled, refresh]),
  );
  const pending = useRef(false);
  const mutation = useMutation({
    retry: false,
    mutationFn: ({ row, result, commandId }: { row: TrainingDay; result: Outcome; commandId: string }) =>
      request('/planner/daily-checkins', {
        method: 'POST',
        body: {
          day: row.day,
          revision: row.revision,
          result,
          commandId,
        },
        expectedAuthEpoch: binding.authEpoch,
        expectedCapabilityEpoch: binding.capabilityEpoch,
      }),
    onSettled: async () => {
      try {
        await Promise.all(['workout-checkins', 'experience'].map(resource =>
          client.invalidateQueries({
            queryKey: [resource, actor, binding.authEpoch, binding.capabilityEpoch],
          }),
        ));
      } finally {
        pending.current = false;
      }
    },
  });
  function change(row: TrainingDay, result: Outcome) {
    if (!enabled || !row.editable || row.day !== row.today || pending.current || mutation.isPending) return;
    pending.current = true;
    mutation.mutate({ row, result, commandId: createCommandKey() });
  }
  return { query, change, mutation };
}
