import { emptyPlannerDay, plannerDraftKey, rebasePlannerPreview, validatePlannerDay } from '@/features/daily-diary/plannerDraft';
import { conversationRelationship } from '@/features/chat/chatParticipants';
import { ChatConversation } from '@/services/chatApi';
import { CoachingRelationship } from '@/types/coaching';

it('isolates draft identity across actor, capability, session and recipient changes', () => {
  const key = plannerDraftKey('actor', 'TRAINER', 1, 2, 'student', '2026-12-01');
  expect(new Set([key, plannerDraftKey('other', 'TRAINER', 1, 2, 'student', '2026-12-01'), plannerDraftKey('actor', 'STUDENT', 1, 2, 'student', '2026-12-01'), plannerDraftKey('actor', 'TRAINER', 2, 2, 'student', '2026-12-01'), plannerDraftKey('actor', 'TRAINER', 1, 3, 'student', '2026-12-01'), plannerDraftKey('actor', 'TRAINER', 1, 2, 'other', '2026-12-01')]).size).toBe(6);
});
it('rebases only a deep snapshot, preserving gaps across month/year boundaries', () => {
  const source = { '2026-12-30': { ...emptyPlannerDay(), title: 'A' }, '2027-01-02': { ...emptyPlannerDay(), title: 'B' } };
  const result = rebasePlannerPreview(source, '2028-02-27');
  expect(Object.keys(result)).toEqual(['2028-02-27', '2028-03-01']);
  result['2028-02-27'].meals[0].food = 'Thay đổi bản xem thử';
  expect(source['2026-12-30'].meals[0].food).toBe('');
  expect(() => rebasePlannerPreview(source, '2026-02-30')).toThrow();
});
it('keeps unknown load and kcal blank while rejecting invalid prescriptions and times', () => {
  const day = { ...emptyPlannerDay(), title: 'A', exercises: [{ id: 'catalog-exercise', name: 'Bài tập', sets: '3', count: '8', kind: 'reps' as const, load: '' }] };
  expect(validatePlannerDay(day)).toBeNull();
  expect(validatePlannerDay({ ...day, workoutTime: '24:01' })).not.toBeNull();
  expect(validatePlannerDay({ ...day, exercises: [{ ...day.exercises[0], sets: '1.5' }] })).not.toBeNull();
});
it('resolves a chat name only through the exact authorized participants, never another student or actor', () => {
  const row = { studentId: 'student', trainerId: 'trainer' } as ChatConversation;
  const relation = { studentId: 'student', trainerId: 'trainer', counterparty: { userId: 'student', displayName: 'An' } } as CoachingRelationship;
  expect(conversationRelationship(row, [relation], 'trainer', 'TRAINER')).toBe(relation);
  expect(conversationRelationship(row, [relation], 'other', 'TRAINER')).toBeUndefined();
  expect(conversationRelationship({ ...row, studentId: 'different' }, [relation], 'trainer', 'TRAINER')).toBeUndefined();
  expect(conversationRelationship(row, [{ ...relation, counterparty: { userId: 'wrong', displayName: 'An' } }], 'trainer', 'TRAINER')).toBeUndefined();
});
