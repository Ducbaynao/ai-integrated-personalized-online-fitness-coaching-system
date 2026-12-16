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
import { PlannerDayEditor } from '@/features/daily-diary/components/PlannerDayEditor';
import { ExercisePicker } from '@/features/exercise/ExercisePicker';
import { colors, lightSemanticColors } from '@/design-system/tokens/colors';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { getTodayInTimezone } from '@/features/daily-diary/dailyDiaryCalendar';
import { emptyPlannerDay } from '@/features/daily-diary/plannerDraft';
import { monthlyPlannerApi } from '@/services/monthlyPlannerApi';
import { coachingApi } from '@/services/coachingApi';
jest.mock('@/services/workoutScheduleApi', () => ({ workoutScheduleApi: { list: jest.fn(async () => ({items: [], totalPages: 0})) } }));
jest.mock('@/services/aiAgentApi', () => ({ aiAgentApi: { getWorkflowCapabilities: jest.fn(async () => ({datedPlannerApplyEnabled:true})), listNutritionMealPlanReferences: jest.fn(async () => []) } }));

jest.unmock('expo-router');

// Keep editable fixture days in the future, independently of the CI run date.
jest.mock('@/features/daily-diary/dailyDiaryCalendar', () => ({
  ...jest.requireActual('@/features/daily-diary/dailyDiaryCalendar'),
  getTodayInTimezone: () => '2026-12-01',
}));

let mockCapability: 'STUDENT' | 'TRAINER' = 'STUDENT';
let mockCapabilities = { hasStudentProfile: true, hasTrainerProfile: false, canCoach: false };

jest.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({
    status: 'AUTHENTICATED',
    isLoading: false,
    activeCapability: mockCapability,
    user: {
      id: 'actor-test',
      timezone: 'Asia/Ho_Chi_Minh',
      capabilities: mockCapabilities,
    },
  }),
}));

jest.mock('@/services/apiClient', () => ({
  subscribeAuthSession: () => () => {},
  getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }),
}));

jest.mock('@/services/monthlyPlannerApi', () => ({
  monthlyPlannerApi: {
    templates: jest.fn(),
    month: jest.fn(),
    activeSelection: jest.fn(),
    apply: jest.fn(),
    saveTemplate: jest.fn(),
    saveMonth: jest.fn(),
    saveCalendars: jest.fn(),
  },
}));

let mockCommandSeq = 0;

jest.mock('@/services/coachingApi', () => ({
  coachingApi: { getRelationships: jest.fn(), getSharingSummary: jest.fn() },
  createCommandKey: () => `cmd-test-key-${++mockCommandSeq}`,
}));

jest.mock('@/features/daily-diary/dailyDiaryQueries', () => ({
  dailyDiaryQueryKeys: { all: ['diary'] },
  useDiaryMonthSchedule: () => ({ data: [], isPending: false, isError: false, refetch: jest.fn() }),
}));

jest.mock('@/features/daily-diary/components/PlannerProposals', () => ({
  PlannerProposals: () => null,
}));

jest.mock('@/features/daily-diary/StudentDailyDiaryHome', () => ({
  StudentDailyDiaryHome: () => null,
}));

const mockPickerReact = React;
const mockPickerPrimitives = { Pressable, Text, View };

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
    });
    await act(async () => {
      tree = renderer.create(<ExpoRoot context={context} location={initialUrl} />);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it('offers only active students who allow workout access and searches without accents', async () => {
    mockCapabilities = { hasStudentProfile: true, hasTrainerProfile: true, canCoach: true };
    const rows = ['Đỗ An', 'Bình', 'Chi'].map((displayName, i) => ({
      id: String(i), trainerId: 'actor-test', studentId: 'student-' + i, status: 'ACTIVE', counterparty: { displayName },
    }));
    (coachingApi.getRelationships as jest.Mock).mockResolvedValue({items: rows, totalPages: 1});
    (coachingApi.getSharingSummary as jest.Mock).mockImplementation(async (id: string) => ({
      relationshipId: id, relationshipStatus: 'ACTIVE',
      items: [{dataScope: 'WORKOUT_PLAN', state: id === '2' ? 'DENIED' : 'ALLOWED', accessLevel: 'VIEW'}],
    }));
    await mount();
    act(() => tree.root.findByProps({testID: 'planner-subject'}).props.onPress());
    for (let i = 0; i < 50 && !tree.root.findAllByProps({accessibilityLabel:'Bình'}).length; i++) {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    }
    expect(tree.root.findAllByProps({accessibilityLabel:'Bình'}).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({accessibilityLabel:'Chi'})).toHaveLength(0);
    act(() => tree.root.findByProps({accessibilityLabel:'Tìm kiếm học viên'}).props.onChangeText('do an'));
    expect(tree.root.findAllByProps({accessibilityLabel:'Đỗ An'}).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({accessibilityLabel:'Bình'})).toHaveLength(0);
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
      // Pressing "Xác nhận" while minute is still coasting must wait for minute to settle before closing!
      await act(async () => {
        tree.root.findByProps({ testID: 'confirm-time-picker' }).props.onPress();
      });
      expect(tree.root.findByProps({ testID: 'template-time-overlay' })).toBeTruthy();
    }
    await act(async () => {
      minuteScroll.props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { y: minute * 44 } } });
    });
  };


  it('creates a dated draft and includes the last selected day across years', async () => {
    await startEmptyTemplateWithPersonalDraft();
    await act(async () => { tree.root.findByProps({ label: 'Khoảng ngày' }).props.onPress(); });
    expect(tree.root.findByProps({testID: 'planner-dated-calendar'})).toBeTruthy();
    await act(async () => { tree.root.findByProps({label: 'Đến 30/12/2026'}).props.onPress(); });
    const end = tree.root.findByProps({title: 'Ngày kết thúc'});
    await act(async () => { end.props.onConfirm('2027-01-02'); });
    expect(tree.root.findByProps({label: 'Đến 02/01/2027'})).toBeTruthy();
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
    expect(dayPopupHeaders).toEqual(['Ngày 5']);
    const popupJson = JSON.stringify(tree.toJSON());
    expect(popupJson).not.toContain('Tên kế hoạch');
    expect(popupJson).not.toContain('Giờ tập (HH:mm)');
    expect(popupJson).not.toContain('Kiểm tra nội dung');
    expect(popupJson).toContain('Chưa có hoạt động nào trong ngày này.');
    // Empty day has NO header delete button
    expect(tree.root.findAllByProps({ testID: 'template-clear-day' })).toHaveLength(0);
    // Bottom "Đóng", "Xong", and "Bỏ bản soạn ngày này" removed; X close kept; single "Thêm" replaces split add buttons
    expect(tree.root.findAllByProps({ label: 'Đóng' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ label: 'Xong' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ label: 'Bỏ bản soạn ngày này' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'gymstar-sheet-close' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'template-add-item' })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: 'template-add-exercise' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'template-add-meal' })).toHaveLength(0);

    // Canceling "Thêm" menu by tapping "Thêm" again (toggle), with no "Hủy" button inside menu
    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-item' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'template-add-choice-exercise' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'template-add-choice-meal' })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: 'cancel-add-menu' })).toHaveLength(0);
    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-item' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'template-add-menu' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'template-timeline-empty' })).toBeTruthy();

    // Tapping "Bài tập" opens the floating form modal (dark backdrop + single-Modal overlay, not inline inside timeline)
    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-item' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-choice-exercise' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'template-exercise-source-menu' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'new-exercise-source-tag' })).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).not.toContain('Tự nhập');
    expect(tree.root.findByProps({ testID: 'template-item-modal' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'template-item-modal-backdrop' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'confirm-item-form', label: 'Thêm' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'form-exercise-pick-catalog', label: 'Thư viện' })).toBeTruthy();
    expect(tree.root.findAllByType(Modal)).toHaveLength(1);

    // Compact segmented control for lần / giây (>=44x44 touch targets) with blank placeholders on specs
    const segmented = tree.root.findByProps({ testID: 'exercise-kind-segmented' });
    expect(segmented).toBeTruthy();
    const repsBtn = tree.root.findByProps({ testID: 'exercise-kind-reps' });
    const secBtn = tree.root.findByProps({ testID: 'exercise-kind-seconds' });
    expect(StyleSheet.flatten(repsBtn.props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(StyleSheet.flatten(secBtn.props.style).minHeight).toBeGreaterThanOrEqual(44);

    expect(findTextInput('Hiệp bài tập').props.placeholder).toBe('');
    expect(findTextInput('Số lần bài tập').props.placeholder).toBe('');
    expect(findTextInput('Tạ bài tập').props.placeholder).toBe('');

    // Picking catalog via "Thư viện" stays in the same Modal, canceling returns preserving form draft, renaming clears catalog ID, and X/backdrop/Back discards floating form
    await act(async () => {
      changeTextField('Tên bài tập trong form', 'Bài nháp giữ lại');
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'form-exercise-pick-catalog' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'template-catalog-overlay' })).toBeTruthy();
    expect(tree.root.findByType(ExercisePicker).props.instantSelect).toBe(true);
    await act(async () => {
      tree.root.findByProps({ testID: 'mock-cancel-catalog-exercise' }).props.onPress();
    });
    expect(findTextInput('Tên bài tập trong form').props.value).toBe('Bài nháp giữ lại');

    await act(async () => {
      tree.root.findByProps({ testID: 'form-exercise-pick-catalog' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'mock-pick-catalog-exercise' }).props.onPress();
    });
    expect(JSON.stringify(tree.toJSON())).toContain('Squat thư viện');
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Nhập bài tập thủ công' }).props.onPress(); });
    expect(findTextInput('Tên bài tập trong form').props.value).toBe('');
    await act(async () => {
      changeTextField('Tên bài tập trong form', 'Squat tự đổi tên');
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'template-item-modal-backdrop' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'template-item-modal' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'template-timeline-empty' })).toBeTruthy();

    // Add catalog exercise: open floating form -> pick catalog -> open time picker ("Xác nhận" waits for coasting to settle!) -> add with optional blank specs
    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-item' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-choice-exercise' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'form-exercise-pick-catalog' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'mock-pick-catalog-exercise' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'form-time-trigger' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'time-hour-selection-band' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'confirm-time-picker' })).toBeTruthy();
    for (const scroll of tree.root.findByProps({testID:'template-time-overlay'}).findAllByType(ScrollView)) {
      expect(scroll.findAllByProps({testID:'confirm-time-picker'}).length).toBe(0);
    }
    expect(tree.root.findAllByProps({ label: 'Hủy' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ label: 'Xóa giờ' })).toHaveLength(0);

    await scrollWheelTo(8, 37, true);
    expect(tree.root.findAllByProps({ testID: 'template-time-overlay' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'template-item-modal' })).toBeTruthy();

    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-item-form' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'template-item-modal' })).toHaveLength(0);
    const catalogId = tree.root.findByType(PlannerDayEditor).props.draft.exercises[0].itemId!;
    expect(catalogId).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: `edit-item-${catalogId}` })).toHaveLength(0);
    expect(tree.root.findByType(PlannerDayEditor).props.draft.exercises[0]).toEqual(
      expect.objectContaining({ id: '11111111-1111-1111-1111-111111111111', source: 'CATALOG', sets: '', count: '', load: '', time: '08:37' })
    );

    // Tapping anywhere on timeline card opens detail floating modal ("Chi tiết bài tập" / "Lưu thay đổi")
    await act(async () => {
      tree.root.findByProps({ testID: `timeline-card-${catalogId}` }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'confirm-item-form', label: 'Lưu thay đổi' })).toBeTruthy();
    await act(async () => {
      changeTextField('Hiệp bài tập', '0');
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-item-form' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'item-form-error' })).toBeTruthy();
    await act(async () => {
      changeTextField('Hiệp bài tập', '4');
    });
    await act(async () => {
      changeTextField('Số lần bài tập', '10');
    });

    // Reopening time picker scrolls to saved 08:37, and tapping "Xác nhận" on own time 08:37 succeeds
    await act(async () => {
      tree.root.findByProps({ testID: 'form-time-trigger' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'time-hour-column' }).props.contentOffset.y).toBe(8 * 44);
    expect(tree.root.findByProps({ testID: 'time-minute-column' }).props.contentOffset.y).toBe(37 * 44);
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-time-picker' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'template-time-overlay' })).toHaveLength(0);
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-item-form' }).props.onPress();
    });

    // Add meal at 08:37 -> conflict blocks "Xác nhận" and keeps time picker open; scrolling to 09:00 and tapping "X" keeps 09:00!
    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-item' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-choice-meal' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'form-meal-suggestion-3' }).props.onPress();
    });
    await act(async () => {
      changeTextField('Món ăn dự kiến trong form', 'Sữa chua');
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'form-time-trigger' }).props.onPress();
    });
    await scrollWheelTo(8, 37);
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-time-picker' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'time-picker-conflict' }).props.children).toContain('Squat thư viện');
    expect(tree.root.findByProps({ testID: 'template-time-overlay' })).toBeTruthy();

    await scrollWheelTo(9, 0);
    expect(tree.root.findAllByProps({ testID: 'time-picker-conflict' })).toHaveLength(0);
    await act(async () => {
      tree.root.findByProps({ testID: 'template-time-close' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-item-form' }).props.onPress();
    });
    const snackMealId = tree.root.findByType(PlannerDayEditor).props.draft.meals[0].itemId!;

    // Add earlier meal 07:00
    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-item' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-choice-meal' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'form-meal-suggestion-0' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Xóa món 1' }).props.onPress();
    });
    await act(async () => {
      const add = tree.root.findByProps({ label: '+ Thêm món ăn' });
      add.props.onPress();
      add.props.onPress();
      add.props.onPress();
    });
    await act(async () => {
      changeTextField('Tên món 2', 'Sữa');
      changeTextField('Tên món 3', 'Chuối');
      tree.root.findByProps({ accessibilityLabel: 'Xóa món 2' }).props.onPress();
    });
    expect(findTextInput('Tên món 2').props.value).toBe('Chuối');
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Xóa món 2' }).props.onPress();
      changeTextField('Món ăn dự kiến trong form', 'Cháo yến mạch');
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'form-time-trigger' }).props.onPress();
    });
    await scrollWheelTo(7, 0);
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-time-picker' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-item-form' }).props.onPress();
    });
    const morningMealId = tree.root.findByType(PlannerDayEditor).props.draft.meals[1].itemId!;

    // Add TWO untimed exercises while drafting (one using segmented control "giây")
    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-item' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-choice-exercise' }).props.onPress();
    });
    await act(async () => {
      changeTextField('Tên bài tập trong form', 'Nhảy dây khởi động');
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'exercise-kind-seconds' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-item-form' }).props.onPress();
    });
    const customId = tree.root.findByType(PlannerDayEditor).props.draft.exercises[1].itemId!;
    expect(tree.root.findByType(PlannerDayEditor).props.draft.exercises[1].kind).toBe('seconds');

    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-item' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-choice-exercise' }).props.onPress();
    });
    await act(async () => {
      changeTextField('Tên bài tập trong form', 'Giãn cơ cuối buổi');
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-item-form' }).props.onPress();
    });
    const secondUntimedId = tree.root.findByType(PlannerDayEditor).props.draft.exercises[2].itemId!;

    const getTimelineOrder = () =>
      tree.root
        .findAll((node) => node.type === View && typeof node.props.testID === 'string' && node.props.testID.startsWith('timeline-row-'))
        .map((node) => String(node.props.testID).replace('timeline-row-', ''));
    expect(getTimelineOrder()).toEqual([morningMealId, catalogId, snackMealId, customId, secondUntimedId]);

    // Untimed item immediately highlights missing time without requiring any "Xong" button
    expect(tree.root.findByProps({ testID: `item-error-${customId}` }).props.children).toBe('Chọn giờ cho bài tập.');

    // Tapping remove button on secondUntimedId deletes it WITHOUT opening floating detail modal!
    await act(async () => {
      tree.root.findByProps({ testID: `remove-item-${secondUntimedId}` }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'template-item-modal' })).toHaveLength(0);

    // Open customId by tapping its card (verifying kind='seconds' is preserved), set 20:15, confirm
    await act(async () => {
      tree.root.findByProps({ testID: `timeline-card-${customId}` }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'exercise-kind-seconds' }).props.accessibilityState.selected).toBe(true);
    await act(async () => {
      tree.root.findByProps({ testID: 'form-time-trigger' }).props.onPress();
    });
    await scrollWheelTo(20, 15);
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-time-picker' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-item-form' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: `timeline-time-${customId}` }).props.children).toBe('20:15');

    // Open customId card, edit name, then press Back (onRequestClose) -> unconfirmed edit is discarded!
    await act(async () => {
      tree.root.findByProps({ testID: `timeline-card-${customId}` }).props.onPress();
    });
    await act(async () => {
      changeTextField('Tên bài tập trong form', 'Tên nháp bị hủy');
    });
    await act(async () => {
      tree.root.findByType(Modal).props.onRequestClose();
    });
    expect(tree.root.findAllByProps({ testID: 'template-item-modal' })).toHaveLength(0);
    expect(tree.root.findByType(PlannerDayEditor).props.draft.exercises[1].name).toBe('Nhảy dây khởi động');

    // Open catalogId by tapping card -> change time 08:37 -> 18:00 & rename -> turns CUSTOM & strips UUID
    await act(async () => {
      tree.root.findByProps({ testID: `timeline-card-${catalogId}` }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'form-time-trigger' }).props.onPress();
    });
    await scrollWheelTo(18, 0);
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-time-picker' }).props.onPress();
    });
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Nhập bài tập thủ công' }).props.onPress(); });
    await act(async () => {
      changeTextField('Tên bài tập trong form', 'Squat tự do');
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-item-form' }).props.onPress();
    });
    expect(getTimelineOrder()).toEqual([morningMealId, snackMealId, catalogId, customId]);

    // Edit snack meal via card tap & delete morning meal via remove button
    await act(async () => {
      tree.root.findByProps({ testID: `timeline-card-${snackMealId}` }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: `edit-item-${snackMealId}` })).toHaveLength(0);
    await act(async () => {
      changeTextField('Món ăn dự kiến trong form', 'Sữa chua Hy Lạp');
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'confirm-item-form' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: `remove-item-${morningMealId}` }).props.onPress();
    });
    expect(getTimelineOrder()).toEqual([snackMealId, catalogId, customId]);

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

    // Reopening planned day shows renamed exercise (now CUSTOM with empty id), optional specs exercise & edited meal
    await act(async () => {
      tree.root.findByProps({ testID: 'template-day-5' }).props.onPress();
    });
    const reopened = tree.root.findByType(PlannerDayEditor).props.draft;
    expect(reopened.exercises).toHaveLength(2);
    expect(reopened.exercises[0]).toEqual(
      expect.objectContaining({ id: '', name: 'Squat tự do', source: 'CUSTOM', time: '18:00', load: '', itemId: catalogId })
    );
    expect(reopened.exercises[1]).toEqual(
      expect.objectContaining({ id: '', name: 'Nhảy dây khởi động', source: 'CUSTOM', kind: 'seconds', sets: '', count: '', load: '', time: '20:15', itemId: customId })
    );
    expect(reopened.meals).toEqual([
      expect.objectContaining({ name: 'Bữa phụ', food: 'Sữa chua Hy Lạp', time: '09:00', kcal: '', itemId: snackMealId }),
    ]);

    // Canceling a floating form edit preserves previously confirmed items; closing day X keeps them
    await act(async () => {
      tree.root.findByProps({ testID: `timeline-card-${catalogId}` }).props.onPress();
    });
    await act(async () => {
      changeTextField('Tên bài tập trong form', 'Hủy đổi tên');
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'template-item-modal-close' }).props.onPress();
    });
    expect(tree.root.findByType(PlannerDayEditor).props.draft.exercises[0].name).toBe('Squat tự do');

    // Planned day header shows red trash icon + "Xóa" button (>=44x44) next to X; tapping opens centered floating confirmation dialog inside the single Modal while dimming/blocking behind it; canceling via backdrop, Back, or "Giữ lại" preserves data and keeps day popup open; confirming "Xóa" clears all items & red cell while keeping popup open without calling API
    const clearBtn = tree.root.findByProps({ testID: 'template-clear-day' });
    expect(clearBtn.props.accessibilityLabel).toBe('Xóa toàn bộ kế hoạch ngày 5');
    expect(StyleSheet.flatten(clearBtn.props.style).minWidth).toBeGreaterThanOrEqual(44);
    expect(StyleSheet.flatten(clearBtn.props.style).minHeight).toBeGreaterThanOrEqual(44);
    const clearBtnText = clearBtn.findByType(Text);
    expect(clearBtnText.props.children).toBe('Xóa');
    expect(StyleSheet.flatten(clearBtnText.props.style).color).toBe(lightSemanticColors.dangerText);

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
    // Saving a new plan on day 7 with name-only exercise + selected time 07:45 keeps sets/count/load blank and only calls saveTemplate on "Lưu giáo án"
    await act(async () => {
      tree.root.findByProps({ testID: 'template-day-7' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-item' }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'template-add-choice-exercise' }).props.onPress();
    });
    await act(async () => {
      changeTextField('Tên bài tập trong form', 'Chạy bộ ngoài trời');
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'form-time-trigger' }).props.onPress();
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
          exercises: [{ id: '', name: 'Chạy bộ ngoài trời', sets: '', kind: 'reps', count: '', load: '', time: '07:45', source: 'CUSTOM', itemId: day7Id, order: 0 }],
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
            exercises: [expect.objectContaining({ id: '', name: 'Chạy bộ ngoài trời', source: 'CUSTOM', sets: '', count: '', load: '', time: '07:45', itemId: day7Id })],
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
    await act(async () => { tree.root.findByProps({ label: 'Lưu kế hoạch' }).props.onPress(); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(tree.root.findByType(PlannerDayEditor)).toBeTruthy();
    const first = save.mock.calls[0][0];
    expect(first.calendars[0]).toMatchObject({ month, expectedVersion: 5, days: { '31': planned } });
    await act(async () => { tree.root.findByProps({ label: 'Lưu kế hoạch' }).props.onPress(); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(save.mock.calls[1][0]).toEqual(first);
    expect(tree.root.findAllByType(PlannerDayEditor)).toHaveLength(0);
    expect(monthlyPlannerApi.saveTemplate).not.toHaveBeenCalled();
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
