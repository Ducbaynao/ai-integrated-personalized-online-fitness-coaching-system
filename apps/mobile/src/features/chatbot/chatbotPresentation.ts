import { QaJobError, qaJobMessage } from '@/services/agentQa';
import { ApiError } from '@/types/auth';
import { AiConversationTurn, WorkflowDraftView } from '@/types/aiAgent';
import { concisePlanPrompt, graphPrompt, rangeDraftMessage, scheduleEditMessage } from './rangeClarification';
import { F01KnowledgeQueryResponse } from '@/types/aiKnowledge';
import { AiKnowledgeValidationError, countCodePoints } from '@/services/aiKnowledgeApi';
// Plan follow-ups reuse one draft. History keeps every message, but only the
// latest revision can render controls or request the current draft.
export function supersededPlanTurns(turns: readonly (AiConversationTurn | null | undefined)[]) {
  const latest = new Map<string, AiConversationTurn>();
  const superseded = new Set<AiConversationTurn>();
  for (const turn of turns) {
    const summary = turn?.workflowDraftSummary;
    if (!turn || !summary || !['PLAN_RANGE_CREATE', 'PLAN_DAY_PATCH', 'NUTRITION_MEAL_PLAN'].includes(summary.draftType)) continue;
    const previous = latest.get(summary.draftId);
    if (previous && (previous.workflowDraftSummary?.revision ?? 0) > summary.revision) {
      superseded.add(turn);
    } else {
      if (previous) superseded.add(previous);
      latest.set(summary.draftId, turn);
    }
  }
  return superseded;
}

export function processingMessage(question: string, editing: boolean, image?: 'EXERCISE' | 'INBODY' | null) {
  if (image === 'INBODY') return 'Đang đọc phiếu InBody…';
  if (image === 'EXERCISE') return 'Đang xem ảnh bài tập…';
  if (/thử lại|retry/i.test(question)) return 'Đang thử lại…';
  if (/(tạo|lập|lên|soạn|xây dựng|sắp xếp)/i.test(question)) {
    const food = /thực đơn|thuc don|kế hoạch ăn|phần ăn|lịch ăn/i.test(question);
    const workout = /giáo án|lịch tập|giao an|lich tap/i.test(question);
    if (food && workout) return 'Đang chuẩn bị lịch tập và thực đơn…';
    if (food) return 'Đang chuẩn bị thực đơn…';
    if (workout) return 'Đang tạo giáo án…';
  }
  return editing ? 'Đang cập nhật…' : 'Đang chờ kết quả...';
}

type DraftState = Pick<WorkflowDraftView, 'draftId' | 'revision' | 'status'>;

// Saving or cancelling transitions the same revision to a terminal state.
// A delayed draft read must never reactivate controls for that revision.
export function canReplaceDraft(previous: DraftState | undefined, next: DraftState) {
  if (!previous) return true;
  if (previous.draftId !== next.draftId || next.revision < previous.revision) return false;
  if (previous.status === next.status) return true;
  if (previous.status !== 'NEEDS_INPUT' && previous.status !== 'DRAFT_READY') return false;
  return next.revision > previous.revision || (next.status !== 'NEEDS_INPUT' && next.status !== 'DRAFT_READY');
}

export function currentDraft(view: WorkflowDraftView | undefined, summary: NonNullable<AiConversationTurn['workflowDraftSummary']>) {
  if (!view || !canReplaceDraft(summary, view) || view.revision < (view.latestRevision ?? view.revision)) return null;
  return view;
}

export function questionIssue(question: string): string | null {
  const size = countCodePoints(question.trim());
  return size === 0 ? 'Hãy nhập tin nhắn.' : size > 1000 ? 'Câu hỏi tối đa 1.000 ký tự.' : null;
}
export function chatbotError(error: unknown): string {
  if (error instanceof QaJobError) return qaJobMessage(error.job);
  if (error instanceof AiKnowledgeValidationError) return 'Tin nhắn cần từ 1 đến 1.000 ký tự.';
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Phiên đăng nhập cần được xác thực lại. Hãy đăng nhập rồi mở lại ChatGiHiHi.';
    if (error.status === 403) return 'Bạn không có quyền tiếp tục cuộc trò chuyện này. Hãy kiểm tra tài khoản hoặc mở cuộc trò chuyện mới.';
    if (error.status === 429) return 'Bạn đã gửi nhiều câu hỏi. Hãy chờ trước khi tra cứu tiếp.';
    if (error.status === 0) return 'Mất kết nối. Chưa rõ máy chủ đã xử lý câu hỏi hay chưa.';
    if (error.status === 400) return 'Câu hỏi chưa hợp lệ. Hãy kiểm tra nội dung và thử lại.';
    if (error.status === 404) return 'Cuộc trò chuyện không còn khả dụng hoặc bạn không có quyền truy cập.';
    if (error.status === 503) return 'Tính năng hỏi đáp hiện chưa khả dụng. Hãy thử lại sau.';
    if (error.status === 504) return 'Đã hết thời gian chờ. Máy chủ có thể vẫn đang xử lý câu hỏi.';
    return 'Chưa thể hoàn tất tra cứu. Kết quả của lượt vừa gửi chưa được xác nhận.';
  }
  return 'Đã dừng chờ kết quả hoặc hết thời gian chờ. Máy chủ có thể vẫn đang xử lý.';
}
export function answerPresentation(result: F01KnowledgeQueryResponse) {
  const simulated = result.generationMetadata?.provider?.toLowerCase() === 'simulated'
    || !!result.generationMetadata?.model?.toLowerCase().startsWith('simulated');
  const provenance = simulated ? 'Mô phỏng · Chưa phải AI thật' : result.generationMetadata?.provider ? 'Phản hồi từ dịch vụ hỏi đáp' : 'Chưa có thông tin nhà cung cấp';
  if (result.resultType === 'BLOCKED') return { title: 'Chưa thể trả lời câu hỏi này', body: 'Câu hỏi bị chặn theo chính sách của hệ thống. Hãy diễn đạt lại trong phạm vi kiến thức thể hình.', provenance, information: false };
  if (result.runStatus !== 'SUCCEEDED') return { title: 'Chưa xác nhận được câu trả lời', body: 'Lượt tra cứu chưa hoàn tất hợp lệ. Không áp dụng kết quả này.', provenance, information: false };
  if (result.resultType === 'INSUFFICIENT_DATA') return { title: 'Chưa đủ cơ sở để trả lời', body: 'Chưa có đủ dữ liệu hoặc nguồn phù hợp. Hãy hỏi cụ thể hơn hoặc gửi lại bằng câu hỏi chi tiết hơn.', provenance, information: false };
  if (result.resultType !== 'INFORMATION' || !result.answer?.trim()) return { title: 'Chưa có câu trả lời hợp lệ', body: 'Hệ thống chưa trả nội dung có thể hiển thị. Bạn có thể tra cứu lại bằng một lượt mới.', provenance, information: false };
  return { title: 'ChatGiHiHi', body: result.answer, provenance, information: true };
}
export function turnPresentation(turn: AiConversationTurn, draft?: WorkflowDraftView | null, rangeEnabled = true) {
  const provenance = 'ChatGiHiHi';
  if (!rangeEnabled && draft?.workflowType === 'PLAN_RANGE_CREATE' && draft.status === 'NEEDS_INPUT') {
    return { title: provenance, body: 'Bản nháp đang chờ bổ sung thông tin.', provenance, information: false, failed: false };
  }
  const next = scheduleEditMessage(draft) ?? graphPrompt(draft);
  if (turn.status === 'SUCCEEDED' && next) {
    return { title: provenance, body: next, provenance, information: true, failed: false };
  }
  if (turn.status === 'SUCCEEDED' && (draft?.status === 'SAVED_TO_LIBRARY' || draft?.status === 'MEAL_PLAN_SAVED')) {
    const body = draft.status === 'MEAL_PLAN_SAVED' ? 'Đã lưu thực đơn vào kho.' : 'Đã lưu giáo án vào kho.';
    return { title: provenance, body, provenance, information: true, failed: false };
  }
  if (turn.status === 'SUCCEEDED' && turn.assistantMessage?.startsWith('Đã cập nhật đề xuất')) {
    return { title: provenance, body: turn.assistantMessage, provenance, information: true, failed: false };
  }
  if (turn.status === 'SUCCEEDED' && draft?.workflowType === 'PLAN_RANGE_CREATE' &&
    (draft.status === 'DRAFT_READY' ||
      (draft.status === 'NEEDS_INPUT' &&
        (draft.clarification?.clarificationType === 'PROVIDE_RANGE_PREFERENCES' ||
          draft.missingData?.some(key => key.startsWith('WF22_')))))) {
    // A revision made from a chip can supersede the original message. Preserve the
    // server's detailed summary (including duration and nutrition caveats) only
    // for the current proposal, never for a previously answered question.
    const summary = turn.workflowDraftSummary;
    const useSummary = draft.status === 'DRAFT_READY' && summary?.status === draft.status &&
      summary.draftId === draft.draftId && summary.revision === draft.revision &&
      (!draft.latestRevision || draft.latestRevision === draft.revision) &&
      (!draft.sourceAiRunId || !turn.aiRunId || draft.sourceAiRunId === turn.aiRunId) &&
      turn.resultType !== 'CLARIFICATION_REQUIRED' && !turn.clarificationQuestion;
    const body = (useSummary && turn.assistantMessage?.trim()) || rangeDraftMessage(draft);
    return { title: 'ChatGiHiHi', body, provenance, information: true, failed: false };
  }
  if (turn.status === 'CANCELLED') {
    return {
      title: 'Đã hủy lượt trò chuyện',
      body: 'Lượt hỏi đáp này đã được đánh dấu hủy.',
      provenance,
      information: false,
      failed: false,
    };
  }
  if ((turn.status === 'FAILED' || turn.resultType === 'BLOCKED') && turn.reasonCode === 'UNVERIFIED_CITATION') {
    return {
      title: 'Chưa xác minh được nguồn tham khảo',
      body: 'Mình chưa xác minh được nguồn cho câu trả lời này. Bạn có thể hỏi cụ thể hơn hoặc thử lại sau.',
      provenance,
      information: false,
      failed: turn.status === 'FAILED',
    };
  }
  if (turn.status === 'FAILED') {
    if (turn.reasonCode === 'MEDIA_FETCH_FAILED') {
      return {
        title: 'Chưa đọc được ảnh đã gửi',
        body: 'Dịch vụ xử lý chưa lấy được ảnh từ máy chủ. Thông tin của bạn chưa được cập nhật. Bạn có thể gửi lại bằng lượt mới.',
        provenance,
        information: false,
        failed: true,
      };
    }
    if (turn.reasonCode === 'WF_FEATURE_DISABLED') {
      return {
        title: 'Tính năng hiện chưa khả dụng',
        body: 'Dịch vụ xử lý yêu cầu này đang tắt trên máy chủ. Thông tin của bạn chưa được cập nhật.',
        provenance,
        information: false,
        failed: true,
      };
    }
    if (turn.reasonCode === 'WF_PROVIDER_INVALID_OUTPUT' || turn.reasonCode === 'WF_GENERATOR_OUTPUT_INVALID' || turn.reasonCode === 'WF_BUDGET_EXCEEDED') {
      return { title: 'Chưa thể tạo giáo án', body: 'Bạn có thể thử lại với thông tin đã nhập.',
        provenance, information: false, failed: true };
    }
    const body = turn.reasonCode === 'TIMEOUT' || turn.reasonCode === 'WF_PROVIDER_TIMEOUT'
      ? 'Hết thời gian xử lý yêu cầu. Bạn có thể thử gửi lại bằng lượt mới.'
      : turn.reasonCode === 'PROVIDER_ERROR' || turn.reasonCode === 'WF_PROVIDER_ERROR'
        ? 'Dịch vụ AI hiện đang bận hoặc gặp gián đoạn. Vui lòng thử lại sau.'
        : 'Mình chưa nhận được kết quả. Bạn có thể thử lại.';
    return { title: 'Chưa xác nhận được câu trả lời', body, provenance, information: false, failed: true };
  }
  if (turn.resultType === 'BLOCKED') {
    const code = turn.reasonCode ?? '';
    if (code === 'RULE_BLOCKED' || code === 'POLICY_GUARDRAIL_TRIGGERED') {
      return {
        title: 'Chưa thể trả lời câu hỏi này',
        body: turn.assistantMessage?.trim()
          || 'Câu hỏi bị chặn theo chính sách an toàn của hệ thống. Hãy diễn đạt lại trong phạm vi kiến thức thể hình.',
        provenance,
        information: false,
        failed: false,
      };
    }
    if (code === 'WF_FEATURE_DISABLED') {
      return {
        title: 'Tính năng hiện đang tắt',
        body: turn.assistantMessage?.trim() || 'Tính năng này hiện đang tắt trên máy chủ.',
        provenance,
        information: false,
        failed: false,
      };
    }
    if (code === 'WF_COACHING_AUTHORITY_DENIED' || code === 'WF_ACCESS_DENIED' || code === 'TOOL_ACCESS_DENIED') {
      return {
        title: 'Không có quyền thao tác',
        body: turn.assistantMessage?.trim() || 'Bạn chưa có quyền thực hiện thao tác này.',
        provenance,
        information: false,
        failed: false,
      };
    }
    return {
      title: 'Chưa thể xác nhận phản hồi',
      body: turn.assistantMessage?.trim()
        || 'Hệ thống chưa đủ dữ liệu xác thực để trả lời yêu cầu này. Bạn có thể hỏi rõ hơn hoặc nêu cụ thể bài tập/ngày tập.',
      provenance,
      information: false,
      failed: false,
    };
  }
  const plan = turn.workflowDraftSummary?.draftType;
  if (!draft && turn.status === 'SUCCEEDED' && turn.resultType !== 'INSUFFICIENT_DATA' &&
      (plan === 'PLAN_RANGE_CREATE' || plan === 'NUTRITION_MEAL_PLAN')) {
    const message = turn.clarificationQuestion?.trim() || turn.assistantMessage?.trim();
    const body = message && concisePlanPrompt(message);
    if (body && body !== message) {
      return { title: provenance, body, provenance, information: true, failed: false };
    }
  }
  if (turn.resultType === 'CLARIFICATION_REQUIRED') {
    return {
      title: 'ChatGiHiHi',
      body: turn.clarificationQuestion?.trim() || turn.assistantMessage?.trim()
        || 'Bạn có thể nói rõ hơn để ChatGiHiHi hỗ trợ chính xác hơn không?',
      provenance,
      information: true,
      failed: false,
    };
  }
  if (turn.resultType === 'INSUFFICIENT_DATA') {
    return {
      title: 'Chưa đủ cơ sở để trả lời',
      body: turn.assistantMessage?.trim() || 'Chưa đủ dữ liệu hoặc bằng chứng hợp lệ để kết luận.',
      provenance,
      information: false,
      failed: false,
    };
  }
  if (turn.resultType === 'PROPOSAL_DRAFT') {
    return {
      title: 'ChatGiHiHi',
      body: turn.assistantMessage?.trim() || turn.proposalDraft?.summary || 'Đã tạo đề xuất.',
      provenance,
      information: true,
      failed: false,
    };
  }
  if (turn.resultType === 'INFORMATION' && turn.assistantMessage?.trim()) {
    return {
      title: 'ChatGiHiHi',
      body: turn.assistantMessage,
      provenance,
      information: true,
      failed: false,
    };
  }
  return {
    title: 'Chưa có câu trả lời hợp lệ',
    body: 'Hệ thống chưa trả nội dung có thể hiển thị. Bạn có thể tra cứu lại bằng một lượt mới.',
    provenance,
    information: false,
    failed: false,
  };
}
export function safeSourceUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value); const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.username || url.password || url.port && url.port !== '443'
      || !host.includes('.') || host.endsWith('.local') || host.endsWith('.internal') || host === 'localhost'
      || /^\d+(?:\.\d+){3}$/.test(host) || host.includes(':')) return null;
    return url.href;
  } catch { return null; }
}
