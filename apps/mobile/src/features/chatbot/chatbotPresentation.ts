import { ApiError } from '@/types/auth';
import { F01KnowledgeQueryResponse } from '@/types/aiKnowledge';
import { AiKnowledgeValidationError, countCodePoints } from '@/services/aiKnowledgeApi';
export function questionIssue(question: string): string | null {
  const size = countCodePoints(question.trim());
  return size < 5 ? 'Hãy nhập câu hỏi từ 5 ký tự.' : size > 1000 ? 'Câu hỏi tối đa 1.000 ký tự.' : null;
}
export function chatbotError(error: unknown): string {
  if (error instanceof AiKnowledgeValidationError) return 'Câu hỏi cần từ 5 đến 1.000 ký tự.';
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Phiên đăng nhập cần được xác thực lại. Hãy đăng nhập rồi mở lại Chatbot.';
    if (error.status === 403) return 'Bạn chưa có quyền dùng tính năng hỏi đáp này.';
    if (error.status === 429) return 'Bạn đã gửi nhiều câu hỏi. Hãy chờ trước khi tra cứu tiếp.';
    if (error.status === 0) return 'Mất kết nối. Chưa rõ máy chủ đã xử lý câu hỏi hay chưa.';
    if (error.status === 400) return 'Câu hỏi chưa hợp lệ. Hãy kiểm tra nội dung và thử lại.';
    if (error.status === 404) return 'Nội dung tham chiếu không còn khả dụng.';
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
  if (result.resultType === 'INSUFFICIENT_DATA') return { title: 'Chưa đủ cơ sở để trả lời', body: 'Chưa có đủ dữ liệu hoặc nguồn phù hợp. Hãy hỏi cụ thể hơn hoặc mở công cụ chuyên biệt từ menu.', provenance, information: false };
  if (result.resultType !== 'INFORMATION' || !result.answer?.trim()) return { title: 'Chưa có câu trả lời hợp lệ', body: 'Hệ thống chưa trả nội dung có thể hiển thị. Bạn có thể tra cứu lại bằng một lượt mới.', provenance, information: false };
  return { title: 'Trợ lý', body: result.answer, provenance, information: true };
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
