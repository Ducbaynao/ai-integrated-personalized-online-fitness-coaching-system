import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useAuth } from '@/features/auth/AuthContext';
import { getTodayInTimezone, resolveDiaryTimezone } from './dailyDiaryCalendar';
import type { PlannerDayDraft } from './plannerDraft';

export type PlannerBrowseMonth = { year: number; month: number };

export type PlannerSessionValue = {
  drafts: Record<string, PlannerDayDraft>;
  setDrafts: React.Dispatch<React.SetStateAction<Record<string, PlannerDayDraft>>>;
  browse: PlannerBrowseMonth;
  setBrowse: React.Dispatch<React.SetStateAction<PlannerBrowseMonth>>;
  relationshipId: string | null;
  setRelationshipId: React.Dispatch<React.SetStateAction<string | null>>;
  subject: string;
  setSubject: React.Dispatch<React.SetStateAction<string>>;
  appliedAt?: number;
  selectedDay: string | null;
  setSelectedDay: React.Dispatch<React.SetStateAction<string | null>>;
  editing: boolean;
  setEditing: React.Dispatch<React.SetStateAction<boolean>>;
  applyCompleted: (month: string, affectedMonths?: string[], appliedStartDate?: string, endExclusive?: string, focus?: string) => void;
};

const PlannerSessionContext = createContext<PlannerSessionValue | null>(null);

/** Owned by authenticated app layout; preserves planner drafts across stack navigation without persisting them. */
export function PlannerSessionProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [drafts, setDrafts] = useState<Record<string, PlannerDayDraft>>({});
  const [browse, setBrowse] = useState<PlannerBrowseMonth>(() => {
    const today = getTodayInTimezone(resolveDiaryTimezone(user?.timezone));
    return { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 };
  });
  const [relationshipId, setRelationshipId] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const [appliedAt, setAppliedAt] = useState(0);
  React.useEffect(() => {
    if (!appliedAt) return;
    const timer = setTimeout(() => setAppliedAt(0), 2600);
    return () => clearTimeout(timer);
  }, [appliedAt]);
  const applyCompleted = useCallback((month: string, affectedMonths?: string[], start?: string, endExclusive?: string, focus?: string) => {
    const prefixes = (affectedMonths && affectedMonths.length ? affectedMonths : [month]).map(item => `${item}-`);
    setDrafts((previous) =>
      Object.fromEntries(
        Object.entries(previous).filter(([key]) => {
          const [actor, , , , recipient, dayKey] = JSON.parse(key) as string[];
          if (start && endExclusive) return actor !== user?.id || recipient !== actor || dayKey < start || dayKey >= endExclusive;
          return !prefixes.some(prefix => dayKey.startsWith(prefix)) && !dayKey.startsWith(month);
        })
      )
    );
    setBrowse({ year: Number(month.slice(0, 4)), month: Number(month.slice(5, 7)) - 1 });
    setSelectedDay(focus ?? null);
    setAppliedAt(Date.now());
    setEditing(false);
  }, [user?.id]);

  const value = useMemo<PlannerSessionValue>(
    () => ({
      drafts,
      setDrafts,
      browse,
      setBrowse,
      relationshipId,
      setRelationshipId,
      subject,
      setSubject,
      selectedDay, appliedAt,
      setSelectedDay,
      editing,
      setEditing,
      applyCompleted,
    }),
    [drafts, browse, relationshipId, subject, selectedDay, appliedAt, editing, applyCompleted]
  );

  return <PlannerSessionContext.Provider value={value}>{children}</PlannerSessionContext.Provider>;
}

export function usePlannerSession(): PlannerSessionValue | null {
  return useContext(PlannerSessionContext);
}
