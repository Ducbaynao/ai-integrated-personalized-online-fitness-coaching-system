import {dayEntries} from '@/features/chatbot/WorkoutPlanPreview';
import { ApiError } from '@/services/apiClient';
import { getTodayInTimezone } from '@/features/daily-diary/dailyDiaryCalendar';
import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { InlineWorkflowCard } from '@/features/chatbot/InlineWorkflowCard';
import { rangeDraftMessage } from '@/features/chatbot/rangeClarification';
import { setQuickTime, waitForReceipt } from '@/features/chatbot/workflowCommands';
import { RequestProgress } from '@/features/chatbot/RequestProgress';
import { turnPresentation } from '@/features/chatbot/chatbotPresentation';
import { WorkflowDraftPreviewSheet } from '@/features/chatbot/WorkflowDraftPreviewSheet';
import { LibraryFooter, PlannerLibrary, PlannerLibraryContent, usePlannerLibrary } from '@/features/daily-diary/components/PlannerLibrary';
import { PlannerDayEditor } from '@/features/daily-diary/components/PlannerDayEditor';
import {
  getDatedDropStatus,
  moveDatedDayPlan,
  swapDatedDayPlans,
} from '@/features/daily-diary/components/templateCalendarDrag';
import {
  enumerateIsoRange,
  groupIsoDatesByMonth,
  inclusiveEndFromExclusive,
} from '@/features/chatbot/planRangeDateUtils';
import { aiAgentApi } from '@/services/aiAgentApi';
import { monthlyPlannerApi } from '@/services/monthlyPlannerApi';
import type { WorkflowCapabilitiesView, WorkflowDraftView } from '@/types/aiAgent';

const mockPush = jest.fn();
let mockAuthState = {
  user: { id: 'student-1', timezone: 'Asia/Ho_Chi_Minh' },
  activeCapability: 'STUDENT',
};

jest.mock('@/services/workoutScheduleApi', () => ({ workoutScheduleApi: { list: jest.fn(async () => ({items: [], totalPages: 0})) } }));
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
    getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }),
  };
});

let mockCmdSeq = 0;
jest.mock('@/services/coachingApi', () => ({
  createCommandKey: () => `cmd-${++mockCmdSeq}`,
}));

jest.mock('@/services/aiAgentApi', () => ({
  aiAgentApi: {
    listNutritionMealPlanReferences: jest.fn(async () => []),
    getWorkflowDraft: jest.fn(),
    getWorkflowCapabilities: jest.fn(),
    patchWorkflowDraft: jest.fn(),
    clarifyWorkflowDraft: jest.fn(),
    decideWorkflowDraft: jest.fn(),
  },
}));

jest.mock('@/services/monthlyPlannerApi', () => ({
  monthlyPlannerApi: {
    templates: jest.fn(),
    month: jest.fn(),
    activeSelection: jest.fn(),
    saveTemplate: jest.fn(),
    apply: jest.fn(),
  },
}));

const mockedAiApi = aiAgentApi as jest.Mocked<typeof aiAgentApi>;
const mockedPlannerApi = monthlyPlannerApi as jest.Mocked<typeof monthlyPlannerApi>;

const capsEnabled: WorkflowCapabilitiesView = {
  datedPlannerEnabled: true,
  planDayPatchSaveEnabled: true,
  planRangeCreateEnabled: true,
  planRangeSaveEnabled: true,
  inbodyExtractEnabled: true,
  inbodyConfirmSaveEnabled: true,
  datedPlannerApplyEnabled: true,
  datedPlannerMaxDays: 90,
};

function makeRangeNeedsInputDraft(overrides: Partial<WorkflowDraftView> = {}): WorkflowDraftView {
  return {
    draftId: 'draft-range-1',
    workflowType: 'PLAN_RANGE_CREATE',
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
      serverNow: '2026-12-08T10:00:00Z',
      timezone: 'Asia/Ho_Chi_Minh',
      localToday: '2026-12-08',
      weekStartsOn: 'MONDAY',
      frozenAt: '2026-12-08T10:00:00Z',
    },
    resolvedPeriod: {
      status: 'RESOLVED',
      startDate: '2026-12-25',
      endExclusive: '2027-01-04',
      inclusiveEndDate: '2027-01-03',
      totalDays: 10,
      rawExpression: '10 ngày từ 25/12/2026',
      resolutionRule: 'EXPLICIT_DAYS',
      clarificationReason: null,
      clarificationOptions: [],
    },
    sourceVersions: { goalVersion: 1 },
    payload: {
      contextReadiness: 'NEEDS_INPUT',
      preferences: { preferredDaysPerWeek: 3, preferredSessionMinutes: 45 },
    },
    explanation: 'Chờ người dùng bổ sung thông tin lập giáo án.',
    missingData: ['equipment'],
    clarification: {
      clarificationType: 'PROVIDE_RANGE_PREFERENCES',
      prompts: [
        { field: 'equipment', reasonCode: 'EQUIPMENT_REQUIRED', question: 'Bạn có thiết bị tập nào?' },
      ],
      fieldDefinitions: {
        preferredDaysPerWeek: { type: 'integer', min: 1, max: 7 },
        preferredSessionMinutes: { type: 'integer', min: 15, max: 180 },
      },
    },
    warnings: [],
    references: {},
    sourceTurnId: 'turn-1',
    sourceAiRunId: 'run-1',
    expiresAt: '2026-12-15T10:00:00Z',
    createdAt: '2026-12-08T10:00:00Z',
    updatedAt: '2026-12-08T10:00:00Z',
    ...overrides,
  };
}

const flush = async (ms = 0) => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    if (ms > 0) {
      await new Promise((resolve) => setTimeout(resolve, ms));
    }
  });
};

const allText = (tree: renderer.ReactTestRenderer): string =>
  tree.root
    .findAllByType(Text)
    .map((n) => (Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children ?? '')))
    .join(' ');

describe('WF-23 Plan Range Workflow & DATED_RANGE PlannerLibrary', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
    mockCmdSeq = 0;
    mockAuthState = {
      user: { id: 'student-1', timezone: 'Asia/Ho_Chi_Minh' },
      activeCapability: 'STUDENT',
    };
    mockedAiApi.getWorkflowCapabilities.mockResolvedValue(capsEnabled);
    mockedPlannerApi.activeSelection.mockResolvedValue({
      active: false,
      selectionId: null,
      selectionVersion: 0,
      templateId: null,
      templateName: null,
      templateVersion: 0,
      currentTemplateVersion: null,
      templateKind: null,
      appliedStartDate: null,
      appliedEndExclusive: null,
      appliedTimezone: null,
      appliedAt: null,
      templateModifiedAfterApply: false,
      calendarModifiedAfterApply: false,
      syncStatus: 'NONE',
    });
  });

  it.each([false, true])('keeps both preferences on one revision chain, minutes first = %s', async minutesFirst => {
    const base = makeRangeNeedsInputDraft({
      payload: { preferences: {} }, missingData: ['preferredDaysPerWeek', 'preferredSessionMinutes', 'equipment'],
    });
    let preferences: Record<string, unknown> = {};
    mockedAiApi.clarifyWorkflowDraft.mockImplementation(async (id, body) => {
      expect(id).toBe(base.draftId);
      preferences = { ...preferences, ...body.selection };
      return {
        ...base, revision: body.expectedRevision + 1, payload: { preferences },
        missingData: base.missingData.filter(key => preferences[key] == null),
        operationType: 'CLARIFY', operationStatus: 'CONTEXT_NEEDS_INPUT',
        domainResult: null, aiRunId: null, message: null,
      };
    });
    function Card() {
      const [draft, setDraft] = React.useState(base);
      return <InlineWorkflowCard draft={draft} summary={{ draftId: draft.draftId, draftType: 'PLAN_RANGE_CREATE',
        revision: draft.revision, status: draft.status }} capabilities={capsEnabled}
        onDraftUpdated={setDraft} onOpenDetails={jest.fn()} />;
    }
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<Card />); });
    const by = (testID: string) => tree.root.findByProps({ testID }).props;
    const chooseMinutes = async () => {
      for (const invalid of ['14', '181', '7.5']) {
        await act(async () => by('wf-pref-minutes-input').onChangeText(invalid));
        expect(by('wf-submit-range-prefs').disabled).toBe(true);
      }
      await act(async () => by('wf-pref-minutes-input').onChangeText('77'));
      await act(async () => by('wf-submit-range-prefs').onPress());
    };
    if (minutesFirst) await chooseMinutes();
    await act(async () => by('inline-chip-days-4').onPress());
    if (!minutesFirst) await chooseMinutes();
    expect(preferences).toEqual({ preferredDaysPerWeek: 4, preferredSessionMinutes: 77 });
    expect(mockedAiApi.clarifyWorkflowDraft.mock.calls.map(([, body]) => body.expectedRevision)).toEqual([1, 2]);
    expect(tree.root.findAllByProps({ testID: 'wf-pref-minutes-input' })).toHaveLength(0);
    await act(async () => tree.unmount());
    mockedAiApi.clarifyWorkflowDraft.mockReset();
  });

  it('advances limitation choices to validation feedback and displays a guarded save action for generated plans', async () => {
    const base = makeRangeNeedsInputDraft({ missingData: ['limitations'], payload: {
      preferences: { preferredDaysPerWeek: 4, preferredSessionMinutes: 60, equipment: ['DUMBBELL'] },
    } });
    const blocked = { ...base, revision: 2, missingData: ['WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW'], payload: {
      preferences: { preferredDaysPerWeek: 4, preferredSessionMinutes: 60, equipment: ['DUMBBELL'], noLimitations: false, limitations: ['Đau gối nhẹ'] },
      days: { '2026-12-25': { date: '2026-12-25', isRestDay: true, exercises: [] } },
      validationStatus: 'NEEDS_INPUT', wf22ValidationPending: true,
      validationReport: { planDigest: 'plan-digest', catalogMetadataDigest: 'catalog-digest' },
    } };
    mockedAiApi.clarifyWorkflowDraft.mockResolvedValueOnce({ ...blocked, operationType: 'CLARIFY',
      operationStatus: 'GENERATED_DRAFT_NEEDS_INPUT', domainResult: null, aiRunId: null, message: 'Needs review' });
    function Harness() {
      const [draft, setDraft] = React.useState<WorkflowDraftView>(base);
      return <InlineWorkflowCard draft={draft} summary={{ draftId: draft.draftId, draftType: 'PLAN_RANGE_CREATE', revision: draft.revision, status: draft.status }}
        capabilities={capsEnabled} onDraftUpdated={setDraft} onOpenDetails={jest.fn()} />;
    }
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<Harness />); });
    await act(async () => { await tree.root.findByProps({ testID: 'inline-chip-lim-knee' }).props.onPress(); });
    expect(mockedAiApi.clarifyWorkflowDraft).not.toHaveBeenCalled();
    expect(tree.root.findAllByProps({ testID: 'range-limitations-custom' })).toHaveLength(0);
    await act(async () => tree.root.findByProps({ testID: 'range-limitations-other' }).props.onPress());
    await act(async () => tree.root.findByProps({ testID: 'range-limitations-custom' }).props.onChangeText('Hạn chế nâng tay phải'));
    await act(async () => tree.root.findByProps({ testID: 'range-limitations-continue' }).props.onPress());
    expect(mockedAiApi.clarifyWorkflowDraft).toHaveBeenCalledWith(base.draftId, expect.objectContaining({
      selection: { limitations: ['Đau gối nhẹ', 'Hạn chế nâng tay phải'], noLimitations: false, requireGeneration: true },
    }));
    expect(tree.root.findAllByProps({ testID: 'inline-chip-lim-none' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'inline-chip-lim-knee' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'inline-save-draft-' + base.draftId })).toHaveLength(0);
    await act(async () => tree.root.findByProps({ testID: 'open-workflow-draft-' + base.draftId }).props.onPress());
    expect(tree.root.findAllByProps({ testID: 'inline-save-draft-' + base.draftId })).toHaveLength(0);
    await act(async()=>tree.root.findByProps({testID:'plan-notes'}).props.onPress());
    expect(allText(tree)).toContain('hạn chế vận động bạn đã khai báo');
    expect(mockedAiApi.decideWorkflowDraft).not.toHaveBeenCalled();
    const ready = { ...blocked, status: 'DRAFT_READY' as const, missingData: [], payload: { ...blocked.payload, limitations: ['Sau thời gian gián đoạn, hãy tập làm quen lại, không dùng ngay mức tạ cũ.'], validationStatus: 'PASSED', wf22ValidationPending: false } };
    mockedAiApi.clarifyWorkflowDraft.mockResolvedValueOnce({ ...ready, revision: 3, operationType: 'CLARIFY',
      operationStatus: 'REVALIDATED', domainResult: null, aiRunId: null, message: 'Reviewed' });
    await act(async () => { tree.root.findByProps({ testID: 'range-review-reference' }).props.onPress(); });
    expect(mockedAiApi.clarifyWorkflowDraft).toHaveBeenLastCalledWith(base.draftId, expect.objectContaining({
      expectedRevision: 2, clarificationType: 'REVALIDATE_PLAN_RANGE', selection: expect.objectContaining({
        reviewForReferenceSave: true, reviewedPlanDigest: 'plan-digest', reviewedCatalogDigest: 'catalog-digest',
      }),
    }));
    expect(tree.root.findByProps({ testID: `inline-save-draft-${base.draftId}` }).props.disabled).toBe(false);
    expect(allText(tree)).toContain('không dùng ngay mức tạ cũ');
    expect(rangeDraftMessage(ready)).toContain('sẵn sàng');
    mockedAiApi.decideWorkflowDraft.mockRejectedValueOnce(new ApiError(409, 'conflict', {
      errorCode: 'WF_SOURCE_VERSION_DRIFT',
    } as never));
    const save = () => tree.root.findByProps({ testID: 'inline-save-draft-' + base.draftId });
    await act(async () => { save().props.onPress(); save().props.onPress(); });
    expect(mockedAiApi.decideWorkflowDraft).toHaveBeenCalledTimes(1);
    expect(save().props.disabled).toBe(true);
    expect(allText(tree)).toContain('Thông tin đã thay đổi');
    expect(allText(tree)).not.toContain('thử lại trên bản mới nhất');
    const staleTurn = { resultType: 'CLARIFICATION_REQUIRED', clarificationQuestion: 'Bạn có thiết bị tập nào?', status: 'SUCCEEDED' };
    expect(turnPresentation(staleTurn as never, blocked).body).not.toContain('thiết bị');
    await act(async () => tree.unmount());
  });

  it('shows equipment choices for an empty equipment list and does not repeat answered limitations', async () => {
    const base = makeRangeNeedsInputDraft({ payload: { preferences: {
      preferredDaysPerWeek: 4, preferredSessionMinutes: 60, equipment: [], noLimitations: true,
    } }, missingData: ['equipment'] });
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<InlineWorkflowCard draft={base} summary={{ draftId: base.draftId, draftType: 'PLAN_RANGE_CREATE', revision: 1, status: 'NEEDS_INPUT' }} capabilities={capsEnabled} onDraftUpdated={jest.fn()} onOpenDetails={jest.fn()} />); });
    expect(tree.root.findAllByProps({ testID: 'inline-chip-eq-db' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'inline-chip-lim-none' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: `open-workflow-draft-${base.draftId}` })).toHaveLength(0);
    const answered = { ...base, missingData: ['WF22_CONSECUTIVE_SAME_PRIMARY_MUSCLE_REVIEW'], payload: {
      preferences: { ...base.payload.preferences as object, equipment: ['DUMBBELL'] },
    } };
    await act(async () => { tree.update(<InlineWorkflowCard draft={answered} summary={{ draftId: base.draftId, draftType: 'PLAN_RANGE_CREATE', revision: 2, status: 'NEEDS_INPUT' }} capabilities={capsEnabled} onDraftUpdated={jest.fn()} onOpenDetails={jest.fn()} />); });
    expect(tree.root.findAllByProps({ testID: 'inline-chip-lim-none' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'inline-chip-lim-knee' })).toHaveLength(0);
    await act(async () => tree.unmount());
  });

  it('computes date-only [startDate, endExclusive) ranges accurately across 31-day, Feb 28/29, and cross-year', () => {
    const crossYear = enumerateIsoRange('2026-12-25', '2027-01-04');
    expect(crossYear).toHaveLength(10);
    expect(crossYear[0]).toBe('2026-12-25');
    expect(crossYear[6]).toBe('2026-12-31');
    expect(crossYear[7]).toBe('2027-01-01');
    expect(crossYear[9]).toBe('2027-01-03');
    expect(inclusiveEndFromExclusive('2027-01-04')).toBe('2027-01-03');
    expect(groupIsoDatesByMonth(crossYear).map((g) => g.month)).toEqual(['2026-12', '2027-01']);

    const jan31 = enumerateIsoRange('2027-01-01', '2027-02-01');
    expect(jan31).toHaveLength(31);
    expect(jan31[30]).toBe('2027-01-31');

    expect(enumerateIsoRange('2027-02-01', '2027-03-01')).toHaveLength(28);
    const febLeap = enumerateIsoRange('2028-02-01', '2028-03-01');
    expect(febLeap).toHaveLength(29);
    expect(febLeap[28]).toBe('2028-02-29');
  });

  it('renders InlineWorkflowCard quick chips for PROVIDE_RANGE_PREFERENCES, guards disabled feature, handles quick-time before save, and opens minimal cross-month calendar popup', async () => {
    const needsInput = makeRangeNeedsInputDraft();
    const generatedDraft = {
      ...needsInput,
      revision: 2,
      latestRevision: 2,
      status: 'DRAFT_READY' as const,
      sourceVersions: { goalVersion: 1 },
      payload: {
        contextReadiness: 'READY',
        validationLevel: 'WF22_DOMAIN_VALIDATED',
        wf22ValidationPending: false,
        validationStatus: 'PASSED',
        days: {
          '2026-12-25': {
            date: '2026-12-25',
            isRestDay: false,
            estimatedDurationMinutes: 40,
            exercises: [
              {
                itemId: 'wf21-2026-12-25-1',
                sequenceNumber: 1,
                source: 'CATALOG',
                displayName: 'Goblet Squat',
                variationName: 'DB Goblet',
                sets: 3,
                kind: 'REPS',
                count: 10,
                restSeconds: 60,
                time: '07:00',
                load: null,
              },
            ],
          },
          '2027-01-03': {
            date: '2027-01-03',
            isRestDay: true,
            exercises: [],
          },
        },
      },
      missingData: [],
      clarification: null,
    };

    mockedAiApi.clarifyWorkflowDraft.mockResolvedValueOnce({
      ...generatedDraft,
      operationType: 'CLARIFY',
      operationStatus: 'GENERATED_DRAFT_VALIDATED',
      clarification: { validationStatus: 'PASSED', wf22ValidationPending: false },
      domainResult: null,
      aiRunId: null,
      message: 'Generated',
    });

    const onDraftUpdated = jest.fn();
    let cardTree!: renderer.ReactTestRenderer;
    await act(async () => {
      cardTree = renderer.create(
        <InlineWorkflowCard
          draft={needsInput}
          summary={{ draftId: 'draft-range-1', draftType: 'PLAN_RANGE_CREATE', revision: 1, status: 'NEEDS_INPUT' }}
          capabilities={{ ...capsEnabled, planRangeCreateEnabled: false, planRangeSaveEnabled: false }}
          onDraftUpdated={onDraftUpdated}
          onOpenDetails={jest.fn()}
        />,
      );
    });

    // Disabled capability hides quick generation chips and shows concise notice without NEEDS_INPUT enum
    expect(cardTree.root.findByProps({ testID: 'inline-range-disabled-draft-range-1' })).toBeTruthy();
    expect(allText(cardTree)).not.toContain('NEEDS_INPUT');
    const locked = turnPresentation({ status: 'SUCCEEDED', resultType: 'CLARIFICATION_REQUIRED' } as never, needsInput, false);
    expect(locked.body).toContain('Bản nháp đang chờ');
    expect(locked.body).not.toContain('Tiếp tục');

    // Enable capability -> renders short inline equipment chips; selecting DB triggers clarifyDraft without auto-saving
    await act(async () => {
      cardTree.update(
        <InlineWorkflowCard
          draft={needsInput}
          summary={{ draftId: 'draft-range-1', draftType: 'PLAN_RANGE_CREATE', revision: 1, status: 'NEEDS_INPUT' }}
          capabilities={capsEnabled}
          onDraftUpdated={onDraftUpdated}
          onOpenDetails={jest.fn()}
        />,
      );
    });
    await act(async () => {
      cardTree.root.findByProps({ testID: 'inline-chip-eq-db' }).props.onPress();
    });
    expect(mockedAiApi.clarifyWorkflowDraft).not.toHaveBeenCalled();
    await act(async () => cardTree.root.findByProps({ testID: 'range-equipment-continue' }).props.onPress());
    expect(mockedAiApi.clarifyWorkflowDraft).toHaveBeenCalledTimes(1);
    expect(mockedAiApi.decideWorkflowDraft).not.toHaveBeenCalled();
    expect(onDraftUpdated).toHaveBeenCalledWith(expect.objectContaining({ revision: 2, status: 'DRAFT_READY' }));

    // Missing HH:mm time on a generated range draft keeps "Lưu giáo án" disabled and exposes inline quick-time chips
    const missingTimeDraft = {
      ...generatedDraft,
      payload: {
        ...generatedDraft.payload,
        days: {
          '2026-12-25': {
            date: '2026-12-25',
            isRestDay: false,
            exercises: [
              {
                itemId: 'wf21-2026-12-25-1',
                sequenceNumber: 1,
                source: 'CATALOG',
                displayName: 'Goblet Squat',
                sets: 3,
                kind: 'REPS',
                count: 10,
                restSeconds: 60,
              },
            ],
          },
        },
      },
    };
    await act(async () => {
      cardTree.update(
        <InlineWorkflowCard
          draft={missingTimeDraft}
          summary={{ draftId: 'draft-range-1', draftType: 'PLAN_RANGE_CREATE', revision: 2, status: 'DRAFT_READY' }}
          capabilities={capsEnabled}
          onDraftUpdated={onDraftUpdated}
          onOpenDetails={jest.fn()}
        />,
      );
    });
    expect(cardTree.root.findByProps({ testID: 'inline-quick-time-draft-range-1' })).toBeTruthy();
    const chooseTime = jest.fn();
    await act(async () => {
      cardTree.update(
        <InlineWorkflowCard
          draft={missingTimeDraft}
          summary={{ draftId: 'draft-range-1', draftType: 'PLAN_RANGE_CREATE', revision: 2, status: 'DRAFT_READY' }}
          capabilities={capsEnabled}
          reply={{ picks: [], busy: false, typing: false, choose: chooseTime }}
          onDraftUpdated={onDraftUpdated}
          onOpenDetails={jest.fn()}
        />,
      );
    });
    await act(async () => {
      cardTree.root.findByProps({ testID: 'inline-chip-qtime-18:00' }).props.onPress();
    });
    expect(chooseTime.mock.calls[0][0]).toMatchObject({ label: '18:00', commit: expect.any(Function) });
    expect(cardTree.root.findAllByProps({ testID: 'inline-save-draft-draft-range-1' })).toHaveLength(0);
    await act(async () => {
      cardTree.unmount();
    });

    // Open minimal popup directly on generated cross-year draft -> only calendar & day content, close causes 0 saves
    mockedAiApi.getWorkflowDraft.mockResolvedValueOnce(generatedDraft);
    const onClose = jest.fn();
    let popupTree!: renderer.ReactTestRenderer;
    await act(async () => {
      popupTree = renderer.create(
        <WorkflowDraftPreviewSheet visible draftId="draft-range-1" workflowType="PLAN_RANGE_CREATE" onClose={onClose} />,
      );
    });
    await flush();

    expect(popupTree.root.findByProps({ testID: 'wf-workout-popup' })).toBeTruthy();
    expect(popupTree.root.findByProps({ testID: 'wf-dated-calendar' })).toBeTruthy();
    expect(allText(popupTree)).toContain('Goblet Squat');
    expect(allText(popupTree)).not.toContain('WF-24');
    expect(popupTree.root.findAllByProps({ testID: 'wf-accept-btn' })).toHaveLength(0);
    expect(popupTree.root.findAllByProps({ testID: 'wf-edit-card' })).toHaveLength(0);

    // Step across Dec -> Jan, verify out-of-range 2027-01-04 is disabled and 2027-01-03 shows rest day
    await act(async () => {
      popupTree.root.findByProps({ testID: 'wf-dated-next-month' }).props.onPress();
    });
    expect(popupTree.root.findByProps({ testID: 'wf-dated-day-2027-01-04' }).props.disabled).toBe(true);
    await act(async () => {
      popupTree.root.findByProps({ testID: 'wf-dated-day-2027-01-03' }).props.onPress();
    });
    expect(popupTree.root.findByProps({ testID: 'wf-range-rest-day' })).toBeTruthy();

    await act(async () => {
      popupTree.root.findByProps({ testID: 'wf-close-preview' }).props.onPress();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockedAiApi.decideWorkflowDraft).not.toHaveBeenCalled();

    await act(async () => {
      popupTree.unmount();
    });
  });

  it('provides full editor parity (rename, PlannerDayEditor, restSeconds edit, save metadata) for DATED_RANGE in PlannerLibrary without touching active month', async () => {
    // This case deliberately exercises FROM_TODAY on 10/12, within its fixed
    // 09..11/12 fixture; wall-clock dates must not turn it into an expired-plan case.
    jest.useFakeTimers({ now: new Date('2026-12-10T03:00:00Z'), advanceTimers: true });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const initialTemplate = {
      id: 'tpl-dated-preserve',
      name: 'Bổ sung Lat pulldown (2026-12-09)',
      version: 1,
      schemaVersion: 2,
      templateKind: 'DATED_RANGE' as const,
      startDate: '2026-12-09',
      endExclusive: '2026-12-11',
      timezone: 'Asia/Ho_Chi_Minh',
      sourceMetadata: {
        origin: 'AI_WORKFLOW',
        sourceDraftId: 'draft-src-1',
        customExerciseConfirmedByAccept: true,
      },
      days: {
        '2026-12-09': {
          title: '',
          workoutTime: '',
          exercises: [
            {
              id: '',
              name: 'Lat pulldown',
              variantLabel: 'Wide Grip',
              sets: '4',
              kind: 'reps' as const,
              count: '10',
              load: '',
              loadUnit: null,
              loadGuidance: 'Chọn mức tạ vừa sức (RIR 2–3)',
              restSeconds: 90,
              time: '18:00',
              source: 'CUSTOM' as const,
              itemId: 'item-custom-1',
              parameterSources: { sets: 'RECENT_HISTORY', load: 'GUIDANCE_ONLY' },
            },
            {
              id: 'ex-2',
              name: 'Bench Press',
              sets: '3',
              kind: 'reps' as const,
              count: '8',
              load: '50',
              loadUnit: 'kg',
              restSeconds: 120,
              time: '18:30',
              source: 'CATALOG' as const,
              itemId: 'item-cat-2',
            },
          ],
          meals: [],
        },
      },
    };
    const updatedTemplate = {
      ...initialTemplate,
      name: 'Giáo án đẩy kéo đã sửa',
      version: 2,
      days: {
        ...initialTemplate.days,
        '2026-12-09': {
          ...initialTemplate.days['2026-12-09'],
          exercises: [
            {
              ...initialTemplate.days['2026-12-09'].exercises[0],
              restSeconds: 105,
            },
            initialTemplate.days['2026-12-09'].exercises[1],
          ],
        },
      },
    };
    mockedPlannerApi.templates
      .mockResolvedValueOnce([initialTemplate])
      .mockResolvedValue([updatedTemplate]);
    mockedPlannerApi.saveTemplate.mockResolvedValueOnce(updatedTemplate);
    mockedPlannerApi.month.mockResolvedValue({
      month: '2026-12',
      version: 1,
      days: {},
      replacesMonth: false,
      sourceTemplateId: null,
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={qc}>
          <PlannerLibrary onClose={jest.fn()} onApplied={jest.fn()} />
        </QueryClientProvider>,
      );
    });
    await flush(30);

    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Xem giáo án Bổ sung Lat pulldown (2026-12-09)' }).props.onPress();
    });
    // The read-only timeline owns the full prescription. The editor uses compact rows.
    await act(async () => { tree.root.findByProps({ testID: 'planner-dated-day-2026-12-09' }).props.onPress(); });
    const preview = allText(tree);
    expect(preview).toContain('Lat pulldown · Wide Grip');
    expect(preview).toContain('Bài ngoài thư viện');
    expect(preview).toContain('Hướng dẫn chọn tải: Chọn mức tạ vừa sức (RIR 2–3)');
    expect(preview).toContain('Nghỉ 90 giây');
    expect(preview).toContain('50 kg');
    expect(preview).toContain('Nghỉ 120 giây');
    await act(async () => { tree.root.findByProps({ testID: 'planner-library-edit' }).props.onPress(); });
    await flush(10);

    // A saved range can be extended but its start and existing days are protected.
    expect(tree.root.findByProps({ testID: 'planner-dated-calendar' })).toBeTruthy();
    await act(async () => { tree.root.findByProps({ label: '09/12/2026 → 10/12/2026 · 2 ngày' }).props.onPress(); });
    expect(tree.root.findByProps({ testID: 'range-2026-12-09' }).props.disabled).toBe(true);
    expect(tree.root.findByProps({ testID: 'range-2026-12-10' }).props.disabled).toBe(false);
    expect(tree.root.findByProps({ testID: 'range-2026-12-11' }).props.disabled).toBe(false);
    await act(async () => { tree.root.findByProps({ label: 'Xong' }).props.onPress(); });
    expect(tree.root.findAllByProps({ testID: 'template-detail-apply-tpl-dated-preserve' })).toHaveLength(0);
    expect(allText(tree)).not.toContain('WF-24');

    // Rename template -> keep apply hidden throughout editing
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Tên giáo án' }).props.onChangeText('Giáo án đẩy kéo đã sửa');
    });
    expect(tree.root.findByProps({ testID: 'planner-unsaved-notice' })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: 'template-detail-apply-tpl-dated-preserve' })).toHaveLength(0);

    // Tap in-range date -> opens shared PlannerDayEditor with full timeline & params
    await act(async () => {
      tree.root.findByProps({ testID: 'planner-dated-day-2026-12-09' }).props.onPress();
    });
    await flush(10);
    expect(tree.root.findByType(PlannerDayEditor).props.date).toBe('2026-12-09');
    expect(allText(tree)).toContain('Thứ tư, 09/12');
    expect(allText(tree)).toContain('Lat pulldown');

    // Edit Lat pulldown restSeconds from 90 -> 105 in the shared exercise form
    await act(async () => {
      tree.root.findByProps({ testID: 'timeline-card-item-custom-1' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ label: 'Thời gian nghỉ (giây)' }).props.onChange('105');
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-item-form' }).props.onPress();
    });
    expect(tree.root.findByType(PlannerDayEditor).props.draft.exercises[0].restSeconds).toBe(105);

    // Close PlannerDayEditor back to calendar grid & Save template -> sends full DATED_RANGE metadata
    await act(async () => {
      tree.root.findByProps({ testID: 'gymstar-sheet-close' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Lưu giáo án' }).props.onPress();
    });
    await flush(20);

    expect(mockedPlannerApi.saveTemplate).toHaveBeenCalledTimes(1);
    expect(mockedPlannerApi.saveTemplate).toHaveBeenCalledWith(
      'tpl-dated-preserve',
      expect.objectContaining({
        name: 'Giáo án đẩy kéo đã sửa',
        expectedVersion: 1,
        schemaVersion: 2,
        templateKind: 'DATED_RANGE',
        startDate: '2026-12-09',
        endExclusive: '2026-12-11',
        timezone: 'Asia/Ho_Chi_Minh',
        sourceMetadata: initialTemplate.sourceMetadata,
      }),
    );
    const savedEx = mockedPlannerApi.saveTemplate.mock.calls[0][1].days['2026-12-09'].exercises[0];
    expect(savedEx.restSeconds).toBe(105);
    expect(savedEx.loadGuidance).toBe('Chọn mức tạ vừa sức (RIR 2–3)');
    expect(savedEx.parameterSources).toEqual({ sets: 'RECENT_HISTORY', load: 'GUIDANCE_ONLY' });
    expect(mockedPlannerApi.apply).not.toHaveBeenCalled();

    expect(allText(tree)).toContain('Nghỉ 105 giây');
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Quay lại kho' }).props.onPress(); });
    // Reopen updated template and confirm changes persisted
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Xem giáo án Giáo án đẩy kéo đã sửa' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'planner-dated-day-2026-12-09' }).props.onPress();
    });
    expect(allText(tree)).toContain('Nghỉ 105 giây');
    await act(async () => { tree.root.findByProps({ testID: 'planner-library-edit' }).props.onPress(); });
    await act(async () => { tree.root.findByProps({ testID: 'planner-dated-day-2026-12-09' }).props.onPress(); });
    expect(tree.root.findByType(PlannerDayEditor).props.draft.exercises[0].restSeconds).toBe(105);

    await act(async () => {
      tree.unmount();
    });
    qc.clear();
  });

  it('supports DATED_RANGE day move, occupied-day swap, and trash delete preserving ISO keys, params, and persistence on Save', async () => {
    // 1) Pure helper parity checks across Dec->Jan, leap year Feb 29, Jan 31, and out-of-range block
    const dayDec31 = {
      title: 'Pull',
      workoutTime: '18:00',
      exercises: [
        {
          id: '',
          itemId: 'keep-item-1',
          name: 'Lat pulldown',
          sets: '4',
          kind: 'reps' as const,
          count: '10',
          load: '',
          loadGuidance: 'RIR 2',
          restSeconds: 90,
          time: '18:00',
          source: 'CUSTOM' as const,
        },
      ],
      meals: [],
    };
    const dayJan02 = {
      title: 'Push',
      workoutTime: '18:00',
      exercises: [
        {
          id: 'ex-2',
          itemId: 'keep-item-2',
          name: 'Push-up',
          sets: '3',
          kind: 'reps' as const,
          count: '15',
          load: '',
          restSeconds: 60,
          time: '18:00',
          source: 'CATALOG' as const,
        },
      ],
      meals: [],
    };
    const baseDays = { '2026-12-31': dayDec31, '2027-01-02': dayJan02 };
    expect(getDatedDropStatus(baseDays, '2026-12-31', '2027-01-01', '2026-12-25', '2027-01-04')).toBe('valid');
    expect(getDatedDropStatus(baseDays, '2026-12-31', '2027-01-02', '2026-12-25', '2027-01-04')).toBe('swap');
    expect(getDatedDropStatus(baseDays, '2026-12-31', '2027-01-04', '2026-12-25', '2027-01-04')).toBe('blocked');

    const moved = moveDatedDayPlan(baseDays, '2026-12-31', '2027-01-01', '2026-12-25', '2027-01-04');
    expect(moved?.['2026-12-31']).toBeUndefined();
    expect(moved?.['2027-01-01'].exercises[0].itemId).toBe('keep-item-1');
    expect(moved?.['2027-01-01'].exercises[0].restSeconds).toBe(90);
    expect(moved?.['2027-01-02'].exercises[0].itemId).toBe('keep-item-2');

    const swapped = swapDatedDayPlans(baseDays, '2026-12-31', '2027-01-02', '2026-12-25', '2027-01-04');
    expect(swapped?.['2026-12-31'].exercises[0].name).toBe('Push-up');
    expect(swapped?.['2027-01-02'].exercises[0].name).toBe('Lat pulldown');

    // Leap year Feb 29 move
    const leapDays = { '2028-02-28': dayDec31 };
    const leapMoved = moveDatedDayPlan(leapDays, '2028-02-28', '2028-02-29', '2028-02-26', '2028-03-03');
    expect(leapMoved?.['2028-02-29'].exercises[0].name).toBe('Lat pulldown');

    // 2) UI controller swap & delete confirmation flow -> explicit Save sends updated ISO days cleanly
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tpl = {
      id: 'tpl-drag-dated',
      name: 'Giáo án kéo thả qua năm',
      version: 1,
      schemaVersion: 2,
      templateKind: 'DATED_RANGE' as const,
      startDate: '2026-12-25',
      endExclusive: '2027-01-04',
      timezone: 'Asia/Ho_Chi_Minh',
      days: baseDays,
    };
    mockedPlannerApi.templates.mockResolvedValue([tpl]);
    mockedPlannerApi.saveTemplate.mockResolvedValue({ ...tpl, version: 2 });
    mockedPlannerApi.month.mockResolvedValue({
      month: '2026-12',
      version: 1,
      days: {},
      replacesMonth: false,
      sourceTemplateId: null,
    });

    let capturedCtrl!: ReturnType<typeof usePlannerLibrary>;
    function Harness() {
      const controller = usePlannerLibrary({ onApplied: jest.fn() });
      capturedCtrl = controller;
      return <><PlannerLibraryContent controller={controller} showBackToList /><LibraryFooter controller={controller} dragging={false} /></>;
    }

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={qc}>
          <Harness />
        </QueryClientProvider>,
      );
    });
    await flush(30);

    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Xem giáo án Giáo án kéo thả qua năm' }).props.onPress();
    });
    await act(async () => { tree.root.findByProps({ testID: 'planner-library-edit' }).props.onPress(); });
    await flush(10);

    // Drag/swap occupied dates across Dec 31 <-> Jan 02 shows ISO swap confirmation
    act(() => {
      capturedCtrl.moveTemplateDayByKey('2026-12-31', '2027-01-02');
    });
    expect(allText(tree)).toContain('Đổi lịch giữa hai ngày');
    expect(allText(tree)).toContain('ngày 31/12/2026');
    expect(allText(tree)).toContain('ngày 02/01/2027');
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Đổi lịch' }).props.onPress();
    });
    expect(capturedCtrl.hasUnsavedChanges).toBe(true);
    expect(mockedPlannerApi.saveTemplate).not.toHaveBeenCalled();

    // Drag to trash asks ISO confirmation -> delete
    act(() => {
      capturedCtrl.deleteDraggedDayByKey('2026-12-31');
    });
    expect(allText(tree)).toContain('Xóa toàn bộ kế hoạch ngày 31/12/2026?');
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-clear-day' }).props.onPress();
    });
    expect(capturedCtrl.detail?.days['2026-12-31']).toBeUndefined();

    // Explicit Save persists the remaining ISO day cleanly with DATED_RANGE metadata
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Lưu giáo án' }).props.onPress();
    });
    await flush(20);
    expect(mockedPlannerApi.saveTemplate).toHaveBeenCalledWith(
      'tpl-drag-dated',
      expect.objectContaining({
        templateKind: 'DATED_RANGE',
        startDate: '2026-12-25',
        endExclusive: '2027-01-04',
        days: expect.objectContaining({
          '2027-01-02': expect.objectContaining({ title: 'Pull' }),
        }),
      }),
    );

    await act(async () => {
      tree.unmount();
    });
    qc.clear();
  });

  it('handles leap-year Feb 29, non-leap Feb 28, day 31, out-of-range block, and keeps LEGACY_30_DAY relative semantics', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mockedPlannerApi.templates.mockResolvedValue([
      {
        id: 'tpl-leap-year',
        name: 'Nhịp độ năm nhuận 2028',
        version: 1,
        schemaVersion: 2,
        templateKind: 'DATED_RANGE',
        startDate: '2028-02-26',
        endExclusive: '2028-03-03',
        timezone: 'Asia/Ho_Chi_Minh',
        days: {
          '2028-02-29': {
            title: 'Buổi ngày nhuận',
            workoutTime: '07:00',
            exercises: [
              {
                id: 'ex-leap',
                name: 'Goblet Squat',
                sets: '3',
                kind: 'reps',
                count: '12',
                load: '16',
                loadUnit: 'kg',
                restSeconds: 75,
                source: 'CATALOG',
              },
            ],
            meals: [{ name: 'Bữa sáng', food: 'Bữa sáng', time: '08:00', kcal: '450' }],
          },
        },
      },
      {
        id: 'tpl-non-leap-31',
        name: 'Cuối tháng 2-2027 & ngày 31',
        version: 1,
        schemaVersion: 2,
        templateKind: 'DATED_RANGE',
        startDate: '2027-01-31',
        endExclusive: '2027-03-03',
        timezone: 'Asia/Ho_Chi_Minh',
        days: {
          '2027-01-31': {
            title: 'Ngày 31',
            workoutTime: '18:00',
            exercises: [{ id: 'ex-31', name: 'Romanian Deadlift', sets: '3', kind: 'reps', count: '10', load: '', source: 'CATALOG' }],
            meals: [],
          },
          '2027-02-28': {
            title: 'Cuối tháng 2',
            workoutTime: '18:00',
            exercises: [{ id: 'ex-28', name: 'Plank', sets: '3', kind: 'seconds', count: '45', load: '', source: 'CATALOG' }],
            meals: [],
          },
        },
      },
      {
        id: 'tpl-legacy-30',
        name: 'Mẫu 30 ngày chuẩn',
        version: 2,
        schemaVersion: 2,
        templateKind: 'LEGACY_30_DAY',
        days: {
          '1': {
            title: 'Ngày 1 mẫu',
            workoutTime: '06:30',
            exercises: [{ id: 'ex-l1', name: 'Push-up', sets: '3', kind: 'reps', count: '15', load: '', source: 'CATALOG' }],
            meals: [],
          },
        },
      },
    ]);
    mockedPlannerApi.month.mockResolvedValue({
      month: '2028-02',
      version: 1,
      days: {},
      replacesMonth: false,
      sourceTemplateId: null,
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={qc}>
          <PlannerLibrary onClose={jest.fn()} onApplied={jest.fn()} />
        </QueryClientProvider>,
      );
    });
    await flush(30);

    // 1) Leap year template: Feb 29 is inside range and selectable; Feb 25 outside range is disabled
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Xem giáo án Nhịp độ năm nhuận 2028' }).props.onPress();
    });
    await act(async () => { tree.root.findByProps({ testID: 'planner-dated-day-2028-02-29' }).props.onPress(); });
    expect(allText(tree)).toContain('29/02/2028');
    expect(allText(tree)).toContain('Nghỉ 75 giây');
    await act(async () => { tree.root.findByProps({ testID: 'planner-library-edit' }).props.onPress(); });
    await flush(10);
    expect(tree.root.findByProps({ testID: 'planner-dated-day-2028-02-25' }).props.disabled).toBe(true);
    await act(async () => {
      tree.root.findByProps({ testID: 'planner-dated-day-2028-02-29' }).props.onPress();
    });
    expect(tree.root.findByType(PlannerDayEditor).props.date).toBe('2028-02-29');
    expect(allText(tree)).toContain('Thứ ba, 29/02');
    expect(allText(tree)).toContain('Goblet Squat');
    expect(allText(tree)).toContain('Bữa sáng');
    expect(tree.root.findByType(PlannerDayEditor).props.draft.exercises[0].restSeconds).toBe(75);
    await act(async () => {
      tree.root.findByProps({ testID: 'gymstar-sheet-close' }).props.onPress();
    });

    await act(async () => {
      tree.root.findByProps({ testID: 'planner-dated-next-month' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'planner-dated-day-2028-03-02' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'template-timeline-empty' })).toBeTruthy();
    await act(async () => {
      tree.root.findByProps({ testID: 'gymstar-sheet-close' }).props.onPress();
    });

    await act(async () => { tree.root.findByProps({ label: 'Hủy' }).props.onPress(); });
    expect(tree.root.findByProps({ testID: 'planner-dated-day-2028-03-02' })).toBeTruthy();
    // 2) Non-leap Feb 28 & Jan 31 template: Feb has no day 29
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Quay lại kho' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Xem giáo án Cuối tháng 2-2027 & ngày 31' }).props.onPress();
    });
    await act(async () => { tree.root.findByProps({ testID: 'planner-library-edit' }).props.onPress(); });
    await flush(10);
    await act(async () => {
      tree.root.findByProps({ testID: 'planner-dated-day-2027-01-31' }).props.onPress();
    });
    expect(tree.root.findByType(PlannerDayEditor).props.date).toBe('2027-01-31');
    expect(allText(tree)).toContain('Chủ nhật, 31/01');
    expect(allText(tree)).toContain('Romanian Deadlift');
    await act(async () => {
      tree.root.findByProps({ testID: 'gymstar-sheet-close' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'planner-dated-next-month' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'planner-dated-day-2027-02-29' })).toHaveLength(0);
    await act(async () => {
      tree.root.findByProps({ testID: 'planner-dated-day-2027-02-28' }).props.onPress();
    });
    expect(tree.root.findByType(PlannerDayEditor).props.date).toBe('2027-02-28');
    expect(allText(tree)).toContain('Chủ nhật, 28/02');
    expect(allText(tree)).toContain('Plank');
    await act(async () => {
      tree.root.findByProps({ testID: 'gymstar-sheet-close' }).props.onPress();
    });

    await act(async () => { tree.root.findByProps({ label: 'Hủy' }).props.onPress(); });
    expect(allText(tree)).toContain('Plank');
    // 3) LEGACY_30_DAY keeps relative 1..30 grid (no DatedRangeCalendar month label)
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Quay lại kho' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Xem giáo án Mẫu 30 ngày chuẩn' }).props.onPress();
    });
    await act(async () => { tree.root.findByProps({ testID: 'planner-library-edit' }).props.onPress(); });
    await flush(10);
    expect(tree.root.findAllByProps({ testID: 'planner-dated-calendar' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'template-day-1' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'template-day-30' })).toBeTruthy();
    await act(async () => {
      tree.root.findByProps({ testID: 'template-day-1' }).props.onPress();
    });
    await flush(10);
    expect(allText(tree)).toContain('Ngày thứ 1 / 30');
    expect(allText(tree)).toContain('Push-up');

    await act(async () => {
      tree.unmount();
    });
    qc.clear();
  });

  it('applies DATED_RANGE plan B replacing A with confirmation sheet, multi-month versions, CUSTOM params, and keeps prior state on error', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-24T03:00:00Z'), advanceTimers: true });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tplA = {
      id: 'tpl-a',
      name: 'Giáo án A 30 ngày',
      version: 2,
      schemaVersion: 2,
      templateKind: 'LEGACY_30_DAY' as const,
      days: {
        '26': { title: 'Bài cũ ngày 26 A', workoutTime: '07:00', exercises: [], meals: [] },
      },
    };
    const tplB = {
      id: 'tpl-b',
      name: 'Giáo án B Pull',
      version: 4,
      schemaVersion: 2,
      templateKind: 'DATED_RANGE' as const,
      startDate: '2026-12-25',
      endExclusive: '2027-01-04',
      timezone: 'Asia/Ho_Chi_Minh',
      days: {
        '2026-12-25': {
          title: 'Pull Custom',
          workoutTime: '18:00',
          exercises: [
            {
              id: '',
              itemId: 'cust-lat',
              name: 'Lat pulldown (Wide Grip)',
              source: 'CUSTOM' as const,
              sets: '4',
              kind: 'reps' as const,
              count: '10',
              load: '45',
              loadUnit: 'kg',
              loadGuidance: 'RIR 2',
              restSeconds: 90,
              notes: 'Kiểm soát vai',
              time: '18:00',
            },
          ],
          meals: [{ name: 'Bữa tối', food: 'Cơm cá hồi', time: '19:30', kcal: '600' }],
        },
      },
    };
    mockedPlannerApi.templates.mockResolvedValue([tplA, tplB]);
    const activeA = {
      active: true,
      selectionId: 'sel-a',
      selectionVersion: 1,
      templateId: 'tpl-a',
      templateName: 'Giáo án A 30 ngày',
      templateVersion: 2,
      currentTemplateVersion: 2,
      templateKind: 'LEGACY_30_DAY' as const,
      appliedStartDate: '2026-12-01',
      appliedEndExclusive: '2026-12-31',
      appliedTimezone: 'Asia/Ho_Chi_Minh',
      appliedAt: '2026-12-08T09:00:00Z',
      templateModifiedAfterApply: false,
      calendarModifiedAfterApply: false,
      syncStatus: 'IN_SYNC' as const,
    };
    mockedPlannerApi.activeSelection.mockResolvedValue(activeA);
    mockedPlannerApi.month.mockImplementation(async (m: string) => ({
      month: m,
      version: m === '2026-12' ? 7 : 2,
      days: {},
      replacesMonth: false,
      sourceTemplateId: m === '2026-12' ? 'tpl-a' : null,
    }));

    const onApplied = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={qc}>
          <PlannerLibrary date="2026-12-08" days={{}} onClose={jest.fn()} onApplied={onApplied} />
        </QueryClientProvider>,
      );
    });
    await flush(30);

    // Initially only A shows Đang sử dụng; B shows Áp dụng
    expect(tree.root.findByProps({ testID: 'template-applied-tpl-a' })).toBeTruthy();
    await act(async () => { tree.root.findByProps({ testID: 'template-open-tpl-b' }).props.onPress(); });
    expect(tree.root.findByProps({ testID: 'template-detail-apply-tpl-b' })).toBeTruthy();

    // Tapping B's Áp dụng opens confirmation sheet without calling API yet
    await act(async () => {
      tree.root.findByProps({ testID: 'template-detail-apply-tpl-b' }).props.onPress();
    });
    expect(mockedPlannerApi.apply).not.toHaveBeenCalled();
    expect(tree.root.findByProps({ testID: 'planner-apply-confirm-sheet' })).toBeTruthy();
    expect(allText(tree)).toContain('Giáo án B Pull');

    // Failed apply keeps A active (no optimistic flip)
    mockedPlannerApi.apply.mockRejectedValueOnce(new Error('network fail'));
    await act(async () => {
      await tree.root.findByProps({ testID: 'planner-confirm-apply-btn' }).props.onPress();
    });
    await flush(10);
    expect(onApplied).not.toHaveBeenCalled();
    expect(qc.getQueriesData({ queryKey: ['monthly-planner-active-selection'] })[0][1]).toMatchObject({templateId: 'tpl-a'});

    // Retry succeeds -> updates activeSelection cleanly so ONLY B is Đang sử dụng
    const activeB = {
      active: true,
      selectionId: 'sel-b',
      selectionVersion: 2,
      templateId: 'tpl-b',
      templateName: 'Giáo án B Pull',
      templateVersion: 4,
      currentTemplateVersion: 4,
      templateKind: 'DATED_RANGE' as const,
      appliedStartDate: '2026-12-25',
      appliedEndExclusive: '2027-01-04',
      appliedTimezone: 'Asia/Ho_Chi_Minh',
      appliedAt: '2026-12-08T10:00:00Z',
      templateModifiedAfterApply: false,
      calendarModifiedAfterApply: false,
      syncStatus: 'IN_SYNC' as const,
    };
    const decMonthAfter = {
      month: '2026-12',
      version: 8,
      days: { '25': tplB.days['2026-12-25'] },
      replacesMonth: false,
      sourceTemplateId: 'tpl-b',
      sourceTemplateVersion: 4,
      selectionId: 'sel-b',
    };
    const janMonthAfter = {
      month: '2027-01',
      version: 3,
      days: {},
      replacesMonth: false,
      sourceTemplateId: 'tpl-b',
      sourceTemplateVersion: 4,
      selectionId: 'sel-b',
    };
    mockedPlannerApi.apply.mockResolvedValueOnce({
      ...decMonthAfter,
      activeSelection: activeB,
      appliedMonths: [decMonthAfter, janMonthAfter],
    });
    mockedPlannerApi.activeSelection.mockResolvedValue(activeB);

    await act(async () => {
      await tree.root.findByProps({ label: 'Thử lại' }).props.onPress();
    });
    await flush(20);

    expect(mockedPlannerApi.apply).toHaveBeenLastCalledWith(
      'tpl-b',
      expect.objectContaining({
        templateVersion: 4,
        expectedSelectionVersion: 1,
        expectedMonthVersions: { '2026-12': 7, '2027-01': 2 },
        timezone: 'Asia/Ho_Chi_Minh',
      }),
    );
    expect(onApplied).toHaveBeenCalledWith('2026-12', ['2026-12', '2027-01'], '2026-12-25');
    expect(tree.root.findAllByProps({ testID: 'template-applied-tpl-a' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'template-applied-tpl-b' })).toBeTruthy();

    await act(async () => {
      tree.unmount();
    });
    qc.clear();
  });

  it('applies only the remaining dated workouts after confirming the default date', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-10T03:00:00Z'), advanceTimers: true });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tplMidMonth = {
      id: 'tpl-mid-month',
      name: 'Giáo án tháng 12 từ hôm nay',
      version: 2,
      schemaVersion: 2,
      templateKind: 'DATED_RANGE' as const,
      startDate: '2026-12-01',
      endExclusive: '2027-01-01',
      timezone: 'Asia/Ho_Chi_Minh',
      days: {
        '2026-12-11': {
          title: 'Buổi ngày mai',
          workoutTime: '18:00',
          exercises: [
            {
              id: '',
              itemId: 'cust-mid-1',
              name: 'Lat pulldown',
              source: 'CUSTOM' as const,
              sets: '4',
              kind: 'reps' as const,
              count: '12',
              load: '40',
              loadUnit: 'kg',
              time: '18:00',
            },
          ],
          meals: [],
        },
      },
    };
    const tplExpired = {
      id: 'tpl-expired',
      name: 'Giáo án tháng trước',
      version: 1,
      schemaVersion: 2,
      templateKind: 'DATED_RANGE' as const,
      startDate: '2026-11-01',
      endExclusive: '2026-12-01',
      timezone: 'Asia/Ho_Chi_Minh',
      days: {},
    };
    mockedPlannerApi.templates.mockResolvedValue([tplMidMonth, tplExpired]);
    mockedPlannerApi.month.mockImplementation(async month => ({
      month,
      version: month === '2026-12' ? 4 : 0,
      days: {},
      replacesMonth: false,
      sourceTemplateId: null,
    }));
    const afterApply = {
      month: '2026-12',
      version: 5,
      days: { '20': tplMidMonth.days['2026-12-11'] },
      replacesMonth: false,
      sourceTemplateId: 'tpl-mid-month',
      activeSelection: {
        active: true,
        selectionId: 'sel-mid',
        selectionVersion: 1,
        templateId: 'tpl-mid-month',
        templateName: 'Giáo án tháng 12 từ hôm nay',
        templateVersion: 2,
        currentTemplateVersion: 2,
        templateKind: 'DATED_RANGE' as const,
        appliedStartDate: '2026-12-10',
        appliedEndExclusive: '2027-01-01',
        appliedTimezone: 'Asia/Ho_Chi_Minh',
        appliedAt: '2026-12-10T09:00:00Z',
        templateModifiedAfterApply: false,
        calendarModifiedAfterApply: false,
        syncStatus: 'IN_SYNC' as const,
      },
    };
    mockedPlannerApi.apply.mockResolvedValueOnce({ ...afterApply, appliedMonths: [afterApply] });

    const onApplied = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={qc}>
          <PlannerLibrary date="2026-12-10" days={{}} onClose={jest.fn()} onApplied={onApplied} />
        </QueryClientProvider>,
      );
    });
    await flush(30);

    // Past templates remain readable. Applying requires an explicit future date.
    expect(tree.root.findByProps({ testID: 'template-open-tpl-expired' }).props.disabled).toBe(false);
    expect(tree.root.findAllByProps({ testID: 'template-apply-reason-tpl-expired' })).toHaveLength(0);
    await act(async () => { tree.root.findByProps({ testID: 'template-open-tpl-mid-month' }).props.onPress(); });
    expect(tree.root.findByProps({ testID: 'template-detail-apply-tpl-mid-month' }).props.disabled).toBe(false);

    await act(async () => tree.root.findByProps({testID:'template-detail-apply-tpl-mid-month'}).props.onPress());
    await flush(20);
    expect(mockedPlannerApi.apply).not.toHaveBeenCalled();
    expect(tree.root.findByProps({testID:'apply-date-2026-12-09'}).props.disabled).toBe(true);
    expect(tree.root.findByProps({testID:'apply-date-2026-12-10'}).props.accessibilityState.selected).toBe(true);
    const apply=tree.root.findByProps({testID:'planner-confirm-apply-btn'});
    await act(async()=>{apply.props.onPress();apply.props.onPress();});
    await flush(20);
    expect(tree.root.findAllByProps({testID:'planner-apply-confirm-sheet'})).toHaveLength(0);
    expect(mockedPlannerApi.apply).toHaveBeenCalledTimes(1);
    expect(mockedPlannerApi.apply).toHaveBeenCalledWith(
      'tpl-mid-month',
      expect.objectContaining({
        templateVersion: 2,
        scopeMode: 'FROM_TODAY', startDate: getTodayInTimezone('Asia/Ho_Chi_Minh'), replaceConfirmed: true,
        expectedMonthVersions: { '2026-12': 4 },
      }),
    );
    expect(onApplied).toHaveBeenCalledWith('2026-12', ['2026-12'], '2026-12-10');

    await act(async () => {
      tree.unmount();
    });
    qc.clear();
  });
});


it('shows the current graph question after a UI update and replies through chat', async () => {
  const onPlanReply = jest.fn();
  const first = makeRangeNeedsInputDraft({
    missingData: ['temporaryGoal', 'equipment'],
    clarification: { graphAction: 'ASK_GOAL', message: 'Mục tiêu chung của bạn là gì?', clarificationType: 'PROVIDE_RANGE_PREFERENCES' },
  });
  const turn = { status: 'SUCCEEDED', assistantMessage: 'Đã cập nhật đề xuất.' } as never;
  expect(turnPresentation(turn, first).body).toBe('Mục tiêu chung của bạn là gì?');
  const renderCard = (draft: WorkflowDraftView) =>
    <InlineWorkflowCard draft={draft} summary={{ draftId: draft.draftId, draftType: draft.workflowType,
      revision: draft.revision, status: draft.status }} capabilities={capsEnabled} onPlanReply={onPlanReply}
      onDraftUpdated={jest.fn()} onOpenDetails={jest.fn()} />;
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(renderCard(first)); });
  await act(async () => tree.root.findByProps({ accessibilityLabel: 'Tăng cơ' }).props.onPress());
  expect(onPlanReply).toHaveBeenCalledWith('Tăng cơ');
  const next = makeRangeNeedsInputDraft({
    revision: 2, latestRevision: 2, missingData: [],
    payload: { combinedRequested: true, validationStatus: 'PASSED', days: {
      '2026-12-25': { date: '2026-12-25', isRestDay: true, exercises: [] },
    } },
    clarification: { graphAction: 'ASK_ALLERGY', message: 'Lịch tập đã có. Bạn có dị ứng không?',
      reasonCode: 'WF_UNKNOWN_ALLERGIES', clarificationType: 'PROVIDE_DIETARY_PREFERENCES' },
  });
  await act(async () => { tree.update(renderCard(next)); });
  expect(turnPresentation(turn, next).body).toBe(next.clarification?.message);
  expect(tree.root.findAllByProps({ accessibilityLabel: 'Tăng cơ' })).toHaveLength(0);
  await act(async () => tree.root.findByProps({ accessibilityLabel: 'Không dị ứng' }).props.onPress());
  expect(onPlanReply).toHaveBeenLastCalledWith('Không dị ứng');
  const menu: WorkflowDraftView = { ...next, workflowType: 'NUTRITION_MEAL_PLAN', payload: {} };
  await act(async () => { tree.update(renderCard(menu)); });
  await act(async () => tree.root.findByProps({ accessibilityLabel: 'Không dị ứng' }).props.onPress());
  expect(onPlanReply).toHaveBeenCalledTimes(3);
  await act(async () => { tree.update(renderCard({ ...menu, latestRevision: menu.revision + 1 })); });
  expect(tree.root.findAllByProps({ accessibilityLabel: 'Không dị ứng' })).toHaveLength(0);
  await act(async () => { tree.unmount(); });
});

it('respects the remaining weekly capacity for a schedule clarification', async () => {
  const draft = makeRangeNeedsInputDraft({
    missingData: ['preferredDaysPerWeek'],
    clarification: { graphAction: 'ASK_SCHEDULE', availableDays: 6,
      message: 'Bạn muốn tập 6 buổi mỗi tuần hay bổ sung ngày tập?', clarificationType: 'PROVIDE_RANGE_PREFERENCES' },
  });
  const turn = { status: 'SUCCEEDED', clarificationQuestion: 'Bạn có dụng cụ gì?' } as never;
  expect(turnPresentation(turn, draft).body).toBe(draft.clarification?.message);
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(
    <InlineWorkflowCard draft={draft} summary={{ draftId: draft.draftId, draftType: draft.workflowType,
      revision: draft.revision, status: draft.status }} capabilities={capsEnabled}
      onDraftUpdated={jest.fn()} onOpenDetails={jest.fn()} />
  ); });
  expect(tree.root.findAllByProps({ testID: 'inline-chip-days-7' })).toHaveLength(0);
  expect(tree.root.findByProps({ testID: 'inline-chip-days-6' })).toBeTruthy();
  expect(tree.root.findAllByProps({ testID: 'wf-pref-minutes-input' })).toHaveLength(0);
  await act(async () => { tree.unmount(); });
});

it('only reports unchanged meals when the latest local edit and menu revisions agree', () => {
  const draft = makeRangeNeedsInputDraft({
    revision: 4, latestRevision: 4, status: 'DRAFT_READY',
    payload: { combinedRequested: true, validationStatus: 'PASSED', validatedRevision: 4,
      scheduleEdit: { kind: 'EXCLUDE_WEEKDAY', revision: 4, mealsPreserved: true },
      nutritionPlan: { validatedRevision: 4, validationStatus: 'UNVERIFIED', mealPlanValidationPending: false } },
    clarification: { graphAction: 'ASK_WORKOUT', message: 'Bạn có dụng cụ gì?' },
  });
  const turn = { status: 'SUCCEEDED', assistantMessage: 'Đã cập nhật đề xuất.' } as never;
  expect(turnPresentation(turn, draft).body).toBe('Đã giảm còn 6 buổi tập mỗi tuần và giữ nguyên thực đơn.');
  expect(turnPresentation(turn, { ...draft, latestRevision: 5 }).body).not.toContain('giữ nguyên thực đơn');
  expect(turnPresentation(turn, { ...draft, payload: { ...draft.payload, nutritionPlan: undefined } }).body)
    .not.toContain('giữ nguyên thực đơn');
});

it('shows elapsed waiting time and stops updates on unmount', async () => {
  jest.useFakeTimers();
  try {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<RequestProgress label="Đang cập nhật…" />); });
    expect(tree.root.findByProps({ testID: 'request-progress' }).props.children).toBe('Đang cập nhật…');
    await act(async () => { jest.advanceTimersByTime(5000); });
    expect(tree.root.findByProps({ testID: 'request-progress' }).props.children).toContain('5 giây');
    await act(async () => { jest.advanceTimersByTime(15000); });
    expect(tree.root.findByProps({ testID: 'request-progress' }).props.children).toContain('không cần gửi lại');
    await act(async () => { tree.unmount(); });
  } finally {
    jest.useRealTimers();
  }
});

it('keeps the same operation pending until its receipt completes', async () => {
  jest.useFakeTimers();
  try {
    const result = jest.fn()
      .mockResolvedValueOnce({ operationStatus: 'IN_FLIGHT', status: 'DRAFT_READY', revision: 1 })
      .mockResolvedValueOnce({ operationStatus: 'COMPLETED', status: 'SAVED_TO_LIBRARY', revision: 1 });
    const receipt = waitForReceipt(result, () => true);
    await jest.advanceTimersByTimeAsync(2000);
    expect(result).toHaveBeenCalledTimes(2);
    await expect(receipt).resolves.toMatchObject({ status: 'SAVED_TO_LIBRARY' });
    result.mockResolvedValueOnce({ operationStatus: 'IN_FLIGHT' });
    await expect(waitForReceipt(result, () => false)).resolves.toBeUndefined();
    expect(result).toHaveBeenCalledTimes(3);
  } finally {
    jest.useRealTimers();
  }
});

it('sends all missing workout clocks in one patch, then validates the returned revision', async () => {
  mockedAiApi.patchWorkflowDraft.mockReset().mockResolvedValueOnce({ revision: 7, operationStatus: 'COMPLETED' } as never);
  mockedAiApi.clarifyWorkflowDraft.mockReset().mockResolvedValueOnce({ revision: 8 } as never);
  const result = await setQuickTime('batch', 6, 'cmd', {
    '2027-01-01': { exercises: [{ itemId: 'first' }, { itemId: 'keep', time: '12:00' }] },
    '2027-01-02': { explicitOneOffSkip: true, isRestDay: true, exercises: [] },
    '2027-01-03': { exercises: [{ itemId: 'last' }] },
  }, '07:00', true);
  expect(mockedAiApi.patchWorkflowDraft).toHaveBeenCalledTimes(1);
  expect(mockedAiApi.patchWorkflowDraft.mock.calls[0][1].changes.rangeDayUpdates).toEqual([
    { date: '2027-01-01', exerciseOps: [{ op: 'UPDATE_ITEM', itemId: 'first', time: '07:00' }] },
    { date: '2027-01-03', exerciseOps: [{ op: 'UPDATE_ITEM', itemId: 'last', time: '07:00' }] },
  ]);
  expect(mockedAiApi.clarifyWorkflowDraft.mock.calls[0][1].expectedRevision).toBe(7);
  expect(result.revision).toBe(8);
});

it('distinguishes optional workout and meal skips in the same calendar without claiming zero intake', async () => {
  mockedAiApi.getWorkflowCapabilities.mockResolvedValue(capsEnabled);
  mockedAiApi.getWorkflowDraft.mockResolvedValueOnce(makeRangeNeedsInputDraft({
    status: 'DRAFT_READY', clarification: null, missingData: [],
    payload: {
      days: { '2026-12-25': { date: '2026-12-25', explicitOneOffSkip: true, isRestDay: true, exercises: [] } },
      nutritionPlan: { days: { '2026-12-25': { date: '2026-12-25', explicitOneOffSkip: true, meals: [] } } },
    },
  }));
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<WorkflowDraftPreviewSheet visible draftId="draft-range-1" workflowType="PLAN_RANGE_CREATE" onClose={jest.fn()} />);
  });
  await flush();
  expect(allText(tree)).toContain('Không lên thực đơn theo yêu cầu');
  expect(allText(tree)).toContain('Nghỉ tập theo yêu cầu');
  expect(allText(tree)).not.toMatch(/0 kcal|Chưa có kế hoạch/);
  await act(async () => { tree.unmount(); });
});

it('shows the limitations question once, then the review action for the new report', async () => {
  const first = makeRangeNeedsInputDraft({ missingData: ['limitations'],
    clarification: { graphAction: 'ASK_WORKOUT', message: 'Bạn có hạn chế vận động nào?', clarificationType: 'PROVIDE_RANGE_PREFERENCES' },
  });
  const view = (draft: WorkflowDraftView) => <InlineWorkflowCard draft={draft}
    summary={{ draftId: draft.draftId, draftType: draft.workflowType, status: draft.status, revision: draft.revision }}
    capabilities={capsEnabled} onDraftUpdated={jest.fn()} onOpenDetails={jest.fn()} />;
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(view(first)); });
  expect(tree.root.findByProps({ testID: 'range-limitations-choices' })).toBeTruthy();
  const next = { ...first, revision: 2, latestRevision: 2,
    missingData: ['WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW'],
    payload: { validationReport: { planDigest: 'a', catalogMetadataDigest: 'b' },
      days: { '2026-12-25': { isRestDay: true, exercises: [] } } },
  };
  await act(async () => { tree.update(view(next)); });
  expect(tree.root.findAllByProps({ testID: 'range-limitations-choices' })).toHaveLength(0);
  await act(async () => tree.root.findByProps({ testID: 'open-workflow-draft-' + next.draftId }).props.onPress());
  expect(tree.root.findAllByProps({testID:'range-review-reference'})).toHaveLength(0);
  await act(async()=>tree.root.findByProps({testID:'review-before-save'}).props.onPress());
  expect(tree.root.findByProps({ testID: 'range-review-reference' })).toBeTruthy();
  await act(async () => { tree.unmount(); });
});

it('keeps unsent choices in place and suppresses duplicate loading indicators while a turn is pending', async () => {
  const draft = makeRangeNeedsInputDraft();
  const render = (suspended: boolean) => (
    <InlineWorkflowCard draft={draft} summary={{ draftId: draft.draftId, draftType: draft.workflowType,
      revision: draft.revision, status: draft.status }} capabilities={capsEnabled} suspended={suspended}
      onDraftUpdated={jest.fn()} onOpenDetails={jest.fn()} />
  );
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(render(false)); });
  const props = (testID: string) => tree.root.findByProps({ testID }).props;
  await act(async () => props('inline-chip-eq-db').onPress());
  await act(async () => props('inline-chip-eq-band').onPress());
  await act(async () => tree.update(render(true)));
  expect(props('range-equipment-continue').disabled).toBe(true);
  expect(tree.root.findAllByProps({ testID: 'request-progress' })).toHaveLength(0);
  expect(allText(tree)).toContain('Đã chọn 2 mục');
  await act(async () => tree.update(render(false)));
  expect(props('range-equipment-continue').disabled).toBe(false);
  expect(props('inline-chip-eq-db').accessibilityState.checked).toBe(true);
  expect(props('inline-chip-eq-band').accessibilityState.checked).toBe(true);
  await act(async () => tree.unmount());
});

it('selects an explicit calendar date using the scoped day patch command', async () => {
  const draft = makeRangeNeedsInputDraft({ workflowType: 'PLAN_DAY_PATCH', clarification: { clarificationType: 'SELECT_PERIOD' } });
  let tree!: renderer.ReactTestRenderer;
  mockedAiApi.clarifyWorkflowDraft.mockRejectedValueOnce(new Error('offline'));
  await act(async () => {
    tree = renderer.create(<InlineWorkflowCard draft={draft} summary={{ draftId: draft.draftId, draftType: draft.workflowType,
      revision: draft.revision, status: draft.status }} capabilities={capsEnabled} onDraftUpdated={jest.fn()} onOpenDetails={jest.fn()} />);
  });
  const props = (testID: string) => tree.root.findByProps({ testID }).props;
  await act(async () => props('inline-chip-period-pick').onPress());
  await act(async () => props('date-picker-day-2026-12-17').onPress());
  await act(async () => props('date-picker-confirm-button').onPress());
  expect(mockedAiApi.clarifyWorkflowDraft).toHaveBeenLastCalledWith(draft.draftId, expect.objectContaining({
    clarificationType: 'SELECT_PERIOD', expectedRevision: 1, selection: { optionId: 'EXPLICIT_DATE', startDate: '2026-12-17' },
  }));
  expect(allText(tree)).toContain('Lỗi kết nối');
  await act(async () => tree.unmount());
});

it('shows duration and nutrition caveats once, even after an in-place plan update', async () => {
  const draft = makeRangeNeedsInputDraft({
    status: 'DRAFT_READY', missingData: [], clarification: null,
    payload: {
      validationStatus: 'PASSED', preferences: { preferredSessionMinutes: 45 },
      days: { '2026-12-25': { estimatedDurationMinutes: 25, exercises: [] } },
      nutritionPlan: { validationStatus: 'UNVERIFIED' },
    },
  });
  const render = (assistantText: string) => (
    <InlineWorkflowCard draft={draft} summary={{ draftId: draft.draftId, draftType: draft.workflowType,
      revision: draft.revision, status: draft.status }} capabilities={capsEnabled} assistantText={assistantText}
      onDraftUpdated={jest.fn()} onOpenDetails={jest.fn()} />
  );
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(render('Đã cập nhật bản nháp.')); });
  await act(async () => tree.root.findByProps({ testID: 'open-workflow-draft-' + draft.draftId }).props.onPress());
  await act(async()=>tree.root.findByProps({testID:'plan-notes'}).props.onPress());
  expect(allText(tree)).toContain('ước tính 25 phút');
  expect(allText(tree)).toContain('Dinh dưỡng chưa được xác minh');
  await act(async () => tree.update(render('Mỗi buổi ước tính 25 phút so với 45 phút bạn chọn. Dinh dưỡng chưa được xác minh.')));
  expect(tree.root.findAllByProps({ testID: 'inline-duration-guidance' })).toHaveLength(0);
  expect(tree.root.findAllByProps({ testID: 'inline-nutrition-guidance' })).toHaveLength(0);
  await act(async () => tree.unmount());
});

it.each(['TRAINER','STUDENT'])('opens a cross-year plan, navigates to the final week and closes without saving for %s',async actorRole=>{
  const draft=makeRangeNeedsInputDraft({
    actorRole, status:'DRAFT_READY', resolvedPeriod:null, missingData:[], clarification:null,
    payload:{validationStatus:'PASSED', days:{
      '2026-12-23':{isRestDay:false, estimatedDurationMinutes:25, exercises:[{displayName:'Squat',time:'08:00'}]},
      '2026-12-25':{isRestDay:true, estimatedDurationMinutes:80, exercises:[]},
      '2027-01-01':{isRestDay:true, exercises:[]},
      '2027-01-06':{isRestDay:false, estimatedDurationMinutes:15, exercises:[{displayName:'Lunge',time:'09:00'}]},
    }},
  });
  const before=mockedAiApi.decideWorkflowDraft.mock.calls.length;
  let tree!:renderer.ReactTestRenderer;
  await act(async()=>{tree=renderer.create(<InlineWorkflowCard draft={draft}
    summary={{draftId:draft.draftId, draftType:draft.workflowType, revision:draft.revision, status:draft.status}}
    onDraftUpdated={jest.fn()} onOpenDetails={jest.fn()} capabilities={capsEnabled}/>);});
  expect(allText(tree)).toContain('15 ngày · 2 buổi · 15–25 phút/buổi');
  const tap=async(testID:string)=>{await act(async()=>tree.root.findByProps({testID}).props.onPress());};
  await tap('open-workflow-draft-'+draft.draftId);
  await tap('plan-week-1');
  await tap('plan-date-2027-01-01');
  expect(allText(tree)).toContain('Ngày nghỉ');
  await tap('plan-week-2');
  expect(allText(tree)).toContain('Lunge');
  await tap('plan-close');
  expect(tree.root.findAllByProps({testID:'plan-strip'})).toHaveLength(0);
  expect(mockedAiApi.decideWorkflowDraft.mock.calls.length).toBe(before);
  await act(async()=>tree.unmount());
});

it('interleaves meals and workouts and groups identical times without reordering exercises',()=>{
  const ex=(time:string)=>({displayName:'Squat',source:'CATALOG',time});
  const rows=dayEntries([ex('14:00'),ex('07:00'),ex('14:00')],{
    meals:[{time:'19:00'},{suggestedTime:'12:00'}],
  } as never);
  expect(rows.map(r=>r.time)).toEqual(['07:00','12:00','14:00','19:00']);
  expect(rows[2]).toMatchObject({items:[ex('14:00'),ex('14:00')]});
});

it('moves only conflicting suggestions and keeps explicit meal times reserved',()=>{
  const meals=[{mealSlot:'BREAKFAST',suggestedTime:'07:00'},{time:'07:30'}];
  const rows=dayEntries([{displayName:'Squat',source:'CATALOG',time:'07:00'}],{meals} as never);
  expect(rows.map(r=>r.time)).toEqual(['07:00','07:30','08:00']);
  expect(meals[0].suggestedTime).toBe('07:00');
});
