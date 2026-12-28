import React from 'react';
import renderer from 'react-test-renderer';
import { Platform, Text } from 'react-native';
import { StudentChatbotTabScreen } from '@/features/daily-diary/StudentChatbotTabScreen';
import ChatbotRoute from '@/app/(app)/(tabs)/chatbot';
import { ChatbotSessionProvider } from '@/features/chatbot/ChatbotSession';
import { ChatAnswer } from '@/features/chatbot/ChatAnswer';
import { StudentBottomNav } from '@/design-system/components/StudentBottomNav';
import { useAuth } from '@/features/auth/AuthContext';
import { aiAgentApi } from '@/services/aiAgentApi';
import { AiConversationDetail, AiConversationPage, AiConversationSummary, AiConversationTurn } from '@/types/aiAgent';
import { F01KnowledgeQueryResponse } from '@/types/aiKnowledge';
import { invalidateAuthSession } from '@/services/apiClient';
import { ApiError } from '@/types/auth';
import { lightSemanticColors } from '@/design-system/tokens/colors';
import * as ImagePicker from 'expo-image-picker';
import { ChatCaptureModal } from '@/features/chat/ChatCapture';
import { prepareMediaPickerAssets } from '@/features/chat/InlinePhotoPicker';
import { usesChatSystemPhotoPicker } from '@/features/chat/chatPhotoEnvironment';
import {
  answerPresentation,
  chatbotError,
  questionIssue,
  safeSourceUrl,
  turnPresentation,
} from '@/features/chatbot/chatbotPresentation';

const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    useRouter: () => ({ push: mockPush }),
    useFocusEffect: (callback: () => () => void) => React.useEffect(callback, [callback]),
  };
});
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('@/features/chat/chatPhotoEnvironment', () => ({
  usesChatSystemPhotoPicker: jest.fn(() => true),
}));
jest.mock('@/features/chat/InlinePhotoPicker', () => ({
  prepareMediaPickerAssets: jest.fn(),
}));
jest.mock('@/features/chat/ChatCapture', () => {
  const React = jest.requireActual('react');
  const { View, Text, Pressable } = jest.requireActual('react-native');
  return {
    ChatCaptureModal: jest.fn(
      ({
        visible,
        error,
        onClose,
        onSend,
      }: {
        visible: boolean;
        error?: string;
        onClose: () => void;
        onSend: (draft: unknown) => Promise<boolean>;
      }) =>
        visible
          ? React.createElement(
              View,
              { testID: 'mock-chatbot-capture-modal' },
              error ? React.createElement(Text, { testID: 'mock-capture-error' }, error) : null,
              React.createElement(Pressable, { testID: 'mock-capture-close', onPress: onClose }),
              React.createElement(Pressable, {
                testID: 'mock-capture-send',
                onPress: () =>
                  onSend({
                    uri: 'file:///camera-squat.jpg',
                    name: 'camera-squat.jpg',
                    mime: 'image/jpeg',
                    sizeBytes: 2048,
                    width: 800,
                    height: 600,
                    cleanup: jest.fn(),
                  }),
              }),
            )
          : null,
    ),
  };
});
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/services/aiAgentApi', () => {
  const original = jest.requireActual('@/services/aiAgentApi');
  return {
    ...original,
    aiAgentApi: {
      ...original.aiAgentApi,
      createConversation: jest.fn(),
      listConversationsPage: jest.fn(),
      getConversation: jest.fn(),
      sendTurn: jest.fn(),
      cancelTurn: jest.fn(),
      uploadExerciseImage: jest.fn(),
      uploadInbodyImage: jest.fn(),
      getWorkflowCapabilities: jest.fn(),
    },
  };
});

const legacyResult: F01KnowledgeQueryResponse = {
  runId: 'internal-run',
  runStatus: 'SUCCEEDED',
  resultType: 'INFORMATION',
  answer: 'Câu trả lời kiểm tra từ phản hồi API.',
  asOf: '2026-11-29T00:00:00Z',
  generationMetadata: { provider: 'simulated', model: 'simulated-f01-v1' },
  citations: [],
};

const makeSummary = (
  conversationId: string,
  title: string,
  updatedAt: string,
  subjectId: string | null = 'student',
): AiConversationSummary => ({
  conversationId,
  actorRole: 'STUDENT',
  subjectId,
  title,
  status: 'ACTIVE',
  updatedAt,
});

const makeTurn = (
  turnId: string,
  turnIndex: number,
  userMessage: string,
  assistantMessage: string | null = 'Câu trả lời ChatGiHiHi đã lưu.',
  status: AiConversationTurn['status'] = 'SUCCEEDED',
  resultType: AiConversationTurn['resultType'] = 'INFORMATION',
): AiConversationTurn => ({
  turnId,
  turnIndex,
  aiRunId: `run-${turnId}`,
  userMessage,
  assistantMessage,
  clarificationQuestion: null,
  resultType,
  reasonCode: status === 'FAILED' ? 'PROVIDER_ERROR' : 'NONE',
  citations: [],
  proposalDraft: null,
  status,
  createdAt: '2026-12-06T10:00:00Z',
});

const settle = () =>
  renderer.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

function Harness({ visible = true, owner = 'student' }: { visible?: boolean; owner?: string }) {
  return (
    <ChatbotSessionProvider key={owner}>
      {visible ? <ChatbotRoute /> : null}
    </ChatbotSessionProvider>
  );
}

describe('ChatGiHiHi UI, menu history, cursor pagination, and isolation', () => {
  let tree: renderer.ReactTestRenderer;

  beforeEach(() => {
    jest.clearAllMocks();
    (aiAgentApi.getWorkflowCapabilities as jest.Mock).mockResolvedValue({ inbodyExtractEnabled: true });
    (aiAgentApi.uploadInbodyImage as jest.Mock).mockResolvedValue({ mediaId: 'media-inbody-1' });
    (useAuth as jest.Mock).mockReturnValue({
      status: 'AUTHENTICATED',
      user: { id: 'student', capabilities: { hasStudentProfile: true } },
      activeCapability: 'STUDENT',
    });
    (aiAgentApi.createConversation as jest.Mock).mockResolvedValue(
      makeSummary('conv-new', 'Câu hỏi mới', '2026-12-06T10:00:00Z'),
    );
    (aiAgentApi.listConversationsPage as jest.Mock).mockResolvedValue({
      items: [],
      nextCursor: null,
      hasMore: false,
    } satisfies AiConversationPage);
    (aiAgentApi.getConversation as jest.Mock).mockResolvedValue({
      conversationId: 'conv-new',
      actorRole: 'STUDENT',
      subjectId: 'student',
      title: 'Câu hỏi mới',
      status: 'ACTIVE',
      turns: [],
      nextCursor: null,
      hasMore: false,
    } satisfies AiConversationDetail);
    let turnSeq = 0;
    (aiAgentApi.sendTurn as jest.Mock).mockImplementation(
      (_cid: string, msg: string, _sig?: unknown, opts?: { turnId?: string }) =>
        Promise.resolve(makeTurn(opts?.turnId ?? `turn-${++turnSeq}`, turnSeq, msg)),
    );
    (aiAgentApi.cancelTurn as jest.Mock).mockResolvedValue(
      makeTurn('turn-1', 1, 'cancelled', null, 'CANCELLED', 'BLOCKED'),
    );
    (aiAgentApi.uploadExerciseImage as jest.Mock).mockResolvedValue({
      mediaId: 'media-ai-1',
      sha256: 'abc123',
      contentType: 'image/jpeg',
      sizeBytes: 2048,
    });
    (usesChatSystemPhotoPicker as jest.Mock).mockReturnValue(true);
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: true,
      assets: null,
    });
    (prepareMediaPickerAssets as jest.Mock).mockResolvedValue([]);
    renderer.act(() => {
      tree = renderer.create(<Harness />);
    });
  });

  afterEach(() => renderer.act(() => tree.unmount()));

  const draft = (text: string) =>
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-draft' }).props.onChangeText(text));
  const send = () => tree.root.findByProps({ testID: 'chatbot-send' }).props.onPress;
  const openMenu = async () => {
    renderer.act(() =>
      tree.root.findByProps({ accessibilityLabel: 'Mở menu ChatGiHiHi' }).props.onPress(),
    );
    await settle();
  };

  it('queues multiple suggestions, removes one and sends the rest with free text exactly once', async ()=>{
    const api=aiAgentApi.sendTurn as jest.Mock;
    api.mockResolvedValueOnce({...makeTurn('clarify',1,'Tạo lịch',null,'SUCCEEDED','CLARIFICATION_REQUIRED'),
      clarificationQuestion:'Bạn có dụng cụ tập nào?'});
    draft('Tạo lịch');
    renderer.act(()=>send()());
    await settle();
    const press=(testID:string)=>renderer.act(()=>tree.root.findByProps({testID}).props.onPress());
    press('inline-chip-eq-db');
    press('inline-chip-eq-band');
    draft('Tôi còn có xà đơn');
    press('reply-remove-eq-band');
    expect(api).toHaveBeenCalledTimes(1);
    renderer.act(()=>send()());
    await settle();
    expect(api).toHaveBeenCalledTimes(2);
    expect(api.mock.calls[1][1]).toBe('Tạ đơn. Tôi còn có xà đơn');
    expect(tree.root.findAllByProps({testID:'reply-remove-eq-db'})).toHaveLength(0);
    expect(tree.root.findAllByProps({testID:'inline-chip-eq-db'})).toHaveLength(0);
  });

  it('keeps an active draft free of starter cards and hides unsupported voice actions', () => {
    expect(tree.root.findByProps({ testID: 'chatbot-suggestion-0' })).toBeTruthy();
    draft('Mình muốn tập tại nhà');
    expect(tree.root.findAllByProps({ testID: 'chatbot-suggestion-0' })).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).not.toContain('giọng nói');
  });

  it('allows editing and regenerating a read-only answer without overwriting prior history', async () => {
    draft('Hướng dẫn squat');
    renderer.act(() => send()());
    await settle();
    expect(tree.root.findByProps({accessibilityLabel:'Sao chép câu hỏi'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Sao chép câu trả lời'})).toBeTruthy();
    renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Sửa câu hỏi'}).props.onPress());
    expect(tree.root.findByProps({testID:'chatbot-draft'}).props.value).toBe('Hướng dẫn squat');
    renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Trả lời lại'}).props.onPress());
    expect(aiAgentApi.sendTurn).toHaveBeenCalledTimes(1);
    renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Hủy sửa câu hỏi'}).props.onPress());
    renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Trả lời lại'}).props.onPress());
    await settle();
    const calls=(aiAgentApi.sendTurn as jest.Mock).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1][0]).toBe(calls[0][0]);
    expect(calls[1][3].turnId).not.toBe(calls[0][3].turnId);
    expect(calls[1][3].operationKey).not.toBe(calls[0][3].operationKey);
    expect(calls[1][1]).toBe('Hướng dẫn squat');
  });

  it('caps the composer by Unicode code points and ignores late stream events after stopping', async () => {
    draft('🏋'.repeat(1001));
    expect(tree.root.findByProps({testID:'chatbot-draft'}).props.value).toBe('🏋'.repeat(1000));
    (aiAgentApi.sendTurn as jest.Mock).mockReturnValueOnce(new Promise(()=>{}));
    draft('Kiểm tra hiển thị dần');
    renderer.act(()=>send()());
    await settle();
    const {onStream}=(aiAgentApi.sendTurn as jest.Mock).mock.calls[0][3];
    renderer.act(()=>onStream({type:'text',text:'Nội dung trả lời'}));
    expect(JSON.stringify(tree.toJSON())).toContain('Nội dung');
    renderer.act(()=>tree.root.findByProps({testID:'chatbot-stop'}).props.onPress());
    renderer.act(()=>onStream({type:'text',text:'Đến muộn'}));
    expect(JSON.stringify(tree.toJSON())).not.toContain('Đến muộn');
    expect(JSON.stringify(tree.toJSON())).toContain('Đã dừng chờ');
  });

  it('keeps complete table rows stable while the next row is still streaming', () => {
    const body = '## Lịch tập\n| Buổi | Thời gian |\n|---|---|\n| Thứ hai | 45 phút |\n| Thứ tư | ';
    renderer.act(() => tree.update(<ChatAnswer body={body} streaming />));
    const partial = JSON.stringify(tree.toJSON());
    expect(partial).toContain('Thứ hai');
    expect(partial).not.toContain('Thứ tư');
    expect(partial).not.toContain('##');
    expect(partial).not.toContain('|---');
    renderer.act(() => tree.update(<ChatAnswer body={body + '30 phút |'} />));
    expect(JSON.stringify(tree.toJSON())).toContain('Thứ tư');
  });

  it('rechecks a restored pending turn without reposting or borrowing a previous identical answer', async () => {
    const summary = makeSummary('conv-old', 'Tập tại nhà', '2026-12-06T10:00:00Z');
    const page = { nextCursor: null, hasMore: false };
    const prior = makeTurn('first', 1, 'Squat', 'Phản hồi đầu');
    (aiAgentApi.listConversationsPage as jest.Mock).mockResolvedValueOnce({ ...page, items: [summary] });
    (aiAgentApi.getConversation as jest.Mock)
      .mockResolvedValueOnce({ ...summary, ...page, turns: [prior, makeTurn('next', 2, 'Squat', null, 'PENDING')] })
      .mockResolvedValueOnce({ ...summary, ...page, turns: [prior] })
      .mockResolvedValueOnce({ ...summary, ...page, turns: [prior, makeTurn('next', 2, 'Squat', 'Phản hồi sau')] });
    await openMenu();
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-history-item-conv-old' }).props.onPress());
    await settle();
    expect(tree.root.findAllByProps({ testID: 'chatbot-stop' })).toHaveLength(0);
    const check = () => tree.root.findByProps({ accessibilityLabel: 'Kiểm tra lại kết quả từ máy chủ' }).props.onPress();
    renderer.act(check);
    await settle();
    renderer.act(check);
    await settle();
    expect(JSON.stringify(tree.toJSON())).toContain('Phản hồi sau');
    expect(aiAgentApi.sendTurn).not.toHaveBeenCalled();
  });

  it('displays ChatGiHiHi branding everywhere and strips tools/guidance from left menu', async () => {
    const screenJson = JSON.stringify(tree.toJSON());
    expect(screenJson).toContain('ChatGiHiHi');
    expect(screenJson).not.toContain('Chatbot');
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.placeholder).toBe('Hỏi ChatGiHiHi');
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.accessibilityLabel).toBe(
      'Tin nhắn cho ChatGiHiHi',
    );

    let navTree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      navTree = renderer.create(<StudentBottomNav activeTab="chatbot" />);
    });
    expect(navTree.root.findByProps({ testID: 'student-tab-chatbot' })).toBeTruthy();
    expect(
      navTree.root
        .findByProps({ testID: 'student-tab-chatbot' })
        .findByProps({ accessibilityRole: 'tab' }).props.accessibilityLabel,
    ).toBe('ChatGiHiHi');
    renderer.act(() => navTree.unmount());

    await openMenu();
    const menuJson = JSON.stringify(tree.toJSON());
    expect(menuJson).toContain('Cuộc trò chuyện mới');
    expect(menuJson).toContain('Lịch sử trò chuyện');
    expect(menuJson).toContain('Chưa có cuộc trò chuyện');
    expect(menuJson).not.toContain('Mở hỏi đáp kiến thức AI');
    expect(menuJson).not.toContain('Xem tóm tắt tiến độ AI');
    expect(menuJson).not.toContain('Mở phân tích món ăn bằng văn bản');
    expect(menuJson).not.toContain('Mở kế hoạch tập luyện');
    expect(menuJson).not.toContain('Quay về trang chủ');
    expect(menuJson).not.toContain('chưa có lịch sử hội thoại nhiều lượt từ máy chủ');
  });

  it('creates conversation on first send, appears first in history, switches chats, and continues in same ID', async () => {
    const convOld = makeSummary('conv-old', 'Hỏi về squat', '2026-12-05T08:00:00Z');
    const convNew = makeSummary('conv-new', 'Lịch tập tuần này thế nào?', '2026-12-06T10:00:00Z');

    (aiAgentApi.createConversation as jest.Mock).mockResolvedValueOnce(convNew);
    (aiAgentApi.sendTurn as jest.Mock).mockResolvedValueOnce(
      makeTurn('turn-n1', 1, 'Lịch tập tuần này thế nào?', 'Chia 3–4 buổi hợp lý.'),
    );
    (aiAgentApi.listConversationsPage as jest.Mock).mockResolvedValueOnce({
      items: [convNew, convOld],
      nextCursor: null,
      hasMore: false,
    });

    draft('Lịch tập tuần này thế nào?');
    renderer.act(() => send()());
    await settle();

    expect(aiAgentApi.createConversation).toHaveBeenCalledTimes(1);
    expect(aiAgentApi.sendTurn).toHaveBeenCalledWith(
      'conv-new',
      'Lịch tập tuần này thế nào?',
      expect.any(Object),
      expect.objectContaining({ retryOn401: false }),
    );
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe('');
    expect(JSON.stringify(tree.toJSON())).toContain('Chia 3–4 buổi hợp lý.');

    await openMenu();
    const rowOld = tree.root.findByProps({ testID: 'chatbot-history-item-conv-old' });
    const rowNew = tree.root.findByProps({ testID: 'chatbot-history-item-conv-new' });
    expect(rowNew.props.accessibilityState).toEqual({ selected: true });
    expect(rowOld.props.accessibilityState).toEqual({ selected: false });
    expect(tree.root.findByProps({ testID: 'chatbot-history-active-badge' })).toBeTruthy();

    // Open old conversation
    (aiAgentApi.getConversation as jest.Mock).mockResolvedValueOnce({
      conversationId: 'conv-old',
      actorRole: 'STUDENT',
      subjectId: 'student',
      title: 'Hỏi về squat',
      status: 'ACTIVE',
      turns: [makeTurn('turn-o1', 1, 'Squat sâu bao nhiêu?', 'Xuống ngang đùi nếu khớp gối ổn.')],
      nextCursor: null,
      hasMore: false,
    });
    renderer.act(() => rowOld.props.onPress());
    await settle();

    expect(aiAgentApi.getConversation).toHaveBeenCalledWith(
      'conv-old',
      expect.objectContaining({ limit: 30, retryOn401: false }),
    );
    expect(JSON.stringify(tree.toJSON())).toContain('Xuống ngang đùi nếu khớp gối ổn.');

    // Continue messaging inside conv-old -> must reuse conv-old without createConversation
    (aiAgentApi.sendTurn as jest.Mock).mockResolvedValueOnce(
      makeTurn('turn-o2', 2, 'Cần giữ lưng ra sao?', 'Giữ lưng trung tính khi hạ người.'),
    );
    draft('Cần giữ lưng ra sao?');
    renderer.act(() => send()());
    await settle();

    expect(aiAgentApi.createConversation).toHaveBeenCalledTimes(1);
    expect(aiAgentApi.sendTurn).toHaveBeenLastCalledWith(
      'conv-old',
      'Cần giữ lưng ra sao?',
      expect.any(Object),
      expect.any(Object),
    );
    expect(JSON.stringify(tree.toJSON())).toContain('Giữ lưng trung tính khi hạ người.');

    // Tapping "Cuộc trò chuyện mới" clears active thread cleanly without deleting server history
    (aiAgentApi.listConversationsPage as jest.Mock).mockResolvedValueOnce({
      items: [{ ...convOld, updatedAt: '2026-12-06T10:05:00Z' }, convNew],
      nextCursor: null,
      hasMore: false,
    });
    await openMenu();
    const itemsAfterReply = tree.root.findAll(
      (n) => typeof n.props.testID === 'string' && n.props.testID.startsWith('chatbot-history-item-'),
    );
    expect(itemsAfterReply[0].props.testID).toBe('chatbot-history-item-conv-old');

    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-menu-new' }).props.onPress());
    await settle();
    expect(tree.root.findByProps({ testID: 'chatbot-suggestion-0' })).toBeTruthy();
  });

  it('paginates conversation list (20/page) and older turns (30/page) without forcing scroll badge', async () => {
    const page1Items = [makeSummary('c1', 'Hội thoại 1', '2026-12-06T12:00:00Z')];
    const page2Items = [makeSummary('c2', 'Hội thoại 2', '2026-12-06T11:00:00Z')];
    (aiAgentApi.listConversationsPage as jest.Mock)
      .mockResolvedValueOnce({ items: page1Items, nextCursor: 'cursor-p2', hasMore: true })
      .mockResolvedValueOnce({ items: page2Items, nextCursor: null, hasMore: false });

    await openMenu();
    const loadMoreBtn = tree.root.findByProps({ testID: 'chatbot-history-load-more' });
    renderer.act(() => loadMoreBtn.props.onPress());
    await settle();

    expect(aiAgentApi.listConversationsPage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ cursor: 'cursor-p2', limit: 20 }),
    );
    expect(tree.root.findByProps({ testID: 'chatbot-history-item-c2' })).toBeTruthy();

    // Open long conversation -> loads page 1 of turns with hasMore: true
    (aiAgentApi.getConversation as jest.Mock)
      .mockResolvedValueOnce({
        conversationId: 'c1',
        actorRole: 'STUDENT',
        subjectId: 'student',
        title: 'Hội thoại 1',
        status: 'ACTIVE',
        turns: [makeTurn('t-31', 31, 'Tin 31', 'Đáp 31')],
        nextCursor: 'c1|31',
        hasMore: true,
      })
      .mockResolvedValueOnce({
        conversationId: 'c1',
        actorRole: 'STUDENT',
        subjectId: 'student',
        title: 'Hội thoại 1',
        status: 'ACTIVE',
        turns: [makeTurn('t-1', 1, 'Tin 1', 'Đáp 1')],
        nextCursor: null,
        hasMore: false,
      });

    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-history-item-c1' }).props.onPress());
    await settle();

    // Simulate reading slightly above bottom -> loading older turns should NOT trigger "Tin mới ↓"
    renderer.act(() =>
      tree.root.findByProps({ testID: 'chatbot-messages' }).props.onScroll({
        nativeEvent: {
          contentOffset: { y: 0 },
          layoutMeasurement: { height: 200 },
          contentSize: { height: 1000 },
        },
      }),
    );
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-load-older' }).props.onPress());
    await settle();
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-messages' }).props.onContentSizeChange());

    expect(aiAgentApi.getConversation).toHaveBeenNthCalledWith(
      2,
      'c1',
      expect.objectContaining({ cursor: 'c1|31', limit: 30 }),
    );
    expect(JSON.stringify(tree.toJSON())).toContain('Tin 1');
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Đi tới tin mới' })).toHaveLength(0);
  });

  it('reloads history after app reopen and clears state/caches cleanly on account switch or logout', async () => {
    const saved = makeSummary('conv-persist', 'Kế hoạch Cardio', '2026-12-06T09:00:00Z', 'student-a');
    (useAuth as jest.Mock).mockReturnValue({
      status: 'AUTHENTICATED',
      user: { id: 'student-a', capabilities: { hasStudentProfile: true } },
      activeCapability: 'STUDENT',
    });
    renderer.act(() => tree.update(<Harness owner="student-a" />));

    (aiAgentApi.listConversationsPage as jest.Mock).mockResolvedValueOnce({
      items: [saved],
      nextCursor: null,
      hasMore: false,
    });
    await openMenu();
    expect(tree.root.findByProps({ testID: 'chatbot-history-item-conv-persist' })).toBeTruthy();

    // Simulate closing/reopening app for same account
    renderer.act(() => tree.update(<Harness visible={false} owner="student-a" />));
    (aiAgentApi.listConversationsPage as jest.Mock).mockResolvedValueOnce({
      items: [saved],
      nextCursor: null,
      hasMore: false,
    });
    renderer.act(() => tree.update(<Harness visible owner="student-a-reopen" />));
    await openMenu();
    expect(tree.root.findByProps({ testID: 'chatbot-history-item-conv-persist' })).toBeTruthy();

    // Close menu and type a draft before switching to another account
    renderer.act(() =>
      tree.root.findByProps({ accessibilityLabel: 'Đóng menu hoặc xác nhận ChatGiHiHi' }).props.onPress(),
    );
    draft('Bản nháp riêng của tài khoản A');
    const staleSend = send();

    (useAuth as jest.Mock).mockReturnValue({
      status: 'AUTHENTICATED',
      user: { id: 'student-b', capabilities: { hasStudentProfile: true } },
      activeCapability: 'STUDENT',
    });
    invalidateAuthSession();
    (aiAgentApi.listConversationsPage as jest.Mock).mockResolvedValueOnce({
      items: [],
      nextCursor: null,
      hasMore: false,
    });
    renderer.act(() => tree.update(<Harness owner="student-b" />));

    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe('');
    renderer.act(() => staleSend());
    await settle();
    expect(aiAgentApi.sendTurn).not.toHaveBeenCalled();

    await openMenu();
    expect(tree.root.findByProps({ testID: 'chatbot-history-empty' })).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).not.toContain('Kế hoạch Cardio');
  });

  it('handles loading, error + retry states for history list and conversation detail', async () => {
    (aiAgentApi.listConversationsPage as jest.Mock)
      .mockRejectedValueOnce(new ApiError(500, 'Internal'))
      .mockResolvedValueOnce({
        items: [makeSummary('conv-r', 'Hội thoại phục hồi', '2026-12-06T10:00:00Z')],
        nextCursor: null,
        hasMore: false,
      });

    await openMenu();
    expect(JSON.stringify(tree.toJSON())).toContain('Không thể tải lịch sử trò chuyện');
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-history-retry' }).props.onPress());
    await settle();
    expect(tree.root.findByProps({ testID: 'chatbot-history-item-conv-r' })).toBeTruthy();

    (aiAgentApi.getConversation as jest.Mock)
      .mockRejectedValueOnce(new ApiError(503, 'Service unavailable'))
      .mockResolvedValueOnce({
        conversationId: 'conv-r',
        actorRole: 'STUDENT',
        subjectId: 'student',
        title: 'Hội thoại phục hồi',
        status: 'ACTIVE',
        turns: [makeTurn('turn-r1', 1, 'Câu hỏi', 'Đã tải lại thành công.')],
        nextCursor: null,
        hasMore: false,
      });

    renderer.act(() =>
      tree.root.findByProps({ testID: 'chatbot-history-item-conv-r' }).props.onPress(),
    );
    await settle();
    expect(tree.root.findByProps({ testID: 'chatbot-conversation-retry' })).toBeTruthy();

    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-conversation-retry' }).props.onPress());
    await settle();
    expect(JSON.stringify(tree.toJSON())).toContain('Đã tải lại thành công.');
  });

  it('supports Trainer-only session, blocks double submit, preserves draft on error, and handles web Enter & cooldown', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      status: 'AUTHENTICATED',
      activeCapability: 'TRAINER',
      user: { id: 'trainer', capabilities: { hasTrainerProfile: true, hasStudentProfile: false } },
    });
    (aiAgentApi.createConversation as jest.Mock).mockResolvedValueOnce(
      makeSummary('conv-tr', 'Nguyên tắc khởi động trước khi tập', '2026-12-06T10:00:00Z', 'trainer'),
    );
    renderer.act(() => tree.update(<Harness owner="trainer" />));
    draft('Nguyên tắc khởi động trước khi tập');
    const submitFn = send();
    renderer.act(() => {
      submitFn();
      submitFn();
    });
    await settle();

    expect(aiAgentApi.createConversation).toHaveBeenCalledTimes(1);
    expect(aiAgentApi.sendTurn).toHaveBeenCalledTimes(1);

    // Ambiguous failure keeps failed turn in conversation for retry, clears input, & redacts secrets
    (aiAgentApi.sendTurn as jest.Mock).mockRejectedValueOnce(new ApiError(0, 'secret diagnostic'));
    draft('Một câu hỏi kiểm tra');
    renderer.act(() => send()());
    await settle();
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe('');
    expect(JSON.stringify(tree.toJSON())).toContain('Một câu hỏi kiểm tra');
    expect(JSON.stringify(tree.toJSON())).not.toContain('secret diagnostic');

    // Retry via the failed turn's retry action without duplicating on send
    renderer.act(() =>
      tree.root.findByProps({ accessibilityLabel: 'Xem lựa chọn tra cứu lại' }).props.onPress(),
    );
    expect(aiAgentApi.sendTurn).toHaveBeenCalledTimes(2);
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-confirm' }).props.onPress());
    await settle();
    expect(aiAgentApi.sendTurn).toHaveBeenCalledTimes(3);

    // Non-forcing scroll on incoming response
    let finishTurn!: (value: AiConversationTurn) => void;
    (aiAgentApi.sendTurn as jest.Mock).mockReturnValueOnce(
      new Promise<AiConversationTurn>((resolve) => {
        finishTurn = resolve;
      }),
    );
    draft('Kiểm tra giữ vị trí đọc');
    renderer.act(() => send()());
    renderer.act(() =>
      tree.root.findByProps({ testID: 'chatbot-messages' }).props.onScroll({
        nativeEvent: {
          contentOffset: { y: 0 },
          layoutMeasurement: { height: 200 },
          contentSize: { height: 1000 },
        },
      }),
    );
    finishTurn(makeTurn('turn-scroll', 3, 'Kiểm tra giữ vị trí đọc', 'Phản hồi dài'));
    await settle();
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-messages' }).props.onContentSizeChange());
    expect(tree.root.findByProps({ accessibilityLabel: 'Đi tới tin mới' })).toBeTruthy();

    // Cancel active turn via new conversation confirm
    (aiAgentApi.sendTurn as jest.Mock).mockReturnValueOnce(new Promise(() => {}));
    draft('Câu hỏi đang chờ hủy');
    renderer.act(() => send()());
    await settle();
    renderer.act(() =>
      tree.root.findByProps({ accessibilityLabel: 'Cuộc trò chuyện mới' }).props.onPress(),
    );
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-confirm' }).props.onPress());
    await settle();
    expect(aiAgentApi.cancelTurn).toHaveBeenCalled();

    // 429 cooldown
    jest.useFakeTimers();
    try {
      (aiAgentApi.sendTurn as jest.Mock).mockRejectedValueOnce(
        new ApiError(429, 'SECRET', undefined, undefined, 1),
      );
      draft('Câu hỏi kiểm tra giới hạn');
      await renderer.act(async () => {
        send()();
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(tree.root.findByProps({ testID: 'chatbot-send' }).props.disabled).toBe(true);
      draft('Thử lại sau thời gian chờ');
      expect(tree.root.findByProps({ testID: 'chatbot-send' }).props.disabled).toBe(true);
      renderer.act(() => jest.advanceTimersByTime(1000));
      expect(tree.root.findByProps({ testID: 'chatbot-send' }).props.disabled).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps the selected photo visible on gallery return and waits for session verification before upload', async () => {
    await settle();
    const auth = (useAuth as jest.Mock)();
    const setGate = (privateGate: 'checking' | null) => {
      (useAuth as jest.Mock).mockReturnValue({ ...auth, privateGate });
      renderer.act(() => tree.update(<Harness />));
    };
    let finish!: (result: unknown) => void;
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockReturnValueOnce(
      new Promise(resolve => { finish = resolve; }),
    );
    const uri = 'file:///squat.jpg';
    (prepareMediaPickerAssets as jest.Mock).mockResolvedValueOnce([
      { uri, name: 'squat.jpg', mime: 'image/jpeg', sizeBytes: 4096, width: 1024, height: 768 },
    ]);
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-plus-button' }).props.onPress());
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-plus-gallery' }).props.onPress());
    setGate('checking');
    await renderer.act(async () => finish({ canceled: false, assets: [{ uri, width: 1024, height: 768 }] }));
    expect(tree.root.findByProps({ testID: 'session-content' }).props.pointerEvents).toBe('auto');
    expect(tree.root.findByProps({ testID: 'chatbot-selected-image-preview' })).toBeTruthy();
    draft('Đây là bài tập gì?');
    expect(tree.root.findByProps({ testID: 'chatbot-send' }).props.disabled).toBe(true);
    renderer.act(() => send()());
    expect(aiAgentApi.uploadExerciseImage).not.toHaveBeenCalled();
    setGate(null);
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe('Đây là bài tập gì?');
    renderer.act(() => send()());
    await settle();
    expect(aiAgentApi.uploadExerciseImage).toHaveBeenCalledTimes(1);
    expect(aiAgentApi.sendTurn).toHaveBeenCalledTimes(1);
  });

  it('uploads a gallery image through the InBody endpoint when the message asks to read InBody', async () => {
    await settle();
    draft('Đọc phiếu này và đề xuất cập nhật thông tin InBody của tôi');
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({ canceled: false,
      assets: [{ uri: 'file:///inbody.jpg', fileName: 'inbody.jpg', mimeType: 'image/jpeg' }] });
    (prepareMediaPickerAssets as jest.Mock).mockResolvedValueOnce([{ uri: 'file:///inbody.jpg', name: 'inbody.jpg',
      mime: 'image/jpeg', sizeBytes: 4096, width: 1024, height: 768, cleanup: jest.fn() }]);
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-plus-button' }).props.onPress());
    await renderer.act(async () => tree.root.findByProps({ testID: 'chatbot-plus-gallery' }).props.onPress());
    renderer.act(() => send()());
    await settle();
    expect(aiAgentApi.uploadInbodyImage).toHaveBeenCalledTimes(1);
    expect(aiAgentApi.uploadExerciseImage).not.toHaveBeenCalled();
    expect(aiAgentApi.sendTurn).toHaveBeenCalledWith('conv-new', expect.any(String), expect.anything(),
      expect.objectContaining({ mediaId: 'media-inbody-1' }));
  });

  it('opens floating + menu with Máy ảnh and Hình ảnh, handles Expo Go gallery & camera AI image upload, and keeps composer behaviors', async () => {
    draft('Giữ nguyên nháp này');

    // Tap + opens floating popover directly above + with only Máy ảnh & Hình ảnh (no X)
    renderer.act(() =>
      tree.root.findByProps({ testID: 'chatbot-plus-button' }).props.onPress(),
    );
    const plusMenu = tree.root.findByProps({ testID: 'chatbot-plus-menu' });
    const plusMenuTexts = plusMenu
      .findAllByType(Text)
      .map((node) => node.props.children)
      .flat()
      .join(' ');
    expect(plusMenuTexts).toContain('Máy ảnh');
    expect(plusMenuTexts).toContain('Hình ảnh');
    expect(
      plusMenu.findAll((node) => node.props?.name === 'close'),
    ).toHaveLength(0);

    // Tap + again closes popover and preserves draft
    renderer.act(() =>
      tree.root.findByProps({ testID: 'chatbot-plus-button' }).props.onPress(),
    );
    expect(tree.root.findAllByProps({ testID: 'chatbot-plus-menu' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe('Giữ nguyên nháp này');

    // Re-open + and tap backdrop closes popover cleanly
    renderer.act(() =>
      tree.root.findByProps({ testID: 'chatbot-plus-button' }).props.onPress(),
    );
    renderer.act(() =>
      tree.root.findByProps({ testID: 'chatbot-plus-backdrop' }).props.onPress(),
    );
    expect(tree.root.findAllByProps({ testID: 'chatbot-plus-menu' })).toHaveLength(0);

    // Hình ảnh in Expo Go uses system photo picker; canceling preserves draft
    renderer.act(() =>
      tree.root.findByProps({ testID: 'chatbot-plus-button' }).props.onPress(),
    );
    await renderer.act(async () => {
      await tree.root.findByProps({ testID: 'chatbot-plus-gallery' }).props.onPress();
    });
    expect(usesChatSystemPhotoPicker).toHaveBeenCalled();
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith({
      mediaTypes: ['images'],
      allowsMultipleSelection: false,
      quality: 0.9,
    });
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe('Giữ nguyên nháp này');

    // Unsupported WebP format is rejected cleanly with notice and preserves draft
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///bad.webp', fileName: 'bad.webp', mimeType: 'image/webp' }],
    });
    (prepareMediaPickerAssets as jest.Mock).mockResolvedValueOnce([
      {
        uri: 'file:///bad.webp',
        name: 'bad.webp',
        mime: 'image/webp',
        sizeBytes: 1024,
        width: 500,
        height: 500,
        cleanup: jest.fn(),
      },
    ]);
    renderer.act(() =>
      tree.root.findByProps({ testID: 'chatbot-plus-button' }).props.onPress(),
    );
    await renderer.act(async () => {
      await tree.root.findByProps({ testID: 'chatbot-plus-gallery' }).props.onPress();
    });
    expect(JSON.stringify(tree.toJSON())).toContain('JPEG hoặc PNG');
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe('Giữ nguyên nháp này');

    // Valid JPEG photo shows preview above composer, uploads via AI media API, and sends with mediaId
    const galleryCleanup = jest.fn();
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///deadlift.jpg', fileName: 'deadlift.jpg', mimeType: 'image/jpeg' }],
    });
    (prepareMediaPickerAssets as jest.Mock).mockResolvedValueOnce([
      {
        uri: 'file:///deadlift.jpg',
        name: 'deadlift.jpg',
        mime: 'image/jpeg',
        sizeBytes: 4096,
        width: 1024,
        height: 768,
        cleanup: galleryCleanup,
      },
    ]);
    renderer.act(() =>
      tree.root.findByProps({ testID: 'chatbot-plus-button' }).props.onPress(),
    );
    await renderer.act(async () => {
      await tree.root.findByProps({ testID: 'chatbot-plus-gallery' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'chatbot-selected-image-preview' })).toBeTruthy();

    renderer.act(() => send()());
    await settle();
    expect(aiAgentApi.uploadExerciseImage).toHaveBeenCalledWith(
      { fileUri: 'file:///deadlift.jpg', fileName: 'deadlift.jpg', mimeType: 'image/jpeg' },
      expect.anything(),
      expect.objectContaining({ retryOn401: false, scope: expect.any(Object) }),
    );
    expect(aiAgentApi.sendTurn).toHaveBeenCalledWith(
      'conv-new',
      'Giữ nguyên nháp này',
      expect.anything(),
      expect.objectContaining({ mediaId: 'media-ai-1' }),
    );
    expect(galleryCleanup).toHaveBeenCalled();

    // Máy ảnh opens ChatCaptureModal; confirming puts captured photo into preview WITHOUT calling AI yet
    const uploadCountBeforeCamera = (aiAgentApi.uploadExerciseImage as jest.Mock).mock.calls.length;
    const sendCountBeforeCamera = (aiAgentApi.sendTurn as jest.Mock).mock.calls.length;
    renderer.act(() =>
      tree.root.findByProps({ testID: 'chatbot-plus-button' }).props.onPress(),
    );
    renderer.act(() =>
      tree.root.findByProps({ testID: 'chatbot-plus-camera' }).props.onPress(),
    );
    expect(ChatCaptureModal).toHaveBeenLastCalledWith(
      expect.objectContaining({ visible: true }),
      undefined,
    );
    await renderer.act(async () => {
      await tree.root.findByProps({ testID: 'mock-capture-send' }).props.onPress();
    });
    await settle();
    expect(aiAgentApi.uploadExerciseImage).toHaveBeenCalledTimes(uploadCountBeforeCamera);
    expect(aiAgentApi.sendTurn).toHaveBeenCalledTimes(sendCountBeforeCamera);
    expect(tree.root.findByProps({ testID: 'chatbot-selected-image-preview' })).toBeTruthy();

    // Sending captured photo with empty draft does NOT auto-fill a default question
    renderer.act(() => send()());
    await settle();
    expect(aiAgentApi.uploadExerciseImage).toHaveBeenCalledTimes(uploadCountBeforeCamera);
    expect(aiAgentApi.sendTurn).toHaveBeenCalledTimes(sendCountBeforeCamera);
    expect(tree.root.findByProps({ testID: 'chatbot-selected-image-preview' })).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).toContain('Hãy nhập tin nhắn.');

    // User types a question and sends captured photo together
    draft('Kiểm tra tư thế squat trong ảnh');
    renderer.act(() => send()());
    await settle();
    expect(aiAgentApi.uploadExerciseImage).toHaveBeenLastCalledWith(
      { fileUri: 'file:///camera-squat.jpg', fileName: 'camera-squat.jpg', mimeType: 'image/jpeg' },
      expect.anything(),
      expect.objectContaining({ retryOn401: false, scope: expect.any(Object) }),
    );
    expect(aiAgentApi.sendTurn).toHaveBeenLastCalledWith(
      'conv-new',
      'Kiểm tra tư thế squat trong ảnh',
      expect.anything(),
      expect.objectContaining({ mediaId: 'media-ai-1' }),
    );
    expect(tree.root.findAllByProps({ testID: 'chatbot-selected-image-preview' })).toHaveLength(0);

    // No footer note below composer
    expect(JSON.stringify(tree.toJSON())).not.toContain('Lịch sử lưu theo tài khoản · Không tự thay đổi kế hoạch');

    const original = Platform.OS;
    (Platform as any).OS = 'web';
    try {
      expect(tree.root.findByProps({ testID: 'chatbot-send' }).props.iconColor).toBe(
        lightSemanticColors.primary,
      );
      draft('Dòng một\nDòng hai');
      renderer.act(() =>
        tree.root
          .findByProps({ testID: 'chatbot-draft' })
          .props.onContentSizeChange({ nativeEvent: { contentSize: { height: 96 } } }),
      );
      expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.style).toEqual(
        expect.arrayContaining([expect.objectContaining({ height: 96 })]),
      );

      const key = tree.root.findByProps({ testID: 'chatbot-draft' }).props.onKeyPress;
      const preventDefault = jest.fn();
      renderer.act(() => {
        key({ nativeEvent: { key: 'Enter', shiftKey: true }, preventDefault });
        key({ nativeEvent: { key: 'Enter', isComposing: true }, preventDefault });
      });
      expect(preventDefault).not.toHaveBeenCalled();
      renderer.act(() => key({ nativeEvent: { key: 'Enter' }, preventDefault }));
      await settle();
      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.style).toEqual(
        expect.arrayContaining([expect.objectContaining({ height: 44 })]),
      );
    } finally {
      (Platform as any).OS = original;
    }
  });

  it('renders compact Cuộc trò chuyện mới popup without middle description and keeps cancellation isolation', async () => {
    let resolveLate!: (value: AiConversationTurn) => void;
    (aiAgentApi.sendTurn as jest.Mock).mockImplementationOnce(
      () =>
        new Promise<AiConversationTurn>((resolve) => {
          resolveLate = resolve;
        }),
    );

    draft('Câu hỏi đang chờ');
    renderer.act(() => send()());
    await settle();

    renderer.act(() =>
      tree.root.findByProps({ accessibilityLabel: 'Cuộc trò chuyện mới' }).props.onPress(),
    );

    const modal = tree.root.findByProps({ accessibilityViewIsModal: true });
    const modalTexts = modal
      .findAllByType(Text)
      .map((node) => node.props.children)
      .flat()
      .join(' ');
    expect(modalTexts).toContain('Cuộc trò chuyện mới');
    expect(modalTexts).not.toContain('Cuộc trò chuyện mới?');
    expect(modalTexts).not.toContain('Mở cuộc trò chuyện mới?');
    expect(modalTexts).not.toContain('chỉ xóa bản nháp');
    expect(modalTexts).toContain('Tạo cuộc trò chuyện mới');
    expect(modalTexts).toContain('Giữ nguyên');
    expect(modal.findByProps({ accessibilityLabel: 'Đóng menu hoặc xác nhận ChatGiHiHi' })).toBeTruthy();

    // Confirm creating new conversation
    renderer.act(() => tree.root.findByProps({ testID: 'chatbot-confirm' }).props.onPress());
    await settle();

    expect(aiAgentApi.cancelTurn).toHaveBeenCalled();
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe('');

    // Late response from old cancelled conversation must not appear in new conversation
    resolveLate(makeTurn('turn-late', 1, 'Câu hỏi đang chờ', 'Phản hồi trễ bị rò rỉ'));
    await settle();
    expect(JSON.stringify(tree.toJSON())).not.toContain('Phản hồi trễ bị rò rỉ');
  });

  it('clears draft immediately when accepted and preserves new draft typed while waiting for AI response', async () => {
    let resolveTurn!: (value: AiConversationTurn) => void;
    (aiAgentApi.sendTurn as jest.Mock).mockImplementationOnce(
      () =>
        new Promise<AiConversationTurn>((resolve) => {
          resolveTurn = resolve;
        }),
    );

    draft('Câu hỏi đầu tiên hợp lệ');
    renderer.act(() => send()());
    await settle();

    // Input is cleared as soon as submission enters conversation
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe('');
    expect(JSON.stringify(tree.toJSON())).toContain('Câu hỏi đầu tiên hợp lệ');

    // User types next question while AI is still responding
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.editable).toBe(true);
    draft('Câu hỏi tiếp theo đang gõ');
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe(
      'Câu hỏi tiếp theo đang gõ',
    );

    // AI response arrives: new draft must NOT be erased
    resolveTurn(makeTurn('turn-1', 1, 'Câu hỏi đầu tiên hợp lệ', 'Phản hồi đầu tiên'));
    await settle();
    expect(tree.root.findByProps({ testID: 'chatbot-draft' }).props.value).toBe(
      'Câu hỏi tiếp theo đang gõ',
    );
  });
});

describe('ChatGiHiHi presentation helpers', () => {
  it('validates Unicode code points and blocks malformed/sensitive source URLs', () => {
    expect(questionIssue('  ')).not.toBeNull();
    for (const message of ['3', '60', 'OK', 'Có']) expect(questionIssue(message)).toBeNull();
    expect(questionIssue('🏋'.repeat(1000))).toBeNull();
    expect(questionIssue('a'.repeat(1001))).not.toBeNull();
    for (const value of [
      'javascript:alert(1)',
      'http://who.int',
      'https://secret@who.int',
      'https://127.0.0.1/private',
      'https://service.internal',
      'docs/private.md',
    ]) {
      expect(safeSourceUrl(value)).toBeNull();
    }
    expect(safeSourceUrl('https://www.who.int/example')).toBe('https://www.who.int/example');
  });

  it('formats persisted AI turns and redacts server errors', () => {
    expect(answerPresentation({ ...legacyResult, resultType: 'INSUFFICIENT_DATA' }).body).not.toBe(
      legacyResult.answer,
    );
    expect(answerPresentation({ ...legacyResult, resultType: 'BLOCKED' }).information).toBe(false);
    expect(answerPresentation({ ...legacyResult, runStatus: 'FAILED' }).information).toBe(false);
    expect(turnPresentation(makeTurn('t1', 1, 'Q', 'A', 'FAILED')).failed).toBe(true);
    const failedInbody = turnPresentation({
      ...makeTurn('inbody-disabled', 2, 'Đọc phiếu InBody', null, 'FAILED', 'INSUFFICIENT_DATA'),
      reasonCode: 'WF_FEATURE_DISABLED',
    });
    expect(failedInbody.failed).toBe(true);
    expect(failedInbody.body).toContain('đang tắt trên máy chủ');
    expect(failedInbody.body).not.toContain('tra cứu');
    expect(failedInbody.body).not.toContain('chính sách');
    const failedMedia = turnPresentation({
      ...makeTurn('inbody-media', 3, 'Đọc phiếu InBody', null, 'FAILED', 'INSUFFICIENT_DATA'),
      reasonCode: 'MEDIA_FETCH_FAILED',
    });
    expect(failedMedia.title).toBe('Chưa đọc được ảnh đã gửi');
    expect(failedMedia.body).toContain('chưa lấy được ảnh');
    expect(failedMedia.failed).toBe(true);
    expect(turnPresentation({
      ...makeTurn('inbody-timeout', 3, 'Đọc phiếu InBody', null, 'FAILED'),
      reasonCode: 'WF_PROVIDER_TIMEOUT',
    }).body).toContain('Hết thời gian');
    expect(turnPresentation(makeTurn('t1-ok', 1, 'Q', 'A', 'SUCCEEDED')).provenance).toBe('ChatGiHiHi');
    expect(turnPresentation(makeTurn('t1-ok', 1, 'Q', 'A', 'SUCCEEDED')).provenance).not.toContain('Lịch sử đã lưu');
    expect(
      turnPresentation({
        ...makeTurn('t2', 2, 'Q', null, 'SUCCEEDED', 'CLARIFICATION_REQUIRED'),
        clarificationQuestion: 'Bạn muốn tập tại nhà hay phòng gym?',
      }).body,
    ).toBe('Bạn muốn tập tại nhà hay phòng gym?');
    for (const status of [0, 400, 401, 403, 404, 429, 500, 502, 503, 504]) {
      expect(chatbotError(new ApiError(status, 'SECRET UUID stack trace'))).not.toContain('SECRET');
    }
    expect(
      turnPresentation({
        ...makeTurn('t-disabled', 3, 'Q', 'Tính năng sinh giáo án đang tắt.', 'SUCCEEDED', 'BLOCKED'),
        reasonCode: 'WF_FEATURE_DISABLED',
      }).body,
    ).not.toContain('chính sách an toàn');
    expect(
      turnPresentation({
        ...makeTurn('t-unverified', 4, 'Q', '', 'SUCCEEDED', 'BLOCKED'),
        reasonCode: 'UNVERIFIED_CITATION',
      }).body,
    ).not.toContain('chính sách an toàn');
  });

  it('renders inline clarification chips and compact final proposal card in StudentChatbotTabScreen without technical enums', async () => {
    const api = aiAgentApi as jest.Mocked<typeof aiAgentApi>;
    const mockGetCapabilities = jest.fn().mockResolvedValue({
      datedPlannerEnabled: true,
      planDayPatchSaveEnabled: true,
      planRangeCreateEnabled: false,
      inbodyExtractEnabled: true,
      inbodyConfirmSaveEnabled: true,
      datedPlannerApplyEnabled: false,
      datedPlannerMaxDays: 90,
    });
    const mockGetDraft = jest.fn().mockResolvedValue({
      draftId: 'draft-inline-1',
      workflowType: 'PLAN_DAY_PATCH',
      conversationId: 'conv-1',
      actorId: 'student-1',
      actorRole: 'STUDENT',
      subjectId: 'student-1',
      coachingPeriodId: null,
      coachingMode: 'SELF_DIRECTED',
      revision: 1,
      latestRevision: 1,
      status: 'NEEDS_INPUT',
      timeContext: {
        serverNow: '2026-12-09T10:00:00Z',
        timezone: 'Asia/Ho_Chi_Minh',
        localToday: '2026-12-09',
        weekStartsOn: 'MONDAY',
        frozenAt: '2026-12-09T10:00:00Z',
      },
      resolvedPeriod: {
        status: 'NEEDS_CLARIFICATION',
        startDate: null,
        endExclusive: null,
        inclusiveEndDate: null,
        totalDays: 0,
        rawExpression: '',
        resolutionRule: null,
        clarificationReason: 'MISSING_TARGET_DATE',
        clarificationOptions: [],
      },
      sourceVersions: {},
      payload: {
        resolvedExerciseRef: {
          source: 'CUSTOM',
          catalogExerciseId: null,
          catalogVariationId: null,
          displayName: 'Lat pulldown',
          variantLabel: null,
          matchMethod: 'UNMATCHED',
          confirmationState: 'PENDING_CUSTOM_CONFIRMATION',
          sourceMediaId: null,
          recognitionTurnId: null,
          recognitionId: null,
        },
      },
      explanation: 'Bạn muốn tập Lat pulldown vào ngày nào?',
      missingData: ['targetDate'],
      clarification: {
        clarificationType: 'SELECT_PERIOD',
        question: 'Bạn muốn tập Lat pulldown vào ngày nào?',
        options: [
          { optionId: 'TODAY', label: 'Hôm nay', startDate: '2026-12-09' },
          { optionId: 'TOMORROW', label: 'Ngày mai', startDate: '2026-12-10' },
        ],
      },
      warnings: [],
      references: {},
      sourceTurnId: 'turn-1',
      sourceAiRunId: 'run-1',
      expiresAt: null,
      createdAt: '2026-12-09T10:00:00Z',
      updatedAt: '2026-12-09T10:00:00Z',
    });
    const readyDraft = {
      draftId: 'draft-inline-1',
      workflowType: 'PLAN_DAY_PATCH' as const,
      conversationId: 'conv-1',
      actorId: 'student-1',
      actorRole: 'STUDENT' as const,
      subjectId: 'student-1',
      coachingPeriodId: null,
      coachingMode: 'SELF_DIRECTED' as const,
      revision: 2,
      latestRevision: 2,
      status: 'DRAFT_READY' as const,
      timeContext: {
        serverNow: '2026-12-09T10:00:00Z',
        timezone: 'Asia/Ho_Chi_Minh',
        localToday: '2026-12-09',
        weekStartsOn: 'MONDAY' as const,
        frozenAt: '2026-12-09T10:00:00Z',
      },
      resolvedPeriod: {
        status: 'RESOLVED' as const,
        startDate: '2026-12-10',
        endExclusive: '2026-12-11',
        inclusiveEndDate: '2026-12-10',
        totalDays: 1,
        rawExpression: 'Ngày mai',
        resolutionRule: 'USER_CLARIFIED:TOMORROW',
        clarificationReason: null,
        clarificationOptions: [],
      },
      sourceVersions: { sourceKind: 'NEW_TEMPLATE' },
      payload: {
        targetDate: '2026-12-10',
        addedItemId: 'wf12-lat-1',
        noOp: false,
        resolvedExerciseRef: {
          source: 'CUSTOM',
          catalogExerciseId: null,
          catalogVariationId: null,
          displayName: 'Lat pulldown',
          variantLabel: null,
          matchMethod: 'UNMATCHED',
          confirmationState: 'PENDING_CUSTOM_CONFIRMATION',
          sourceMediaId: null,
          recognitionTurnId: null,
          recognitionId: null,
        },
        days: {
          '2026-12-10': {
            title: '',
            workoutTime: '',
            exercises: [
              {
                id: '',
                name: 'Lat pulldown',
                sets: '3',
                kind: 'reps',
                count: '10',
                load: '',
                loadGuidance: 'Chọn mức tạ vừa sức (RIR 2–3)',
                restSeconds: 90,
                time: '18:00',
                source: 'CUSTOM',
                itemId: 'wf12-lat-1',
                order: 0,
              },
            ],
            meals: [],
          },
        },
      },
      explanation: null,
      missingData: [],
      clarification: null,
      warnings: [],
      references: {},
      domainResult: null,
      aiRunId: null,
      sourceTurnId: 'turn-1',
      sourceAiRunId: 'run-1',
      expiresAt: null,
      createdAt: '2026-12-09T10:00:00Z',
      updatedAt: '2026-12-09T10:01:00Z',
    };
    const mockClarify = jest.fn().mockImplementation(async () => {
      mockGetDraft.mockResolvedValue(readyDraft);
      return {
        ...readyDraft,
        operationType: 'CLARIFY',
        operationStatus: 'COMPLETED',
        message: 'Ready',
      };
    });
    const mockDecide = jest.fn().mockImplementation(async () => {
      const saved = {
        draftId: 'draft-inline-1',
        workflowType: 'PLAN_DAY_PATCH' as const,
        conversationId: 'conv-1',
        actorId: 'student-1',
        actorRole: 'STUDENT' as const,
        subjectId: 'student-1',
        coachingPeriodId: null,
        coachingMode: 'SELF_DIRECTED' as const,
        revision: 3,
        latestRevision: 3,
        status: 'SAVED_TO_LIBRARY' as const,
        operationType: 'ACCEPT' as const,
        operationStatus: 'COMPLETED' as const,
        timeContext: readyDraft.timeContext,
        resolvedPeriod: readyDraft.resolvedPeriod,
        sourceVersions: {},
        payload: {},
        explanation: null,
        missingData: [],
        clarification: null,
        warnings: [],
        references: {},
        domainResult: { templateId: 'tpl-inline-1', templateName: 'Bổ sung Lat pulldown (2026-12-10)' },
        aiRunId: null,
        sourceTurnId: 'turn-1',
        sourceAiRunId: 'run-1',
        expiresAt: null,
        createdAt: '2026-12-09T10:00:00Z',
        updatedAt: '2026-12-09T10:02:00Z',
        message: 'Accepted',
      };
      mockGetDraft.mockResolvedValue(saved);
      return saved;
    });
    const apiMutable = api as unknown as Record<string, unknown>;
    apiMutable.getWorkflowCapabilities = mockGetCapabilities;
    mockGetDraft.mockRejectedValueOnce(new Error('offline'));
    apiMutable.getWorkflowDraft = mockGetDraft;
    apiMutable.clarifyWorkflowDraft = mockClarify;
    apiMutable.decideWorkflowDraft = mockDecide;

    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'student-1', capabilities: { hasStudentProfile: true, hasTrainerProfile: false } },
      activeCapability: 'STUDENT',
    });
    api.createConversation.mockResolvedValue({
      conversationId: 'conv-1',
      actorRole: 'STUDENT',
      subjectId: 'student-1',
      title: 'Tập',
      status: 'ACTIVE',
      updatedAt: '2026-12-09T10:00:00Z',
    });
    api.sendTurn.mockResolvedValue({
      turnId: 'turn-1',
      turnIndex: 1,
      aiRunId: 'run-1',
      userMessage: 'Tôi muốn tập bài này',
      assistantMessage: null,
      clarificationQuestion: 'Bạn muốn tập Lat pulldown vào ngày nào?',
      resultType: 'CLARIFICATION_REQUIRED',
      reasonCode: 'MISSING_TARGET_DATE',
      citations: [],
      proposalDraft: null,
      status: 'SUCCEEDED',
      createdAt: '2026-12-09T10:00:00Z',
      workflowDraftSummary: {
        draftId: 'draft-inline-1',
        draftType: 'PLAN_DAY_PATCH',
        revision: 1,
        status: 'NEEDS_INPUT',
      },
    });

    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => {
      tree = renderer.create(
        <ChatbotSessionProvider>
          <StudentChatbotTabScreen />
        </ChatbotSessionProvider>,
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    await renderer.act(async () => {
      tree.root.findByProps({ testID: 'chatbot-draft' }).props.onChangeText('Tôi muốn tập bài này');
    });
    await renderer.act(async () => {
      tree.root.findByProps({ testID: 'chatbot-send' }).props.onPress();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockGetDraft).toHaveBeenCalledTimes(1);
    await renderer.act(async () => {
      tree.root.findByProps({ testID: 'retry-workflow-draft' }).props.onPress();
    });
    expect(mockGetDraft).toHaveBeenCalledTimes(2);
    expect(tree.root.findByProps({ testID: 'inline-workflow-clarify-draft-inline-1' })).toBeTruthy();
    const chipTomorrow = tree.root.findByProps({ testID: 'inline-chip-period-TOMORROW-1' });
    await renderer.act(async () => {
      chipTomorrow.props.onPress();
    });
    expect(mockClarify).not.toHaveBeenCalled();
    await renderer.act(async () => {
      tree.root.findByProps({testID:"chatbot-send"}).props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockClarify).toHaveBeenCalledWith('draft-inline-1', expect.objectContaining({
      clarificationType: 'SELECT_PERIOD',
      selection: { optionId: 'TOMORROW', startDate: '2026-12-10' },
    }));
    expect(tree.root.findByProps({ testID: 'inline-workflow-ready-draft-inline-1' })).toBeTruthy();

    const compactTexts = tree.root.findAllByType(Text).map((n) => String(n.props.children ?? '')).join(' ');
    expect(compactTexts).toContain('Bổ sung Lat pulldown (10/12/2026)');
    expect(compactTexts).toContain('10/12/2026 · 18:00');
    expect(compactTexts).toContain('Xem chi tiết');
    expect(compactTexts).toContain('Lưu giáo án');
    expect(compactTexts).not.toContain('Mở trong kho giáo án');
    expect(compactTexts).not.toContain('Nghỉ 90 giây');
    expect(compactTexts).not.toContain('Thu hồi chia sẻ');
    expect(compactTexts).not.toContain('NEEDS_INPUT');
    expect(compactTexts).not.toContain('DRAFT_READY');
    expect(compactTexts).not.toContain('· CUSTOM');
    expect(mockDecide).not.toHaveBeenCalled();

    // Open minimal popup -> inspect calendar & pre-selected target day -> close with X keeps card & causes 0 saves
    await renderer.act(async () => {
      tree.root.findByProps({ testID: 'open-workflow-draft-draft-inline-1' }).props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(tree.root.findByProps({ testID: 'wf-workout-popup' })).toBeTruthy();
    const modalTexts = tree.root.findAllByType(Text).map((n) => String(n.props.children ?? '')).join(' ');
    expect(modalTexts).toContain('Ngày 10/12/2026');
    expect(modalTexts).toContain('Lat pulldown · Bài ngoài thư viện');
      expect(modalTexts).not.toContain('Bài ngoài thư viện · 18:00');
      expect(tree.root.findAllByType(Text).some(node => node.props.children === '18:00')).toBe(true);
    expect(modalTexts).toContain('Nghỉ 90 giây');
    expect(tree.root.findAllByProps({ testID: 'wf-accept-btn' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'wf-open-library-btn' })).toHaveLength(0);

    await renderer.act(async () => {
      tree.root.findByProps({ testID: 'wf-close-preview' }).props.onPress();
    });
    expect(mockDecide).not.toHaveBeenCalled();
    expect(tree.root.findByProps({ testID: 'inline-workflow-ready-draft-inline-1' })).toBeTruthy();

    // Direct Save from chat card ("Lưu giáo án") -> transitions button to disabled "Đã lưu", no library link
    await renderer.act(async () => {
      tree.root.findByProps({ testID: 'inline-save-draft-draft-inline-1' }).props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockDecide).toHaveBeenCalledTimes(1);
    expect(mockDecide).toHaveBeenCalledWith('draft-inline-1', expect.objectContaining({
      action: 'ACCEPT',
      saveMode: 'SAVE_AS_NEW_TEMPLATE',
    }));
    expect(tree.root.findByProps({ testID: 'inline-workflow-saved-draft-inline-1' })).toBeTruthy();
    const afterSaveTexts = tree.root.findAllByType(Text).map((n) => String(n.props.children ?? '')).join(' ');
    expect(afterSaveTexts).toContain('Đã lưu');
    expect(afterSaveTexts).toContain('Xem chi tiết');
    expect(afterSaveTexts).not.toContain('Mở trong kho giáo án');
    expect(afterSaveTexts).not.toContain('Thu hồi chia sẻ');
    expect(tree.root.findByProps({ testID: 'inline-save-draft-draft-inline-1' }).props.disabled).toBe(true);
    expect(mockPush).not.toHaveBeenCalled();
  });
});
