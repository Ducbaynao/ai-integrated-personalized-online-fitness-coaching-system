import { currentDraft, processingMessage, supersededPlanTurns } from '@/features/chatbot/chatbotPresentation';
import type { AiConversationTurn, WorkflowDraftView } from '@/types/aiAgent';

const summary = { draftId: 'plan', status: 'NEEDS_INPUT', draftType: 'PLAN_RANGE_CREATE', revision: 3 } as const;
const draft = { ...summary, latestRevision: 3 } as unknown as WorkflowDraftView;

test('blocks stale forms during refresh and accepts authoritative later revisions', () => {
  expect(currentDraft({ ...draft, revision: 2 }, summary)).toBeNull();
  expect(currentDraft({ ...draft, latestRevision: 4 }, summary)).toBeNull();
  expect(currentDraft({ ...draft, draftId: 'other' }, summary)).toBeNull();
  expect(currentDraft(draft, summary)).toBe(draft);
  const later = { ...draft, revision: 4, latestRevision: 4 };
  expect(currentDraft(later, summary)).toBe(later);
});

test('one actionable turn per draft even with out-of-order replay', () => {
  const turn = (revision: number, draftId = 'plan') =>
    ({ workflowDraftSummary: { ...summary, draftId, revision } } as AiConversationTurn);
  const a = turn(3), b = turn(2), c = turn(3), other = turn(1, 'other');
  expect(supersededPlanTurns([a, b, other, c])).toEqual(new Set([a, b]));
});

test('labels the active operation', () => {
  expect(processingMessage('Tạo giáo án 8 ngày', false)).toBe('Đang tạo giáo án…');
  expect(processingMessage('Đổi bữa tối', true)).toBe('Đang cập nhật…');
  expect(processingMessage('Thử lại phần ăn', true)).toBe('Đang thử lại…');
});
