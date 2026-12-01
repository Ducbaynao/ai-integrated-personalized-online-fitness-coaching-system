import React from 'react';
import { Appearance, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { lightSemanticColors } from '@/design-system/tokens/colors';
import renderer, { act } from 'react-test-renderer';
import { AiAgentConversationScreen } from '@/features/ai-knowledge/AiAgentConversationScreen';
import { useAuth } from '@/features/auth/AuthContext';
import { aiAgentApi } from '@/services/aiAgentApi';

jest.mock('@/features/auth/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/services/aiAgentApi', () => ({
  aiAgentApi: {
    createConversation: jest.fn(),
    sendTurn: jest.fn(),
    listConversations: jest.fn(),
    getConversation: jest.fn(),
    cancelTurn: jest.fn(),
  },
}));

describe('AiAgentConversationScreen (AG-M4)', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'user-1', capabilities: { hasStudentProfile: true, hasTrainerProfile: false } },
      activeCapability: 'STUDENT',
    });
  });

  it('keeps the Agent frontend light when the operating system reports dark mode', async () => {
    const systemTheme = jest.spyOn(Appearance, 'getColorScheme').mockReturnValue('dark');
    let tree!: renderer.ReactTestRenderer;
    try {
      await act(async () => { tree = renderer.create(<AiAgentConversationScreen />); });
      expect(StyleSheet.flatten(tree.root.findByType(SafeAreaView).props.style).backgroundColor).toBe(lightSemanticColors.canvas);
      expect(aiAgentApi.createConversation).not.toHaveBeenCalled();
      expect(aiAgentApi.sendTurn).not.toHaveBeenCalled();
    } finally { await act(async () => tree?.unmount()); systemTheme.mockRestore(); }
  });

  it.each(['Hi', 'x'.repeat(1001)])('explains invalid question length without sending: %.10s', async (message) => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<AiAgentConversationScreen />); });
    await act(async () => { tree.root.findByProps({ placeholder: 'Nhập câu hỏi...' }).props.onChangeText(message); });
    const send = tree.root.findAllByProps({ accessibilityRole: 'button' })
      .find((node) => node.findAllByType(Text).some((text) => text.props.children === 'Gửi'))!;
    await act(async () => { await send.props.onPress(); });
    expect(aiAgentApi.createConversation).not.toHaveBeenCalled();
    expect(aiAgentApi.sendTurn).not.toHaveBeenCalled();
    expect(tree.root.findAllByType(Text).some((node) => node.props.children === 'Câu hỏi cần từ 5 đến 1000 ký tự.')).toBe(true);
    await act(async () => { tree.unmount(); });
  });

  it('opens saved history, starts a new conversation, and retries a failed list', async () => {
    (aiAgentApi.listConversations as jest.Mock).mockRejectedValueOnce(new Error('offline')).mockResolvedValue([
      { conversationId: 'saved', actorRole: 'STUDENT', title: 'Hội thoại đã lưu', updatedAt: '2026-11-29T04:00:00Z' },
      { conversationId: 'trainer', actorRole: 'TRAINER', title: 'Hội thoại Trainer', updatedAt: '2026-11-29T04:00:00Z' },
    ]);
    (aiAgentApi.getConversation as jest.Mock).mockResolvedValue({ turns: [
      { turnId: 'old', userMessage: 'Câu hỏi cũ', assistantMessage: 'Nội dung đã lưu', citations: [], resultType: 'INFORMATION' },
    ] });
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<AiAgentConversationScreen />); });
    const button = (label: string) => tree.root.findAllByProps({ accessibilityRole: 'button' })
      .find((node) => node.findAllByType(Text).some((text) => text.props.children === label))!;
    await act(async () => { button('Lịch sử').props.onPress(); });
    expect(tree.root.findAllByType(Text).some((node) => node.props.children === 'Không thể tải danh sách hội thoại.')).toBe(true);
    await act(async () => { button('Tải lại danh sách').props.onPress(); });
    expect(tree.root.findAllByType(Text).some((node) => node.props.children === 'Hội thoại Trainer')).toBe(false);
    await act(async () => { button('Hội thoại đã lưu').props.onPress(); });
    expect(aiAgentApi.getConversation).toHaveBeenCalledWith('saved', expect.any(AbortSignal));
    expect(tree.root.findAllByType(Text).some((node) => node.props.children === 'Nội dung đã lưu')).toBe(true);
    await act(async () => { button('Hội thoại mới').props.onPress(); });
    expect(tree.root.findAllByType(Text).some((node) => node.props.children === 'Nội dung đã lưu')).toBe(false);
    expect(aiAgentApi.createConversation).not.toHaveBeenCalled();
    await act(async () => { tree.unmount(); });
  });

  it('loads existing conversation history before allowing a new turn', async () => {
    (aiAgentApi.getConversation as jest.Mock).mockResolvedValue({
      turns: [{ turnId: 'historic', userMessage: 'Câu hỏi trước', assistantMessage: 'Lịch sử được tải',
        resultType: 'INFORMATION', citations: [], status: 'SUCCEEDED' }],
    });
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<AiAgentConversationScreen initialConversationId="saved" />); });
    expect(aiAgentApi.getConversation).toHaveBeenCalledWith('saved', expect.any(AbortSignal));
    expect(tree.root.findAllByType(Text).some((node) => node.props.children === 'Lịch sử được tải')).toBe(true);
    expect(aiAgentApi.createConversation).not.toHaveBeenCalled();
  });

  it('retries history loading after a failure and does not send without history', async () => {
    (aiAgentApi.getConversation as jest.Mock).mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ turns: [] });
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<AiAgentConversationScreen initialConversationId="saved" />); });
    expect(tree.root.findByProps({ placeholder: 'Nhập câu hỏi...' }).props.editable).toBe(false);
    const retry = tree.root.findAllByProps({ accessibilityRole: 'button' })
      .find((node) => node.findAllByType(Text).some((text) => text.props.children === 'Thử tải lại'))!;
    await act(async () => { retry.props.onPress(); });
    expect(aiAgentApi.getConversation).toHaveBeenCalledTimes(2);
    expect(tree.root.findByProps({ placeholder: 'Nhập câu hỏi...' }).props.editable).toBe(true);
  });

  it('retry preserves operation key, payload and turn ID after a lost response', async () => {
    (aiAgentApi.getConversation as jest.Mock).mockResolvedValue({ turns: [] });
    (aiAgentApi.sendTurn as jest.Mock).mockRejectedValueOnce(new Error('lost response'))
      .mockResolvedValueOnce({ turnId: 'retry-turn', userMessage: 'Câu hỏi retry', assistantMessage: 'Đã phục hồi',
        resultType: 'INFORMATION', citations: [], status: 'SUCCEEDED' });
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<AiAgentConversationScreen initialConversationId="saved" />); });
    await act(async () => { tree.root.findByProps({ placeholder: 'Nhập câu hỏi...' }).props.onChangeText('Câu hỏi retry'); });
    const button = (label: string) => tree.root.findAllByProps({ accessibilityRole: 'button' })
      .find((node) => node.findAllByType(Text).some((text) => text.props.children === label))!;
    await act(async () => { await button('Gửi').props.onPress(); });
    await act(async () => { button('Thử lại').props.onPress(); });
    const [first, second] = (aiAgentApi.sendTurn as jest.Mock).mock.calls;
    expect(second[0]).toBe(first[0]);
    expect(second[1]).toBe(first[1]);
    expect(second[3]).toEqual(first[3]);
    expect(tree.root.findAllByType(Text).some((node) => node.props.children === 'Đã phục hồi')).toBe(true);
  });

  it('creates conversation, sends turn, and renders verified citations without apply action', async () => {
    (aiAgentApi.createConversation as jest.Mock).mockResolvedValue({
      conversationId: 'conv-1',
      actorRole: 'STUDENT',
      subjectId: 'stu-1',
      title: 'Hỏi đáp',
      status: 'ACTIVE',
      updatedAt: '2026-11-26T00:00:00Z',
    });
    (aiAgentApi.sendTurn as jest.Mock).mockResolvedValue({
      turnId: 'turn-1',
      turnIndex: 1,
      aiRunId: 'run-1',
      userMessage: 'WHO khuyến nghị vận động thế nào?',
      assistantMessage: 'Người trưởng thành nên tập 150-300 phút mỗi tuần.',
      clarificationQuestion: null,
      resultType: 'INFORMATION',
      reasonCode: 'NONE',
      citations: [
        {
          documentId: 'WHO-PA-SB-2020-VI-01',
          version: '1.1.0',
          sourceId: 'WHO-PA-SB-2020',
          locator: { sourcePath: 'who.md', heading: 'Adults', sectionIndex: 0 },
          quoteOrExcerpt: '150-300 minutes',
        },
      ],
      proposalDraft: null,
      status: 'SUCCEEDED',
      createdAt: '2026-11-26T00:00:01Z',
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AiAgentConversationScreen />);
    });

    const input = tree.root.findByProps({ placeholder: 'Nhập câu hỏi...' });
    await act(async () => {
      input.props.onChangeText('WHO khuyến nghị vận động thế nào?');
    });

    const sendBtn = tree.root.findAllByProps({ accessibilityRole: 'button' })
      .find((node) => node.findAllByType(Text).some((text) => text.props.children === 'Gửi'))!;
    await act(async () => {
      await sendBtn.props.onPress();
    });

    const allTexts = tree.root.findAllByType(Text).map((t) =>
      Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children),
    );
    expect(allTexts).toContain('Người trưởng thành nên tập 150-300 phút mỗi tuần.');
    expect(allTexts).toContain('• WHO-PA-SB-2020-VI-01 (v1.1.0)');
  });

  it('calls server cancelTurn when cancelling an in-flight request', async () => {
    (aiAgentApi.createConversation as jest.Mock).mockResolvedValue({
      conversationId: 'conv-2',
      actorRole: 'STUDENT',
      subjectId: 'stu-1',
      title: 'Hỏi đáp',
      status: 'ACTIVE',
      updatedAt: '2026-11-26T00:00:00Z',
    });
    let rejectSend!: (err: Error) => void;
    (aiAgentApi.sendTurn as jest.Mock).mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectSend = reject;
        }),
    );
    (aiAgentApi.cancelTurn as jest.Mock).mockResolvedValue({});

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AiAgentConversationScreen />);
    });

    const input = tree.root.findByProps({ placeholder: 'Nhập câu hỏi...' });
    await act(async () => {
      input.props.onChangeText('Hỏi kỹ thuật squat');
    });

    const sendBtn = tree.root.findAllByProps({ accessibilityRole: 'button' })
      .find((node) => node.findAllByType(Text).some((text) => text.props.children === 'Gửi'))!;
    await act(async () => {
      void sendBtn.props.onPress();
    });

    const cancelBtn = tree.root
      .findAllByProps({ accessibilityRole: 'button' })
      .find((b) => b.findAllByType(Text).some((t) => t.props.children === 'Hủy'));
    expect(cancelBtn).toBeTruthy();

    await act(async () => {
      cancelBtn!.props.onPress();
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      rejectSend(abortErr);
    });

    expect(aiAgentApi.cancelTurn).toHaveBeenCalledWith('conv-2', expect.any(String));
  });

  it('clears local turns when capability or user switches', async () => {
    (aiAgentApi.createConversation as jest.Mock).mockResolvedValue({
      conversationId: 'conv-3',
      actorRole: 'STUDENT',
      subjectId: 'stu-1',
      title: 'Hỏi đáp',
      status: 'ACTIVE',
      updatedAt: '2026-11-26T00:00:00Z',
    });
    (aiAgentApi.sendTurn as jest.Mock).mockResolvedValue({
      turnId: 'turn-3',
      turnIndex: 1,
      aiRunId: 'run-3',
      userMessage: 'Câu hỏi riêng',
      assistantMessage: 'Trả lời riêng',
      clarificationQuestion: null,
      resultType: 'INFORMATION',
      reasonCode: 'NONE',
      citations: [],
      proposalDraft: null,
      status: 'SUCCEEDED',
      createdAt: '2026-11-26T00:00:01Z',
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AiAgentConversationScreen />);
    });

    const input = tree.root.findByProps({ placeholder: 'Nhập câu hỏi...' });
    await act(async () => {
      input.props.onChangeText('Câu hỏi riêng');
    });
    await act(async () => {
      await tree.root.findAllByProps({ accessibilityRole: 'button' })
        .find((node) => node.findAllByType(Text).some((text) => text.props.children === 'Gửi'))!.props.onPress();
    });

    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'user-2', capabilities: { hasStudentProfile: false, hasTrainerProfile: true } },
      activeCapability: 'TRAINER',
    });
    await act(async () => {
      tree.update(<AiAgentConversationScreen />);
    });

    const allTexts = tree.root.findAllByType(Text).map((t) =>
      Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children),
    );
    expect(allTexts).not.toContain('Trả lời riêng');
  });

  it('normalizes Trainer general context without subjectId and isolates history from student conversations', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'trainer-1', capabilities: { hasStudentProfile: false, hasTrainerProfile: true } },
      activeCapability: 'TRAINER',
    });
    (aiAgentApi.listConversations as jest.Mock).mockResolvedValue([
      {
        conversationId: 'conv-general',
        actorRole: 'STUDENT',
        subjectId: 'trainer-1',
        title: 'Hỏi đáp kiến thức chung',
        status: 'ACTIVE',
        updatedAt: '2026-11-29T01:00:00Z',
      },
      {
        conversationId: 'conv-student-a',
        actorRole: 'TRAINER',
        subjectId: 'stu-A',
        title: 'Hỏi riêng học viên A',
        status: 'ACTIVE',
        updatedAt: '2026-11-29T02:00:00Z',
      },
    ]);
    (aiAgentApi.createConversation as jest.Mock).mockResolvedValue({
      conversationId: 'conv-new-general',
      actorRole: 'STUDENT',
      subjectId: 'trainer-1',
      title: 'Nguyên tắc phục hồi chung?',
      status: 'ACTIVE',
      updatedAt: '2026-11-29T03:00:00Z',
    });
    (aiAgentApi.sendTurn as jest.Mock).mockResolvedValue({
      turnId: 'turn-gen-1',
      turnIndex: 1,
      aiRunId: 'run-gen-1',
      userMessage: 'Nguyên tắc phục hồi chung?',
      assistantMessage: 'Ngủ đủ và quản lý tải tập.',
      clarificationQuestion: null,
      resultType: 'INFORMATION',
      reasonCode: 'NONE',
      citations: [],
      proposalDraft: null,
      status: 'SUCCEEDED',
      createdAt: '2026-11-29T03:00:01Z',
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AiAgentConversationScreen actorRole="TRAINER" />);
    });

    const historyBtn = tree.root
      .findAllByProps({ accessibilityRole: 'button' })
      .find((b) => b.findAllByType(Text).some((t) => t.props.children === 'Lịch sử'))!;
    await act(async () => {
      historyBtn.props.onPress();
    });

    const historyTexts = tree.root.findAllByType(Text).map((t) =>
      Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children),
    );
    expect(historyTexts).toContain('Hỏi đáp kiến thức chung');
    expect(historyTexts).not.toContain('Hỏi riêng học viên A');

    const input = tree.root.findByProps({ placeholder: 'Nhập câu hỏi...' });
    await act(async () => {
      input.props.onChangeText('Nguyên tắc phục hồi chung?');
    });
    const sendBtn = tree.root
      .findAllByProps({ accessibilityRole: 'button' })
      .find((node) => node.findAllByType(Text).some((text) => text.props.children === 'Gửi'))!;
    await act(async () => {
      await sendBtn.props.onPress();
    });

    expect(aiAgentApi.createConversation).toHaveBeenCalledWith({
      actorRole: 'STUDENT',
      subjectId: undefined,
      title: 'Nguyên tắc phục hồi chung?',
    });
  });

  it('scopes Trainer student conversations by subjectId and clears turns when switching student', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'trainer-1', capabilities: { hasStudentProfile: false, hasTrainerProfile: true } },
      activeCapability: 'TRAINER',
    });
    (aiAgentApi.listConversations as jest.Mock).mockResolvedValue([
      {
        conversationId: 'conv-general',
        actorRole: 'STUDENT',
        subjectId: 'trainer-1',
        title: 'Hỏi đáp kiến thức chung',
        status: 'ACTIVE',
        updatedAt: '2026-11-29T01:00:00Z',
      },
      {
        conversationId: 'conv-stu-a',
        actorRole: 'TRAINER',
        subjectId: 'stu-A-1111',
        title: 'Theo dõi học viên A',
        status: 'ACTIVE',
        updatedAt: '2026-11-29T02:00:00Z',
      },
      {
        conversationId: 'conv-stu-b',
        actorRole: 'TRAINER',
        subjectId: 'stu-B-2222',
        title: 'Theo dõi học viên B',
        status: 'ACTIVE',
        updatedAt: '2026-11-29T02:30:00Z',
      },
    ]);
    (aiAgentApi.createConversation as jest.Mock).mockResolvedValue({
      conversationId: 'conv-stu-a-new',
      actorRole: 'TRAINER',
      subjectId: 'stu-A-1111',
      title: 'Tóm tắt buổi tập học viên A?',
      status: 'ACTIVE',
      updatedAt: '2026-11-29T03:00:00Z',
    });
    (aiAgentApi.sendTurn as jest.Mock).mockResolvedValue({
      turnId: 'turn-stu-a-1',
      turnIndex: 1,
      aiRunId: 'run-stu-a-1',
      userMessage: 'Tóm tắt buổi tập học viên A?',
      assistantMessage: 'Chỉ số tập luyện của học viên A ổn định.',
      clarificationQuestion: null,
      resultType: 'INFORMATION',
      reasonCode: 'NONE',
      citations: [],
      proposalDraft: null,
      status: 'SUCCEEDED',
      createdAt: '2026-11-29T03:00:01Z',
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AiAgentConversationScreen actorRole="TRAINER" subjectId="stu-A-1111" />);
    });

    expect(tree.root.findByProps({ testID: 'ai-agent-context-badge' }).props.children).toBe('Ngữ cảnh học viên được chọn');
    expect(tree.root.findAllByType(Text).some(node => String(node.props.children).includes('stu-A-11'))).toBe(false);

    const historyBtn = tree.root
      .findAllByProps({ accessibilityRole: 'button' })
      .find((b) => b.findAllByType(Text).some((t) => t.props.children === 'Lịch sử'))!;
    await act(async () => {
      historyBtn.props.onPress();
    });

    const historyTextsA = tree.root.findAllByType(Text).map((t) =>
      Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children),
    );
    expect(historyTextsA).toContain('Theo dõi học viên A');
    expect(historyTextsA).not.toContain('Theo dõi học viên B');
    expect(historyTextsA).not.toContain('Hỏi đáp kiến thức chung');

    const input = tree.root.findByProps({ placeholder: 'Nhập câu hỏi...' });
    await act(async () => {
      input.props.onChangeText('Tóm tắt buổi tập học viên A?');
    });
    const sendBtn = tree.root
      .findAllByProps({ accessibilityRole: 'button' })
      .find((node) => node.findAllByType(Text).some((text) => text.props.children === 'Gửi'))!;
    await act(async () => {
      await sendBtn.props.onPress();
    });

    expect(aiAgentApi.createConversation).toHaveBeenCalledWith({
      actorRole: 'TRAINER',
      subjectId: 'stu-A-1111',
      title: 'Tóm tắt buổi tập học viên A?',
    });

    // Switching student clears turns and scopes history to Student B
    await act(async () => {
      tree.update(<AiAgentConversationScreen actorRole="TRAINER" subjectId="stu-B-2222" />);
    });

    const textsAfterSwitch = tree.root.findAllByType(Text).map((t) =>
      Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children),
    );
    expect(textsAfterSwitch).not.toContain('Chỉ số tập luyện của học viên A ổn định.');

    const historyBtnB = tree.root
      .findAllByProps({ accessibilityRole: 'button' })
      .find((b) => b.findAllByType(Text).some((t) => t.props.children === 'Lịch sử'))!;
    await act(async () => {
      historyBtnB.props.onPress();
    });
    const historyTextsB = tree.root.findAllByType(Text).map((t) =>
      Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children),
    );
    expect(historyTextsB).toContain('Theo dõi học viên B');
    expect(historyTextsB).not.toContain('Theo dõi học viên A');
  });
});
