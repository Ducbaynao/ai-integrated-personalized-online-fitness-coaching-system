import React from 'react';
import { Appearance, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { lightSemanticColors } from '@/design-system/tokens/colors';
import * as ImagePicker from 'expo-image-picker';
import renderer, { act } from 'react-test-renderer';
import { AiAgentConversationScreen } from '@/features/ai-knowledge/AiAgentConversationScreen';
import { useAuth } from '@/features/auth/AuthContext';
import { aiAgentApi } from '@/services/aiAgentApi';
import { ApiError } from '@/services/apiClient';

jest.mock('@/features/auth/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock('@/services/aiAgentApi', () => {
  const actual = jest.requireActual('@/services/aiAgentApi');
  return {
    ...actual,
    aiAgentApi: {
      createConversation: jest.fn(),
      uploadExerciseImage: jest.fn(),
      sendTurn: jest.fn(),
      listConversations: jest.fn(),
      getConversation: jest.fn(),
      cancelTurn: jest.fn(),
    },
  };
});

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
    expect(
      tree.root.findAllByProps({ accessibilityLabel: 'Chọn ảnh bài tập JPEG hoặc PNG' }),
    ).toHaveLength(0);

    // Dual-role account currently in TRAINER capability also keeps Student image upload hidden
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'dual-1', capabilities: { hasStudentProfile: true, hasTrainerProfile: true } },
      activeCapability: 'TRAINER',
    });
    await act(async () => {
      tree.update(<AiAgentConversationScreen />);
    });
    expect(
      tree.root.findAllByProps({ accessibilityLabel: 'Chọn ảnh bài tập JPEG hoặc PNG' }),
    ).toHaveLength(0);
    await act(async () => {
      tree.unmount();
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

  it('Student picks, previews, uploads, sends exercise image turn, and renders scope limitations (IMG-09)', async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: 'file:///tmp/bench.jpg',
          fileName: 'bench.jpg',
          mimeType: 'image/jpeg',
          fileSize: 2048,
          width: 640,
          height: 480,
        },
      ],
    });
    (aiAgentApi.uploadExerciseImage as jest.Mock).mockResolvedValue({
      mediaId: 'media-bench-1',
      sha256: 'deadbeef',
      contentType: 'image/jpeg',
      sizeBytes: 2048,
    });
    (aiAgentApi.createConversation as jest.Mock).mockResolvedValue({
      conversationId: 'conv-img-1',
      actorRole: 'STUDENT',
      subjectId: 'user-1',
      title: 'Đây là bài tập gì?',
      status: 'ACTIVE',
      updatedAt: '2026-12-01T10:00:00Z',
    });
    (aiAgentApi.sendTurn as jest.Mock).mockResolvedValue({
      turnId: 'turn-img-1',
      turnIndex: 1,
      aiRunId: 'run-img-1',
      userMessage: 'Đây là bài tập gì trong ảnh?',
      assistantMessage: 'Ảnh cho thấy bài plank.',
      clarificationQuestion: null,
      resultType: 'INFORMATION',
      reasonCode: 'NONE',
      citations: [],
      proposalDraft: null,
      attachedMediaId: 'media-bench-1',
      status: 'SUCCEEDED',
      createdAt: '2026-12-01T10:00:01Z',
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AiAgentConversationScreen />);
    });

    const attachBtn = tree.root.findByProps({ accessibilityLabel: 'Chọn ảnh bài tập JPEG hoặc PNG' });
    expect(StyleSheet.flatten(attachBtn.props.style).minHeight).toBeGreaterThanOrEqual(44);
    await act(async () => {
      await attachBtn.props.onPress();
    });

    expect(tree.root.findByProps({ testID: 'exercise-image-preview-card' })).toBeTruthy();

    const quickChip = tree.root.findByProps({ accessibilityLabel: 'Điền nhanh câu hỏi nhận diện bài tập' });
    await act(async () => {
      quickChip.props.onPress();
    });

    const sendBtn = tree.root.findByProps({ accessibilityLabel: 'Gửi câu hỏi' });
    expect(StyleSheet.flatten(sendBtn.props.style).minHeight).toBeGreaterThanOrEqual(44);
    await act(async () => {
      await sendBtn.props.onPress();
    });

    expect(aiAgentApi.uploadExerciseImage).toHaveBeenCalledWith(
      { fileUri: 'file:///tmp/bench.jpg', fileName: 'bench.jpg', mimeType: 'image/jpeg' },
      expect.any(AbortSignal),
    );
    expect(aiAgentApi.sendTurn).toHaveBeenCalledWith(
      'conv-img-1',
      'Đây là bài tập gì trong ảnh?',
      expect.any(AbortSignal),
      expect.objectContaining({ mediaId: 'media-bench-1' }),
    );
    expect(tree.root.findByProps({ testID: 'turn-attached-media-turn-img-1' })).toBeTruthy();
    const limitsBox = tree.root.findByProps({ testID: 'image-recognition-limits-turn-img-1' });
    const limitTexts = limitsBox.findAllByType(Text).map((t) => String(t.props.children)).join(' ');
    expect(limitTexts).toContain('nhận diện tên bài tập và biến thể');
    expect(limitTexts).toContain('trợ lý sẽ đề nghị bạn gửi ảnh khác');
    expect(limitTexts).toContain('Không đánh giá kỹ thuật, đếm số lần tập');
  });

  it('rejects HEIC, oversize, and pixel-bomb images without calling upload API', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AiAgentConversationScreen />);
    });
    const attachBtn = tree.root.findByProps({ accessibilityLabel: 'Chọn ảnh bài tập JPEG hoặc PNG' });

    // HEIC must be rejected without renaming to JPEG
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///photo.heic', fileName: 'photo.heic', mimeType: 'image/heic', fileSize: 1000 }],
    });
    await act(async () => {
      await attachBtn.props.onPress();
    });
    expect(aiAgentApi.uploadExerciseImage).not.toHaveBeenCalled();
    expect(tree.root.findAllByType(Text).some((t) => String(t.props.children).includes('HEIC'))).toBe(true);

    // > 10 MB rejected
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///big.jpg', fileName: 'big.jpg', mimeType: 'image/jpeg', fileSize: 11 * 1024 * 1024 }],
    });
    await act(async () => {
      await attachBtn.props.onPress();
    });
    expect(tree.root.findAllByType(Text).some((t) => String(t.props.children).includes('10 MB'))).toBe(true);

    // > 4096 dimension rejected
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///bomb.png', fileName: 'bomb.png', mimeType: 'image/png', fileSize: 1024, width: 5000, height: 5000 }],
    });
    await act(async () => {
      await attachBtn.props.onPress();
    });
    expect(tree.root.findAllByType(Text).some((t) => String(t.props.children).includes('4096'))).toBe(true);
  });

  it('handles feature-off 503 cleanly while allowing user to remove image and continue text-only', async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///tmp/squat.png', fileName: 'squat.png', mimeType: 'image/png', fileSize: 1024 }],
    });
    (aiAgentApi.uploadExerciseImage as jest.Mock).mockRejectedValueOnce(
      new ApiError(503, 'Tính năng hiện đang tắt'),
    );
    (aiAgentApi.createConversation as jest.Mock).mockResolvedValue({
      conversationId: 'conv-text-fallback',
      actorRole: 'STUDENT',
      subjectId: 'user-1',
      title: 'Kỹ thuật squat cơ bản?',
      status: 'ACTIVE',
      updatedAt: '2026-12-01T10:00:00Z',
    });
    (aiAgentApi.sendTurn as jest.Mock).mockResolvedValue({
      turnId: 'turn-text-1',
      turnIndex: 1,
      aiRunId: 'run-text-1',
      userMessage: 'Kỹ thuật squat cơ bản?',
      assistantMessage: 'Giữ lưng trung tính và kiểm soát biên độ.',
      clarificationQuestion: null,
      resultType: 'INFORMATION',
      reasonCode: 'NONE',
      citations: [],
      proposalDraft: null,
      status: 'SUCCEEDED',
      createdAt: '2026-12-01T10:00:02Z',
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AiAgentConversationScreen />);
    });
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Chọn ảnh bài tập JPEG hoặc PNG' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ placeholder: 'Nhập câu hỏi...' }).props.onChangeText('Kỹ thuật squat cơ bản?');
    });
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Gửi câu hỏi' }).props.onPress();
    });

    expect(aiAgentApi.sendTurn).not.toHaveBeenCalled();
    expect(
      tree.root.findAllByType(Text).some((t) => String(t.props.children).includes('bỏ ảnh để tiếp tục')),
    ).toBe(true);

    // Remove image and continue text-only
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Bỏ ảnh bài tập đã chọn' }).props.onPress();
    });
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Gửi câu hỏi' }).props.onPress();
    });
    expect(aiAgentApi.sendTurn).toHaveBeenCalledWith(
      'conv-text-fallback',
      'Kỹ thuật squat cơ bản?',
      expect.any(AbortSignal),
      expect.not.objectContaining({ mediaId: expect.anything() }),
    );
  });

  it('preserves operationKey and mediaId on retry, creates fresh identity on image swap, and handles 409/recovery/Trainer isolation', async () => {
    // Trainer scoping hides exercise-image attachment
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'trainer-1', capabilities: { hasStudentProfile: false, hasTrainerProfile: true } },
      activeCapability: 'TRAINER',
    });
    let trainerTree!: renderer.ReactTestRenderer;
    await act(async () => {
      trainerTree = renderer.create(<AiAgentConversationScreen actorRole="TRAINER" subjectId="stu-1" />);
    });
    expect(
      trainerTree.root.findAllByProps({ accessibilityLabel: 'Chọn ảnh bài tập JPEG hoặc PNG' }),
    ).toHaveLength(0);
    await act(async () => {
      trainerTree.unmount();
    });

    // Switch back to Student for retry, 409, image swap, and account switch tests
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'student-1', capabilities: { hasStudentProfile: true, hasTrainerProfile: false } },
      activeCapability: 'STUDENT',
    });
    (ImagePicker.launchImageLibraryAsync as jest.Mock)
      .mockResolvedValueOnce({
        canceled: false,
        assets: [{ uri: 'file:///img1.jpg', fileName: 'img1.jpg', mimeType: 'image/jpeg', fileSize: 1000 }],
      })
      .mockResolvedValueOnce({
        canceled: false,
        assets: [{ uri: 'file:///img2.jpg', fileName: 'img2.jpg', mimeType: 'image/jpeg', fileSize: 1000 }],
      });
    (aiAgentApi.uploadExerciseImage as jest.Mock)
      .mockResolvedValueOnce({ mediaId: 'media-1', sha256: 's1', contentType: 'image/jpeg', sizeBytes: 1000 })
      .mockResolvedValueOnce({ mediaId: 'media-2', sha256: 's2', contentType: 'image/jpeg', sizeBytes: 1000 });
    (aiAgentApi.createConversation as jest.Mock).mockResolvedValue({
      conversationId: 'conv-retry',
      actorRole: 'STUDENT',
      subjectId: 'student-1',
      title: 'Nhận diện bài tập',
      status: 'ACTIVE',
      updatedAt: '2026-12-01T10:00:00Z',
    });
    (aiAgentApi.sendTurn as jest.Mock)
      .mockRejectedValueOnce(new Error('network timeout'))
      .mockRejectedValueOnce(new ApiError(409, 'Conflict'))
      .mockResolvedValueOnce({
        turnId: 'turn-swapped',
        turnIndex: 1,
        aiRunId: 'run-swapped',
        userMessage: 'Nhận diện bài tập này',
        assistantMessage: 'Ứng viên: squat',
        clarificationQuestion: null,
        resultType: 'INFORMATION',
        reasonCode: 'NONE',
        citations: [],
        proposalDraft: null,
        attachedMediaId: 'media-2',
        status: 'SUCCEEDED',
        createdAt: '2026-12-01T10:00:03Z',
      });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AiAgentConversationScreen />);
    });
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Chọn ảnh bài tập JPEG hoặc PNG' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ placeholder: 'Nhập câu hỏi...' }).props.onChangeText('Nhận diện bài tập này');
    });
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Gửi câu hỏi' }).props.onPress();
    });

    // Retry keeps exact same operationKey, turnId, and mediaId (does not re-upload media-1)
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Thử lại lượt hỏi đáp' }).props.onPress();
    });
    const [call1, call2] = (aiAgentApi.sendTurn as jest.Mock).mock.calls;
    expect(call2[3]).toEqual(call1[3]);
    expect(call2[3].mediaId).toBe('media-1');
    expect(aiAgentApi.uploadExerciseImage).toHaveBeenCalledTimes(1);

    // 409 cleared retry button; swapping image creates new operationKey and uploads media-2
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Thử lại lượt hỏi đáp' })).toHaveLength(0);
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Đổi ảnh bài tập khác' }).props.onPress();
    });
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Gửi câu hỏi' }).props.onPress();
    });
    const call3 = (aiAgentApi.sendTurn as jest.Mock).mock.calls[2];
    expect(call3[3].mediaId).toBe('media-2');
    expect(call3[3].operationKey).not.toBe(call1[3].operationKey);
    expect(call3[3].turnId).not.toBe(call1[3].turnId);

    // Switching account clears previous turns and selected state
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'student-2', capabilities: { hasStudentProfile: true, hasTrainerProfile: false } },
      activeCapability: 'STUDENT',
    });
    await act(async () => {
      tree.update(<AiAgentConversationScreen />);
    });
    expect(tree.root.findAllByType(Text).some((t) => String(t.props.children).includes('Ứng viên: squat'))).toBe(false);
  });

  it.each(['new turn', 'saved history'])('shows the image clarification question from %s', async (mode) => {
    const question = 'Ảnh này chưa cho thấy đủ dấu hiệu để xác định bài tập. Bạn có thể gửi ảnh khác chụp rõ toàn thân và vị trí tay, chân không?';
    const turn = {
      turnId: 'ask-image', turnIndex: 1, userMessage: 'Nhận diện ảnh bài tập',
      assistantMessage: '', clarificationQuestion: question,
      resultType: 'CLARIFICATION_REQUIRED', reasonCode: 'CLARIFICATION_REQUIRED',
      citations: [], attachedMediaId: 'ask-media', status: 'SUCCEEDED',
    };
    (aiAgentApi.getConversation as jest.Mock).mockResolvedValue({ conversationId: 'ask-conv', turns: [turn] });
    (aiAgentApi.createConversation as jest.Mock).mockResolvedValue({ conversationId: 'ask-conv' });
    (aiAgentApi.sendTurn as jest.Mock).mockResolvedValue(turn);
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AiAgentConversationScreen initialConversationId={mode === 'saved history' ? 'ask-conv' : undefined} />);
    });
    if (mode === 'new turn') {
      await act(async () => {
        tree.root.findByProps({ placeholder: 'Nhập câu hỏi...' }).props.onChangeText('Nhận diện ảnh bài tập');
      });
      await act(async () => { await tree.root.findByProps({ accessibilityLabel: 'Gửi câu hỏi' }).props.onPress(); });
      expect(aiAgentApi.sendTurn).toHaveBeenCalledTimes(1);
    } else {
      expect(aiAgentApi.getConversation).toHaveBeenCalled();
      expect(aiAgentApi.sendTurn).not.toHaveBeenCalled();
    }
    const texts = tree.root.findAllByType(Text).map((node) => String(node.props.children));
    expect(texts).toContain(question);
    expect(texts.join(' ')).not.toContain('Chưa đủ dữ liệu hoặc bằng chứng hợp lệ');
    expect(texts.join(' ')).not.toContain('gián đoạn kỹ thuật');
    expect(texts.join(' ')).not.toContain('gpt-4.1');
    await act(async () => { tree.unmount(); });
  });

  it('distinguishes operational overload and timeout failures from missing evidence copy', async () => {
    (aiAgentApi.getConversation as jest.Mock).mockResolvedValue({
      conversationId: 'conv-ops',
      actorRole: 'STUDENT',
      subjectId: null,
      title: 'Kiểm tra trạng thái lỗi vận hành',
      status: 'ACTIVE',
      turns: [
        {
          turnId: 't-overload',
          turnIndex: 1,
          aiRunId: 'run-overload',
          userMessage: 'Nhận diện ảnh 1',
          assistantMessage: '',
          clarificationQuestion: null,
          resultType: 'INSUFFICIENT_DATA',
          reasonCode: 'PROVIDER_ERROR',
          citations: [],
          proposalDraft: null,
          attachedMediaId: 'media-1',
          status: 'FAILED',
          createdAt: '2026-12-01T10:00:00Z',
        },
        {
          turnId: 't-timeout',
          turnIndex: 2,
          aiRunId: 'run-timeout',
          userMessage: 'Nhận diện ảnh 2',
          assistantMessage: '',
          clarificationQuestion: null,
          resultType: 'INSUFFICIENT_DATA',
          reasonCode: 'TIMEOUT',
          citations: [],
          proposalDraft: null,
          attachedMediaId: 'media-2',
          status: 'FAILED',
          createdAt: '2026-12-01T10:01:00Z',
        },
        {
          turnId: 't-missing',
          turnIndex: 3,
          aiRunId: 'run-missing',
          userMessage: 'Câu hỏi thiếu dữ liệu',
          assistantMessage: '',
          clarificationQuestion: null,
          resultType: 'INSUFFICIENT_DATA',
          reasonCode: 'NO_RELEVANT_EVIDENCE',
          citations: [],
          proposalDraft: null,
          status: 'SUCCEEDED',
          createdAt: '2026-12-01T10:02:00Z',
        },
        {
          turnId: 't-quota', turnIndex: 4, userMessage: 'Nhận diện ảnh 4',
          assistantMessage: 'Không thể chạy dịch vụ nhận diện ảnh bài tập do lỗi kỹ thuật.',
          clarificationQuestion: null, resultType: 'INSUFFICIENT_DATA', reasonCode: 'PROVIDER_ERROR',
          citations: [], proposalDraft: null, attachedMediaId: 'media-4', status: 'FAILED',
          createdAt: '2026-12-01T10:03:00Z',
        },
      ],
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AiAgentConversationScreen initialConversationId="conv-ops" />);
    });

    const texts = tree.root.findAllByType(Text).map((t) => String(t.props.children));
    expect(
      texts.some((text) =>
        text.includes('Hệ thống phân tích đang quá tải hoặc gặp gián đoạn kỹ thuật. Vui lòng thử lại sau.'),
      ),
    ).toBe(true);
    expect(texts.some((text) => text.includes('Hết thời gian xử lý yêu cầu. Vui lòng thử lại sau.'))).toBe(true);
    expect(texts.some((text) => text.includes('Chưa đủ dữ liệu hoặc bằng chứng hợp lệ để kết luận.'))).toBe(true);
    expect(texts).toContain('Không thể chạy dịch vụ nhận diện ảnh bài tập do lỗi kỹ thuật.');
  });

  it('loads older turns and history pages via cursor without duplicating turns or losing selection', async () => {
    const apiAny = aiAgentApi as unknown as { listConversationsPage?: jest.Mock };
    apiAny.listConversationsPage = jest.fn()
      .mockResolvedValueOnce({
        items: [{ conversationId: 'conv-1', actorRole: 'STUDENT', subjectId: null, title: 'Cuộc 1', status: 'ACTIVE', updatedAt: '2026-12-02T00:00:00Z' }],
        nextCursor: '2026-12-02T00:00:00Z|conv-1',
        hasMore: true,
      })
      .mockResolvedValueOnce({
        items: [
          { conversationId: 'conv-1', actorRole: 'STUDENT', subjectId: null, title: 'Cuộc 1', status: 'ACTIVE', updatedAt: '2026-12-02T00:00:00Z' },
          { conversationId: 'conv-2', actorRole: 'STUDENT', subjectId: null, title: 'Cuộc 2', status: 'ACTIVE', updatedAt: '2026-12-01T00:00:00Z' },
        ],
        nextCursor: null,
        hasMore: false,
      });

    (aiAgentApi.getConversation as jest.Mock)
      .mockResolvedValueOnce({
        conversationId: 'conv-1',
        actorRole: 'STUDENT',
        subjectId: null,
        title: 'Cuộc 1',
        status: 'ACTIVE',
        turns: [{ turnId: 't-2', turnIndex: 2, aiRunId: 'r-2', userMessage: 'Hỏi 2', assistantMessage: 'Đáp 2', clarificationQuestion: null, resultType: 'INFORMATION', reasonCode: 'NONE', citations: [], proposalDraft: null, status: 'SUCCEEDED', createdAt: '2026-12-02T00:00:00Z' }],
        nextCursor: 'conv-1|2',
        hasMore: true,
      })
      .mockResolvedValueOnce({
        conversationId: 'conv-1',
        actorRole: 'STUDENT',
        subjectId: null,
        title: 'Cuộc 1',
        status: 'ACTIVE',
        turns: [
          { turnId: 't-1', turnIndex: 1, aiRunId: 'r-1', userMessage: 'Hỏi 1', assistantMessage: 'Đáp 1', clarificationQuestion: null, resultType: 'INFORMATION', reasonCode: 'NONE', citations: [], proposalDraft: null, status: 'SUCCEEDED', createdAt: '2026-12-01T00:00:00Z' },
          { turnId: 't-2', turnIndex: 2, aiRunId: 'r-2', userMessage: 'Hỏi 2', assistantMessage: 'Đáp 2', clarificationQuestion: null, resultType: 'INFORMATION', reasonCode: 'NONE', citations: [], proposalDraft: null, status: 'SUCCEEDED', createdAt: '2026-12-02T00:00:00Z' },
        ],
        nextCursor: null,
        hasMore: false,
      });

    let tree!: renderer.ReactTestRenderer;
    try {
      await act(async () => {
        tree = renderer.create(<AiAgentConversationScreen initialConversationId="conv-1" />);
      });

      await act(async () => {
        await tree.root.findByProps({ testID: 'ai-turns-load-older' }).props.onPress();
      });

      expect(aiAgentApi.getConversation).toHaveBeenNthCalledWith(2, 'conv-1', {
        cursor: 'conv-1|2',
        signal: expect.any(AbortSignal),
      });
      const turnTexts = tree.root.findAllByType(Text).map((t) => String(t.props.children));
      expect(turnTexts.filter((t) => t === 'Đáp 2')).toHaveLength(1);
      expect(turnTexts.filter((t) => t === 'Đáp 1')).toHaveLength(1);

      const historyBtn = tree.root.findAllByProps({ accessibilityRole: 'button' })
        .find((node) => node.findAllByType(Text).some((t) => t.props.children === 'Lịch sử'))!;
      await act(async () => { historyBtn.props.onPress(); });
      await act(async () => {
        await tree.root.findByProps({ testID: 'ai-history-load-more' }).props.onPress();
      });

      const listTexts = tree.root.findAllByType(Text).map((t) => String(t.props.children));
      expect(listTexts.filter((t) => t === 'Cuộc 1')).toHaveLength(1);
      expect(listTexts.filter((t) => t === 'Cuộc 2')).toHaveLength(1);
    } finally {
      delete apiAny.listConversationsPage;
      await act(async () => tree?.unmount());
    }
  });

  it('shows non-safety message for WF_FEATURE_DISABLED and renders inline chat clarification & accept in AiAgentConversationScreen', async () => {
    const apiAny = aiAgentApi as unknown as Record<string, jest.Mock>;
    apiAny.getWorkflowCapabilities = jest.fn().mockResolvedValue({
      datedPlannerEnabled: true,
      planDayPatchSaveEnabled: true,
      planRangeCreateEnabled: false,
      inbodyExtractEnabled: true,
      inbodyConfirmSaveEnabled: true,
      datedPlannerApplyEnabled: false,
      datedPlannerMaxDays: 90,
    });
    apiAny.getWorkflowDraft = jest.fn().mockResolvedValue({
      draftId: 'draft-conv-1',
      workflowType: 'PLAN_DAY_PATCH',
      conversationId: 'conv-1',
      actorId: 'user-1',
      actorRole: 'STUDENT',
      subjectId: 'user-1',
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
        status: 'RESOLVED',
        startDate: '2026-12-10',
        endExclusive: '2026-12-11',
        inclusiveEndDate: '2026-12-10',
        totalDays: 1,
        rawExpression: 'ngày mai',
        resolutionRule: 'RELATIVE_TOMORROW',
        clarificationReason: null,
        clarificationOptions: [],
      },
      sourceVersions: {},
      payload: { targetDate: '2026-12-10' },
      explanation: 'Bạn muốn lên đề xuất cho bài nào?',
      missingData: ['exerciseMatch'],
      clarification: {
        clarificationType: 'SELECT_EXERCISE_MATCH',
        question: 'Bạn muốn lên đề xuất cho bài nào?',
        options: [
          { optionId: 'rec:1', source: 'RECOGNIZED', displayName: 'Lat pulldown' },
          { optionId: 'rec:2', source: 'RECOGNIZED', displayName: 'Seated row' },
        ],
      },
      warnings: [],
      references: {},
      sourceTurnId: 't-clarify',
      sourceAiRunId: 'r-clarify',
      expiresAt: null,
      createdAt: '2026-12-09T10:00:00Z',
      updatedAt: '2026-12-09T10:00:00Z',
    });

    (aiAgentApi.getConversation as jest.Mock).mockResolvedValue({
      conversationId: 'conv-1',
      title: 'Kịch bản A/C',
      status: 'ACTIVE',
      turns: [
        {
          turnId: 't-disabled',
          turnIndex: 1,
          aiRunId: 'r-disabled',
          userMessage: 'Tạo giáo án nhiều ngày',
          assistantMessage: 'Tính năng tạo giáo án nhiều ngày hiện đang tắt.',
          clarificationQuestion: null,
          resultType: 'BLOCKED',
          reasonCode: 'WF_FEATURE_DISABLED',
          citations: [],
          proposalDraft: null,
          status: 'SUCCEEDED',
          createdAt: '2026-12-09T10:00:00Z',
        },
        {
          turnId: 't-clarify',
          turnIndex: 2,
          aiRunId: 'r-clarify',
          userMessage: 'Thêm bài này vào ngày mai',
          assistantMessage: null,
          clarificationQuestion: 'Bạn muốn lên đề xuất cho bài nào?',
          resultType: 'CLARIFICATION_REQUIRED',
          reasonCode: 'WF_AMBIGUOUS_EXERCISE_REFERENCE',
          citations: [],
          proposalDraft: null,
          status: 'SUCCEEDED',
          createdAt: '2026-12-09T10:01:00Z',
          workflowDraftSummary: {
            draftId: 'draft-conv-1',
            draftType: 'PLAN_DAY_PATCH',
            revision: 1,
            status: 'NEEDS_INPUT',
          },
        },
      ],
      nextCursor: null,
      hasMore: false,
    });

    let tree!: renderer.ReactTestRenderer;
    try {
      await act(async () => {
        tree = renderer.create(<AiAgentConversationScreen initialConversationId="conv-1" />);
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      const allTexts = tree.root.findAllByType(Text).map((t) => String(t.props.children ?? '')).join(' ');
      expect(allTexts).toContain('Tính năng tạo giáo án nhiều ngày hiện đang tắt.');
      expect(allTexts).not.toContain('chính sách an toàn');
      expect(allTexts).toContain('Lat pulldown');
      expect(allTexts).toContain('Seated row');
      expect(allTexts).not.toContain('NEEDS_INPUT');
    } finally {
      delete apiAny.getWorkflowCapabilities;
      delete apiAny.getWorkflowDraft;
      await act(async () => tree?.unmount());
    }
  });

  it.each([false, true])('renders compact proposal cards without revoke or auto-Apply (combined=%s)', async (combined) => {
    const apiAny = aiAgentApi as unknown as Record<string, jest.Mock>;
    apiAny.getWorkflowCapabilities = jest.fn().mockResolvedValue({
      datedPlannerEnabled: true,
      planDayPatchSaveEnabled: true,
      planRangeCreateEnabled: true,
      planRangeSaveEnabled: true,
      nutritionMealPlanSaveEnabled: true,
      inbodyExtractEnabled: true,
      inbodyConfirmSaveEnabled: true,
      datedPlannerApplyEnabled: false,
      datedPlannerMaxDays: 90,
    });
    const dayPatchDraft = {
      draftId: 'draft-day-2',
      workflowType: 'PLAN_DAY_PATCH',
      conversationId: 'conv-compact',
      actorId: 'user-1',
      actorRole: 'STUDENT',
      subjectId: 'user-1',
      coachingPeriodId: null,
      coachingMode: 'SELF_DIRECTED',
      revision: 1,
      latestRevision: 1,
      status: 'DRAFT_READY',
      timeContext: {
        serverNow: '2026-12-09T10:00:00Z',
        timezone: 'Asia/Ho_Chi_Minh',
        localToday: '2026-12-09',
        weekStartsOn: 'MONDAY',
        frozenAt: '2026-12-09T10:00:00Z',
      },
      resolvedPeriod: {
        status: 'RESOLVED',
        startDate: '2026-12-10',
        endExclusive: '2026-12-11',
        inclusiveEndDate: '2026-12-10',
        totalDays: 1,
        rawExpression: 'ngày mai',
        resolutionRule: 'RELATIVE_TOMORROW',
        clarificationReason: null,
        clarificationOptions: [],
      },
      sourceVersions: { sourceKind: 'NEW_TEMPLATE' },
      payload: {
        targetDate: '2026-12-10',
        addedItemId: 'item-lat-1',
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
            workoutTime: '18:00',
            exercises: [
              {
                id: '',
                name: 'Lat pulldown',
                sets: '4',
                kind: 'reps',
                count: '10',
                load: '',
                loadGuidance: 'RIR 2–3',
                restSeconds: 90,
                time: '18:00',
                source: 'CUSTOM',
                itemId: 'item-lat-1',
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
      sourceTurnId: 't-day',
      sourceAiRunId: 'r-day',
      expiresAt: null,
      createdAt: '2026-12-09T10:00:00Z',
      updatedAt: '2026-12-09T10:00:00Z',
    };
    const rangeDraft = {
      draftId: 'draft-range-2',
      workflowType: 'PLAN_RANGE_CREATE',
      conversationId: 'conv-compact',
      actorId: 'user-1',
      actorRole: 'STUDENT',
      subjectId: 'user-1',
      coachingPeriodId: null,
      coachingMode: 'SELF_DIRECTED',
      revision: 2,
      latestRevision: 2,
      status: 'DRAFT_READY',
      timeContext: dayPatchDraft.timeContext,
      resolvedPeriod: {
        status: 'RESOLVED',
        startDate: '2026-12-10',
        endExclusive: '2026-12-17',
        inclusiveEndDate: '2026-12-16',
        totalDays: 7,
        rawExpression: '7 ngày từ ngày mai',
        resolutionRule: 'EXPLICIT_RANGE',
        clarificationReason: null,
        clarificationOptions: [],
      },
      sourceVersions: { goalVersion: 1 },
      payload: {
        suggestedName: 'Lịch tập 7 ngày (10/12–16/12)',
        ...(combined && {
          combinedRequested: true,
          nutritionPlan: {
            validationStatus: 'UNVERIFIED',
            days: {
              '2026-12-12': {
                date: '2026-12-12',
                meals: [{ mealId: 'breakfast', mealSlot: 'BREAKFAST', title: 'Bữa sáng', time: '08:15',
                  items: [{ itemId: 'egg', foodNameQuery: 'Trứng luộc', quantity: 2, basis: 'SERVING' }] }],
              },
            },
          },
        }),
        validationStatus: 'PASSED',
        wf22ValidationPending: false,
        days: {
          '2026-12-10': {
            date: '2026-12-10',
            isRestDay: false,
            estimatedDurationMinutes: 45,
            exercises: [
              {
                itemId: 'r1',
                source: 'CATALOG',
                displayName: 'Goblet Squat',
                sets: 3,
                kind: 'REPS',
                count: 10,
                restSeconds: 90,
                time: '07:00',
              },
            ],
          },
          '2026-12-12': {
            date: '2026-12-12',
            isRestDay: true,
            exercises: [],
          },
        },
      },
      explanation: null,
      missingData: [],
      clarification: null,
      warnings: [],
      references: {},
      sourceTurnId: 't-range',
      sourceAiRunId: 'r-range',
      expiresAt: null,
      createdAt: '2026-12-09T10:01:00Z',
      updatedAt: '2026-12-09T10:01:00Z',
    };
    const savedRangeDraft = {
      ...rangeDraft,
      revision: 3,
      latestRevision: 3,
      status: 'SAVED_TO_LIBRARY',
      operationType: 'ACCEPT',
      operationStatus: 'COMPLETED',
      domainResult: {
        templateId: 'tpl-range-2',
        templateName: 'Lịch tập 7 ngày (10/12–16/12)',
        templateKind: 'DATED_RANGE',
      },
    };
    let rangeSaved = false;
    apiAny.getWorkflowDraft = jest.fn(async (id: string) => {
      if (id === 'draft-day-2') return dayPatchDraft;
      return rangeSaved ? savedRangeDraft : rangeDraft;
    });
    apiAny.decideWorkflowDraft = jest.fn(async () => {
      rangeSaved = true;
      return savedRangeDraft;
    });

    (aiAgentApi.getConversation as jest.Mock).mockResolvedValue({
      conversationId: 'conv-compact',
      title: 'Kế hoạch',
      status: 'ACTIVE',
      turns: [
        {
          turnId: 't-day',
          turnIndex: 1,
          aiRunId: 'r-day',
          userMessage: 'Thêm bài này ngày mai',
          assistantMessage: 'Đã dựng đề xuất cho ngày mai.',
          clarificationQuestion: null,
          resultType: 'PROPOSAL',
          reasonCode: null,
          citations: [],
          proposalDraft: null,
          status: 'SUCCEEDED',
          createdAt: '2026-12-09T10:00:00Z',
          workflowDraftSummary: {
            draftId: 'draft-day-2',
            draftType: 'PLAN_DAY_PATCH',
            revision: 1,
            status: 'DRAFT_READY',
          },
        },
        ...(combined ? [{
          turnId: 't-original', turnIndex: 2, aiRunId: 'r-original',
          userMessage: 'Lên thực đơn 7 ngày', assistantMessage: 'Đã tạo thực đơn.',
          clarificationQuestion: null, resultType: 'PROPOSAL', reasonCode: null, citations: [],
          proposalDraft: null, status: 'SUCCEEDED', createdAt: '2026-12-09T10:00:30Z',
          workflowDraftSummary: { draftId: 'draft-range-2', draftType: 'NUTRITION_MEAL_PLAN', revision: 1, status: 'NEEDS_INPUT' },
        }] : []),
        {
          turnId: 't-range',
          turnIndex: combined ? 3 : 2,
          aiRunId: 'r-range',
          userMessage: 'Lập giáo án 7 ngày từ ngày mai',
          assistantMessage: 'Đã tạo giáo án 7 ngày.',
          clarificationQuestion: null,
          resultType: 'PROPOSAL',
          reasonCode: null,
          citations: [],
          proposalDraft: null,
          status: 'SUCCEEDED',
          createdAt: '2026-12-09T10:01:00Z',
          workflowDraftSummary: {
            draftId: 'draft-range-2',
            draftType: 'PLAN_RANGE_CREATE',
            revision: 2,
            status: 'DRAFT_READY',
          },
        },
      ],
      nextCursor: null,
      hasMore: false,
    });

    let tree!: renderer.ReactTestRenderer;
    try {
      await act(async () => {
        tree = renderer.create(<AiAgentConversationScreen initialConversationId="conv-compact" />);
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(tree.root.findByProps({ testID: 'inline-workflow-ready-draft-day-2' })).toBeTruthy();
      expect(tree.root.findByProps({ testID: 'inline-workflow-ready-draft-range-2' })).toBeTruthy();
      const chatText = tree.root.findAllByType(Text).map((t) => String(t.props.children ?? '')).join(' ');
      expect(chatText).toContain('Bổ sung Lat pulldown (10/12/2026)');
      expect(chatText).toContain(combined ? 'Lịch tập và thực đơn' : 'Lịch tập đề xuất');
      expect(chatText).toContain('1 tuần · 1 buổi');
      expect(tree.root.findByProps({ testID: 'inline-plan-meta-draft-range-2' }).props.children)
        .toBe('10/12 – 16/12');
      expect(chatText).toContain('Xem chi tiết');
      expect(chatText).toContain('Lưu giáo án');
      expect(chatText).not.toContain('Mở trong kho giáo án');
      expect(chatText).not.toContain('Nghỉ 90 giây');
      expect(chatText).not.toContain('Thu hồi chia sẻ');
      expect(apiAny.decideWorkflowDraft).not.toHaveBeenCalled();

      // Open PLAN_DAY_PATCH minimal popup -> calendar + day detail, no save/reject/edit/open-library -> close preserves draft without save
      await act(async () => {
        tree.root.findByProps({ testID: 'open-workflow-draft-draft-day-2' }).props.onPress();
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      const dayModalText = tree.root.findAllByType(Text).map((t) => String(t.props.children ?? '')).join(' ');
      expect(dayModalText).toContain('Lịch giáo án');
      expect(dayModalText).toContain('Ngày 10/12/2026');
      expect(dayModalText).toContain('Lat pulldown · Bài ngoài thư viện');
      expect(dayModalText).not.toContain('Bài ngoài thư viện · 18:00');
      expect(tree.root.findAllByType(Text).some(node => node.props.children === '18:00')).toBe(true);
      expect(dayModalText).toContain('Nghỉ 90 giây');
      expect(dayModalText).not.toContain('Bản nháp xem trước');
      expect(dayModalText).not.toContain('Chức năng áp dụng lên lịch chưa khả dụng');
      expect(tree.root.findAllByProps({ testID: 'wf-accept-btn' })).toHaveLength(0);

      await act(async () => {
        tree.root.findByProps({ testID: 'wf-close-preview' }).props.onPress();
      });
      expect(apiAny.decideWorkflowDraft).not.toHaveBeenCalled();
      expect(tree.root.findByProps({ testID: 'inline-workflow-ready-draft-day-2' })).toBeTruthy();

      for (const testID of ['inline-workflow-ready-draft-range-2', 'open-workflow-draft-draft-range-2']) {
        expect(tree.root.findAll(node => node.props.testID === testID && typeof node.type === 'string')).toHaveLength(1);
      }
      // Open PLAN_RANGE_CREATE minimal popup -> inspect calendar -> close cleanly without saving
      await act(async () => {
        tree.root.findByProps({ testID: 'open-workflow-draft-draft-range-2' }).props.onPress();
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(tree.root.findByProps({ testID: 'plan-strip' })).toBeTruthy();
      if (combined) {
        await act(async () => {
          tree.root.findByProps({ testID: 'plan-date-2026-12-12' }).props.onPress();
        });
        const detail = tree.root.findByProps({ testID: 'plan-detail' });
        expect(detail.findAllByType(Text).map(t => String(t.props.children)).join(' ')).toContain('Trứng luộc');
      }
      await act(async () => {
        tree.root.findByProps({ testID: 'plan-close' }).props.onPress();
      });
      expect(apiAny.decideWorkflowDraft).not.toHaveBeenCalled();

      expect(tree.root.findAllByProps({testID:'inline-save-draft-draft-range-2'})).toHaveLength(0);
      await act(async () => tree.root.findByProps({testID:'open-workflow-draft-draft-range-2'}).props.onPress());
      await act(async () => {
        tree.root.findByProps({ testID: 'inline-save-draft-draft-range-2' }).props.onPress();
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(apiAny.decideWorkflowDraft).toHaveBeenCalledTimes(1);
      expect(tree.root.findByProps({ testID: 'inline-workflow-saved-draft-range-2' })).toBeTruthy();
      const postSaveText = tree.root.findAllByType(Text).map((t) => String(t.props.children ?? '')).join(' ');
      expect(postSaveText).toContain('Đã lưu');
      expect(postSaveText).not.toContain('Mở trong kho giáo án');
      expect(postSaveText).not.toContain('Thu hồi chia sẻ');
      expect(tree.root.findByProps({ testID: 'inline-save-draft-draft-range-2' }).props.disabled).toBe(true);
    } finally {
      delete apiAny.getWorkflowCapabilities;
      delete apiAny.getWorkflowDraft;
      delete apiAny.decideWorkflowDraft;
      await act(async () => tree?.unmount());
    }
  });
});
