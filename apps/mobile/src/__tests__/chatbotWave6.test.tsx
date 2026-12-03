import React from 'react';
import renderer from 'react-test-renderer';
import { Platform } from 'react-native';
import { StudentChatbotTabScreen } from '@/features/daily-diary/StudentChatbotTabScreen';
import { ChatbotSessionProvider } from '@/features/chatbot/ChatbotSession';
import { useAuth } from '@/features/auth/AuthContext';
import { aiKnowledgeApi } from '@/services/aiKnowledgeApi';
import { F01KnowledgeQueryResponse } from '@/types/aiKnowledge';
import { invalidateAuthSession } from '@/services/apiClient';
import { ApiError } from '@/types/auth';
import { lightSemanticColors } from '@/design-system/tokens/colors';
import { answerPresentation, chatbotError, questionIssue, safeSourceUrl } from '@/features/chatbot/chatbotPresentation';
const mockPush = jest.fn();
jest.mock('expo-router', () => { const React = jest.requireActual('react'); return { useRouter: () => ({ push: mockPush }), useFocusEffect: (callback: () => (() => void)) => React.useEffect(callback, [callback]) }; });
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/services/aiKnowledgeApi', () => { const original = jest.requireActual('@/services/aiKnowledgeApi'); return { ...original, aiKnowledgeApi: { ...original.aiKnowledgeApi, queryKnowledge: jest.fn() } }; });
const result: F01KnowledgeQueryResponse = { runId: 'internal-run', runStatus: 'SUCCEEDED', resultType: 'INFORMATION', answer: 'Câu trả lời kiểm tra từ phản hồi API.', asOf: '2026-11-29T00:00:00Z', generationMetadata: { provider: 'simulated', model: 'simulated-f01-v1' }, citations: [] };
const settle = () => renderer.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
function Harness({ visible = true, owner = 'student' }: { visible?: boolean; owner?: string }) { return <ChatbotSessionProvider key={owner}>{visible ? <StudentChatbotTabScreen /> : null}</ChatbotSessionProvider>; }
describe('Chatbot frontend scope and honest single-turn requests', () => {
  let tree: renderer.ReactTestRenderer;
  beforeEach(() => { jest.clearAllMocks(); (useAuth as jest.Mock).mockReturnValue({ status: 'AUTHENTICATED', user: { id: 'student', capabilities: { hasStudentProfile: true } }, activeCapability: 'STUDENT' }); (aiKnowledgeApi.queryKnowledge as jest.Mock).mockResolvedValue(result); renderer.act(() => { tree = renderer.create(<Harness />); }); });
  afterEach(() => renderer.act(() => tree.unmount()));
  const draft = (text: string) => renderer.act(() => tree.root.findByProps({ testID: 'chatbot-draft' }).props.onChangeText(text));
  const send = () => tree.root.findByProps({ testID: 'chatbot-send' }).props.onPress;
  it('supports a Trainer-only session for general knowledge without adding Student context or logging links', async () => {
    (useAuth as jest.Mock).mockReturnValue({ status: 'AUTHENTICATED', activeCapability: 'TRAINER', user: { id: 'trainer', capabilities: { hasTrainerProfile: true, hasStudentProfile: false } } });
    renderer.act(() => tree.update(<Harness owner="trainer" />));
    draft('Nguyên tắc khởi động trước khi tập');
    renderer.act(() => send()()); await settle();
    expect(aiKnowledgeApi.queryKnowledge).toHaveBeenCalledWith(expect.objectContaining({ includePersonalContext: false }), expect.any(Object));
    renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Mở menu chatbot' }).props.onPress());
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Mở phân tích món ăn bằng văn bản' })).toHaveLength(0);
  });
  it('never sends on mount or suggestion click; uses only a general question and blocks double submit', async () => {
    expect(aiKnowledgeApi.queryKnowledge).not.toHaveBeenCalled();
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-suggestion-0' }).props.onPress());
    expect(aiKnowledgeApi.queryKnowledge).not.toHaveBeenCalled();
    const submit = send(); renderer.act(() => { submit(); submit(); }); await settle();
    expect(aiKnowledgeApi.queryKnowledge).toHaveBeenCalledTimes(1);
    const [body, options] = (aiKnowledgeApi.queryKnowledge as jest.Mock).mock.calls[0];
    expect(Object.keys(body).sort()).toEqual(['correlationId','includePersonalContext','language','question']); expect(body.includePersonalContext).toBe(false); expect(options.retryOn401).toBe(false); expect(options.scope.shouldContinue()).toBe(true);
    expect(JSON.stringify(tree.toJSON())).toContain('Mô phỏng · Chưa phải AI thật'); expect(JSON.stringify(tree.toJSON())).not.toContain('internal-run');
  });
  it('preserves draft on ambiguous failure and confirms a genuinely new request instead of pretending idempotency', async () => {
    (aiKnowledgeApi.queryKnowledge as jest.Mock).mockRejectedValueOnce(new ApiError(0, 'secret diagnostic')).mockResolvedValueOnce(result);
    draft('Một câu hỏi kiểm tra'); renderer.act(() => send()()); await settle();
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe('Một câu hỏi kiểm tra'); expect(JSON.stringify(tree.toJSON())).not.toContain('secret diagnostic');
    renderer.act(() => send()()); expect(aiKnowledgeApi.queryKnowledge).toHaveBeenCalledTimes(1);
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-confirm' }).props.onPress()); await settle();
    expect(aiKnowledgeApi.queryKnowledge).toHaveBeenCalledTimes(2);
    const calls = (aiKnowledgeApi.queryKnowledge as jest.Mock).mock.calls; expect(calls[1][0].correlationId).not.toBe(calls[0][0].correlationId);
  });
  it('stops waiting, ignores late result and never resubmits just by leaving and reopening the tab', async () => {
    let finish!: (value: unknown) => void; (aiKnowledgeApi.queryKnowledge as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    draft('Câu hỏi đang chờ'); renderer.act(() => send()()); await settle();
    const options = (aiKnowledgeApi.queryKnowledge as jest.Mock).mock.calls[0][1];
    renderer.act(() => tree.update(<Harness visible={false} />)); expect(options.signal.aborted).toBe(true); expect(options.scope.shouldContinue()).toBe(false);
    finish(result); await settle(); renderer.act(() => tree.update(<Harness />));
    expect(aiKnowledgeApi.queryKnowledge).toHaveBeenCalledTimes(1); expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe('Câu hỏi đang chờ'); expect(JSON.stringify(tree.toJSON())).not.toContain(result.answer);
  });
  it('clears session memory when provider owner changes and rejects retained callbacks', async () => {
    draft('Bản nháp riêng của phiên trước'); const previous = send();
    renderer.act(() => tree.update(<Harness owner="new-session-same-account" />));
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe(''); renderer.act(() => previous()); await settle(); expect(aiKnowledgeApi.queryKnowledge).not.toHaveBeenCalled();
  });
  it('new conversation confirmation invalidates pending result without claiming server cancellation', async () => {
    let finish!: (value: unknown) => void; (aiKnowledgeApi.queryKnowledge as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    draft('Câu hỏi trước cuộc trò chuyện mới'); renderer.act(() => send()()); await settle();
    renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Cuộc trò chuyện mới' }).props.onPress());
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-confirm' }).props.onPress()); finish(result); await settle();
    expect(JSON.stringify(tree.toJSON())).not.toContain(result.answer); expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe(''); expect(tree.root.findByProps({ testID: 'chatbot-suggestion-0' })).toBeTruthy();
  });
  it('retains draft for a failed AI run even when HTTP completed and ignores callbacks after same-account re-login', async () => {
    (aiKnowledgeApi.queryKnowledge as jest.Mock).mockResolvedValueOnce({ ...result, runStatus: 'FAILED', error: { message: 'SECRET backend diagnostic' } });
    draft('Giữ câu hỏi khi lượt AI thất bại'); renderer.act(() => send()()); await settle();
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe('Giữ câu hỏi khi lượt AI thất bại'); expect(JSON.stringify(tree.toJSON())).not.toContain('SECRET');
    const previous = send(); invalidateAuthSession(); renderer.act(() => previous()); await settle(); expect(aiKnowledgeApi.queryKnowledge).toHaveBeenCalledTimes(1);
  });
  it('does not force scrolling when reading above and offers an explicit new-message action', async () => {
    let finish!: (value: unknown) => void; (aiKnowledgeApi.queryKnowledge as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    draft('Kiểm tra giữ vị trí đọc'); renderer.act(() => send()());
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-messages' }).props.onScroll({ nativeEvent: { contentOffset: { y: 0 }, layoutMeasurement: { height: 200 }, contentSize: { height: 1000 } } }));
    finish(result); await settle(); renderer.act(() => tree.root.findByProps({ testID: 'chatbot-messages' }).props.onContentSizeChange());
    expect(tree.root.findByProps({ accessibilityLabel: 'Đi tới tin mới' })).toBeTruthy();
  });
  it('respects server retry-after without automatically replaying the request', async () => {
    jest.useFakeTimers();
    try {
      (aiKnowledgeApi.queryKnowledge as jest.Mock).mockRejectedValueOnce(new ApiError(429, 'SECRET', undefined, undefined, 1));
      draft('Câu hỏi kiểm tra giới hạn'); await renderer.act(async () => { send()(); await Promise.resolve(); await Promise.resolve(); });
      expect(tree.root.findByProps({ testID: 'chatbot-send' }).props.disabled).toBe(true);
      renderer.act(() => send()()); expect(aiKnowledgeApi.queryKnowledge).toHaveBeenCalledTimes(1);
      renderer.act(() => jest.advanceTimersByTime(1000)); expect(tree.root.findByProps({ testID: 'chatbot-send' }).props.disabled).toBe(false); expect(aiKnowledgeApi.queryKnowledge).toHaveBeenCalledTimes(1);
    } finally { jest.useRealTimers(); }
  });
  it('sends on web Enter only, preserving Shift+Enter and IME composition', async () => {
    const original = Platform.OS; (Platform as any).OS = 'web';
    try {
      draft('Câu hỏi bằng bàn phím'); const key = tree.root.findByProps({ testID: 'chatbot-draft' }).props.onKeyPress; const preventDefault = jest.fn();
      renderer.act(() => { key({ nativeEvent: { key: 'Enter', shiftKey: true }, preventDefault }); key({ nativeEvent: { key: 'Enter', isComposing: true }, preventDefault }); });
      expect(preventDefault).not.toHaveBeenCalled(); expect(aiKnowledgeApi.queryKnowledge).not.toHaveBeenCalled();
      renderer.act(() => key({ nativeEvent: { key: 'Enter' }, preventDefault })); await settle(); expect(preventDefault).toHaveBeenCalledTimes(1); expect(aiKnowledgeApi.queryKnowledge).toHaveBeenCalledTimes(1);
    } finally { (Platform as any).OS = original; }
  });
  it('opens the existing Student image conversation without sending or uploading from the knowledge tab', () => {
    renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Mở hội thoại AI và gửi ảnh' }).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/ai-knowledge/conversation');
    expect(aiKnowledgeApi.queryKnowledge).not.toHaveBeenCalled();
  });
  it('keeps file attachment unavailable for a Trainer-only session without selecting a Student', () => {
    (useAuth as jest.Mock).mockReturnValue({ status: 'AUTHENTICATED', user: { id: 'trainer', capabilities: { hasTrainerProfile: true } }, activeCapability: 'TRAINER' });
    renderer.act(() => tree.update(<Harness owner="trainer-session" />));
    renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Khả năng đính kèm tệp' }).props.onPress());
    expect(JSON.stringify(tree.toJSON())).toContain('Chưa chọn hoặc tải tệp nào'); renderer.act(() => send()()); expect(aiKnowledgeApi.queryKnowledge).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });
  it('resets multiline composer height to 44 once draft clears and matches active send styling', async () => {
    expect(tree.root.findByProps({ testID: 'chatbot-send' }).props.iconColor).toBe(lightSemanticColors.primary);
    draft('Dòng một\nDòng hai\nDòng ba');
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-draft' }).props.onContentSizeChange({ nativeEvent: { contentSize: { height: 96 } } }));
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.style).toEqual(expect.arrayContaining([expect.objectContaining({ height: 96 })]));
    expect(tree.root.findByProps({ testID: 'chatbot-send' }).props.iconColor).toBe(lightSemanticColors.textOnPrimary);
    renderer.act(() => send()()); await settle();
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.style).toEqual(expect.arrayContaining([expect.objectContaining({ height: 44 })]));
  });
});
describe('Chatbot presentation uses contract states and fixed errors', () => {
  it('validates Unicode code points and blocks malformed/sensitive source URLs', () => {
    expect(questionIssue('abcd')).not.toBeNull(); expect(questionIssue('🏋'.repeat(1000))).toBeNull(); expect(questionIssue('a'.repeat(1001))).not.toBeNull();
    for (const value of ['javascript:alert(1)','http://who.int','https://secret@who.int','https://127.0.0.1/private','https://service.internal','docs/private.md']) expect(safeSourceUrl(value)).toBeNull();
    expect(safeSourceUrl('https://www.who.int/example')).toBe('https://www.who.int/example');
  });
  it('does not display an unvalidated answer for insufficient, blocked or failed results', () => {
    expect(answerPresentation({ ...result, resultType: 'INSUFFICIENT_DATA' }).body).not.toBe(result.answer);
    expect(answerPresentation({ ...result, resultType: 'BLOCKED' }).information).toBe(false);
    expect(answerPresentation({ ...result, runStatus: 'FAILED' }).information).toBe(false);
    for (const status of [0,400,401,403,404,429,500,502,503,504]) expect(chatbotError(new ApiError(status, 'SECRET UUID stack trace'))).not.toContain('SECRET');
  });
});
