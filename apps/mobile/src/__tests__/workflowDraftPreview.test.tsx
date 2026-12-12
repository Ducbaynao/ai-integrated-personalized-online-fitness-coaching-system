import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { AiAgentConversationScreen } from '@/features/ai-knowledge/AiAgentConversationScreen';
import { InlineWorkflowCard } from '@/features/chatbot/InlineWorkflowCard';
import { WorkflowDraftPreviewSheet } from '@/features/chatbot/WorkflowDraftPreviewSheet';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { aiAgentApi } from '@/services/aiAgentApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { WorkflowDraftView } from '@/types/aiAgent';

jest.mock('expo-router', () => ({
  useRouter: jest.fn(),
}));

jest.mock('@/features/auth/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/services/apiClient', () => {
  const actual = jest.requireActual('@/services/apiClient');
  return {
    ...actual,
    getAuthSessionBinding: jest.fn(),
  };
});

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
      getWorkflowCapabilities: jest.fn(),
      getWorkflowDraft: jest.fn(),
      listConversationWorkflowDrafts: jest.fn(),
      patchWorkflowDraft: jest.fn(),
      clarifyWorkflowDraft: jest.fn(),
      decideWorkflowDraft: jest.fn(),
    },
  };
});

function makeDraft(overrides: Partial<WorkflowDraftView> = {}): WorkflowDraftView {
  return {
    draftId: 'draft-1',
    workflowType: 'PLAN_DAY_PATCH',
    conversationId: 'conv-1',
    actorId: 'user-1',
    actorRole: 'STUDENT',
    subjectId: 'user-1',
    coachingPeriodId: null,
    coachingMode: 'SELF_DIRECTED',
    revision: 2,
    latestRevision: 2,
    status: 'DRAFT_READY',
    timeContext: {
      serverNow: '2026-12-08T10:00:00Z',
      timezone: 'Asia/Ho_Chi_Minh',
      localToday: '2026-12-08',
      weekStartsOn: 'MONDAY',
      frozenAt: '2026-12-08T10:00:00Z',
    },
    resolvedPeriod: {
      status: 'RESOLVED',
      startDate: '2026-12-09',
      endExclusive: '2026-12-10',
      inclusiveEndDate: '2026-12-09',
      totalDays: 1,
      rawExpression: 'ngày mai',
      resolutionRule: 'RELATIVE_TOMORROW',
      clarificationReason: null,
      clarificationOptions: [],
    },
    sourceVersions: {
      sourceKind: 'TEMPLATE',
      templateName: 'Lịch mẫu A',
      sourceTemplateVersion: 3,
      rangeStart: '2026-12-09',
      rangeEndExclusive: '2026-12-11',
    },
    payload: {
      targetDate: '2026-12-09',
      addedItemId: 'item-new',
      noOp: false,
      resolvedExerciseRef: {
        source: 'CATALOG',
        catalogExerciseId: 'ex-1',
        catalogVariationId: 'var-1',
        displayName: 'Forearm Plank',
        variantLabel: 'Standard',
        matchMethod: 'EXACT_NAME',
        confirmationState: 'CATALOG_AUTO_MATCHED',
        sourceMediaId: null,
        recognitionTurnId: null,
        recognitionId: null,
      },
      days: {
        '2026-12-09': {
          title: 'Core',
          workoutTime: '18:00',
          exercises: [
            {
              id: 'ex-1',
              name: 'Forearm Plank',
              sets: '',
              kind: 'seconds',
              count: '',
              load: '',
              time: '18:00',
              source: 'CATALOG',
              itemId: 'item-new',
              order: 0,
            },
          ],
          meals: [],
        },
        '2026-12-10': {
          title: 'Rest',
          workoutTime: '',
          exercises: [],
          meals: [],
        },
      },
      diff: {
        targetDate: '2026-12-09',
        rangeStart: '2026-12-09',
        rangeEndExclusive: '2026-12-11',
        totalRangeDays: 2,
        action: 'ADDED',
        noOpReason: null,
        addedExercises: [
          {
            id: 'ex-1',
            name: 'Forearm Plank',
            sets: '',
            kind: 'seconds',
            count: '',
            load: '',
            time: '18:00',
            source: 'CATALOG',
            itemId: 'item-new',
            order: 0,
          },
        ],
        preservedExercisesOnTargetDay: 0,
        preservedMealsOnTargetDay: 0,
        preservedOtherDaysCount: 1,
        totalDaysInSnapshot: 2,
        droppedLegacyDays: [],
        sourceVersion: 3,
        draftRevision: 2,
      },
    },
    explanation: null,
    missingData: [],
    clarification: null,
    warnings: [],
    references: {},
    sourceTurnId: 'turn-1',
    sourceAiRunId: 'run-1',
    expiresAt: null,
    createdAt: '2026-12-08T10:00:00Z',
    updatedAt: '2026-12-08T10:00:00Z',
    ...overrides,
  };
}

function allText(tree: renderer.ReactTestRenderer): string {
  return tree.root
    .findAllByType(Text)
    .map((n) => (Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children ?? '')))
    .join('\n');
}

describe('WF-13 WorkflowDraftPreviewSheet & Chatbot integration', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    (useRouter as jest.Mock).mockReturnValue({ push: jest.fn() });
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'user-1', capabilities: { hasStudentProfile: true, hasTrainerProfile: false } },
      activeCapability: 'STUDENT',
    });
    (getAuthSessionBinding as jest.Mock).mockReturnValue({
      authEpoch: 1,
      capabilityEpoch: 1,
    });
    (aiAgentApi.getWorkflowCapabilities as jest.Mock).mockResolvedValue({
      datedPlannerEnabled: false,
      planDayPatchSaveEnabled: false,
      planRangeCreateEnabled: false,
      inbodyExtractEnabled: false,
      datedPlannerApplyEnabled: false,
      datedPlannerMaxDays: 90,
    });
  });

  it('opens minimal calendar popup from AiAgentConversationScreen Xem chi tiết button with X icon only and zero mutations on open/close', async () => {
    (aiAgentApi.getConversation as jest.Mock).mockResolvedValue({
      conversationId: 'conv-1',
      actorRole: 'STUDENT',
      subjectId: 'user-1',
      title: 'WF13',
      status: 'ACTIVE',
      turns: [
        {
          turnId: 'turn-1',
          turnIndex: 1,
          aiRunId: 'run-1',
          userMessage: 'Thêm bài Forearm Plank vào ngày mai',
          assistantMessage: 'Đã tạo đề xuất.',
          clarificationQuestion: null,
          resultType: 'PROPOSAL',
          reasonCode: null,
          citations: [],
          proposalDraft: null,
          workflowDraftSummary: {
            draftId: 'draft-1',
            draftType: 'PLAN_DAY_PATCH',
            revision: 2,
            status: 'DRAFT_READY',
          },
          status: 'SUCCEEDED',
          createdAt: '2026-12-08T10:00:00Z',
        },
      ],
    });
    (aiAgentApi.getWorkflowDraft as jest.Mock).mockResolvedValue(makeDraft());

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AiAgentConversationScreen initialConversationId="conv-1" />);
    });

    // Opening conversation never auto-calls ACCEPT
    expect(aiAgentApi.decideWorkflowDraft).not.toHaveBeenCalled();

    const openBtn = tree.root.findByProps({ testID: 'open-workflow-draft-draft-1' });
    await act(async () => {
      openBtn.props.onPress();
    });

    expect(aiAgentApi.getWorkflowDraft).toHaveBeenCalledWith(
      'draft-1',
      expect.objectContaining({
        scope: expect.objectContaining({ authEpoch: 1, capabilityEpoch: 1 }),
      }),
    );
    expect(tree.root.findByProps({ testID: 'wf-workout-popup' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'wf-dated-calendar' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'wf-close-preview' }).props.accessibilityLabel).toBe('Đóng');

    const txt = allText(tree);
    expect(txt).toContain('Forearm Plank');
    expect(txt).toContain('Chưa nhập thông số');
    // Minimal popup forbids draft banners, source metadata block, save/reject/edit/open-library buttons, and technical WF strings
    expect(txt).not.toContain('Bản nháp xem trước');
    expect(txt).not.toContain('Thông tin nguồn & phạm vi');
    expect(txt).not.toContain('Quyết định bản nháp');
    expect(txt).not.toContain('Mở kho giáo án');
    expect(txt).not.toContain('Chức năng áp dụng lên lịch chưa khả dụng');
    expect(tree.root.findAllByProps({ testID: 'wf-accept-btn' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'wf-reject-btn' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'wf-edit-card' })).toHaveLength(0);

    // Selecting another in-range day shows its content; closing triggers zero mutations
    await act(async () => {
      tree.root.findByProps({ testID: 'wf-dated-day-2026-12-10' }).props.onPress();
    });
    expect(allText(tree)).toContain('Rest');
    await act(async () => {
      tree.root.findByProps({ testID: 'wf-close-preview' }).props.onPress();
    });
    expect(aiAgentApi.decideWorkflowDraft).not.toHaveBeenCalled();
    expect(aiAgentApi.patchWorkflowDraft).not.toHaveBeenCalled();
    expect(aiAgentApi.clarifyWorkflowDraft).not.toHaveBeenCalled();

    await act(async () => {
      tree.unmount();
    });
  });

  it('InlineWorkflowCard disables Lưu giáo án for NO_OP and disabled server capability without faking save', async () => {
    const noOpDraft = makeDraft({
      payload: {
        ...makeDraft().payload,
        noOp: true,
        diff: {
          targetDate: '2026-12-09',
          rangeStart: '2026-12-09',
          rangeEndExclusive: '2026-12-11',
          totalRangeDays: 2,
          action: 'NO_OP',
          noOpReason: 'Duplicate exercise',
          addedExercises: [],
          preservedExercisesOnTargetDay: 1,
          preservedMealsOnTargetDay: 1,
          preservedOtherDaysCount: 1,
          totalDaysInSnapshot: 2,
          droppedLegacyDays: [29, 30],
        },
      },
    });
    const summary = { draftId: 'draft-1', draftType: 'PLAN_DAY_PATCH' as const, revision: 2, status: 'DRAFT_READY' as const };
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <InlineWorkflowCard
          draft={noOpDraft}
          summary={summary}
          capabilities={{
            datedPlannerEnabled: true,
            planDayPatchSaveEnabled: true,
            planRangeCreateEnabled: true,
            planRangeSaveEnabled: true,
            inbodyExtractEnabled: false,
            inbodyConfirmSaveEnabled: false,
            datedPlannerApplyEnabled: false,
            datedPlannerMaxDays: 90,
          }}
          onDraftUpdated={jest.fn()}
          onOpenDetails={jest.fn()}
        />,
      );
    });

    expect(tree.root.findByProps({ testID: 'inline-save-draft-draft-1' }).props.disabled).toBe(true);
    expect(allText(tree)).toContain('Bài tập đã có trong ngày đích');

    // Capability off also disables Lưu giáo án cleanly
    await act(async () => {
      tree.update(
        <InlineWorkflowCard
          draft={makeDraft()}
          summary={summary}
          capabilities={{
            datedPlannerEnabled: false,
            planDayPatchSaveEnabled: false,
            planRangeCreateEnabled: false,
            planRangeSaveEnabled: false,
            inbodyExtractEnabled: false,
            inbodyConfirmSaveEnabled: false,
            datedPlannerApplyEnabled: false,
            datedPlannerMaxDays: 90,
          }}
          onDraftUpdated={jest.fn()}
          onOpenDetails={jest.fn()}
        />,
      );
    });
    expect(tree.root.findByProps({ testID: 'inline-save-draft-draft-1' }).props.disabled).toBe(true);
    expect(allText(tree)).toContain('Chức năng lưu giáo án này hiện đang tắt');

    await act(async () => {
      tree.unmount();
    });
  });

  it('InlineWorkflowCard reuses commandKey/expectedRevision across network retry, blocks double tap, and switches button to Đã lưu without Mở kho giáo án', async () => {
    const draft = makeDraft();
    const summary = { draftId: 'draft-retry-1', draftType: 'PLAN_DAY_PATCH' as const, revision: 2, status: 'DRAFT_READY' as const };
    const retryDraft = { ...draft, draftId: 'draft-retry-1', revision: 2 };
    const caps = {
      datedPlannerEnabled: true,
      planDayPatchSaveEnabled: true,
      planRangeCreateEnabled: true,
      planRangeSaveEnabled: true,
      inbodyExtractEnabled: false,
      inbodyConfirmSaveEnabled: false,
      datedPlannerApplyEnabled: false,
      datedPlannerMaxDays: 90,
    };

    let rejectFirst!: (err: Error) => void;
    (aiAgentApi.decideWorkflowDraft as jest.Mock)
      .mockImplementationOnce(
        () =>
          new Promise((_, rej) => {
            rejectFirst = rej;
          }),
      )
      .mockResolvedValueOnce({
        draftId: 'draft-retry-1',
        workflowType: 'PLAN_DAY_PATCH',
        revision: 3,
        status: 'SAVED_TO_LIBRARY',
        operationType: 'ACCEPT',
        operationStatus: 'COMPLETED',
        timeContext: retryDraft.timeContext,
        resolvedPeriod: retryDraft.resolvedPeriod,
        sourceVersions: retryDraft.sourceVersions,
        payload: retryDraft.payload,
        explanation: null,
        missingData: [],
        clarification: null,
        warnings: [],
        references: {},
        domainResult: {
          templateId: 'tpl-saved-1',
          templateName: 'Lịch mẫu A',
          templateVersion: 1,
          templateKind: 'DATED_RANGE',
        },
        aiRunId: null,
        message: 'Draft accepted.',
      });

    const onDraftUpdated = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <InlineWorkflowCard
          draft={retryDraft}
          summary={summary}
          capabilities={caps}
          onDraftUpdated={onDraftUpdated}
          onOpenDetails={jest.fn()}
        />,
      );
    });

    // Double tap while in-flight triggers only 1 API call and shows Đang lưu...
    await act(async () => {
      tree.root.findByProps({ testID: 'inline-save-draft-draft-retry-1' }).props.onPress();
      tree.root.findByProps({ testID: 'inline-save-draft-draft-retry-1' }).props.onPress();
    });
    expect(aiAgentApi.decideWorkflowDraft).toHaveBeenCalledTimes(1);
    expect(allText(tree)).toContain('Đang lưu...');

    await act(async () => {
      rejectFirst(new Error('Network timeout'));
      await Promise.resolve();
    });
    expect(allText(tree)).toContain('Lỗi kết nối. Bạn có thể bấm thử lại.');
    expect(allText(tree)).not.toContain('Network timeout');
    expect(allText(tree)).not.toContain('Đã lưu');

    // Retry sends identical commandKey and expectedRevision
    await act(async () => {
      tree.root.findByProps({ testID: 'inline-save-draft-draft-retry-1' }).props.onPress();
      await Promise.resolve();
    });
    expect(aiAgentApi.decideWorkflowDraft).toHaveBeenCalledTimes(2);
    const firstKey = (aiAgentApi.decideWorkflowDraft as jest.Mock).mock.calls[0][1].commandKey;
    const secondKey = (aiAgentApi.decideWorkflowDraft as jest.Mock).mock.calls[1][1].commandKey;
    expect(secondKey).toBe(firstKey);
    expect((aiAgentApi.decideWorkflowDraft as jest.Mock).mock.calls[1][1]).toEqual(
      expect.objectContaining({
        expectedRevision: 2,
        action: 'ACCEPT',
        saveMode: 'SAVE_AS_NEW_TEMPLATE',
      }),
    );

    const savedView = onDraftUpdated.mock.calls[0][0];
    await act(async () => {
      tree.update(
        <InlineWorkflowCard
          draft={savedView}
          summary={{ ...summary, revision: savedView.revision, status: 'SAVED_TO_LIBRARY' }}
          capabilities={caps}
          onDraftUpdated={onDraftUpdated}
          onOpenDetails={jest.fn()}
        />,
      );
    });

    const saveBtnAfter = tree.root.findByProps({ testID: 'inline-save-draft-draft-retry-1' });
    expect(saveBtnAfter.props.disabled).toBe(true);
    expect(allText(tree)).toContain('Đã lưu');
    expect(allText(tree)).not.toContain('Mở trong kho giáo án');
    expect(tree.root.findByProps({ testID: 'open-workflow-draft-draft-retry-1' })).toBeTruthy();

    await act(async () => {
      tree.unmount();
    });
  });

  it('closes minimal workout popup cleanly when account switches without firing save mutations', async () => {
    (aiAgentApi.getWorkflowDraft as jest.Mock).mockResolvedValue(makeDraft());
    const onClose = jest.fn();

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <WorkflowDraftPreviewSheet visible draftId="draft-1" workflowType="PLAN_DAY_PATCH" onClose={onClose} />,
      );
    });
    expect(tree.root.findByProps({ testID: 'wf-workout-popup' })).toBeTruthy();

    // Switch account -> closes cleanly without saving
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'user-2', capabilities: { hasStudentProfile: true, hasTrainerProfile: false } },
      activeCapability: 'STUDENT',
    });
    (getAuthSessionBinding as jest.Mock).mockReturnValue({ authEpoch: 2, capabilityEpoch: 1 });
    await act(async () => {
      tree.update(<WorkflowDraftPreviewSheet visible draftId="draft-1" workflowType="PLAN_DAY_PATCH" onClose={onClose} />);
    });
    expect(onClose).toHaveBeenCalled();
    expect(aiAgentApi.decideWorkflowDraft).not.toHaveBeenCalled();

    await act(async () => {
      tree.unmount();
    });
  });

  it('renders custom PLAN_DAY_PATCH exercise params inside minimal popup without forms, enums, or save buttons', async () => {
    const customProposalDraft = {
      ...makeDraft(),
      status: 'DRAFT_READY' as const,
      sourceVersions: {
        sourceKind: 'NEW_TEMPLATE',
        rangeStart: '2026-12-11',
        rangeEndExclusive: '2026-12-12',
      },
      payload: {
        targetDate: '2026-12-11',
        addedItemId: 'wf12-lat-pulldown',
        noOp: false,
        resolvedExerciseRef: {
          source: 'CUSTOM' as const,
          catalogExerciseId: null,
          catalogVariationId: null,
          displayName: 'Lat pulldown',
          variantLabel: null,
          matchMethod: 'UNMATCHED',
          confirmationState: 'PENDING_CUSTOM_CONFIRMATION',
          sourceMediaId: 'media-1',
          recognitionTurnId: 'turn-0',
          recognitionId: 'rec-1',
        },
        days: {
          '2026-12-11': {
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
                loadGuidance: 'Chọn mức tạ vừa sức để còn dư khoảng 2–3 lần lặp (RIR 2–3).',
                restSeconds: 60,
                time: '18:00',
                source: 'CUSTOM',
                itemId: 'wf12-lat-pulldown',
                order: 0,
              },
            ],
            meals: [],
          },
        },
        diff: {
          targetDate: '2026-12-11',
          rangeStart: '2026-12-11',
          rangeEndExclusive: '2026-12-12',
          totalRangeDays: 1,
          action: 'ADDED' as const,
          addedExercises: [],
          preservedExercisesOnTargetDay: 0,
          preservedMealsOnTargetDay: 0,
          preservedOtherDaysCount: 0,
          totalDaysInSnapshot: 1,
        },
      },
    };
    (aiAgentApi.getWorkflowDraft as jest.Mock).mockResolvedValueOnce(customProposalDraft);

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<WorkflowDraftPreviewSheet visible draftId="draft-1" workflowType="PLAN_DAY_PATCH" onClose={jest.fn()} />);
    });

    const renderedText = allText(tree);
    expect(tree.root.findByProps({ testID: 'wf-popup-day-detail' })).toBeTruthy();
    expect(renderedText).toContain('Lat pulldown');
    expect(renderedText).toContain('Bài ngoài thư viện');
    expect(renderedText).toContain('3 hiệp × 10 lần');
    expect(renderedText).toContain('RIR 2–3');
    expect(renderedText).toContain('60 giây');
    expect(renderedText).not.toContain('· CUSTOM');
    expect(renderedText).not.toContain('NEEDS_INPUT');
    expect(renderedText).not.toContain('Lưu giáo án');
    expect(renderedText).not.toContain('Chính sửa');
    expect(tree.root.findAllByProps({ testID: 'wf-edit-card' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'wf-accept-btn' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'wf-reject-btn' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'wf-cancel-btn' })).toHaveLength(0);

    await act(async () => {
      tree.unmount();
    });
  });
});
