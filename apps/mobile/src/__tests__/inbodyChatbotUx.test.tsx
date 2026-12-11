import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { ActivityIndicator, Text, TextInput } from 'react-native';
import { InlineWorkflowCard } from '@/features/chatbot/InlineWorkflowCard';
import { InbodyDraftReviewSheet } from '@/features/chatbot/InbodyDraftReviewSheet';
import { ChatbotTurnImage } from '@/features/chatbot/ChatbotTurnImage';
import { AiAgentConversationScreen } from '@/features/ai-knowledge/AiAgentConversationScreen';
import { StudentChatbotTabScreen } from '@/features/daily-diary/StudentChatbotTabScreen';
import { ChatbotSessionProvider } from '@/features/chatbot/ChatbotSession';
import { aiAgentApi } from '@/services/aiAgentApi';
import { WorkflowCapabilitiesView, WorkflowDraftView } from '@/types/aiAgent';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: jest.fn(),
}));

jest.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'student-1',
      email: 's@fit.local',
      capabilities: { hasStudentProfile: true, hasTrainerProfile: false },
    },
    activeCapability: 'STUDENT',
    sessionStatus: 'AUTHENTICATED',
  }),
}));

jest.mock('@/services/apiClient', () => ({
  ApiError: class ApiError extends Error {
    status: number;
    errorResponse?: { errorCode?: string };
    constructor(status: number, message: string, errorCode?: string) {
      super(message);
      this.status = status;
      this.errorResponse = errorCode ? { errorCode } : undefined;
    }
  },
  getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }),
}));

jest.mock('@/features/chat/chatMediaFiles', () => ({
  localCopy: jest.fn((_bytes: Uint8Array, _mime: string, name: string) => `file:///tmp/${name}.jpg`),
  releaseLocal: jest.fn(),
  pickAndPrepareImage: jest.fn(),
}));

jest.mock('@/services/aiAgentApi', () => ({
  detectAllowedImageMagicMime: jest.fn(() => 'image/jpeg'),
  aiAgentApi: {
    listConversations: jest.fn().mockResolvedValue({ items: [], nextCursor: null, hasMore: false }),
    getConversation: jest.fn(),
    createConversation: jest.fn(),
    sendTurn: jest.fn(),
    getWorkflowCapabilities: jest.fn(),
    getWorkflowDraft: jest.fn(),
    patchWorkflowDraft: jest.fn(),
    clarifyWorkflowDraft: jest.fn(),
    decideWorkflowDraft: jest.fn(),
    uploadExerciseImage: jest.fn(),
    uploadInbodyImage: jest.fn(),
    downloadExerciseImageBytes: jest.fn(),
    downloadInbodyImageBytes: jest.fn(),
  },
}));

const BASE_CAPS: WorkflowCapabilitiesView = {
  datedPlannerEnabled: true,
  planDayPatchSaveEnabled: true,
  planRangeCreateEnabled: true,
  planRangeSaveEnabled: true,
  inbodyExtractEnabled: true,
  inbodyConfirmSaveEnabled: true,
  nutritionMealPlanEnabled: true,
  nutritionMealPlanSaveEnabled: true,
  datedPlannerApplyEnabled: false,
  datedPlannerMaxDays: 90,
};

function makeInbodyDraft(overrides: Partial<WorkflowDraftView> = {}): WorkflowDraftView {
  return {
    draftId: 'draft-inbody-1',
    workflowType: 'INBODY_EXTRACT',
    conversationId: 'conv-1',
    actorId: 'student-1',
    actorRole: 'STUDENT',
    subjectId: 'student-1',
    coachingPeriodId: null,
    coachingMode: 'SELF_DIRECTED',
    revision: 1,
    latestRevision: 1,
    status: 'DRAFT_READY',
    timeContext: {
      serverNow: '2026-12-10T10:00:00Z',
      timezone: 'Asia/Ho_Chi_Minh',
      localToday: '2026-12-10',
      weekStartsOn: 'MONDAY',
      frozenAt: '2026-12-10T10:00:00Z',
    },
    resolvedPeriod: null,
    sourceVersions: { inbodyReportVersion: 0 },
    payload: {
      saveMode: 'INBODY_NEW_VERSION',
      extractionStatus: 'PARTIAL',
      measuredAt: '2026-12-06T09:15',
      extractedFields: {
        measuredAt: '2026-12-06T09:15',
        weightKg: '72.4',
        skeletalMuscleKg: '33.1',
        bodyFatPercent: '16.8',
        bodyFatMassKg: '0',
      },
      mergedFields: {
        measuredAt: '2026-12-06T09:15',
        weightKg: '72.4',
        skeletalMuscleKg: '33.1',
        bodyFatPercent: '16.8',
        bodyFatMassKg: '0',
      },
      unreadableFields: ['heightCm', 'targetWeightKg'],
      warnings: [
        {
          code: 'INVALID_NUMBER_FORMAT',
          fieldKey: 'targetWeightKg',
          message: 'Trường targetWeightKg không đủ căn cứ chuẩn hóa.',
        },
      ],
      historyRows: [
        { at: '05/05', weightKg: '73.0' },
        { at: '2026-11-01T08:00', weightKg: '73.5', smmKg: '32.8', pbf: '17.2' },
      ],
      provenance: {
        mediaId: 'inbody-media-1',
        extractedAt: '2026-12-10T09:59:59Z',
      },
    },
    explanation: 'Đã đọc được 4 chỉ số InBody.',
    missingData: [],
    clarification: null,
    warnings: [],
    references: { mediaIds: ['inbody-media-1'] },
    sourceTurnId: 'turn-1',
    sourceAiRunId: 'run-1',
    expiresAt: null,
    createdAt: '2026-12-10T10:00:00Z',
    updatedAt: '2026-12-10T10:00:00Z',
    ...overrides,
  };
}

function allText(tree: renderer.ReactTestRenderer): string {
  return tree.root
    .findAllByType(Text)
    .map((node) =>
      Array.isArray(node.props.children)
        ? node.props.children.join('')
        : String(node.props.children ?? ''),
    )
    .join(' ');
}

describe('InBody & Chatbot Proposal UX Simplification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (aiAgentApi.getWorkflowCapabilities as jest.Mock).mockResolvedValue(BASE_CAPS);
    (aiAgentApi.downloadInbodyImageBytes as jest.Mock).mockResolvedValue(
      new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
    );
  });

  it('renders concise InBody card with only Xem chi tiết and Chấp nhận and no cancel/reject/enum text', async () => {
    const draft = makeInbodyDraft();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <InlineWorkflowCard
          draft={draft}
          summary={{
            draftId: draft.draftId,
            draftType: 'INBODY_EXTRACT',
            revision: 1,
            status: 'DRAFT_READY',
          }}
          capabilities={BASE_CAPS}
          onDraftUpdated={jest.fn()}
          onOpenDetails={jest.fn()}
        />,
      );
    });

    const text = allText(tree);
    expect(text).toContain('Đã đọc được 4 chỉ số InBody.');
    expect(text).toContain('Xem chi tiết');
    expect(text).toContain('Chấp nhận');
    expect(text).not.toContain('Hủy đề xuất');
    expect(text).not.toContain('Hủy bản nháp');
    expect(text).not.toContain('Từ chối');
    expect(text).not.toContain('Bỏ đề xuất');
    expect(text).not.toContain('chọn nhanh hoặc nhắn trực tiếp');
    expect(text).not.toContain('PARTIAL');
    expect(text).not.toContain('DRAFT_READY');
    expect(tree.root.findAllByProps({ testID: `inline-cancel-${draft.draftId}` })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: `inline-reject-${draft.draftId}` })).toHaveLength(0);

    await act(async () => tree.unmount());
  });

  it('does not reload the draft when parent callbacks change, and reloads once on reopening', async () => {
    const draft = makeInbodyDraft();
    (aiAgentApi.getWorkflowDraft as jest.Mock).mockResolvedValue(draft);
    const firstCallback = jest.fn();
    const latestCallback = jest.fn();
    const popup = (visible: boolean, onDraftUpdated: typeof firstCallback) => (
      <InbodyDraftReviewSheet visible={visible} draftId={draft.draftId}
        onClose={jest.fn()} onDraftUpdated={onDraftUpdated} />
    );
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(popup(true, firstCallback)); });
    expect(aiAgentApi.getWorkflowDraft).toHaveBeenCalledTimes(1);
    expect(firstCallback).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i += 1) {
      await act(async () => { tree.update(popup(true, latestCallback)); });
    }
    expect(aiAgentApi.getWorkflowDraft).toHaveBeenCalledTimes(1);
    expect(latestCallback).not.toHaveBeenCalled();
    expect(tree.root.findAllByType(ActivityIndicator)).toHaveLength(0);
    await act(async () => { tree.update(popup(false, latestCallback)); });
    await act(async () => { tree.update(popup(true, latestCallback)); });
    expect(aiAgentApi.getWorkflowDraft).toHaveBeenCalledTimes(2);
    expect(latestCallback).toHaveBeenCalledTimes(1);
    expect(tree.root.findAllByType(ActivityIndicator)).toHaveLength(0);
    await act(async () => tree.unmount());
  });

  it('ignores a draft response that arrives after the popup closes', async () => {
    const draft = makeInbodyDraft();
    let resolveLoad!: (view: WorkflowDraftView) => void;
    (aiAgentApi.getWorkflowDraft as jest.Mock).mockImplementationOnce(
      () => new Promise<WorkflowDraftView>((resolve) => { resolveLoad = resolve; }),
    );
    const onDraftUpdated = jest.fn();
    const props = { draftId: draft.draftId, onClose: jest.fn(), onDraftUpdated };
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<InbodyDraftReviewSheet {...props} visible />); });
    await act(async () => { tree.update(<InbodyDraftReviewSheet {...props} visible={false} />); });
    await act(async () => { resolveLoad(draft); });
    expect(onDraftUpdated).not.toHaveBeenCalled();
    await act(async () => tree.unmount());
  });

  it('renders minimalist InBody detail popup without warnings, enums, raw keys, empty rows, or accept/reject buttons', async () => {
    const draft = makeInbodyDraft();
    (aiAgentApi.getWorkflowDraft as jest.Mock).mockResolvedValue(draft);

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <InbodyDraftReviewSheet
          visible
          draftId={draft.draftId}
          onClose={jest.fn()}
          onDraftUpdated={jest.fn()}
        />,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const text = allText(tree);
    expect(text).toContain('Chỉ số InBody');
    expect(tree.root.findByProps({ testID: 'inbody-review-close' }).props.accessibilityLabel).toBe('Đóng');
    expect(text).toContain('Cân nặng');
    expect(text).toContain('72.4 kg');
    expect(text).toContain('Cơ xương toàn thân');
    expect(text).toContain('33.1 kg');
    expect(text).toContain('Tỷ lệ mỡ cơ thể');
    expect(text).toContain('16.8 %');
    // Valid 0 must be displayed
    expect(text).toContain('Khối lượng mỡ');
    expect(text).toContain('0 kg');
    // Valid history row displayed; invalid 05/05 omitted
    expect(text).toContain('01/11/2026');
    expect(text).not.toContain('05/05');
    expect(text).not.toContain('73.0');

    // Forbidden metadata, warnings, raw keys, empty rows, and extra action buttons
    expect(text).not.toContain('Cảnh báo cần kiểm tra');
    expect(text).not.toContain('INVALID_NUMBER_FORMAT');
    expect(text).not.toContain('heightCm');
    expect(text).not.toContain('targetWeightKg');
    expect(text).not.toContain('measuredAt');
    expect(text).not.toContain('2026-12-10T09:59:59Z');
    expect(text).not.toContain('Chưa nhập');
    expect(text).not.toContain('Chưa có dữ liệu');
    expect(text).not.toContain('Lưu thay đổi bản nháp');
    expect(text).not.toContain('Xác nhận lưu InBody');
    expect(text).not.toContain('Từ chối');
    expect(text).not.toContain('Hủy bản nháp');
    expect(text).not.toContain('Thêm dòng lịch sử');
    // Empty groups are not rendered
    expect(tree.root.findAllByProps({ testID: 'inbody-group-references' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'inbody-group-segmental_lean' })).toHaveLength(0);

    await act(async () => tree.unmount());
  });

  it('edits a single metric in popup, updates revision, and Chấp nhận saves new value without double-submit', async () => {
    const draft = makeInbodyDraft();
    (aiAgentApi.getWorkflowDraft as jest.Mock).mockResolvedValue(draft);
    (aiAgentApi.patchWorkflowDraft as jest.Mock).mockResolvedValue({
      draftId: draft.draftId,
      workflowType: 'INBODY_EXTRACT',
      revision: 2,
      status: 'DRAFT_READY',
      operationType: 'PATCH',
      operationStatus: 'COMPLETED',
      timeContext: draft.timeContext,
      resolvedPeriod: null,
      sourceVersions: draft.sourceVersions,
      payload: {
        ...draft.payload,
        userEditedFields: { weightKg: '71.8' },
        mergedFields: {
          ...(draft.payload.mergedFields as Record<string, string>),
          weightKg: '71.8',
        },
      },
      explanation: draft.explanation,
      missingData: [],
      clarification: null,
      warnings: [],
      references: draft.references,
      message: 'Draft patched.',
    });
    (aiAgentApi.decideWorkflowDraft as jest.Mock).mockResolvedValue({
      draftId: draft.draftId,
      workflowType: 'INBODY_EXTRACT',
      revision: 3,
      status: 'INBODY_SAVED',
      operationType: 'DECIDE',
      operationStatus: 'COMPLETED',
      timeContext: draft.timeContext,
      resolvedPeriod: null,
      sourceVersions: draft.sourceVersions,
      payload: draft.payload,
      explanation: draft.explanation,
      missingData: [],
      clarification: null,
      warnings: [],
      references: draft.references,
      domainResult: { reportId: 'rep-1', version: 1 },
      message: 'Saved',
    });

    const onClose = jest.fn();
    let currentDraft = draft;
    let cardTree!: renderer.ReactTestRenderer;
    const renderCard = (d: WorkflowDraftView) => (
      <InlineWorkflowCard
        draft={d}
        summary={{
          draftId: d.draftId,
          draftType: 'INBODY_EXTRACT',
          revision: d.revision,
          status: d.status,
        }}
        capabilities={BASE_CAPS}
        onDraftUpdated={(updated) => {
          currentDraft = updated;
          cardTree.update(renderCard(updated));
        }}
        onOpenDetails={jest.fn()}
      />
    );

    await act(async () => {
      cardTree = renderer.create(renderCard(currentDraft));
    });

    let sheetTree!: renderer.ReactTestRenderer;
    await act(async () => {
      sheetTree = renderer.create(
        <InbodyDraftReviewSheet
          visible
          draftId={draft.draftId}
          onClose={onClose}
          onDraftUpdated={(_summary, full) => {
            if (full) {
              currentDraft = full;
              cardTree.update(renderCard(full));
            }
          }}
        />,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Tap weightKg row to edit
    const weightRow = sheetTree.root.findByProps({ testID: 'inbody-field-weightKg' }).findAll(
      (n) => typeof n.props.onPress === 'function',
    )[0];
    await act(async () => {
      weightRow.props.onPress();
    });
    const input = sheetTree.root.findByType(TextInput);
    await act(async () => {
      input.props.onChangeText('71.8');
    });

    // Attempting to close with unsaved edit shows confirmation instead of silently discarding
    await act(async () => {
      sheetTree.root.findByProps({ testID: 'inbody-review-close' }).props.onPress();
    });
    expect(sheetTree.root.findByProps({ testID: 'inbody-unsaved-confirm' })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();

    // Save single-field PATCH
    await act(async () => {
      await sheetTree.root.findByProps({ testID: 'inbody-edit-save-weightKg' }).props.onPress();
    });
    expect(aiAgentApi.patchWorkflowDraft).toHaveBeenCalledWith(
      draft.draftId,
      expect.objectContaining({
        expectedRevision: 1,
        patchType: 'INBODY_EDIT',
        changes: { userEditedFields: { weightKg: '71.8' } },
      }),
      expect.anything(),
    );

    // Close popup -> must NOT auto-accept or reject
    await act(async () => {
      sheetTree.root.findByProps({ testID: 'inbody-review-close' }).props.onPress();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(aiAgentApi.decideWorkflowDraft).not.toHaveBeenCalled();

    // Tap Chấp nhận twice quickly -> uses revision 2 and sends once
    const acceptBtn = cardTree.root.findByProps({ testID: `inline-save-draft-${draft.draftId}` });
    await act(async () => {
      acceptBtn.props.onPress();
      acceptBtn.props.onPress();
    });
    expect(aiAgentApi.decideWorkflowDraft).toHaveBeenCalledTimes(1);
    expect(aiAgentApi.decideWorkflowDraft).toHaveBeenCalledWith(
      draft.draftId,
      expect.objectContaining({
        expectedRevision: 2,
        action: 'ACCEPT',
      }),
    );
    expect(allText(cardTree)).toContain('Đã lưu');
    expect(cardTree.root.findByProps({ testID: `inline-save-draft-${draft.draftId}` }).props.disabled).toBe(true);

    await act(async () => {
      sheetTree.unmount();
      cardTree.unmount();
    });
  });

  it('asks short date question in chat when measuredAt is missing and hides popup/accept when 0 metrics', async () => {
    const missingDateDraft = makeInbodyDraft({
      status: 'NEEDS_INPUT',
      payload: {
        saveMode: 'INBODY_NEW_VERSION',
        extractionStatus: 'PARTIAL',
        measuredAt: null,
        extractedFields: { weightKg: '72.4' },
        mergedFields: { weightKg: '72.4' },
      },
      missingData: ['measuredAt'],
      clarification: {
        clarificationType: 'PROVIDE_INBODY_MEASURED_AT',
        question: 'Phiếu này đo ngày nào?',
      },
    });
    (aiAgentApi.clarifyWorkflowDraft as jest.Mock).mockResolvedValue({
      draftId: missingDateDraft.draftId,
      workflowType: 'INBODY_EXTRACT',
      revision: 2,
      status: 'DRAFT_READY',
      operationType: 'CLARIFY',
      operationStatus: 'COMPLETED',
      timeContext: missingDateDraft.timeContext,
      resolvedPeriod: null,
      sourceVersions: missingDateDraft.sourceVersions,
      payload: {
        ...missingDateDraft.payload,
        mergedFields: { weightKg: '72.4', measuredAt: '2026-12-10T00:00' },
      },
      explanation: 'Đã đọc được 1 chỉ số InBody.',
      missingData: [],
      clarification: null,
      warnings: [],
      references: {},
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <InlineWorkflowCard
          draft={missingDateDraft}
          summary={{
            draftId: missingDateDraft.draftId,
            draftType: 'INBODY_EXTRACT',
            revision: 1,
            status: 'NEEDS_INPUT',
          }}
          capabilities={BASE_CAPS}
          onDraftUpdated={jest.fn()}
          onOpenDetails={jest.fn()}
        />,
      );
    });

    expect(allText(tree)).toContain('Phiếu này đo ngày nào?');
    expect(tree.root.findByProps({ testID: `inline-save-draft-${missingDateDraft.draftId}` }).props.disabled).toBe(true);

    await act(async () => {
      await tree.root.findByProps({ testID: `inline-chip-inbody-today-${missingDateDraft.draftId}` }).props.onPress();
    });
    expect(aiAgentApi.clarifyWorkflowDraft).toHaveBeenCalledWith(
      missingDateDraft.draftId,
      expect.objectContaining({
        expectedRevision: 1,
        clarificationType: 'PROVIDE_INBODY_MEASURED_AT',
        selection: { measuredAt: '2026-12-10' },
      }),
    );

    // 0 valid metrics -> no popup button, no Chấp nhận button
    const emptyDraft = makeInbodyDraft({
      status: 'NEEDS_INPUT',
      payload: {
        saveMode: 'INBODY_NEW_VERSION',
        extractionStatus: 'PARTIAL',
        measuredAt: null,
        extractedFields: {},
        mergedFields: {},
      },
    });
    await act(async () => {
      tree.update(
        <InlineWorkflowCard
          draft={emptyDraft}
          summary={{
            draftId: emptyDraft.draftId,
            draftType: 'INBODY_EXTRACT',
            revision: 1,
            status: 'NEEDS_INPUT',
          }}
          capabilities={BASE_CAPS}
          onDraftUpdated={jest.fn()}
          onOpenDetails={jest.fn()}
        />,
      );
    });
    expect(allText(tree)).toContain('Ảnh chưa đủ rõ để đọc chỉ số. Bạn gửi lại ảnh rõ hơn nhé.');
    expect(tree.root.findAllByProps({ testID: `open-workflow-draft-${emptyDraft.draftId}` })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: `inline-save-draft-${emptyDraft.draftId}` })).toHaveLength(0);

    await act(async () => tree.unmount());
  });

  it('loads InBody thumbnail via downloadInbodyImageBytes instead of exercise-images endpoint', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ChatbotTurnImage
          mediaId="inbody-media-99"
          mediaPurpose="INBODY"
          authScopeKey="student-1:1:1"
          onPressImage={jest.fn()}
        />,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(aiAgentApi.downloadInbodyImageBytes).toHaveBeenCalledWith(
      'inbody-media-99',
      expect.any(Function),
      expect.any(Object),
    );
    expect(aiAgentApi.downloadExerciseImageBytes).not.toHaveBeenCalled();

    await act(async () => tree.unmount());
  });

  it('renders InBody workflow card consistently in both StudentChatbotTabScreen and AiAgentConversationScreen', async () => {
    const draft = makeInbodyDraft();
    (aiAgentApi.getWorkflowDraft as jest.Mock).mockResolvedValue(draft);
    const conv = {
      conversationId: 'conv-inbody-both',
      title: 'InBody',
      status: 'ACTIVE',
      turns: [
        {
          turnId: 't-inbody-1',
          turnIndex: 1,
          aiRunId: 'run-1',
          userMessage: 'Đọc phiếu InBody',
          assistantMessage: 'Đã đọc được 4 chỉ số InBody.',
          clarificationQuestion: null,
          resultType: 'PROPOSAL_DRAFT',
          reasonCode: 'NONE',
          citations: [],
          proposalDraft: null,
          attachedMediaId: 'inbody-media-1',
          status: 'SUCCEEDED',
          createdAt: '2026-12-10T10:00:00Z',
          workflowDraftSummary: {
            draftId: draft.draftId,
            draftType: 'INBODY_EXTRACT',
            revision: 1,
            status: 'DRAFT_READY',
          },
        },
      ],
      nextCursor: null,
      hasMore: false,
    };
    (aiAgentApi.getConversation as jest.Mock).mockResolvedValue(conv);
    (aiAgentApi.listConversations as jest.Mock).mockResolvedValue({
      items: [{ conversationId: conv.conversationId, title: 'InBody', status: 'ACTIVE' }],
      nextCursor: null,
      hasMore: false,
    });

    (aiAgentApi.createConversation as jest.Mock).mockResolvedValue({
      conversationId: conv.conversationId,
      actorRole: 'STUDENT',
      subjectId: 'student-1',
      title: 'InBody',
      status: 'ACTIVE',
      updatedAt: '2026-12-10T10:00:00Z',
    });
    (aiAgentApi.sendTurn as jest.Mock).mockResolvedValue(conv.turns[0]);

    let tabTree!: renderer.ReactTestRenderer;
    await act(async () => {
      tabTree = renderer.create(
        <ChatbotSessionProvider>
          <StudentChatbotTabScreen />
        </ChatbotSessionProvider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const composer = tabTree.root.findByProps({ testID: 'chatbot-draft' });
    await act(async () => {
      composer.props.onChangeText('Đọc phiếu InBody');
    });
    await act(async () => {
      await tabTree.root.findByProps({ testID: 'chatbot-send' }).props.onPress();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(aiAgentApi.downloadInbodyImageBytes).toHaveBeenCalledWith(
      'inbody-media-1',
      expect.any(Function),
      expect.any(Object),
    );
    expect(allText(tabTree)).toContain('Đã đọc được 4 chỉ số InBody.');
    expect(allText(tabTree)).toContain('Xem chi tiết');
    expect(allText(tabTree)).toContain('Chấp nhận');

    let convTree!: renderer.ReactTestRenderer;
    await act(async () => {
      convTree = renderer.create(<AiAgentConversationScreen initialConversationId={conv.conversationId} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(allText(convTree)).toContain('Đã đọc được 4 chỉ số InBody.');
    expect(allText(convTree)).toContain('Xem chi tiết');
    expect(allText(convTree)).toContain('Chấp nhận');

    await act(async () => {
      tabTree.unmount();
      convTree.unmount();
    });
  });
});
