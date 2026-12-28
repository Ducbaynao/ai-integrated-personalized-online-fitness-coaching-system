import { canReplaceDraft, currentDraft, turnPresentation, processingMessage, supersededPlanTurns } from '@/features/chatbot/chatbotPresentation';
import type { AiConversationTurn, WorkflowDraftView } from '@/types/aiAgent';

const summary = { draftId: 'plan', status: 'NEEDS_INPUT', draftType: 'PLAN_RANGE_CREATE', revision: 3 } as const;
const draft = { ...summary, latestRevision: 3 } as unknown as WorkflowDraftView;

test('a failed citation check explains the missing source without revealing the rejected answer', () => {
  const presentation = turnPresentation({
    status: 'FAILED', reasonCode: 'UNVERIFIED_CITATION', assistantMessage: 'Rejected content',
  } as AiConversationTurn);
  expect(presentation.body).toContain('chưa xác minh được nguồn');
  expect(presentation.body).not.toContain('Rejected content');
  expect(presentation).toMatchObject({ failed: true, information: false });
});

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

test('saving consumes the current revision and prevents stale forms from reopening', () => {
  const saved = { ...draft, status: 'SAVED_TO_LIBRARY' as const };
  expect(currentDraft(saved, summary)).toBe(saved);
  expect(currentDraft(draft, { ...summary, status: 'SAVED_TO_LIBRARY' })).toBeNull();
  expect(canReplaceDraft(saved, draft)).toBe(false);
  expect(canReplaceDraft({ ...saved, status: 'CANCELLED' }, draft)).toBe(false);
});

test('shows context-specific status and retains warnings from the same draft revision', () => {
  expect(processingMessage('Lên thực đơn cho mình trong 7 ngày', false)).toBe('Đang chuẩn bị thực đơn…');
  expect(processingMessage('Tạo lịch tập và thực đơn', false)).toBe('Đang chuẩn bị lịch tập và thực đơn…');
  expect(processingMessage('', false, 'INBODY')).toBe('Đang đọc phiếu InBody…');
  const turn = { workflowDraftSummary: { ...summary, status: 'DRAFT_READY' }, status: 'SUCCEEDED',
    resultType: 'PROPOSAL_DRAFT', assistantMessage: 'Các buổi chỉ đạt 20–30 phút so với 45 phút bạn chọn.' } as AiConversationTurn;
  const ready = { ...draft, workflowType: 'PLAN_RANGE_CREATE' as const, status: 'DRAFT_READY' as const, payload: {} };
  expect(turnPresentation(turn, ready).body).toEqual(turn.assistantMessage);
  expect(turnPresentation(turn, { ...ready, revision: 4, latestRevision: 4 }).body).not.toContain('20–30');
});

test.each([
  ['ASK_GOAL', 'Mình sẽ lên cả lịch tập và thực đơn. Bạn muốn tăng cơ, giảm mỡ, giữ cân hay có mục tiêu khác?',
    'Mình sẽ lên cả lịch tập và thực đơn. Mục tiêu của bạn là gì?'],
  ['ASK_WORKOUT', 'Bạn muốn tập mấy buổi mỗi tuần, mỗi buổi bao nhiêu phút? Bạn có dụng cụ tập nào?',
    'Bạn muốn tập mấy buổi mỗi tuần, mỗi buổi bao lâu?'],
] as const)('keeps %s wording when another turn supersedes the draft', (graphAction, message, expected) => {
  const turn = { workflowDraftSummary: summary, status: 'SUCCEEDED', resultType: 'CLARIFICATION_REQUIRED',
    clarificationQuestion: message, assistantMessage: message } as AiConversationTurn;
  const current = { ...draft, workflowType: 'PLAN_RANGE_CREATE' as const, payload: {},
    clarification: { graphAction, message, clarificationType: 'PROVIDE_RANGE_PREFERENCES' } };
  expect(turnPresentation(turn, current).body).toBe(expected);
  expect(turnPresentation(turn, null).body).toBe(expected);
});
