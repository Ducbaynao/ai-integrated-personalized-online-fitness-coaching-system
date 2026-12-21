import {workoutExecutionApi} from '@/services/workoutExecutionApi';
import {workoutPlanApi} from '@/services/workoutPlanApi';
import {workoutScheduleApi} from '@/services/workoutScheduleApi';
import {PersonalPlannerCalendar} from '@/features/daily-diary/components/PersonalPlannerCalendar';
import React from 'react';
import { AccessibilityInfo, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ExpoRoot } from 'expo-router/build/ExpoRoot';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { router, Stack } from 'expo-router';
import StudentTabsLayout from '@/app/(app)/(tabs)/_layout';
import PersonalizeRoute from '@/app/(app)/(tabs)/personalize';
import PlannerLibraryRoute from '@/app/(app)/planner-library';
import { PlannerSessionProvider } from '@/features/daily-diary/PlannerSession';
import { DatePickerModal } from '@/components/ui/DatePickerModal';
import { TimelineRow } from '@/features/chatbot/MealPlanDayTimeline';
import { PlannerDayEditor } from '@/features/daily-diary/components/PlannerDayEditor';
import { colors, lightSemanticColors } from '@/design-system/tokens/colors';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { getTodayInTimezone } from '@/features/daily-diary/dailyDiaryCalendar';
import { emptyPlannerDay } from '@/features/daily-diary/plannerDraft';
import { monthlyPlannerApi } from '@/services/monthlyPlannerApi';
import { coachingApi } from '@/services/coachingApi';
jest.mock('@/services/workoutPlanApi',()=>({workoutPlanApi:{version:jest.fn()}}));
jest.mock('@/services/workoutExecutionApi',()=>({workoutExecutionApi:{history:jest.fn(async()=>({items:[],page:0,size:50,totalPages:0,totalItems:0}))}}));
jest.mock('@/services/workoutScheduleApi', () => ({ workoutScheduleApi: { listForTrainer:jest.fn(async()=>({items:[],totalPages:0,page:0,size:100,totalItems:0})),list: jest.fn(async () => ({items: [], totalPages: 0,page:0,size:100,totalItems:0})) } }));
jest.mock('@/services/aiAgentApi', () => ({ aiAgentApi: { getWorkflowCapabilities: jest.fn(async () => ({datedPlannerApplyEnabled:true})), listNutritionMealPlanReferences: jest.fn(async () => []) } }));

jest.unmock('expo-router');

// Keep editable fixture days in the future, independently of the CI run date.
jest.mock('@/features/daily-diary/dailyDiaryCalendar', () => ({
  ...jest.requireActual('@/features/daily-diary/dailyDiaryCalendar'),
  getTodayInTimezone: () => '2026-12-01',
}));

let mockEpoch=1;
let mockCapability: 'STUDENT' | 'TRAINER' = 'STUDENT';
let mockCapabilities = { hasStudentProfile: true, hasTrainerProfile: false, canCoach: false };

jest.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({
    status: 'AUTHENTICATED',
    isLoading: false,
    activeCapability: mockCapability,
    sessionCapability: mockCapabilities.canCoach ? 'TRAINER' : mockCapability,
    user: {
      id: 'actor-test',
      timezone: 'Asia/Ho_Chi_Minh',
      capabilities: mockCapabilities,
    },
  }),
}));

jest.mock('@/services/apiClient', () => ({
  subscribeAuthSession: () => () => {},
  getAuthSessionBinding: () => ({ authEpoch: mockEpoch, capabilityEpoch: 1 }),
}));

jest.mock('@/services/monthlyPlannerApi', () => ({
  monthlyPlannerApi: {
    templates: jest.fn(),
    previewProgram: jest.fn(),
    month: jest.fn(),
    studentWorkouts: jest.fn(),
    activeSelection: jest.fn(),
    apply: jest.fn(),
    saveTemplate: jest.fn(),
    saveMonth: jest.fn(),
    saveCalendars: jest.fn(),
  },
}));

let mockCommandSeq = 0;

jest.mock('@/services/coachingApi', () => ({
  coachingApi: { getRelationship:jest.fn(), getRelationships: jest.fn(), getSharingSummary: jest.fn() },
  createCommandKey: () => `cmd-test-key-${++mockCommandSeq}`,
}));

jest.mock('@/features/daily-diary/dailyDiaryQueries', () => ({
  dailyDiaryQueryKeys: { all: ['diary'] },
  useDiaryExecutions: () => ({data:[], isError:false, isPending:false}),
  useDiaryMonthSchedule: () => ({ data: [], isPending: false, isError: false, refetch: jest.fn() }),
}));

jest.mock('@/features/daily-diary/components/PlannerProposals', () => ({
  PlannerProposals: () => null,
}));

jest.mock('@/features/daily-diary/StudentDailyDiaryHome', () => ({
  StudentDailyDiaryHome: () => null,
}));

const mockPickerReact = React;
const mockPickerPrimitives = { Pressable, Text, View, TextInput };

jest.mock('@/features/exercise/components/ExerciseCatalogContent',()=>({
  rememberExercise:jest.fn(),
  ExerciseCatalogContent:({manual,renderExercise}:any)=>mockPickerReact.createElement(mockPickerPrimitives.View,null,
    mockPickerReact.createElement(mockPickerPrimitives.TextInput,{accessibilityLabel:'Tự nhập bài',onChangeText:manual}),
    renderExercise({id:'11111111-1111-1111-1111-111111111111',name:'Squat thư viện',primaryMuscles:[],equipment:[]},false))
}));
jest.mock('@/features/exercise/ExercisePicker', () => ({
  ExercisePicker: ({ onConfirm, onCancel }: { onConfirm: (ex: any) => void; onCancel: () => void }) =>
    mockPickerReact.createElement(
      mockPickerPrimitives.View,
      { testID: 'mock-exercise-picker' },
      mockPickerReact.createElement(
        mockPickerPrimitives.Pressable,
        {
          testID: 'mock-pick-catalog-exercise',
          onPress: () => onConfirm({ id: '11111111-1111-1111-1111-111111111111', name: 'Squat thư viện' }),
        },
        mockPickerReact.createElement(mockPickerPrimitives.Text, null, 'Chọn Squat thư viện')
      ),
      mockPickerReact.createElement(
        mockPickerPrimitives.Pressable,
        { testID: 'mock-cancel-catalog-exercise', onPress: onCancel },
        mockPickerReact.createElement(mockPickerPrimitives.Text, null, 'Hủy')
      )
    ),
}));

jest.mock('expo-linking', () => ({
  ...jest.requireActual('expo-linking'),
  createURL: (path: string) => 'fitness-test://' + path,
  resolveScheme: () => 'fitness-test',
  addEventListener: () => ({ remove() {} }),
}));

const month = getTodayInTimezone('Asia/Ho_Chi_Minh').slice(0, 7);
const template = {
  id: 'template-one',
  name: 'Giáo án chuẩn',
  version: 2,
  days: {
    '1': { ...emptyPlannerDay(), title: 'Ngày 1 mẫu' },
    '30': { ...emptyPlannerDay(), title: 'Ngày 30 mẫu' },
  },
};

describe('Planner library Expo Router navigation and draft preservation', () => {
  let tree: renderer.ReactTestRenderer;
  let client: QueryClient;

  beforeEach(() => {
    jest.clearAllMocks();
    mockCommandSeq = 0;
    mockEpoch=1;
    process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
    mockCapability = 'STUDENT';
    mockCapabilities = { hasStudentProfile: true, hasTrainerProfile: false, canCoach: false };
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([JSON.parse(JSON.stringify(template))]);
    (monthlyPlannerApi.month as jest.Mock).mockResolvedValue({
      month,
      version: 5,
      days: {
        '2': { ...emptyPlannerDay(), title: 'Kế hoạch Cá nhân hóa ngày 2' },
        '31': { ...emptyPlannerDay(), title: 'Ngày 31 bảo toàn' },
      },
      replacesMonth: false,
    });
    (monthlyPlannerApi.activeSelection as jest.Mock).mockResolvedValue({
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
    (monthlyPlannerApi.saveTemplate as jest.Mock).mockImplementation(async (id, body) => ({
      id,
      name: body.name,
      version: body.expectedVersion + 1,
      days: body.days,
    }));
    (monthlyPlannerApi.apply as jest.Mock).mockResolvedValue({
      month,
      version: 6,
      days: template.days,
      replacesMonth: true,
    });
    (coachingApi.getRelationships as jest.Mock).mockResolvedValue({ items: [], totalPages: 1 });
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  afterEach(async () => {
    if (tree) await act(async () => tree.unmount());
    client.clear();
    jest.restoreAllMocks();
  });

  async function mount(initialUrl = '/personalize') {
    const context = getMockContext({
      _layout: () => (
        <QueryClientProvider client={client}>
          <PlannerSessionProvider>
            <Stack screenOptions={{ headerShown: false, animation: 'none' }} />
          </PlannerSessionProvider>
        </QueryClientProvider>
      ),
      '(app)/(tabs)/_layout': StudentTabsLayout,
      '(app)/(tabs)/index': () => <Text testID="home-stub">Home</Text>,
      '(app)/(tabs)/personalize': PersonalizeRoute,
      '(app)/(tabs)/chatbot': () => <Text>Chatbot</Text>,
      '(app)/(tabs)/messages': () => <Text>Messages</Text>,
      '(app)/(tabs)/profile': () => <Text>Profile</Text>,
      '(app)/planner-library': PlannerLibraryRoute,
      '(app)/workouts/schedule/[id]': () => <Text testID="opened-workout">Chi tiết buổi tập</Text>,
    });
    await act(async () => {
      tree = renderer.create(<ExpoRoot context={context} location={initialUrl} />);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }


  it('keeps an unchanged name when another template already has that name',async()=>{
    (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([template,{...template,id:'sibling'}]);
    await mount('/planner-library');
    await act(async()=>tree.root.findAllByProps({accessibilityLabel:'Xem giáo án Giáo án chuẩn'})[0].props.onPress());
    await act(async()=>tree.root.findByProps({testID:'planner-library-edit'}).props.onPress());
    await act(async()=>tree.root.findByProps({label:'Lưu giáo án'}).props.onPress());
    expect(tree.root.findAllByProps({testID:'duplicate-keep'})).toHaveLength(0);
    expect(monthlyPlannerApi.saveTemplate).toHaveBeenCalledTimes(1);
  });

  it.each(['student','coach'])('checks new and renamed library entries for %s without overwriting a sibling',async role=>{
    mockCapability=role==='coach'?'TRAINER':'STUDENT';
    mockCapabilities={hasStudentProfile:role==='student',hasTrainerProfile:role==='coach',canCoach:role==='coach'};
    const sibling={...template,id:'sibling',name:'Tăng cơ'};
    (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([template,sibling,{...sibling,id:'other',name:'Tăng cơ (2)'}]);
    await mount('/planner-library');
    const press=(props:Record<string,string>)=>act(async()=>{await tree.root.findByProps(props).props.onPress();});
    const name=()=>tree.root.findByProps({accessibilityLabel:'Tên giáo án'}).props;
    const save=()=>press({label:'Lưu giáo án'});
    await press({accessibilityLabel:'Xem giáo án Giáo án chuẩn'});
    await press({testID:'planner-library-edit'});
    await act(async()=>name().onChangeText('  TĂNG  cơ '));
    await save();
    expect(monthlyPlannerApi.saveTemplate).not.toHaveBeenCalled();
    await press({accessibilityLabel:'Đóng Trùng tên giáo án'});
    expect(name().value.trim()).toBe('TĂNG  cơ');
    await act(async()=>name().onChangeText('Tăng cơ'));
    await save();await press({testID:'duplicate-rename'});
    expect(name().value).toBe('Tăng cơ (3)');
    expect(monthlyPlannerApi.saveTemplate).not.toHaveBeenCalled();
    await act(async()=>name().onChangeText('Tăng cơ'));
    await save();await press({testID:'duplicate-keep'});
    expect(monthlyPlannerApi.saveTemplate).toHaveBeenCalledWith(template.id,expect.objectContaining({expectedVersion:2,name:'Tăng cơ'}));
    await press({testID:'gymstar-sheet-close'});
    await press({accessibilityLabel:'Tạo giáo án'});
    await act(async()=>name().onChangeText('Tăng cơ'));
    await save();
    expect(monthlyPlannerApi.saveTemplate).toHaveBeenCalledTimes(1);
    await press({testID:'duplicate-keep'});
    expect(monthlyPlannerApi.saveTemplate).toHaveBeenCalledTimes(2);
    const [id,body]=(monthlyPlannerApi.saveTemplate as jest.Mock).mock.calls[1];
    expect([template.id,sibling.id]).not.toContain(id);
    expect(body).toMatchObject({expectedVersion:0,name:'Tăng cơ'});
  });

  it.each(['student', 'coach', 'dual'])('shows one chronological library timeline and one action bar for %s', async role => {
    mockCapability = role === 'coach' ? 'TRAINER' : 'STUDENT';
    mockCapabilities = { hasStudentProfile: role !== 'coach', hasTrainerProfile: role !== 'student', canCoach: role !== 'student' };
    const row = { id: 'id', source: 'CATALOG', time: '07:00', sets: '3', count: '10', kind: 'reps', load: '' };
    const day = { ...emptyPlannerDay(), workoutSessions: [{ id: 'pm', start: '20:00', durationMinutes: 30 }],
      exercises: [
        { ...row, sessionId: 'pm', itemId: 'b', name: 'Arnold press', order: 3 },
        { ...row, sessionId: 'pm', itemId: 'a', name: 'Ankle circles', order: 2 },
        { ...row, itemId: 'c', name: 'Plank', sets: '', count: '', order: 0 },
      ], meals: [{ itemId: 'meal', name: 'Bữa sáng', food: 'Yến mạch', kcal: '', time: '07:30' }] };
    (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([{ ...template, days: { '20': day } }]);
    await mount('/planner-library');
    await act(async () => tree.root.findByProps({ testID: 'template-open-template-one' }).props.onPress());
    await act(async () => tree.root.findByProps({ testID: 'template-day-20' }).props.onPress());
    const view = tree.root.findByProps({ testID: 'planner-library-day-view' });
    const rows = view.findAllByType(TimelineRow);
    expect(rows.map(node => [node.props.time, node.props.last])).toEqual([['07:00', false], ['07:30', false], ['20:00', true]]);
    expect(rows[2].props.endTime).toBe('20:30');
    const names = view.findAllByType(Text).map(node => node.props.children);
    expect(names.filter(name => name === 'Arnold press' || name === 'Ankle circles')).toEqual(['Ankle circles', 'Arnold press']);
    expect(names).not.toContain('Chưa nhập thông số');
    const bar = tree.root.findByProps({ testID: 'planner-library-actions' });
    expect(StyleSheet.flatten(bar.props.style).flexDirection).toBe('row');
    expect(!!bar.findAllByProps({ testID: 'planner-library-share' }).length).toBe(role !== 'student');
    const apply = bar.findAllByProps({ testID: 'template-detail-apply-template-one' });
    expect(!!apply.length).toBe(role !== 'coach');
    if (apply.length) expect(apply[0].props.variant).toBe('primary');
    if (role === 'dual') {
      await act(async () => bar.findByProps({ testID: 'planner-library-share' }).props.onPress());
      expect(JSON.stringify(tree.toJSON())).toContain('Messages');
    }
    expect(monthlyPlannerApi.apply).not.toHaveBeenCalled();
  });

  it('opens the coach program inline, keeps session groups and rest days across a date shift', async () => {
    const row = { name: 'Press', sessionId: 'am', sets: '5', count: '5', kind: 'reps', load: '5', loadUnit: 'kg' };
    const day = { ...emptyPlannerDay(), workoutSessions: [
      { id: 'am', start: '07:00', durationMinutes: 60 }, { id: 'pm', start: '18:00', durationMinutes: 30 },
    ], exercises: [
      { ...row, itemId: 'a' }, { ...row, itemId: 'b', name: 'Curl' },
      { ...row, itemId: 'c', name: 'Plank', sessionId: 'pm', count: '30', kind: 'seconds', load: '' },
    ] };
    (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([{ ...template, templateKind: 'DATED_RANGE',
      startDate: '2026-12-28', endExclusive: '2027-01-03', timezone: 'Asia/Ho_Chi_Minh',
      sourceMetadata: { receivedProposalId: 'program', trainerName: 'Alex' },
      days: { '2026-12-28': day, '2027-01-02': day } }]);
    (monthlyPlannerApi.previewProgram as jest.Mock).mockResolvedValueOnce({
      proposalId: 'program', sessionCount: 4, previewToken: 'ok', startDate: '2026-12-28', endExclusive: '2027-01-03',
      canSaveCopy: true, replacedDays: 1, days: [{ date: '2026-12-29', current: [{ start: '07:00', name: 'Squat' }, { start: '12:00', name: 'Bữa ăn · Trưa' }], incoming: [] }],
    }).mockImplementationOnce(() => new Promise(() => {}));
    await mount('/planner-library');
    const press = async (testID: string) => act(async () => tree.root.findByProps({ testID }).props.onPress());
    const screen = () => JSON.stringify(tree.toJSON());
    await press('template-open-template-one');
    expect(tree.root.findAllByProps({ testID: 'planner-apply-confirm-sheet' })).toHaveLength(0);
    expect(monthlyPlannerApi.previewProgram).not.toHaveBeenCalled();
    expect(tree.root.findByProps({ testID: 'planner-dated-calendar' })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: 'program-copy' })).toHaveLength(0);
    const timeline = tree.root.findByProps({ testID: 'planner-library-day-view' });
    expect(timeline.findAllByType(TimelineRow).map(node => [node.props.time, node.props.endTime, node.props.last]))
      .toEqual([['07:00', '08:00', false], ['18:00', '18:30', true]]);
    for (const item of ['07:00', 'đến 08:00', '18:00', 'đến 18:30', '5 hiệp × 5 lần', '5 kg', '5 hiệp × 30 giây', 'Curl']) {
      expect(screen()).toContain(item);
    }
    expect(screen()).not.toContain('Squat');
    await press('planner-dated-day-2026-12-29');
    expect(screen()).toContain('Ngày nghỉ');
    await press('template-detail-apply-template-one');
    expect(screen()).toContain('Ghi đè lịch tập và bữa ăn · 1 ngày');
    await press('program-replacements');
    expect(screen()).toContain('Bữa ăn · Trưa');
    expect(screen()).toContain('Squat');
    expect(screen()).toContain('Chuyển thành ngày nghỉ');
    await press('program-day-2026-12-29');
    expect(screen()).toContain('Ngày nghỉ · 29/12/2026');
    expect(tree.root.findAllByProps({ testID: 'program-day-timeline' })).toHaveLength(0);
    await act(async () => tree.root.findByProps({ accessibilityLabel: 'Các ngày sau' }).props.onPress());
    expect(screen()).toContain('Buổi 3 · 02/01');
    await press('planner-apply-start-date');
    await act(async () => tree.root.findByType(DatePickerModal).props.onConfirm('2026-12-29'));
    expect(screen()).toContain('Buổi 3 · 03/01');
    expect(tree.root.findByProps({ testID: 'planner-confirm-apply-btn' }).props.disabled).toBe(true);
    expect(screen()).not.toContain('Squat');
    expect(monthlyPlannerApi.apply).not.toHaveBeenCalled();
    await press('program-cancel-apply');
    expect(tree.root.findByProps({ testID: 'planner-dated-calendar' })).toBeTruthy();
    await press('planner-library-edit');
    expect(tree.root.findAllByProps({ testID: 'received-program-detail' })).toHaveLength(0);
    expect(screen()).toContain('Giáo án chuẩn (bản sao)');
    expect(monthlyPlannerApi.saveTemplate).not.toHaveBeenCalled();
  });

  it.each([true, false])('reapplies a received program at its active start without a second date prompt (sync %s)', async synced => {
    const date = '2027-01-26';
    (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([{ ...template, templateKind: 'DATED_RANGE',
      startDate: '2026-12-20', endExclusive: '2026-12-21', sourceMetadata: { receivedProposalId: 'coach' },
      days: { '2026-12-20': { ...emptyPlannerDay(), title: 'Chân', exercises: [
        {itemId:'ex1',name:'Press',time:'07:00',sets:'3',count:'10',kind:'reps',source:'CATALOG'}] } } }]);
    (monthlyPlannerApi.activeSelection as jest.Mock).mockResolvedValue({active:true, templateId:template.id,
      templateVersion:2,currentTemplateVersion:2,selectionVersion:5,appliedStartDate:date,calendarModifiedAfterApply:!synced,
      syncStatus:synced?'IN_SYNC':'CALENDAR_MODIFIED'});
    (monthlyPlannerApi.previewProgram as jest.Mock).mockImplementation(async (_id:string,start:string)=>({
      proposalId:'coach',sessionCount:4,previewToken:'preview-'+start,startDate:start,
      endExclusive:start===date?'2027-01-27':'2027-01-28',canSaveCopy:true,replacedDays:1,
      days:[{date:start,current:[{start:'07:00'}],incoming:[{start:'07:00'}]}],
    }));
    await mount('/planner-library');
    const press=async(testID:string)=>act(async()=>tree.root.findByProps({testID}).props.onPress());
    await press('template-open-template-one');
    expect(tree.root.findByProps({testID:'template-detail-apply-template-one'}).props.label).toBe('Áp dụng');
    await press('template-detail-apply-template-one');
    const confirm=()=>tree.root.findByProps({testID:'planner-confirm-apply-btn'}).props;
    expect(confirm().label).toBe('Áp dụng lại 4 buổi');
    for (const start of ['2027-01-27',date]) {
      await press('planner-apply-start-date');
      await act(async()=>tree.root.findByType(DatePickerModal).props.onConfirm(start));
      expect(tree.root.findByType(DatePickerModal).props.visible).toBe(false);
      expect(confirm().label).toBe(start===date?'Áp dụng lại 4 buổi':'Áp dụng 4 buổi');
    }
    expect(confirm().disabled).toBeFalsy();
    const submit=confirm().onPress;
    await act(async()=>{submit();submit();});
    expect(monthlyPlannerApi.apply).toHaveBeenCalledTimes(1);
    expect((monthlyPlannerApi.apply as jest.Mock).mock.calls[0][1]).toMatchObject({
      startDate:date,previewToken:'preview-'+date,expectedSelectionVersion:5,savePersonalCopy:true,
    });
  });

  it.each(['keep','skip','empty','blocked'])('opens a received program for review before applying (%s)',async mode=>{
    const date='2026-12-02';
    const received={...template,version:1,templateKind:'DATED_RANGE',startDate:'2026-11-30',endExclusive:'2026-12-01',
      timezone:'Asia/Ho_Chi_Minh',sourceMetadata:{receivedProposalId:'offer',trainerName:'Alex'},
      days:{'2026-11-30':{...emptyPlannerDay(),title:'Buổi 1',exercises:[
        {itemId:'ex1',name:'Press',time:'07:00',sets:'3',count:'10',kind:'reps',source:'CATALOG'}]}}};
    (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([received]);
    (monthlyPlannerApi.previewProgram as jest.Mock).mockResolvedValue({
      proposalId:'offer',sessionCount:1,previewToken:'verified',startDate:date,endExclusive:'2026-12-03',
      canSaveCopy:true,replacedDays:mode==='empty'?0:1,days:[{date,current:[{start:'07:00'}],incoming:[{start:'07:00'}]}],
      blocker:mode==='blocked'?{date,time:'07:00',code:'OVERLAP'}:null,
    });
    await mount('/planner-library?applyProposal=offer');
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,20));});
    expect(monthlyPlannerApi.apply).not.toHaveBeenCalled();
    expect(monthlyPlannerApi.previewProgram).toHaveBeenCalledWith('template-one',date,expect.anything());
    const confirm=()=>tree.root.findByProps({testID:'planner-confirm-apply-btn'}).props;
    if(mode==='blocked'){
      expect(confirm().disabled).toBe(true);
      expect(JSON.stringify(tree.toJSON())).toContain('Trùng buổi cần giữ');
      return;
    }
    if(mode==='empty') expect(tree.root.findAllByProps({testID:'program-copy'})).toHaveLength(0);
    if(mode==='skip') await act(async()=>tree.root.findByProps({testID:'program-copy'}).props.onPress());
    expect(confirm().disabled).toBeFalsy();
    await act(async()=>confirm().onPress());
    expect(monthlyPlannerApi.apply).toHaveBeenCalledTimes(1);
    const command=(monthlyPlannerApi.apply as jest.Mock).mock.calls[0][1];
    expect(command).toMatchObject({startDate:date,scopeMode:'REPLACE_ALL',previewToken:'verified',replaceConfirmed:true});
    expect(command.savePersonalCopy).toBe(mode==='empty'?undefined:mode==='keep');
  });

  it.each([true,false])('consumes the first week once across a year boundary, cold mount %s',async cold=>{
    (monthlyPlannerApi.month as jest.Mock).mockImplementation(async (key:string)=>({month:key,version:1,days:{},replacesMonth:false}));
    const url='/personalize?focusDate=2026-12-28';
    await mount(cold?url:'/personalize');
    const calendar=()=>tree.root.findByType(PersonalPlannerCalendar).props.calendar;
    if(!cold){
      await act(async()=>tree.root.findByProps({testID:'schedule-day-2026-12-31'}).props.onPress());
      const editor=tree.root.findByType(PlannerDayEditor).props;
      await act(async()=>editor.onChange({...editor.draft,title:'Nháp chưa gửi'}));
      await act(async()=>router.setParams({focusDate:'2026-12-28'}));
    }
    expect(calendar()).toMatchObject({week:true,selected:'2026-12-28',monthIndex:11,year:2026});
    expect((monthlyPlannerApi.month as jest.Mock).mock.calls.map(c=>c[0])).toContain('2027-01');
    await act(async()=>calendar().onMonth(1));
    expect(calendar().selected).toBe('2027-01-04');
    await act(async()=>{await client.invalidateQueries({queryKey:['monthly-planner-month']});});
    expect(calendar().selected).toBe('2027-01-04');
    await act(async()=>router.setParams({focusDate:'2026-02-30'}));
    expect(calendar().selected).toBe('2027-01-04');
    if(!cold){
      await act(async()=>calendar().onMonth(-1));
      await act(async()=>calendar().onSelect('2026-12-31'));
      expect(tree.root.findByType(PlannerDayEditor).props.draft.title).toBe('Nháp chưa gửi');
    }
    expect(monthlyPlannerApi.saveCalendars).not.toHaveBeenCalled();
  });

  it('opens a day once to see both sessions and their exercises, then opens a workout from the card', async()=>{
    const list=workoutScheduleApi.list as jest.Mock;
    const slot=(id:string,hour:string)=>({
      studentId:'actor-test',occurrenceId:id,status:'SCHEDULED',timezone:'Asia/Ho_Chi_Minh',
      plannedStartAt:'2026-12-31T'+hour+':00:00Z',planSummary:{planId:'plan',planVersionId:'v1'},
      sessionSummary:{name:id,planSessionId:id},
    });
    list.mockResolvedValue({items:[slot('pm','13'),slot('am','00')],totalItems:2,totalPages:1,page:0,size:100});
    (workoutPlanApi.version as jest.Mock).mockResolvedValue({sessions:['am','pm'].map(id=>({
      id,prescriptions:[{id,sequenceNumber:1,exercise:{exerciseName:id==='am'?'Ankle circles':'Arnold press'},
        targetSets:5,targetRepsMin:5,targetLoad:5}],
    }))});
    try {
      await mount();
      await act(async()=>tree.root.findByProps({testID:'schedule-day-2026-12-31'}).props.onPress());
      for(let n=0;n<50 && !JSON.stringify(tree.toJSON()).includes('Arnold press');n++)
        await act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});
      const track=tree.root.findByProps({testID:'home-time-track'});
      expect(track.findAllByType(TimelineRow).map(row=>row.props.time)).toEqual(['07:00','20:00']);
      const labels=track.findAllByType(Text).map(t=>[t.props.children].flat().join(''));
      expect(labels).toEqual(expect.arrayContaining(['Ankle circles','Arnold press','5 hiệp · 5 lần · 5 kg']));
      await act(async()=>track.findByProps({testID:'planner-open-workout-pm'}).props.onPress());
      expect(tree.root.findByProps({testID:'opened-workout'})).toBeTruthy();
    } finally {
      list.mockResolvedValue({items:[],totalItems:0,totalPages:0,page:0,size:100});
    }
  });

  it.each(['SCHEDULED','COMPLETED'])('edits a meal on a day with a %s occurrence while keeping the workout visible',async status=>{
    const list=workoutScheduleApi.list as jest.Mock;
    const history=workoutExecutionApi.history as jest.Mock;
    const slot={studentId:'actor-test',occurrenceId:'slot',status,plannedStartAt:'2026-12-31T00:00:00Z',
      plannedEndAt:'2026-12-31T01:00:00Z',sessionSummary:{name:'Tập sáng'}};
    const log={studentId:slot.studentId,executionId:'exec',status:'COMPLETED',performedStartedAt:slot.plannedStartAt};
    const save=monthlyPlannerApi.saveCalendars as jest.Mock;
    list.mockResolvedValue({items:[slot],totalItems:1,totalPages:1,page:0,size:100});
    if(status==='COMPLETED') history.mockResolvedValue({items:[log],totalItems:1,totalPages:1,page:0,size:50});
    save.mockImplementationOnce(async body=>({calendars:body.calendars.map((change:any)=>({...change,version:6,replacesMonth:false}))}));
    try{
      await mount();
      const cell=tree.root.findByProps({testID:'schedule-day-2026-12-31'});
      expect(cell.props.accessibilityLabel).not.toContain('đã khóa');
      await act(async()=>cell.props.onPress());
      const editor=()=>tree.root.findByType(PlannerDayEditor).props;
      expect(tree.root.findByProps({testID:'planner-open-workout-slot'})).toBeTruthy();
      expect(JSON.stringify(tree.toJSON())).not.toContain('Buổi tập đã xác nhận');
      expect(JSON.stringify(tree.toJSON())).toContain('Tập sáng');
      const meal={name:'Bữa trưa',food:'Cơm',time:'12:00',kcal:'',itemId:'lunch',order:0};
      await act(async()=>editor().onChange({...editor().draft,meals:[meal]}));
      const track=tree.root.findByProps({testID:'home-time-track'});
      expect(track.findAllByType(TimelineRow).map(row=>row.props.time)).toEqual(['07:00','12:00']);
      expect(track.findByProps({testID:'timeline-card-lunch'})).toBeTruthy();
      await act(async()=>editor().onSave());
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.calls[0][0].calendars[0].days[31]).toMatchObject({meals:[{time:'12:00',food:'Cơm'}],exercises:[]});
    }finally{
      list.mockResolvedValue({items:[],totalItems:0,totalPages:0,page:0,size:100});
      history.mockResolvedValue({items:[],totalItems:0,totalPages:0,page:0,size:50});
    }
  });

  it('keeps a real draft after server refresh, blocks overwrite and releases the old base on undo',async()=>{
    await mount();
    await act(async()=>tree.root.findByProps({testID:'schedule-day-'+month+'-31'}).props.onPress());
    const editor=()=>tree.root.findByType(PlannerDayEditor).props;
    const initial=editor().draft;
    await act(async()=>editor().onChange({...initial,title:'Nháp mới'}));
    const next={month,version:6,replacesMonth:false,days:{31:{...initial,title:'Thay đổi máy chủ'}}};
    (monthlyPlannerApi.month as jest.Mock).mockResolvedValue(next);
    await act(async()=>{
      await client.invalidateQueries({queryKey:['monthly-planner-month']});
      await new Promise(resolve=>setTimeout(resolve,10));
    });
    expect(editor().draft.title).toBe('Nháp mới');
    expect(editor().saveError).toMatch(/đã thay đổi/);
    await act(async()=>editor().onSave());
    expect(monthlyPlannerApi.saveCalendars).not.toHaveBeenCalled();
    await act(async()=>editor().onChange(initial));
    expect(editor().draft.title).toBe('Thay đổi máy chủ');
    expect(editor().actions.canSave).toBe(false);
  });

  it.each(['execution','stale version','offline'])('rechecks the calendar before a drag submission with %s',async reason=>{
    await mount();
    const {onCommit,month:source}=tree.root.findByType(PersonalPlannerCalendar).props;
    const row={studentId:'actor-test',executionId:'exec',status:'COMPLETED',performedStartedAt:'2026-12-01T17:01:00Z'};
    const history=workoutExecutionApi.history as jest.Mock;
    if(reason==='execution')history.mockResolvedValueOnce({items:[row],page:0,totalPages:1,totalItems:1,size:50});
    if(reason==='offline')history.mockRejectedValueOnce(new Error('offline'));
    if(reason==='stale version')(monthlyPlannerApi.month as jest.Mock).mockResolvedValueOnce({...source,version:6});
    const calls=history.mock.calls.length;
    await act(async()=>onCommit([{month,expectedVersion:5,days:{}}],'',
      {source:{date:month+'-31',version:5},target:{date:month+'-02',version:5}}));
    expect(history.mock.calls.length).toBeGreaterThan(calls);
    if(reason==='execution'){expect(monthlyPlannerApi.saveCalendars).toHaveBeenCalledTimes(1);return;}
    expect(monthlyPlannerApi.saveCalendars).not.toHaveBeenCalled();
    expect(tree.root.findAllByProps({accessibilityRole:'alert'}).length).toBeGreaterThan(0);
  });

  it.each(['remove added row','restore sets','empty day'])('releases only a fully reverted draft: %s',async mode=>{
    const row={id:'a',name:'A',source:'CATALOG',time:'08:00',kind:'reps',sets:'3',count:'8',load:''};
    const saved={title:'',workoutTime:'',exercises:mode==='empty day'?[]:[row],meals:[]};
    (monthlyPlannerApi.month as jest.Mock).mockResolvedValue({month,version:5,days:{31:saved},replacesMonth:false});
    await mount();
    await act(async()=>tree.root.findByProps({testID:'schedule-day-'+month+'-31'}).props.onPress());
    const editor=()=>tree.root.findByType(PlannerDayEditor).props;
    const original=editor().draft;
    const item={...row,id:'b',name:'B',time:'09:00',itemId:'another',order:1};
    const changed=mode==='restore sets'?[{...original.exercises[0],sets:'5'}]:[...original.exercises,item];
    await act(async()=>editor().onChange({...original,exercises:changed}));
    expect(editor().actions.canSave).toBe(true);
    if(mode==='restore sets'){
      await act(async()=>editor().onChange({...original,exercises:[{...original.exercises[0],loadUnit:null,restSeconds:null}]}));
    }else{
      await act(async()=>tree.root.findByProps({testID:'timeline-card-another'}).props.onPress());
      await act(async()=>tree.root.findByProps({label:'Xóa bài'}).props.press());
    }
    expect(editor().actions.canSave).toBe(false);
    await act(async()=>editor().onClose());
    expect(tree.root.findAllByProps({label:'Bỏ thay đổi'})).toHaveLength(0);
    expect(tree.root.findByType(PersonalPlannerCalendar).props.draftDates.has(month+'-31')).toBe(false);
    expect(monthlyPlannerApi.saveCalendars).not.toHaveBeenCalled();
  });

  it('offers only active students who allow workout access and searches without accents', async () => {
    mockCapabilities = { hasStudentProfile: true, hasTrainerProfile: true, canCoach: true };
    const rows = ['Đỗ An', 'Bình', 'Chi'].map((displayName, i) => ({
      id: String(i), trainerId: 'actor-test', studentId: 'student-' + i, status: 'ACTIVE', counterparty: { displayName },
    }));
    (coachingApi.getRelationship as jest.Mock).mockImplementation(async (id:string)=>({
      relationship:rows[Number(id)],currentPeriod:{id:'period-'+id,relationshipId:id,trainerId:'actor-test',mode:'HUMAN_COACH'},
    }));
    (coachingApi.getRelationships as jest.Mock).mockResolvedValue({items: rows, totalPages: 1});
    (coachingApi.getSharingSummary as jest.Mock).mockImplementation(async (id: string) => ({
      relationshipId: id, relationshipStatus: 'ACTIVE',
      items: [{dataScope: 'WORKOUT_PLAN', state: id === '2' ? 'DENIED' : 'ALLOWED', accessLevel: 'VIEW'}],
    }));
    await mount();
    act(() => tree.root.findByProps({testID: 'planner-subject'}).props.onPress());
    for (let i = 0; i < 50 && !tree.root.findAllByProps({testID:'planner-result-1'}).length; i++) {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    }
    expect(tree.root.findAllByProps({testID:'planner-result-1'}).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({accessibilityLabel:'Chi'})).toHaveLength(0);
    act(() => tree.root.findByProps({accessibilityLabel:'Tìm kiếm học viên'}).props.onChangeText('do an'));
    expect(tree.root.findAllByProps({testID:'planner-result-0'}).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({testID:'planner-result-1'})).toHaveLength(0);
  });

  it('ignores a late student response and hides private meals and trainer writes in view-only mode',async()=>{
    mockCapabilities={hasStudentProfile:true,hasTrainerProfile:true,canCoach:true};
    const rows=['An','Bình'].map((name,i)=>({id:'r'+i,studentId:'s'+i,trainerId:'actor-test',status:'ACTIVE',counterparty:{displayName:name}}));
    (coachingApi.getRelationships as jest.Mock).mockResolvedValue({items:rows,size:10});
    (coachingApi.getRelationship as jest.Mock).mockImplementation(async(id:string)=>({
      relationship:rows.find(r=>r.id===id), currentPeriod:{id:'period-'+id,relationshipId:id,trainerId:'actor-test',mode:'HUMAN_COACH'},
    }));
    (coachingApi.getSharingSummary as jest.Mock).mockImplementation(async(id:string)=>({
      relationshipId:id,relationshipStatus:'ACTIVE',items:[{state:'ALLOWED',dataScope:'WORKOUT_PLAN',accessLevel:'VIEW'}],
    }));
    const data=(name:string)=>({month,version:1,days:{5:{...emptyPlannerDay(),title:name,
      exercises:[{name,id:'ex',time:'08:00',source:'CATALOG',sets:'2',count:'5',load:'',kind:'reps'}],
      meals:[{name:'Riêng tư',food:'Riêng tư',time:'10:00',kcal:'100'}]}}});
    let resolveA!:(v:unknown)=>void;
    const delayed=new Promise(resolve=>{resolveA=resolve;});
    const read=monthlyPlannerApi.studentWorkouts as jest.Mock;
    read.mockImplementation((student:string)=>student==='s0'?delayed:Promise.resolve(data('Bài của Bình')));
    const until=async(ok:()=>boolean)=>{
      for(let n=0;n<80 && !ok();n++) await act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});
      expect(ok()).toBe(true);
    };
    await mount();
    const avatar=(name:string)=>tree.root.findAllByProps({accessibilityLabel:name,accessibilityRole:'button'});
    await until(()=>avatar('An').length>0);
    await act(async()=>avatar('An')[0].props.onPress());
    await until(()=>read.mock.calls.some(([id])=>id==='s0'));
    await act(async()=>avatar('Bình')[0].props.onPress());
    await until(()=>read.mock.calls.some(([id])=>id==='s1') && !!tree.root.findAllByProps({testID:'schedule-day-'+month+'-05'}).length);
    await act(async()=>{resolveA(data('Bài của An'));await new Promise(resolve=>setTimeout(resolve,30));});
    await act(async()=>tree.root.findByProps({testID:'schedule-day-'+month+'-05'}).props.onPress());
    await until(()=>JSON.stringify(tree.toJSON()).includes('Bài của Bình'));
    const content=JSON.stringify(tree.toJSON());
    expect(content).not.toContain('Bài của An');
    expect(content).toContain('08:00');
    expect(tree.root.findAllByProps({testID:'planner-day-timeline'}).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({testID:'template-clear-day'})).toHaveLength(0);
    expect(content).not.toContain('Riêng tư');
    expect(tree.root.findAllByProps({label:'Lưu vào kho'})).toHaveLength(0);
    expect(tree.root.findAllByProps({label:'Đề xuất lịch'})).toHaveLength(0);
    expect(tree.root.findAllByType(PlannerDayEditor)).toHaveLength(0);
  });

  it('navigates from Cá nhân hóa header icon to a non-Modal Kho giáo án page and returns via UI Back', async () => {
    await mount('/personalize');
    expect(tree.root.findByProps({ testID: 'personalization-tab' })).toBeTruthy();

    await act(async () => {
      tree.root.findByProps({ testID: 'personalization-library', accessibilityRole: 'button' }).props.onPress();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(tree.root.findByProps({ testID: 'planner-library-screen' })).toBeTruthy();
    expect(tree.root.findAllByType(Modal)).toHaveLength(0);
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('Kho giáo án');
    expect(json).not.toContain('Áp dụng thay lịch kế hoạch');
    expect(json).not.toContain('Chưa có giáo án');
    const backButton = tree.root.findByProps({ testID: 'planner-library-back' });
    expect(backButton.props.accessibilityLabel).toBe('Quay lại Cá nhân hóa');
    expect(backButton.props.accessibilityRole).toBe('button');
    expect(tree.root.findByProps({ testID: 'planner-library-header' }).findAllByType(Text).map((n) => n.props.children)).toEqual(['Kho giáo án']);
    const backStyle = StyleSheet.flatten(backButton.props.style({ pressed: false }));
    expect(backStyle.width).toBeGreaterThanOrEqual(44);
    expect(backStyle.height).toBeGreaterThanOrEqual(44);
    expect(tree.root.findByProps({ testID: 'template-row-template-one' })).toBeTruthy();
    expect(json).not.toContain('Mẫu 30 ngày');
    expect(json).not.toContain('ngày có kế hoạch');
    expect(tree.root.findAllByProps({ label: 'Áp dụng' })).toHaveLength(0);
    const search = tree.root.findByProps({ accessibilityLabel: 'Tìm giáo án' });
    await act(async () => search.props.onChangeText(' GIAO   an CHUAN '));
    expect(tree.root.findByProps({ testID: 'template-open-template-one' })).toBeTruthy();
    await act(async () => search.props.onChangeText('xyz-no-match'));
    expect(tree.root.findAllByProps({ testID: 'template-open-template-one' })).toHaveLength(0);
    await act(async () => tree.root.findByProps({ accessibilityLabel: 'Xóa tìm kiếm' }).props.onPress());
    expect(tree.root.findByProps({ testID: 'template-open-template-one' }).props.disabled).toBe(false);

    await act(async () => {
      tree.root.findByProps({ testID: 'planner-library-back' }).props.onPress();
    });

    expect(tree.root.findAllByProps({ testID: 'planner-library-screen' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'personalization-tab' })).toBeTruthy();
  });

  async function startEmptyTemplateWithPersonalDraft() {
    await mount('/personalize');

    const day05 = `${month}-05`;
    await act(async () => {
      tree.root.findByProps({ testID: `schedule-day-${day05}` }).props.onPress();
    });
    const editor = tree.root.findByType(PlannerDayEditor);
    await act(async () => {
      editor.props.onChange({ ...editor.props.draft, title: 'Bản soạn ngày 5' });
    });

    await act(async () => {
      tree.root.findByType(PlannerDayEditor).props.onClose();
    });
    await act(async()=>tree.root.findByProps({label:'Giữ bản nháp'}).props.onPress());
    await act(async () => {
      tree.root.findByProps({ testID: 'personalization-library' }).props.onPress();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(tree.root.findByProps({ testID: 'planner-library-screen' })).toBeTruthy();
    expect(tree.root.findAllByType(Modal)).toHaveLength(0);

    // Tạo giáo án starts completely empty (does NOT copy Cá nhân hóa day 2 saved or day 5 draft)
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Tạo giáo án' }).props.onPress();
    });
    return day05;
  }

  const findTextInput = (label: string) => {
    const input = tree.root
      .findAllByType(TextInput)
      .find((node) => node.props.accessibilityLabel === label);
    if (!input) {
      throw new Error(`TextInput not found for accessibilityLabel="${label}"`);
    }
    return input;
  };
  const changeTextField = (label: string, value: string) => {
    findTextInput(label).props.onChangeText(value);
  };

  const scrollWheelTo = async (hour: number, minute: number, confirmBeforeSettling = false) => {
    const hourScroll = tree.root.findByProps({ testID: 'time-hour-column' });
    const minuteScroll = tree.root.findByProps({ testID: 'time-minute-column' });
    await act(async () => {
      hourScroll.props.onScrollBeginDrag();
      minuteScroll.props.onScrollBeginDrag();
      hourScroll.props.onScroll({ nativeEvent: { contentOffset: { y: 2 * 44 } } });
      minuteScroll.props.onScroll({ nativeEvent: { contentOffset: { y: 15 * 44 } } });
    });
    await act(async () => {
      hourScroll.props.onScrollEndDrag({ nativeEvent: { contentOffset: { y: hour * 44 }, velocity: { y: 1.4 } } });
      hourScroll.props.onMomentumScrollBegin();
      minuteScroll.props.onScrollEndDrag({ nativeEvent: { contentOffset: { y: minute * 44 }, velocity: { y: 1.2 } } });
      minuteScroll.props.onMomentumScrollBegin();
    });
    await act(async () => {
      hourScroll.props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { y: hour * 44 } } });
    });
    if (confirmBeforeSettling) {
      // An early tap cannot auto-commit after the wheels settle.
      await act(async () => {
        tree.root.findByProps({ testID: 'confirm-time-picker' }).props.onPress();
      });
      expect(tree.root.findByProps({testID:'confirm-time-picker'})).toBeTruthy();
    }
    await act(async () => {
      minuteScroll.props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { y: minute * 44 } } });
    });
  };


  it('creates a dated draft and includes the last selected day across years', async () => {
    await startEmptyTemplateWithPersonalDraft();
    const tap=(id:string)=>act(async()=>tree.root.findByProps({testID:id}).props.onPress());
    await act(async()=>tree.root.findByProps({label:'Theo ngày cụ thể'}).props.press());
    expect(tree.root.findByProps({testID:'planner-dated-calendar'})).toBeTruthy();
    await act(async()=>tree.root.findByProps({label:'01/12/2026 → 30/12/2026 · 30 ngày'}).props.onPress());
    await tap('range-2026-12-01');
    await tap('range-next');
    await tap('range-2027-01-02');
    await act(async()=>tree.root.findByProps({label:'Xong'}).props.onPress());
    expect(tree.root.findByProps({label:'01/12/2026 → 02/01/2027 · 33 ngày'})).toBeTruthy();
    await act(async () => { tree.root.findByProps({ testID: 'planner-dated-next-month' }).props.onPress(); });
    await act(async () => { tree.root.findByProps({ testID: 'planner-dated-day-2027-01-02' }).props.onPress(); });
    expect(tree.root.findByType(PlannerDayEditor)).toBeTruthy();
    expect(monthlyPlannerApi.apply).not.toHaveBeenCalled();
  });

  it('creates an independent empty 1-30 template even when Cá nhân hóa has saved/drafted plans, opens day popup directly, updates red highlight on confirm and clears on empty', async () => {
    await startEmptyTemplateWithPersonalDraft();
    const createJson = JSON.stringify(tree.toJSON());
    expect(createJson).not.toContain('Giáo án mới');
    expect(createJson).not.toContain('Kế hoạch');
    expect(createJson).not.toContain('Mẫu lịch · Ngày 1–30');
    expect(createJson).not.toContain('Kế hoạch Cá nhân hóa ngày 2');
    expect(createJson).not.toContain('Bản soạn ngày 5');
    expect(tree.root.findAllByProps({ label: 'Quay lại kho' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ label: 'Chỉnh sửa ngày' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'template-calendar-card' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'planner-library-back' }).props.accessibilityLabel).toBe('Quay lại Kho giáo án');
    const nameLabelNode = tree.root.findAllByType(Text).find((n) => n.props.children === 'Tên giáo án');
    expect(StyleSheet.flatten(nameLabelNode!.props.style).fontSize).toBe(typography.label.fontSize);
    const nameInputNode = tree.root.findByProps({ accessibilityLabel: 'Tên giáo án' });
    expect(StyleSheet.flatten(nameInputNode.props.style).fontSize).toBe(typography.body.fontSize);

    const getDayBox = (testID: string) =>
      tree.root
        .findByProps({ testID })
        .findAllByType(View)
        .find((node) => StyleSheet.flatten(node.props.style)?.borderRadius === 11)!;

    for (const dayNum of [1, 2, 5, 30]) {
      const cell = tree.root.findByProps({ testID: `template-day-${dayNum}` });
      expect(cell.props.accessibilityLabel).toContain('chưa có kế hoạch');
      expect(StyleSheet.flatten(getDayBox(`template-day-${dayNum}`).props.style).backgroundColor).toBe(colors.neutral[0]);
    }

    // Tapping an empty day opens popup immediately without intermediate button
    await act(async () => {
      tree.root.findByProps({ testID: 'template-day-5' }).props.onPress();
    });
    const dayPopup = tree.root.findByType(PlannerDayEditor);
    expect(dayPopup.props.draft.title).toBe('');
    const dayPopupHeaders = dayPopup
      .findAllByType(Text)
      .filter((node) => node.props.accessibilityRole === 'header')
      .map((node) => node.props.children);
    expect(dayPopupHeaders).toEqual(['Ngày thứ 5 / 30']);
    const popupJson = JSON.stringify(tree.toJSON());
    expect(popupJson).not.toContain('Tên kế hoạch');
    expect(popupJson).not.toContain('Giờ tập (HH:mm)');
    expect(popupJson).not.toContain('Kiểm tra nội dung');
    expect(popupJson).toContain('Chưa có lịch ăn và tập');
    // Empty day has NO header delete button
    expect(tree.root.findAllByProps({ testID: 'template-clear-day' })).toHaveLength(0);
    // Direct actions are available immediately.
    expect(tree.root.findAllByProps({ label: 'Đóng' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ label: 'Xong' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ label: 'Bỏ bản soạn ngày này' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'gymstar-sheet-close' })).toBeTruthy();
    const tap=(id:string)=>act(async()=>tree.root.findByProps({testID:id}).props.onPress());
    const field=(label:string,value:string)=>act(async()=>changeTextField(label,value));
    const choice=(label:string)=>act(async()=>tree.root.findByProps({label}).props.press());
    const draft=()=>tree.root.findByType(PlannerDayEditor).props.draft;
    expect(tree.root.findAllByProps({testID:'template-add-item'})).toHaveLength(0);
    expect(tree.root.findByProps({testID:'add-meal'})).toBeTruthy();
    await tap('add-workout');await tap('add-exercise');
    await tap('exercise-row-11111111-1111-1111-1111-111111111111');await tap('manual-confirm');
    await tap('form-time-trigger');await tap('custom-time');
    await scrollWheelTo(8,37,true);
    expect(tree.root.findByProps({testID:'confirm-time-picker'})).toBeTruthy();
    await tap('confirm-time-picker');
    await tap('confirm-item-form');
    const catalogId=draft().exercises[0].itemId;
    expect(draft().exercises[0]).toMatchObject({name:'Squat thư viện',id:'11111111-1111-1111-1111-111111111111',source:'CATALOG',time:'08:37'});
    await tap('timeline-card-'+catalogId);
    await tap('form-time-trigger');await tap('custom-time');
    await scrollWheelTo(18,0);
    await tap('gymstar-sheet-backdrop');
    expect(tree.root.findByProps({label:'08:37'}).props.selected).toBe(true);
    await tap('confirm-item-form');
    await tap('add-meal');
    await tap('form-time-trigger');await choice('Phụ');await tap('form-time-trigger');
    await field('Tên món','Sữa chua');
    await tap('manual-confirm');
    await tap('form-time-trigger');await tap('custom-time');
    await scrollWheelTo(8,37);
    await tap('confirm-time-picker');
    await tap('confirm-item-form');
    expect(JSON.stringify(tree.toJSON())).toContain('08:37 đang được dùng');
    expect(draft().meals).toHaveLength(0);
    await tap('form-time-trigger');await tap('custom-time');
    await scrollWheelTo(9,0);
    await tap('confirm-time-picker');
    await tap('confirm-item-form');
    const snackMealId=draft().meals[0].itemId;
    await tap('add-meal');
    await field('Tên món','Bánh mì');
    await tap('manual-confirm');
    await tap('confirm-item-form');
    const morningMealId=draft().meals[1].itemId;
    await tap('add-workout');await tap('add-exercise');
    await field('Tự nhập bài','Nhảy dây khởi động');
    await tap('manual-confirm');
    await tap('form-time-trigger');await tap('custom-time');
    await scrollWheelTo(20,15);
    await tap('confirm-time-picker');
    const expand=()=>tap('session-exercise-0');
    await expand();
    await choice('Đổi sang giây');
    await field('Giây','0');
    await tap('confirm-item-form');
    expect(JSON.stringify(tree.toJSON())).toContain('số nguyên dương');
    await field('Giây','30');
    await tap('confirm-item-form');
    const customId=draft().exercises[1].itemId;
    const order=()=>tree.root.findAllByType(View).map(v=>v.props.testID).filter(id=>id?.startsWith('timeline-row-')).map(id=>id.slice(13));
    expect(order()).toEqual([morningMealId,catalogId,snackMealId,customId]);
    await tap('timeline-card-'+catalogId);
    await tap('form-time-trigger');await tap('custom-time');
    await scrollWheelTo(18,0);
    await tap('confirm-time-picker');
    await tap('confirm-item-form');
    await tap('timeline-card-'+snackMealId);
    await tap('meal-food-0');
    await field('Tên món 1','Sữa chua Hy Lạp');
    await tap('confirm-item-form');
    await tap('timeline-card-'+morningMealId);
    await tap('remove-activity');
    expect(order()).toEqual([snackMealId,catalogId,customId]);
    await tap('undo-activity');
    expect(order()).toEqual([morningMealId,snackMealId,catalogId,customId]);
    await tap('timeline-card-'+morningMealId);
    await tap('remove-activity');
    expect(monthlyPlannerApi.saveMonth).not.toHaveBeenCalled();
    // Confirmed item edits already updated day draft & calendar cell; closing with X keeps them without calling saveTemplate API
    await act(async () => {
      tree.root.findByProps({ testID: 'gymstar-sheet-close' }).props.onPress();
    });
    expect(tree.root.findAllByType(PlannerDayEditor)).toHaveLength(0);
    expect(monthlyPlannerApi.saveTemplate).not.toHaveBeenCalled();
    const plannedCell = tree.root.findByProps({ testID: 'template-day-5' });
    expect(plannedCell.props.accessibilityLabel).toContain('có kế hoạch');
    const plannedBox = getDayBox('template-day-5');
    const plannedText = plannedBox.findByType(Text);
    expect(StyleSheet.flatten(plannedBox.props.style).backgroundColor).toBe(colors.dashboard.plannedSoft);
    expect(StyleSheet.flatten(plannedText.props.style).color).toBe(colors.dashboard.planned);
    expect(StyleSheet.flatten(plannedText.props.style).fontFamily).toBe(fontFamily.bold);

    await tap('template-day-5');
    const reopened=draft();
    expect(reopened.exercises).toHaveLength(2);
    expect(reopened.exercises).toEqual(expect.arrayContaining([
      expect.objectContaining({name:'Squat thư viện',source:'CATALOG',time:'18:00',itemId:catalogId}),
      expect.objectContaining({name:'Nhảy dây khởi động',id:'',source:'CUSTOM',kind:'seconds',sets:'3',count:'30',time:'20:15',itemId:customId}),
    ]));
    expect(reopened.meals).toEqual([expect.objectContaining({name:'Bữa phụ',food:'Sữa chua Hy Lạp · 1 phần',time:'09:00',kcal:'',itemId:snackMealId})]);
    await tap('timeline-card-'+customId);
    await expand();
    await field('Tên bài','Hủy đổi tên');
    await tap('gymstar-sheet-close');
    await tap('discard-item');
    expect(draft()).toEqual(reopened);
    await tap('day-options');
    const clearBtn=tree.root.findByProps({testID:'template-clear-day'});
    expect(StyleSheet.flatten(clearBtn.props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(StyleSheet.flatten(clearBtn.props.style).minWidth).toBeGreaterThanOrEqual(44);

    await act(async () => {
      clearBtn.props.onPress();
    });
    const confirmDialog = tree.root.findByProps({ testID: 'template-clear-day-confirm' });
    expect(confirmDialog.props.role).toBe('dialog');
    expect(tree.root.findAllByType(Modal)).toHaveLength(1);
    const dayScroll = tree.root.findByType(PlannerDayEditor).findByType(ScrollView);
    expect(dayScroll.props.scrollEnabled).toBe(false);
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: 'confirm-clear-day' }).props.style).backgroundColor).toBe(
      lightSemanticColors.dangerText
    );

    // Cancel via backdrop tap
    await act(async () => {
      tree.root.findByProps({ testID: 'template-clear-day-backdrop' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'template-clear-day-confirm' })).toHaveLength(0);
    expect(tree.root.findAllByType(PlannerDayEditor)).toHaveLength(1);
    expect(tree.root.findByType(PlannerDayEditor).props.draft.exercises).toHaveLength(2);

    // Cancel via hardware Back (onRequestClose)
    await act(async () => {
      tree.root.findByProps({ testID: 'template-clear-day' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByType(Modal).props.onRequestClose();
    });
    expect(tree.root.findAllByProps({ testID: 'template-clear-day-confirm' })).toHaveLength(0);
    expect(tree.root.findAllByType(PlannerDayEditor)).toHaveLength(1);

    // Cancel via "Giữ lại"
    await act(async () => {
      tree.root.findByProps({ testID: 'template-clear-day' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'cancel-clear-day' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'template-clear-day-confirm' })).toHaveLength(0);
    expect(tree.root.findByType(PlannerDayEditor).props.draft.exercises).toHaveLength(2);
    expect(StyleSheet.flatten(getDayBox('template-day-5').props.style).backgroundColor).toBe(colors.dashboard.plannedSoft);

    await act(async () => {
      tree.root.findByProps({ testID: 'template-clear-day' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-clear-day' }).props.onPress();
    });
    // Confirming "Xóa" clears the day, closes both confirmation and day editor, returns to template 1-30 calendar with white cell and no API call
    expect(tree.root.findAllByProps({ testID: 'template-clear-day-confirm' })).toHaveLength(0);
    expect(tree.root.findAllByType(PlannerDayEditor)).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'template-day-5' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'template-day-5' }).props.accessibilityLabel).toContain('chưa có kế hoạch');
    expect(StyleSheet.flatten(getDayBox('template-day-5').props.style).backgroundColor).toBe(colors.neutral[0]);
    expect(monthlyPlannerApi.saveTemplate).not.toHaveBeenCalled();

    // Reopening day 5 confirms cleared empty state; closing with X keeps empty white state
    await act(async () => {
      tree.root.findByProps({ testID: 'template-day-5' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'template-timeline-empty' })).toBeTruthy();
    expect(tree.root.findByType(PlannerDayEditor).props.draft.exercises).toHaveLength(0);
    expect(tree.root.findByType(PlannerDayEditor).props.draft.meals).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'template-clear-day' })).toHaveLength(0);
    await act(async () => {
      tree.root.findByProps({ testID: 'gymstar-sheet-close' }).props.onPress();
    });
    expect(tree.root.findAllByType(PlannerDayEditor)).toHaveLength(0);
    expect(StyleSheet.flatten(getDayBox('template-day-5').props.style).backgroundColor).toBe(colors.neutral[0]);

  }, 15000); // This end-to-end renderer scenario exercises the entire editor and all 30 cells.

  it('retries an independent template save, edits it and preserves the personal calendar draft on Back', async () => {
    const day05 = await startEmptyTemplateWithPersonalDraft();
    await act(async()=>tree.root.findByProps({testID:'template-day-7'}).props.onPress());
    await act(async()=>tree.root.findByProps({testID:'add-workout'}).props.onPress());
    await act(async()=>tree.root.findByProps({testID:'add-exercise'}).props.onPress());
    await act(async()=>changeTextField('Tự nhập bài','Chạy bộ ngoài trời'));
    await act(async()=>tree.root.findByProps({testID:'manual-confirm'}).props.onPress());
    await act(async () => {
      tree.root.findByProps({ testID: 'form-time-trigger' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'custom-time' }).props.onPress();
    });
    await scrollWheelTo(7, 45);
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-time-picker' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-item-form' }).props.onPress();
    });
    const day7Id = tree.root.findByType(PlannerDayEditor).props.draft.exercises[0].itemId!;
    await act(async () => {
      tree.root.findByProps({ testID: 'gymstar-sheet-close' }).props.onPress();
    });
    expect(monthlyPlannerApi.saveTemplate).not.toHaveBeenCalled();
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Tên giáo án' }).props.onChangeText('Mẫu mới độc lập');
    });

    // When save fails, stays on detail editor keeping draft intact (no false success or redirect)
    (monthlyPlannerApi.saveTemplate as jest.Mock).mockRejectedValueOnce(new Error('save network failed'));
    await act(async () => {
      await tree.root.findByProps({ label: 'Lưu giáo án' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'template-calendar-card' })).toBeTruthy();
    expect(tree.root.findByProps({ accessibilityLabel: 'Tên giáo án' }).props.value).toBe('Mẫu mới độc lập');
    expect(JSON.stringify(tree.toJSON())).not.toContain('Đã lưu giáo án.');

    // Retrying save succeeds -> automatically returns to Kho giáo án list (NOT Cá nhân hóa) with refreshed item visible
    const savedNewTemplate = {
      id: (monthlyPlannerApi.saveTemplate as jest.Mock).mock.calls[0][0],
      name: 'Mẫu mới độc lập',
      version: 1,
      days: {
        '7': {
          title: '',
          workoutTime: '',
          ...JSON.parse(JSON.stringify((monthlyPlannerApi.saveTemplate as jest.Mock).mock.calls[0][1].days['7'])),
          meals: [],
        },
      },
    };
    (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([JSON.parse(JSON.stringify(template)), savedNewTemplate]);
    (monthlyPlannerApi.saveTemplate as jest.Mock).mockResolvedValueOnce(savedNewTemplate);
    await act(async () => {
      await tree.root.findByProps({ label: 'Thử lại' }).props.onPress();
    });
    expect(monthlyPlannerApi.saveTemplate).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        name: 'Mẫu mới độc lập',
        expectedVersion: 0,
        days: {
          '7': expect.objectContaining({
            workoutSessions:[expect.objectContaining({start:'07:45',durationMinutes:45})],
            exercises:[expect.objectContaining({id:'',name:'Chạy bộ ngoài trời',source:'CUSTOM',sets:'3',count:'10',load:'',time:'07:45',itemId:day7Id})],
            meals: [],
          }),
        },
      })
    );
    expect(monthlyPlannerApi.saveMonth).not.toHaveBeenCalled();
    expect(monthlyPlannerApi.apply).not.toHaveBeenCalled();
    expect(tree.root.findByProps({ testID: 'planner-library-screen' })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: 'template-calendar-card' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'template-row-template-one' })).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).toContain('Mẫu mới độc lập');

    expect(tree.root.findByProps({ testID: 'planner-save-toast' })).toBeTruthy();
    // Editing an existing template returns to its detail.
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Xem giáo án Mẫu mới độc lập' }).props.onPress();
    });
    await act(async () => { tree.root.findByProps({ testID: 'planner-library-edit' }).props.onPress(); });
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Tên giáo án' }).props.onChangeText('Mẫu mới đã sửa');
    });
    const editedTemplate = { ...savedNewTemplate, name: 'Mẫu mới đã sửa', version: 2 };
    (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([JSON.parse(JSON.stringify(template)), editedTemplate]);
    (monthlyPlannerApi.saveTemplate as jest.Mock).mockResolvedValueOnce(editedTemplate);
    await act(async () => {
      await tree.root.findByProps({ label: 'Lưu giáo án' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'template-calendar-card' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'planner-library-edit' })).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).toContain('Mẫu mới đã sửa');
    await act(async () => { tree.root.findByProps({ testID: 'gymstar-sheet-close' }).props.onPress(); });
    expect(tree.root.findAllByProps({ testID: 'template-calendar-card' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'planner-library-screen' })).toBeTruthy();

    // Phone Back (router.back()) from Kho giáo án list returns to Cá nhân hóa with its original draft intact
    await act(async () => {
      router.back();
    });
    expect(tree.root.findAllByProps({ testID: 'planner-library-screen' })).toHaveLength(0);
    await act(async () => {
      tree.root.findByProps({ testID: `schedule-day-${day05}` }).props.onPress();
    });
    const dayEditor = tree.root.findByType(PlannerDayEditor);
    expect(dayEditor.props.draft.title).toBe('Bản soạn ngày 5');
    expect(dayEditor.props.timeline).toBe(true);
    expect(dayEditor.findAllByProps({ accessibilityLabel: 'Tên kế hoạch' })).toHaveLength(0);
  });

  it('opens a saved template with its own planned days highlighted in red and opens popup directly on tap', async () => {
    await mount('/planner-library');
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Xem giáo án Giáo án chuẩn' }).props.onPress();
    });
    await act(async () => { tree.root.findByProps({ testID: 'planner-library-edit' }).props.onPress(); });
    expect(tree.root.findAllByProps({ label: 'Chỉnh sửa ngày' })).toHaveLength(0);
    // Large bold detail heading removed from detail view (name lives in Tên giáo án input)
    expect(
      tree.root
        .findAllByProps({ accessibilityRole: 'header' })
        .filter((node) => node.props.children === 'Giáo án chuẩn')
    ).toHaveLength(0);
    const getDayBox = (testID: string) =>
      tree.root
        .findByProps({ testID })
        .findAllByType(View)
        .find((node) => StyleSheet.flatten(node.props.style)?.borderRadius === 11)!;
    const day1Box = getDayBox('template-day-1');
    const day2Box = getDayBox('template-day-2');
    expect(StyleSheet.flatten(day1Box.props.style).backgroundColor).toBe(colors.dashboard.plannedSoft);
    expect(StyleSheet.flatten(day2Box.props.style).backgroundColor).toBe(colors.neutral[0]);

    await act(async () => {
      tree.root.findByProps({ testID: 'template-day-30' }).props.onPress();
    });
    expect(tree.root.findByType(PlannerDayEditor).props.draft.title).toBe('Ngày 30 mẫu');

    // Legacy template day preserves workoutTime without copying to untimed exercises, renders pre-existing duplicate times cleanly, and requires fixing before confirming
    await act(async () => { tree.unmount(); });
    (monthlyPlannerApi.templates as jest.Mock).mockResolvedValueOnce([{
      id: 'template-legacy',
      name: 'Giáo án cũ',
      version: 1,
      days: {
        '3': {
          title: 'Ngày cũ',
          workoutTime: '06:45',
          exercises: [
            { id: '11111111-1111-1111-1111-111111111111', name: 'Push-up', sets: '3', kind: 'reps', count: '12', load: '' },
            { id: '', name: 'Chạy tại chỗ', sets: '', kind: 'seconds', count: '', load: '', time: '07:30', source: 'CUSTOM' },
          ],
          meals: [
            { name: 'Bữa sáng', food: 'Phở', time: '07:30', kcal: '450' },
            { name: 'Bữa trưa', food: '', time: '', kcal: '' },
            { name: 'Bữa tối', food: '', time: '', kcal: '' },
          ],
        },
      },
    }]);
    await mount('/planner-library');
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Xem giáo án Giáo án cũ' }).props.onPress();
    });
    await act(async () => { tree.root.findByProps({ testID: 'planner-library-edit' }).props.onPress(); });
    await act(async () => {
      tree.root.findByProps({ testID: 'template-day-3' }).props.onPress();
    });
    const legacyDraft = tree.root.findByType(PlannerDayEditor).props.draft;
    expect(legacyDraft.workoutTime).toBe('06:45');
    expect(legacyDraft.exercises[0].time).toBe('');
    expect(legacyDraft.exercises[0].source).toBe('CATALOG');
    expect(legacyDraft.exercises[1].time).toBe('07:30');
    expect(legacyDraft.meals).toEqual([expect.objectContaining({ name: 'Bữa sáng', food: 'Phở', time: '07:30', kcal: '450' })]);
    expect(
      tree.root.findAll((node) => node.type === View && typeof node.props.testID === 'string' && node.props.testID.startsWith('timeline-row-'))
    ).toHaveLength(3);
    expect(tree.root.findByProps({ testID: 'template-legacy-time-warning' })).toBeTruthy();

    // Pre-existing duplicate & missing-time errors show live on timeline cards; closing X keeps draft while outer "Lưu giáo án" blocks until fixed
    const legacyDupId = legacyDraft.exercises[1].itemId!;
    const legacyMissingId = legacyDraft.exercises[0].itemId!;
    expect(tree.root.findByProps({ testID: `item-error-${legacyDupId}` }).props.children).toContain('07:30');
    expect(tree.root.findByProps({ testID: `item-error-${legacyMissingId}` }).props.children).toBe('Chọn giờ cho bài tập.');

    await act(async () => {
      tree.root.findByProps({ testID: `timeline-card-${legacyDupId}` }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'form-time-trigger' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'time-hour-06' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'time-minute-30' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-time-picker' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-item-form' }).props.onPress();
    });
    // Still shows missing time error on Push-up; closing popup and tapping "Lưu giáo án" rejects until resolved
    expect(tree.root.findByProps({ testID: `item-error-${legacyMissingId}` }).props.children).toBe('Chọn giờ cho bài tập.');
    await act(async () => {
      tree.root.findByProps({ testID: `timeline-card-${legacyMissingId}` }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'form-time-trigger' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'time-hour-06' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'time-minute-00' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-time-picker' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-item-form' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: `item-error-${legacyMissingId}` })).toHaveLength(0);
    await act(async () => {
      tree.root.findByProps({ testID: 'gymstar-sheet-close' }).props.onPress();
    });
    expect(tree.root.findAllByType(PlannerDayEditor)).toHaveLength(0);
  });

  it('navigates Kho giáo án → Tạo giáo án → Back to Kho giáo án via header arrow, then Back to Cá nhân hóa', async () => {
    await mount('/personalize');

    await act(async () => {
      tree.root.findByProps({ testID: 'personalization-library', accessibilityRole: 'button' }).props.onPress();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(tree.root.findByProps({ testID: 'template-row-template-one' })).toBeTruthy();

    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Tạo giáo án' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'template-row-template-one' })).toHaveLength(0);
    expect(tree.root.findByProps({ accessibilityLabel: 'Tên giáo án' })).toBeTruthy();

    // Header back arrow from Tạo giáo án returns to Kho giáo án list
    await act(async () => {
      tree.root.findByProps({ testID: 'planner-library-back' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'planner-library-screen' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'template-row-template-one' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'planner-library-back' }).props.accessibilityLabel).toBe('Quay lại Cá nhân hóa');
    expect(monthlyPlannerApi.saveTemplate).not.toHaveBeenCalled();
    expect(monthlyPlannerApi.apply).not.toHaveBeenCalled();

    // Header back arrow from Kho giáo án list returns to Cá nhân hóa
    await act(async () => {
      tree.root.findByProps({ testID: 'planner-library-back' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'planner-library-screen' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'personalization-tab' })).toBeTruthy();
  });

  it('applies template to days 1-30 of current month, clears that month drafts, and navigates back to Cá nhân hóa', async () => {
    await mount('/personalize');

    const day05 = `${month}-05`;
    await act(async () => {
      tree.root.findByProps({ testID: `schedule-day-${day05}` }).props.onPress();
    });
    const editor = tree.root.findByType(PlannerDayEditor);
    await act(async () => {
      editor.props.onChange({ ...editor.props.draft, title: 'Bản soạn trước khi áp dụng' });
    });
    await act(async () => {
      editor.props.onClose();
    });
    await act(async()=>tree.root.findByProps({label:'Giữ bản nháp'}).props.onPress());

    await act(async () => {
      tree.root.findByProps({ testID: 'personalization-library' }).props.onPress();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'template-open-template-one' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ label: 'Áp dụng' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'planner-confirm-apply-btn' })).toHaveLength(0);

    expect(monthlyPlannerApi.apply).toHaveBeenCalledWith(
      'template-one',
      expect.objectContaining({
        month,
        expectedVersion: 5,
        templateVersion: 2,
        timezone: 'Asia/Ho_Chi_Minh',
      })
    );
    expect(tree.root.findAllByProps({ testID: 'planner-library-screen' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'personalization-tab' })).toBeTruthy();

    // Draft for the applied month was cleared
    await act(async () => {
      tree.root.findByProps({ testID: `schedule-day-${day05}` }).props.onPress();
    });
    expect(tree.root.findByType(PlannerDayEditor).props.draft.title).not.toBe('Bản soạn trước khi áp dụng');
  });

  it('retains focus, discards on request and saves only the open day while another draft exists',async()=>{
    await mount('/personalize');
    const tap=(id:string)=>act(async()=>tree.root.findByProps({testID:id}).props.onPress());
    const press=(label:string)=>act(async()=>tree.root.findByProps({label}).props.onPress());
    const change=(title:string)=>act(async()=>{
      const editor=tree.root.findByType(PlannerDayEditor);
      editor.props.onChange({...editor.props.draft,title});
    });
    const first='schedule-day-'+month+'-05';
    await tap(first);
    expect(tree.root.findAllByProps({label:'Lưu ngày 05/12'})).toHaveLength(0);
    await change('Nháp thứ nhất');
    await tap('gymstar-sheet-close');
    expect(tree.root.findAllByProps({label:'Tiếp tục sửa'})).toHaveLength(0);
    await tap('gymstar-sheet-close');
    expect(tree.root.findByType(PlannerDayEditor).props.draft.title).toBe('Nháp thứ nhất');
    await tap('gymstar-sheet-close');
    await press('Bỏ thay đổi');
    expect(tree.root.findByProps({testID:first,accessibilityRole:'button'}).props.accessibilityState.selected).toBe(true);
    await tap(first);
    expect(tree.root.findByType(PlannerDayEditor).props.draft.title).toBe('');
    await change('Nháp thứ hai');
    await tap('gymstar-sheet-close');
    await press('Giữ bản nháp');
    await tap('schedule-day-'+month+'-31');
    await change('Chỉ lưu ngày cuối');
    (monthlyPlannerApi.saveCalendars as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    await press('Lưu ngày 31/12');
    const request=(monthlyPlannerApi.saveCalendars as jest.Mock).mock.calls[0][0];
    expect(request.calendars[0].days['5']).toBeUndefined();
    expect(request.calendars[0].days['31'].title).toBe('Chỉ lưu ngày cuối');
  });

  it('opens the shared timeline directly and retries the exact calendar save after an uncertain response', async () => {
    const save = monthlyPlannerApi.saveCalendars as jest.Mock;
    save.mockRejectedValueOnce(new Error('connection lost'));
    save.mockImplementationOnce(async body => {
      const saved = body.calendars.map((change: any) => ({ month: change.month, version: change.expectedVersion + 1, days: change.days, replacesMonth: false }));
      (monthlyPlannerApi.month as jest.Mock).mockResolvedValue(saved[0]);
      return { calendars: saved };
    });
    await mount('/personalize');
    await act(async () => tree.root.findByProps({ testID: `schedule-day-${month}-31` }).props.onPress());
    expect(tree.root.findByType(PlannerDayEditor).props.timeline).toBe(true);
    expect(JSON.stringify(tree.toJSON())).not.toContain('Kiểm tra nội dung');
    const planned = { title: '', workoutTime: '', exercises: [
      { id: '', name: 'Bài tự nhập', source: 'CUSTOM', sets: '', kind: 'seconds', count: '', load: '', time: '09:00', itemId: 'own-ex', order: 0 },
    ], meals: [{ name: 'Bữa thêm', food: 'Táo', time: '10:00', kcal: '', itemId: 'own-meal', order: 1 }] };
    await act(async () => tree.root.findByType(PlannerDayEditor).props.onChange(planned));
    await act(async()=>{tree.root.findByProps({label:'Lưu ngày 31/12'}).props.onPress();await new Promise(resolve=>setTimeout(resolve,0));});
    expect(tree.root.findByType(PlannerDayEditor)).toBeTruthy();
    const first = save.mock.calls[0][0];
    expect(first.calendars[0]).toMatchObject({ month, expectedVersion: 5, days: { '31': planned } });
    await act(async()=>{tree.root.findByProps({label:'Thử lại'}).props.onPress();await new Promise(resolve=>setTimeout(resolve,0));});
    expect(save.mock.calls[1][0]).toEqual(first);
    expect(tree.root.findAllByType(PlannerDayEditor)).toHaveLength(0);
    expect(monthlyPlannerApi.saveTemplate).not.toHaveBeenCalled();
  });

  it('does not publish a delayed successful save to a different auth session',async()=>{
    await mount();
    const save=monthlyPlannerApi.saveCalendars as jest.Mock;
    let resolve!:(value:unknown)=>void;
    save.mockReturnValueOnce(new Promise(done=>{resolve=done;}));
    await act(async()=>tree.root.findByProps({testID:'schedule-day-'+month+'-31'}).props.onPress());
    const editor=()=>tree.root.findByType(PlannerDayEditor).props;
    await act(async()=>editor().onChange({...editor().draft,title:'Sửa'}));
    await act(async()=>{editor().onSave();editor().onSave();});
    expect(save).toHaveBeenCalledTimes(1);
    const update=jest.spyOn(client,'setQueryData');
    mockEpoch++;
    await act(async()=>{resolve({calendars:[{month,version:6,days:{},replacesMonth:false}]});});
    expect(update).not.toHaveBeenCalled();
    expect(editor().draft.title).toBe('Sửa');
  });

  it('never rebases a pending deletion onto a newly loaded month',async()=>{
    await mount();
    await act(async()=>tree.root.findByProps({testID:'schedule-day-'+month+'-31'}).props.onPress());
    await act(async()=>tree.root.findByProps({testID:'template-clear-day'}).props.onPress());
    (monthlyPlannerApi.month as jest.Mock).mockResolvedValue({month,version:6,replacesMonth:false,
      days:{31:{...emptyPlannerDay(),title:'Lịch mới'}}});
    await act(async()=>{
      await client.invalidateQueries({queryKey:['monthly-planner-month']});
      await new Promise(resolve=>setTimeout(resolve,10));
    });
    await act(async()=>{tree.root.findByProps({testID:'confirm-clear-day'}).props.onPress();});
    expect(monthlyPlannerApi.saveCalendars).not.toHaveBeenCalled();
    expect(tree.root.findByType(PlannerDayEditor).props.saveError).toMatch(/đã thay đổi/);
  });

  it('deletes from the shared day popup only after confirmation and preserves other days', async () => {
    (monthlyPlannerApi.saveCalendars as jest.Mock).mockImplementation(async body => {
      const saved = body.calendars.map((change: any) => ({ month: change.month, version: change.expectedVersion + 1, days: change.days, replacesMonth: false }));
      (monthlyPlannerApi.month as jest.Mock).mockResolvedValue(saved[0]);
      return { calendars: saved };
    });
    await mount('/personalize');
    await act(async () => tree.root.findByProps({ testID: `schedule-day-${month}-31` }).props.onPress());
    await act(async () => tree.root.findByProps({ testID: 'template-clear-day' }).props.onPress());
    expect(monthlyPlannerApi.saveCalendars).not.toHaveBeenCalled();
    await act(async () => { tree.root.findByProps({ testID: 'confirm-clear-day' }).props.onPress(); await new Promise(resolve => setTimeout(resolve, 0)); });
    const days = (monthlyPlannerApi.saveCalendars as jest.Mock).mock.calls[0][0].calendars[0].days;
    expect(days['31']).toEqual({ title: '', workoutTime: '', exercises: [], meals: [] });
    expect(days['2'].title).toBe('Kế hoạch Cá nhân hóa ngày 2');
    expect(tree.root.findAllByType(PlannerDayEditor)).toHaveLength(0);
  });

  it('preserves loading, empty, error+retry states on the Kho giáo án page and disables Áp dụng for Trainer', async () => {
    let resolveTemplates!: (value: unknown) => void;
    (monthlyPlannerApi.templates as jest.Mock).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveTemplates = resolve;
      })
    );
    await mount('/planner-library');
    expect(tree.root.findByProps({ accessibilityLabel: 'Đang tải kho giáo án' })).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).not.toContain('Chưa có giáo án');

    await act(async () => {
      resolveTemplates([]);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    for (let attempt = 0; attempt < 20 && !tree.root.findAllByProps({ testID: 'planner-library-empty' }).length; attempt++) {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    }
    const emptyBox = tree.root.findByProps({ testID: 'planner-library-empty' });
    const emptyStyle = StyleSheet.flatten(emptyBox.props.style);
    expect(emptyStyle.alignItems).toBe('center');
    expect(emptyStyle.justifyContent).toBe('center');
    expect(emptyStyle.flex).toBe(1);
    const emptyJson = JSON.stringify(tree.toJSON());
    expect(emptyJson).toContain('Chưa có giáo án');
    expect(emptyJson).not.toContain('Tạo giáo án để thiết kế lịch 30 ngày');
    expect(emptyJson).not.toContain('Áp dụng thay lịch kế hoạch');
    expect(tree.root.findByProps({ accessibilityLabel: 'Tạo giáo án' })).toBeTruthy();

    (monthlyPlannerApi.templates as jest.Mock).mockRejectedValueOnce(new Error('network error'));
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['monthly-planner-templates'] });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const errorJson = JSON.stringify(tree.toJSON());
    expect(errorJson).toContain('Chưa tải được giáo án.');
    expect(errorJson).not.toContain('Chưa có giáo án');
    expect(tree.root.findByProps({ label: 'Tải lại kho' })).toBeTruthy();

    await act(async () => tree.unmount());
    mockCapability = 'TRAINER';
    mockCapabilities = { hasStudentProfile: false, hasTrainerProfile: true, canCoach: true };
    (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([JSON.parse(JSON.stringify(template))]);
    await mount('/planner-library');
    expect(tree.root.findAllByProps({ label: 'Áp dụng' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'template-apply-reason-template-one' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'personal-library-context' })).toBeTruthy();
  });

  it('shows non-clickable Đang sử dụng from backend activeSelection, detects out-of-sync edits, persists across reopen, and disables with reason on selection error', async () => {
    const identicalClone = {
      ...JSON.parse(JSON.stringify(template)),
      id: 'template-clone',
      name: 'Giáo án trùng nội dung',
    };
    const activeSelection = {
      active: true,
      selectionId: 'sel-1',
      selectionVersion: 1,
      templateId: 'template-one',
      templateName: 'Giáo án chuẩn',
      templateVersion: 2,
      currentTemplateVersion: 2,
      templateKind: 'LEGACY_30_DAY',
      appliedStartDate: `${month}-01`,
      appliedEndExclusive: `${month}-31`,
      appliedTimezone: 'Asia/Ho_Chi_Minh',
      appliedAt: '2026-12-08T10:00:00Z',
      templateModifiedAfterApply: false,
      calendarModifiedAfterApply: false,
      syncStatus: 'IN_SYNC',
    };
    const activeMonth = {
      month,
      version: 8,
      replacesMonth: true,
      sourceTemplateId: 'template-one',
      days: {
        ...JSON.parse(JSON.stringify(template.days)),
        '31': { ...emptyPlannerDay(), title: 'Ngày 31 bảo toàn' },
      },
    };
    (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([JSON.parse(JSON.stringify(template)), identicalClone]);
    (monthlyPlannerApi.month as jest.Mock).mockResolvedValue(activeMonth);
    (monthlyPlannerApi.activeSelection as jest.Mock).mockResolvedValue(activeSelection);

    await mount('/planner-library');
    // Applied template shows non-interactive Đang sử dụng badge; identical clone NOT applied remains available in detail
    const badge = tree.root.findByProps({ testID: 'template-applied-template-one' });
    expect(badge.props.accessibilityRole).toBe('text');
    expect(badge.props.onPress).toBeUndefined();
    expect(badge.findByType(Text).props.children).toBe('Đang sử dụng · lịch tập');
    expect(tree.root.findAllByProps({ label: 'Áp dụng' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'template-applied-template-clone' })).toHaveLength(0);

    // Leave Kho giáo án and reopen -> still shows "Đang sử dụng" from backend activeSelection
    await act(async () => {
      router.back();
    });
    await act(async () => {
      await tree.unmount();
    });
    await mount('/planner-library');
    expect(tree.root.findByProps({ testID: 'template-applied-template-one' })).toBeTruthy();

    // If calendar is manually modified after apply, mark out-of-sync and allow re-applying
    (monthlyPlannerApi.activeSelection as jest.Mock).mockResolvedValueOnce({
      ...activeSelection,
      calendarModifiedAfterApply: true,
      syncStatus: 'CALENDAR_MODIFIED',
    });
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['monthly-planner-active-selection'] });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(tree.root.findAllByProps({ testID: 'template-applied-template-one' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'template-applied-out-of-sync-template-one' })).toBeTruthy();
    expect(tree.root.findAllByProps({ label: 'Áp dụng' })).toHaveLength(0);

    // When activeSelection fails, NEVER show "Đang sử dụng", show error alert, and disable "Áp dụng" with readable reason
    (monthlyPlannerApi.activeSelection as jest.Mock).mockRejectedValueOnce(new Error('selection fetch failed'));
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['monthly-planner-active-selection'] });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(tree.root.findAllByProps({ testID: 'template-applied-template-one' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'planner-active-selection-error' })).toBeTruthy();
    await act(async () => { tree.root.findByProps({ testID: 'template-open-template-one' }).props.onPress(); });
    expect(tree.root.findByProps({ label: 'Áp dụng' }).props.disabled).toBe(true);
  });

  it('redirects away when actor lacks both Student profile and Trainer coaching authority', async () => {
    mockCapability = 'TRAINER';
    mockCapabilities = { hasStudentProfile: false, hasTrainerProfile: true, canCoach: false };
    await mount('/planner-library');
    expect(tree.root.findAllByProps({ testID: 'planner-library-screen' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'personalization-tab' })).toBeTruthy();
  });
});
