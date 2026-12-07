import { ApiError } from '@/types/auth';
import { AiConversationTurn } from '@/types/aiAgent';
import { F01KnowledgeQueryResponse } from '@/types/aiKnowledge';
import { AiKnowledgeValidationError, countCodePoints } from '@/services/aiKnowledgeApi';
export function questionIssue(question: string): string | null {
  const size = countCodePoints(question.trim());
  return size < 5 ? 'Hãy nhập câu hỏi từ 5 ký tự.' : size > 1000 ? 'Câu hỏi tối đa 1.000 ký tự.' : null;
}
export function chatbotError(error: unknown): string {
  if (error instanceof AiKnowledgeValidationError) return 'Câu hỏi cần từ 5 đến 1.000 ký tự.';
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Phiên đăng nhập cần được xác thực lại. Hãy đăng nhập rồi mở lại ChatGiHiHi.';
    if (error.status === 403) return 'Bạn chưa có quyền dùng tính năng hỏi đáp này.';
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
export function turnPresentation(turn: AiConversationTurn) {
  const provenance = 'ChatGiHiHi';
  if (turn.status === 'CANCELLED') {
    return {
      title: 'Đã hủy lượt trò chuyện',
      body: 'Lượt hỏi đáp này đã được đánh dấu hủy.',
      provenance,
      information: false,
      failed: false,
    };
  }
  if (turn.status === 'FAILED') {
    const body = turn.reasonCode === 'TIMEOUT'
      ? 'Hết thời gian xử lý yêu cầu. Bạn có thể thử gửi lại bằng lượt mới.'
      : turn.reasonCode === 'PROVIDER_ERROR'
        ? 'Dịch vụ AI hiện đang bận hoặc gặp gián đoạn. Vui lòng thử lại sau.'
        : 'Lượt tra cứu chưa hoàn tất hợp lệ. Bạn có thể thử lại.';
    return { title: 'Chưa xác nhận được câu trả lời', body, provenance, information: false, failed: true };
  }
  if (turn.resultType === 'BLOCKED') {
    return {
      title: 'Chưa thể trả lời câu hỏi này',
      body: turn.assistantMessage?.trim()
        || 'Câu hỏi bị chặn theo chính sách an toàn của hệ thống. Hãy diễn đạt lại trong phạm vi kiến thức thể hình.',
      provenance,
      information: false,
      failed: false,
    };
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
      body: 'Chưa có đủ dữ liệu hoặc nguồn phù hợp. Hãy hỏi cụ thể hơn để được hỗ trợ chính xác.',
      provenance,
      information: false,
      failed: false,
    };
  }
  if (turn.resultType === 'PROPOSAL_DRAFT') {
    return {
      title: 'ChatGiHiHi',
      body: turn.assistantMessage?.trim() || turn.proposalDraft?.summary || 'Đã tạo bản nháp gợi ý.',
      provenance: 'ChatGiHiHi · Bản nháp cần bạn xác nhận',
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
