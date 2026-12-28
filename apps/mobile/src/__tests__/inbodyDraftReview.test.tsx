import React from 'react';
import { Image, Text, TextInput } from 'react-native';
import { InlineWorkflowCard } from '@/features/chatbot/InlineWorkflowCard';
import renderer, { act } from 'react-test-renderer';
import {
  INBODY_BASIC_ANTHROPOMETRIC_FIELDS,
  InbodyDraftReviewSheet,
  TOTAL_INBODY_REVIEW_FIELDS,
} from '@/features/chatbot/InbodyDraftReviewSheet';
import { inbodyFields } from '@/features/measurements/inbodySchema';
import { aiAgentApi } from '@/services/aiAgentApi';
import { ApiError } from '@/services/apiClient';
import { WorkflowCapabilitiesView, WorkflowCommandResponse, WorkflowDraftView } from '@/types/aiAgent';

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


const caps = { inbodyConfirmSaveEnabled: true, inbodyExtractEnabled: true } as WorkflowCapabilitiesView;
function response(draft: WorkflowDraftView, overrides: Partial<WorkflowCommandResponse> = {}): WorkflowCommandResponse {
  return { ...draft, operationType: 'PATCH', operationStatus: 'COMPLETED', domainResult: null,
    aiRunId: null, message: null, ...overrides } as WorkflowCommandResponse;
}
async function edit(tree: renderer.ReactTestRenderer, key: string) {
  await act(async () => { tree.root.findByProps({ testID: `inbody-field-${key}` }).findAll(node => typeof node.props.onPress === 'function')[0].props.onPress(); });
  return tree.root.findByProps({ testID: `inbody-inline-editor-${key}` }).findByType(TextInput);
}
let tree: renderer.ReactTestRenderer;
async function mount(props: Partial<React.ComponentProps<typeof InbodyDraftReviewSheet>> = {}) {
  await act(async () => { tree = renderer.create(<InbodyDraftReviewSheet visible draftId="draft-inbody-1" onClose={jest.fn()} {...props} />); });
  await flush();
}

describe('InbodyDraftReviewSheet current per-field review flow (WF-17)', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockAuthState = { user: { id: 'student-1', capabilities: { hasStudentProfile: true, hasTrainerProfile: false } }, activeCapability: 'STUDENT' };
    mockBinding = { authEpoch: 1, capabilityEpoch: 1, userId: 'student-1', capability: 'STUDENT' };
    mockedApi.getWorkflowDraft.mockResolvedValue(makeInbodyDraft());
    mockedApi.getWorkflowCapabilities.mockResolvedValue(caps);
    mockedApi.downloadInbodyImageBytes.mockResolvedValue(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));
  });
  afterEach(async () => { if (tree) await act(async () => tree.unmount()); });

  it('uses the shared three-way rating when correcting an extracted BMI assessment', async () => {
    mockedApi.getWorkflowDraft.mockResolvedValue(makeInbodyDraft({
      payloadOverrides: { mergedFields: { bmi: '24', bmiState: 'normal' } },
    }));
    await mount();
    const field = tree.root.findByProps({ testID: 'inbody-field-bmiState' });
    await act(async () => { field.findAll(node => typeof node.props.onPress === 'function')[0].props.onPress(); });
    const option = (key: string) => tree.root.findByProps({ testID: 'inbody-bmiState-' + key }).props;
    expect(option('normal').accessibilityState.selected).toBe(true);
    act(() => option('normal').onPress());
    expect(option('normal').accessibilityState.selected).toBe(false);
    act(() => option('over').onPress());
    expect(option('over').accessibilityState.selected).toBe(true);
  });

  it('covers all 94 fields without duplication', () => {
    expect(INBODY_BASIC_ANTHROPOMETRIC_FIELDS.map(f => f.key)).toEqual(['weightKg', 'heightCm']);
    expect(inbodyFields.length).toBe(92); expect(TOTAL_INBODY_REVIEW_FIELDS).toBe(94);
    expect(new Set([...INBODY_BASIC_ANTHROPOMETRIC_FIELDS, ...inbodyFields].map(f => f.key)).size).toBe(94);
  });

  it('loads the authoritative draft, keeps zero distinct from missing, and downloads authenticated bytes only on photo disclosure', async () => {
    await mount();
    expect(mockedApi.getWorkflowDraft).toHaveBeenCalledWith('draft-inbody-1', expect.objectContaining({ scope: expect.objectContaining({ authEpoch: 1, capabilityEpoch: 1 }) }));
    expect(mockedApi.downloadInbodyImageBytes).not.toHaveBeenCalled();
    expect(collectText(tree.root)).toContain('06/12/2026 · 09:15');
    expect(collectText(tree.root.findByProps({ testID: 'inbody-field-bodyFatPercent' }))).toContain('0 %');
    expect(tree.root.findAllByProps({ testID: 'inbody-field-heightCm' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'inbody-group-composition' })).toHaveLength(0);
    expect(tree.root.findAllByType(TextInput)).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'inbody-confirm-save-btn' })).toHaveLength(0);
    expect(mockedApi.decideWorkflowDraft).not.toHaveBeenCalled();
    await act(async () => { tree.root.findByProps({ testID: 'inbody-toggle-photo' }).props.onPress(); });
    expect(mockedApi.downloadInbodyImageBytes).toHaveBeenCalledWith('media-inbody-1', expect.any(Function), expect.any(AbortSignal));
    expect(tree.root.findByType(Image).props.source.uri).toMatch(/^data:image\/jpeg;base64,/);
    expect(mockedApi.uploadInbodyImage).not.toHaveBeenCalled();
  });

  it('PATCHes only the edited field and current revision, locks double tap, retains retry identity and preserves a 409 edit', async () => {
    const updated = makeInbodyDraft({ revision: 2, latestRevision: 2, payloadOverrides: {
      userEditedFields: { weightKg: '71.8' }, mergedFields: { measuredAt: '2026-12-06T09:15', weightKg: '71.8', skeletalMuscleKg: '33.1', bodyFatPercent: '0' },
    } });
    const onDraftUpdated = jest.fn();
    mockedApi.patchWorkflowDraft.mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValueOnce(response(updated));
    await mount({ onDraftUpdated });
    const input = await edit(tree, 'weightKg');
    expect(input.props.accessibilityLabel).toBe('Sửa Cân nặng');
    await act(async () => { input.props.onChangeText('71,8'); });
    await act(async () => { const save = tree.root.findByProps({ testID: 'inbody-edit-save-weightKg' }); save.props.onPress(); save.props.onPress(); });
    expect(mockedApi.patchWorkflowDraft).toHaveBeenCalledTimes(1);
    const first = mockedApi.patchWorkflowDraft.mock.calls[0];
    expect(first[0]).toBe('draft-inbody-1');
    expect(first[1]).toEqual({ expectedRevision: 1, commandKey: expect.any(String), patchType: 'INBODY_EDIT', changes: { userEditedFields: { weightKg: '71.8' } } });
    expect(first[2]).toMatchObject({ retryOn401: false, scope: { authEpoch: 1, capabilityEpoch: 1, shouldContinue: expect.any(Function) } });
    expect(tree.root.findByType(TextInput).props.value).toBe('71,8');
    await act(async () => { tree.root.findByProps({ testID: 'inbody-edit-save-weightKg' }).props.onPress(); });
    expect(mockedApi.patchWorkflowDraft.mock.calls[1][1]).toEqual(first[1]);
    expect(onDraftUpdated).toHaveBeenLastCalledWith(expect.objectContaining({ revision: 2 }), expect.objectContaining({ revision: 2 }));
    expect(tree.root.findAllByType(TextInput)).toHaveLength(0);
    expect(collectText(tree.root.findByProps({ testID: 'inbody-field-bodyFatPercent' }))).toContain('0 %');
    await edit(tree, 'weightKg');
    await act(async () => { tree.root.findByType(TextInput).props.onChangeText('71.5'); });
    mockedApi.patchWorkflowDraft.mockRejectedValueOnce(new ApiError(409, 'Revision conflict', { errorCode: 'WF_REVISION_CONFLICT', message: 'Revision conflict', timestamp: '', requestId: '', fieldErrors: [] }));
    await act(async () => { tree.root.findByProps({ testID: 'inbody-edit-save-weightKg' }).props.onPress(); });
    expect(tree.root.findByProps({ testID: 'inbody-reload-conflict' })).toBeTruthy();
    expect(tree.root.findByType(TextInput).props.value).toBe('71.5');
    expect(mockedApi.patchWorkflowDraft.mock.calls[2][1]).toMatchObject({ expectedRevision: 2, changes: { userEditedFields: { weightKg: '71.5' } } });
    expect(mockedApi.patchWorkflowDraft).toHaveBeenCalledTimes(3);
    expect(mockedApi.decideWorkflowDraft).not.toHaveBeenCalled();
  });

  it('rejects blank edits instead of deleting a known measurement, and guards unsaved close', async () => {
    const onClose = jest.fn(); await mount({ onClose });
    await edit(tree, 'bodyFatPercent');
    await act(async () => { tree.root.findByType(TextInput).props.onChangeText(''); });
    await act(async () => { tree.root.findByProps({ testID: 'inbody-edit-save-bodyFatPercent' }).props.onPress(); });
    expect(mockedApi.patchWorkflowDraft).not.toHaveBeenCalled();
    expect(collectText(tree.root.findByProps({ testID: 'inbody-field-bodyFatPercent' }))).toContain('0 %');
    await act(async () => { tree.root.findByProps({ testID: 'inbody-review-close' }).props.onPress(); });
    expect(onClose).not.toHaveBeenCalled();
    expect(tree.root.findByProps({ testID: 'inbody-unsaved-confirm' })).toBeTruthy();
    await act(async () => { tree.root.findByProps({ testID: 'inbody-discard-and-close' }).props.onPress(); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('removes private review data and prevents further edits when PATCH access is revoked', async () => {
    await mount(); await edit(tree, 'weightKg');
    await act(async () => { tree.root.findByType(TextInput).props.onChangeText('71.9'); });
    const save = tree.root.findByProps({ testID: 'inbody-edit-save-weightKg' });
    const retryRevoked = save.props.onPress;
    mockedApi.patchWorkflowDraft.mockRejectedValueOnce(new ApiError(403, 'Revoked'));
    await act(async () => { retryRevoked(); });
    expect(tree.root.findAllByProps({ testID: 'inbody-field-weightKg' })).toHaveLength(0);
    expect(tree.root.findAllByType(TextInput)).toHaveLength(0);
    await act(async () => { retryRevoked(); });
    expect(mockedApi.patchWorkflowDraft).toHaveBeenCalledTimes(1);
    expect(mockedApi.decideWorkflowDraft).not.toHaveBeenCalled();
  });

  it('discards pending photo bytes after auth scope changes and rechecks draft access', async () => {
    let finish!: (bytes: Uint8Array) => void;
    mockedApi.downloadInbodyImageBytes.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await mount();
    await act(async () => { tree.root.findByProps({ testID: 'inbody-toggle-photo' }).props.onPress(); });
    const [, live, signal] = mockedApi.downloadInbodyImageBytes.mock.calls[0];
    mockAuthState = { ...mockAuthState, activeCapability: 'TRAINER' };
    mockBinding = { ...mockBinding, authEpoch: 2, capabilityEpoch: 2, capability: 'TRAINER' };
    mockedApi.getWorkflowDraft.mockRejectedValueOnce(new ApiError(403, 'Revoked'));
    await act(async () => { tree.update(<InbodyDraftReviewSheet visible draftId="draft-inbody-1" onClose={jest.fn()} />); });
    expect(live!()).toBe(false); expect(signal!.aborted).toBe(true);
    await act(async () => { finish(new Uint8Array([0xff, 0xd8, 0xff])); });
    expect(tree.root.findAllByType(Image)).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'inbody-field-weightKg' })).toHaveLength(0);
    expect(mockedApi.getWorkflowDraft).toHaveBeenLastCalledWith('draft-inbody-1', expect.objectContaining({ scope: expect.objectContaining({ authEpoch: 2, capabilityEpoch: 2 }) }));
  });

  it('clears private data when authenticated photo access is revoked', async () => {
    mockedApi.downloadInbodyImageBytes.mockRejectedValueOnce(new ApiError(403, 'Revoked'));
    await mount();
    await act(async () => { tree.root.findByProps({ testID: 'inbody-toggle-photo' }).props.onPress(); });
    expect(tree.root.findAllByType(Image)).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'inbody-field-weightKg' })).toHaveLength(0);
    expect(collectText(tree.root)).toContain('Bạn không còn quyền truy cập nội dung này.');
  });

  it('ignores a PATCH completion from the previous auth scope', async () => {
    let finish!: (value: WorkflowCommandResponse) => void;
    const onDraftUpdated = jest.fn();
    mockedApi.patchWorkflowDraft.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await mount({ onDraftUpdated }); await edit(tree, 'weightKg');
    await act(async () => { tree.root.findByType(TextInput).props.onChangeText('71.9'); });
    await act(async () => { tree.root.findByProps({ testID: 'inbody-edit-save-weightKg' }).props.onPress(); });
    const scope = mockedApi.patchWorkflowDraft.mock.calls[0][2]!.scope!;
    mockBinding = { ...mockBinding, authEpoch: 2 };
    mockedApi.getWorkflowDraft.mockRejectedValueOnce(new ApiError(403, 'Revoked'));
    await act(async () => { tree.update(<InbodyDraftReviewSheet visible draftId="draft-inbody-1" onClose={jest.fn()} onDraftUpdated={onDraftUpdated} />); });
    expect(scope.shouldContinue!()).toBe(false);
    await act(async () => { finish(response(makeInbodyDraft({ revision: 99 }))); });
    expect(onDraftUpdated).not.toHaveBeenCalledWith(expect.objectContaining({ revision: 99 }), expect.anything());
    expect(tree.root.findAllByProps({ testID: 'inbody-field-weightKg' })).toHaveLength(0);
  });

  it.each(['flag-off', 'missing-date'])('does not send official ACCEPT with %s', async reason => {
    const draft = makeInbodyDraft({ payloadOverrides: reason === 'missing-date' ? { mergedFields: { weightKg: '72.4' }, measuredAt: null } : {} });
    await act(async () => { tree = renderer.create(<InlineWorkflowCard draft={draft}
      summary={{ draftId: draft.draftId, draftType: draft.workflowType, revision: 1, status: draft.status }}
      capabilities={{ ...caps, inbodyConfirmSaveEnabled: reason !== 'flag-off' }} onDraftUpdated={jest.fn()} onOpenDetails={jest.fn()} />); });
    const accept = tree.root.findByProps({ testID: 'inline-save-draft-draft-inbody-1' });
    expect(accept.props.disabled).toBe(true);
    await act(async () => { accept.props.onPress(); });
    expect(mockedApi.decideWorkflowDraft).not.toHaveBeenCalled();
  });

  it('keeps an unreadable report as a re-send-image instruction on the chat card, without fake values or obsolete reupload forms', async () => {
    const draft = makeInbodyDraft({ status: 'NEEDS_INPUT', payloadOverrides: { extractionStatus: 'NEEDS_BETTER_IMAGE', mergedFields: {}, extractedFields: {}, observedFields: {} } });
    mockedApi.getWorkflowDraft.mockResolvedValue(draft);
    const onReupload = jest.fn(); await mount({ onRequestReuploadInbody: onReupload });
    expect(tree.root.findAllByProps({ testID: 'inbody-reupload-card' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'inbody-field-weightKg' })).toHaveLength(0);
    await act(async () => { tree.unmount(); });
    await act(async () => { tree = renderer.create(<InlineWorkflowCard draft={draft} summary={{ draftId: draft.draftId, draftType: draft.workflowType, revision: draft.revision, status: draft.status }} capabilities={caps} onDraftUpdated={jest.fn()} onOpenDetails={jest.fn()} />); });
    expect(tree.root.findByProps({ testID: 'inline-inbody-reupload-draft-inbody-1' })).toBeTruthy();
    expect(collectText(tree.root)).toContain('Bạn gửi lại ảnh rõ hơn nhé.');
    expect(tree.root.findAllByProps({ testID: 'inline-save-draft-draft-inbody-1' })).toHaveLength(0);
    expect(mockedApi.decideWorkflowDraft).not.toHaveBeenCalled(); expect(onReupload).not.toHaveBeenCalled();
  });

  it('saves officially only from explicit chat acceptance after valid same-date confirmation and the updated revision', async () => {
    const seed = makeInbodyDraft({ payloadOverrides: { sameDateSessionConfirmationRequired: true } });
    const confirmed = makeInbodyDraft({ revision: 2, latestRevision: 2, payloadOverrides: { sameDateSessionConfirmationRequired: true, sameDateSessionConfirmed: true } });
    mockedApi.getWorkflowDraft.mockResolvedValue(seed);
    mockedApi.patchWorkflowDraft.mockResolvedValue(response(confirmed));
    let finish!: (value: WorkflowCommandResponse) => void;
    mockedApi.decideWorkflowDraft.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    function Harness() {
      const [current, setCurrent] = React.useState(seed);
      return <><InbodyDraftReviewSheet visible draftId={seed.draftId} onClose={jest.fn()} onDraftUpdated={(_summary, draft) => { if (draft) setCurrent(draft); }} />
        <InlineWorkflowCard draft={current} summary={{ draftId: current.draftId, draftType: current.workflowType, revision: current.revision, status: current.status }} capabilities={caps} onDraftUpdated={setCurrent} onOpenDetails={jest.fn()} /></>;
    }
    await act(async () => { tree = renderer.create(<Harness />); }); await flush();
    expect(tree.root.findByProps({ testID: 'inline-save-draft-draft-inbody-1' }).props.disabled).toBe(true);
    expect(mockedApi.decideWorkflowDraft).not.toHaveBeenCalled();
    await act(async () => { tree.root.findByProps({ testID: 'inbody-same-date-confirm' }).props.onPress(); });
    expect(mockedApi.patchWorkflowDraft.mock.calls[0][1]).toMatchObject({ expectedRevision: 1, changes: { sameDateSessionConfirmed: true } });
    const accept = tree.root.findByProps({ testID: 'inline-save-draft-draft-inbody-1' });
    expect(accept.props.disabled).toBe(false);
    await act(async () => { accept.props.onPress(); accept.props.onPress(); });
    expect(mockedApi.decideWorkflowDraft).toHaveBeenCalledTimes(1);
    expect(mockedApi.decideWorkflowDraft.mock.calls[0][1]).toMatchObject({ expectedRevision: 2, action: 'ACCEPT', saveMode: 'INBODY_NEW_VERSION' });
    expect(tree.root.findAllByProps({ testID: 'inline-workflow-saved-draft-inbody-1' })).toHaveLength(0);
    await act(async () => { finish(response(confirmed, { status: 'INBODY_SAVED', operationType: 'ACCEPT', domainResult: { reportId: 'rep-1', version: 1 } })); });
    expect(tree.root.findByProps({ testID: 'inline-workflow-saved-draft-inbody-1' })).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });
});
