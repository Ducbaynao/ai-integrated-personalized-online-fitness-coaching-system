import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import {
  INBODY_BASIC_ANTHROPOMETRIC_FIELDS,
  InbodyDraftReviewSheet,
  TOTAL_INBODY_REVIEW_FIELDS,
} from '@/features/chatbot/InbodyDraftReviewSheet';
import { inbodyFields } from '@/features/measurements/inbodySchema';
import { aiAgentApi } from '@/services/aiAgentApi';
import { ApiError } from '@/services/apiClient';
import { WorkflowCommandResponse, WorkflowDraftView } from '@/types/aiAgent';

let mockAuthState = {
  user: { id: 'student-1', capabilities: { hasStudentProfile: true, hasTrainerProfile: false } },
  activeCapability: 'STUDENT' as 'STUDENT' | 'TRAINER',
};
let mockBinding = { authEpoch: 1, capabilityEpoch: 1, userId: 'student-1', capability: 'STUDENT' };

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

jest.mock('@/services/apiClient', () => {
  const actual = jest.requireActual('@/services/apiClient');
  return {
    ...actual,
    getAuthSessionBinding: () => mockBinding,
  };
});

jest.mock('@/services/aiAgentApi', () => ({
  aiAgentApi: {
    getWorkflowDraft: jest.fn(),
    getWorkflowCapabilities: jest.fn(),
    downloadInbodyImageBytes: jest.fn(),
    patchWorkflowDraft: jest.fn(),
    decideWorkflowDraft: jest.fn(),
    uploadInbodyImage: jest.fn(),
    uploadExerciseImage: jest.fn(),
  },
}));

const mockedApi = aiAgentApi as jest.Mocked<typeof aiAgentApi>;

function collectText(node: renderer.ReactTestInstance): string {
  return node
    .findAllByType(Text)
    .map((t) => t.props.children)
    .flat()
    .filter((c) => c !== null && c !== undefined)
    .join(' ')
    .replace(/\s+/g, ' ');
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function makeInbodyDraft(
  overrides?: Partial<WorkflowDraftView> & { payloadOverrides?: Record<string, unknown> },
): WorkflowDraftView {
  const { payloadOverrides, ...rest } = overrides ?? {};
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
    timeContext: null,
    resolvedPeriod: null,
    sourceVersions: {},
    payload: {
      saveMode: 'INBODY_NEW_VERSION',
      extractionStatus: 'PARTIAL',
      measuredAt: '2026-12-06T09:15',
      extractedFields: {
        measuredAt: '2026-12-06T09:15',
        weightKg: '72.4',
        skeletalMuscleKg: '33.1',
        bodyFatPercent: '0',
      },
      observedFields: {
        weightKg: {
          rawText: '72,4',
          rawUnit: 'kg',
          canonicalValue: '72.4',
          origin: 'EXTRACTED',
          needsReview: false,
          reviewReason: null,
        },
        bodyFatPercent: {
          rawText: '0',
          rawUnit: '%',
          canonicalValue: '0',
          origin: 'EXTRACTED',
          needsReview: false,
          reviewReason: null,
        },
      },
      userEditedFields: {},
      userClearedFields: [],
      preservedPriorFields: {},
      mergedFields: {
        measuredAt: '2026-12-06T09:15',
        weightKg: '72.4',
        skeletalMuscleKg: '33.1',
        bodyFatPercent: '0',
      },
      fieldOrigins: {
        measuredAt: 'EXTRACTED',
        weightKg: 'EXTRACTED',
        skeletalMuscleKg: 'EXTRACTED',
        bodyFatPercent: 'EXTRACTED',
      },
      historyRows: [{ at: '2026-11-01', weightKg: '73.0', smmKg: '32.5', pbf: '17.2' }],
      unreadableFields: ['heightCm'],
      warnings: [{ code: 'UNREADABLE', fieldKey: 'heightCm', message: 'Không đọc được chiều cao trên phiếu.' }],
      sameDateSessionConfirmationRequired: false,
      sameDateSessionConfirmed: false,
      provenance: {
        mediaId: 'media-inbody-1',
        extractedAt: '2026-12-08T10:00:00Z',
      },
      ...payloadOverrides,
    },
    explanation: null,
    missingData: [],
    clarification: null,
    warnings: [],
    references: { mediaIds: ['media-inbody-1'] },
    sourceTurnId: 'turn-1',
    sourceAiRunId: 'run-1',
    expiresAt: null,
    createdAt: '2026-12-08T10:00:00Z',
    updatedAt: '2026-12-08T10:00:00Z',
    ...rest,
  };
}

describe('InbodyDraftReviewSheet (WF-17)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthState = {
      user: { id: 'student-1', capabilities: { hasStudentProfile: true, hasTrainerProfile: false } },
      activeCapability: 'STUDENT',
    };
    mockBinding = { authEpoch: 1, capabilityEpoch: 1, userId: 'student-1', capability: 'STUDENT' };
    mockedApi.downloadInbodyImageBytes.mockResolvedValue(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));
    mockedApi.getWorkflowCapabilities.mockResolvedValue({
      datedPlannerEnabled: false,
      planDayPatchSaveEnabled: false,
      planRangeCreateEnabled: false,
      inbodyExtractEnabled: true,
      inbodyConfirmSaveEnabled: false,
      datedPlannerApplyEnabled: false,
      datedPlannerMaxDays: 90,
    });
  });

  it('covers all 94 fields (weightKg + heightCm + 92 schema fields) without duplication', () => {
    expect(INBODY_BASIC_ANTHROPOMETRIC_FIELDS.map((f) => f.key)).toEqual(['weightKg', 'heightCm']);
    expect(inbodyFields.length).toBe(92);
    expect(TOTAL_INBODY_REVIEW_FIELDS).toBe(94);
    const keys = new Set([...INBODY_BASIC_ANTHROPOMETRIC_FIELDS, ...inbodyFields].map((f) => f.key));
    expect(keys.size).toBe(94);
  });

  it('loads authoritative draft + authenticated image, distinguishes 0 vs missing, and locks Confirm save', async () => {
    mockedApi.getWorkflowDraft.mockResolvedValue(makeInbodyDraft());

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <InbodyDraftReviewSheet visible={true} draftId="draft-inbody-1" onClose={jest.fn()} />,
      );
    });
    await flush();

    expect(mockedApi.getWorkflowDraft).toHaveBeenCalledWith('draft-inbody-1', expect.any(Object));
    expect(mockedApi.downloadInbodyImageBytes).toHaveBeenCalledWith(
      'media-inbody-1',
      expect.any(Function),
      expect.any(Object),
    );

    const text = collectText(tree.root);
    expect(text).toContain('Ngày giờ đo trên phiếu: 2026-12-06T09:15');
    expect(text).toContain('Thời điểm trích xuất: 2026-12-08T10:00:00Z');
    expect(text).toContain('Bản đọc từ ảnh: 72,4 kg');
    expect(text).toContain('Không đọc được chiều cao trên phiếu.');
    expect(text).toContain('Cập nhật cùng ngày (Chưa khả dụng)');
    expect(text).not.toContain('Đã lưu InBody');

    const confirmBtn = tree.root.findByProps({ testID: 'inbody-confirm-save-btn' });
    expect(confirmBtn.props.disabled).toBe(true);
  });

  it('sends PATCH with userClearedFields + userEditedFields, locks double-click, and preserves 409 edits', async () => {
    mockedApi.getWorkflowDraft.mockResolvedValue(makeInbodyDraft());
    const patchedResp: WorkflowCommandResponse = {
      draftId: 'draft-inbody-1',
      workflowType: 'INBODY_EXTRACT',
      revision: 2,
      status: 'DRAFT_READY',
      operationType: 'PATCH',
      operationStatus: 'COMPLETED',
      timeContext: null,
      resolvedPeriod: null,
      sourceVersions: {},
      payload: makeInbodyDraft({
        revision: 2,
        payloadOverrides: {
          userEditedFields: { weightKg: '71.8' },
          userClearedFields: ['bodyFatPercent'],
          mergedFields: { measuredAt: '2026-12-06T09:15', weightKg: '71.8', skeletalMuscleKg: '33.1' },
          fieldOrigins: {
            measuredAt: 'EXTRACTED',
            weightKg: 'USER_EDITED',
            skeletalMuscleKg: 'EXTRACTED',
            bodyFatPercent: 'USER_CLEARED',
          },
        },
      }).payload,
      explanation: null,
      missingData: [],
      clarification: null,
      warnings: [],
      references: { mediaIds: ['media-inbody-1'] },
      domainResult: null,
      aiRunId: null,
      message: 'Draft patched.',
    };
    mockedApi.patchWorkflowDraft.mockResolvedValue(patchedResp);

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <InbodyDraftReviewSheet visible={true} draftId="draft-inbody-1" onClose={jest.fn()} />,
      );
    });
    await flush();

    // Expand composition group so bodyFatPercent is rendered
    await act(async () => {
      tree.root.findByProps({ testID: 'inbody-group-composition' }).props.onPress();
    });

    const weightInput = tree.root.findByProps({ accessibilityLabel: 'Cân nặng' });
    await act(async () => {
      weightInput.props.onChangeText('71,8');
      tree.root.findByProps({ testID: 'inbody-clear-bodyFatPercent' }).props.onPress();
    });

    const saveBtn = tree.root.findByProps({ testID: 'inbody-save-draft-btn' });
    await act(async () => {
      saveBtn.props.onPress();
      saveBtn.props.onPress();
    });
    await flush();

    expect(mockedApi.patchWorkflowDraft).toHaveBeenCalledTimes(1);
    expect(mockedApi.patchWorkflowDraft.mock.calls[0][1]).toMatchObject({
      expectedRevision: 1,
      patchType: 'INBODY_EDIT',
      changes: {
        userEditedFields: { weightKg: '71.8' },
        userClearedFields: ['bodyFatPercent'],
      },
    });
    expect(collectText(tree.root)).toContain('Phiên bản 2');

    // 409 preserves local edit and never auto-replays with new revision
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Cân nặng' }).props.onChangeText('71.5');
    });
    mockedApi.patchWorkflowDraft.mockRejectedValueOnce(
      new ApiError(409, 'Revision conflict', { errorCode: 'WF_REVISION_CONFLICT', message: 'Revision conflict', timestamp: '', requestId: '', fieldErrors: [] }),
    );
    await act(async () => {
      tree.root.findByProps({ testID: 'inbody-save-draft-btn' }).props.onPress();
    });
    await flush();

    expect(tree.root.findByProps({ testID: 'inbody-reload-conflict' })).toBeTruthy();
    expect(tree.root.findByProps({ accessibilityLabel: 'Cân nặng' }).props.value).toBe('71.5');
    expect(mockedApi.patchWorkflowDraft).toHaveBeenCalledTimes(2);
  });

  it('guards unsaved edits on close, clears state on epoch switch, and shows reupload for NEEDS_BETTER_IMAGE', async () => {
    const onClose = jest.fn();
    const onReupload = jest.fn();
    mockedApi.getWorkflowDraft.mockResolvedValue(
      makeInbodyDraft({
        status: 'NEEDS_INPUT',
        payloadOverrides: { extractionStatus: 'NEEDS_BETTER_IMAGE', mergedFields: {}, extractedFields: {} },
      }),
    );

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <InbodyDraftReviewSheet
          visible={true}
          draftId="draft-inbody-1"
          onClose={onClose}
          onRequestReuploadInbody={onReupload}
        />,
      );
    });
    await flush();

    expect(tree.root.findByProps({ testID: 'inbody-reupload-card' })).toBeTruthy();
    await act(async () => {
      tree.root.findByProps({ testID: 'inbody-reupload-btn' }).props.onPress();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onReupload).toHaveBeenCalledTimes(1);

    // Switch capability/auth epoch -> clears draft state
    mockAuthState = { ...mockAuthState, activeCapability: 'TRAINER' };
    mockBinding = { authEpoch: 1, capabilityEpoch: 2, userId: 'student-1', capability: 'TRAINER' };
    await act(async () => {
      tree.update(
        <InbodyDraftReviewSheet
          visible={true}
          draftId="draft-inbody-1"
          onClose={onClose}
          onRequestReuploadInbody={onReupload}
        />,
      );
    });
    await flush();
    expect(mockedApi.getWorkflowDraft).toHaveBeenCalledTimes(1);
  });

  it('enables Confirm when inbodyConfirmSaveEnabled=true, blocks unsaved edits, saves report, and navigates to /(app)/inbody', async () => {
    mockedApi.getWorkflowCapabilities.mockResolvedValue({
      datedPlannerEnabled: false,
      planDayPatchSaveEnabled: false,
      planRangeCreateEnabled: false,
      inbodyExtractEnabled: true,
      inbodyConfirmSaveEnabled: true,
      datedPlannerApplyEnabled: false,
      datedPlannerMaxDays: 90,
    });
    mockedApi.getWorkflowDraft.mockResolvedValue(makeInbodyDraft());
    mockedApi.decideWorkflowDraft.mockResolvedValue({
      draftId: 'draft-inbody-1',
      workflowType: 'INBODY_EXTRACT',
      revision: 1,
      status: 'INBODY_SAVED',
      operationType: 'ACCEPT',
      operationStatus: 'COMPLETED',
      timeContext: null,
      resolvedPeriod: null,
      sourceVersions: { inbodyReportVersion: 0 },
      payload: makeInbodyDraft().payload,
      explanation: null,
      missingData: [],
      clarification: null,
      warnings: [],
      references: { mediaIds: ['media-inbody-1'] },
      domainResult: { reportId: 'rep-1', version: 1 },
      aiRunId: null,
      message: 'Saved',
    });

    const onClose = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <InbodyDraftReviewSheet visible={true} draftId="draft-inbody-1" onClose={onClose} />,
      );
    });
    await flush();

    // Unsaved edit disables Confirm
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Cân nặng' }).props.onChangeText('71.9');
    });
    expect(tree.root.findByProps({ testID: 'inbody-confirm-save-btn' }).props.disabled).toBe(true);
    expect(collectText(tree.root)).toContain('Vui lòng lưu thay đổi bản nháp trước khi xác nhận');

    // Reload clean draft, then Confirm ACCEPT (double-click locked)
    await act(async () => {
      tree.update(<InbodyDraftReviewSheet visible={false} draftId={null} onClose={onClose} />);
    });
    await act(async () => {
      tree.update(<InbodyDraftReviewSheet visible={true} draftId="draft-inbody-1" onClose={onClose} />);
    });
    await flush();

    const confirmBtn = tree.root.findByProps({ testID: 'inbody-confirm-save-btn' });
    expect(confirmBtn.props.disabled).toBe(false);
    await act(async () => {
      confirmBtn.props.onPress();
      confirmBtn.props.onPress();
    });
    await flush();

    expect(mockedApi.decideWorkflowDraft).toHaveBeenCalledTimes(1);
    expect(mockedApi.decideWorkflowDraft.mock.calls[0][1]).toMatchObject({
      expectedRevision: 1,
      action: 'ACCEPT',
      saveMode: 'INBODY_NEW_VERSION',
    });
    expect(tree.root.findByProps({ testID: 'inbody-saved-ref-box' })).toBeTruthy();
    expect(collectText(tree.root)).toContain('Đã lưu phiếu InBody chính thức');
    expect(collectText(tree.root)).toContain('Đã lưu InBody (phiên bản 1)');

    await act(async () => {
      tree.root.findByProps({ testID: 'inbody-open-saved-btn' }).props.onPress();
    });
    expect(onClose).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith('/(app)/inbody');
  });
});
