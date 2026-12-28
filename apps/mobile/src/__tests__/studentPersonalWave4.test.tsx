import React from 'react';
import renderer from 'react-test-renderer';
import { Text } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import * as Picker from 'expo-image-picker';
import SettingsScreen from '@/features/settings/SettingsScreen';
import { StudentPersonalScreen } from '@/features/student/StudentPersonalScreen';
import { StudentProfileFooterHub } from '@/features/daily-diary/StudentProfileFooterHub';
import { useAuth } from '@/features/auth/AuthContext';
import { ApiError, invalidateAuthSession, request } from '@/services/apiClient';
import { userAvatarApi } from '@/services/userProfileMediaApi';
const mockPush = jest.fn();
const mockReact = React;
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }), useFocusEffect: jest.fn() }));
jest.mock('@tanstack/react-query', () => ({ ...jest.requireActual('@tanstack/react-query'), useQuery: jest.fn() }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/services/apiClient', () => ({ ...jest.requireActual('@/services/apiClient'), request: jest.fn(), downloadAuthenticated: jest.fn() }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
// Body mutation/scoping is covered separately in gymstarBodyScope and MetricRuler regressions.
jest.mock('@/features/measurements/BodyMap', () => ({ BodyMap: () => null }));
jest.mock('@/design-system/components/AppIcon', () => ({ AppIcon: () => null }));
jest.mock('@/components/CapabilitySwitcher', () => ({ CapabilitySwitcher: () => null }));
jest.mock('@/components/ui/DateInputField', () => ({ DateInputField: (props: unknown) => mockReact.createElement('DateInputField', props as object) }));
const refetch = jest.fn().mockResolvedValue({});
const refreshUser = jest.fn().mockResolvedValue({});
const logout = jest.fn().mockResolvedValue(undefined);
let tree: renderer.ReactTestRenderer;
const act = renderer.act;
const profile = { dateOfBirth: '2000-01-02', trainingExperienceMonths: 18.25 };
function mount() { act(() => { tree = renderer.create(<StudentPersonalScreen />); }); return tree.root; }
describe('personal modal and retained hub', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({ activeCapability: 'STUDENT', user: { id: 'student-a', displayName: 'Ngọc Anh', capabilities: { hasStudentProfile: true } }, refreshUser, logout });
    (useQuery as jest.Mock).mockImplementation(({ queryKey }) => queryKey[0] === 'personal-profile' ? { data: profile, refetch } : { data: { title: 'Mục tiêu thật', status: 'PAUSED' }, refetch });
  });
  afterEach(() => act(() => tree?.unmount()));
  it('prefills server values, keeps months and cancelling discards the local draft without a request', () => {
    const root = mount();
    act(() => root.findByProps({ testID: 'personal-edit' }).props.onPress());
    expect(root.findByProps({ testID: 'personal-name' }).props.value).toBe('Ngọc Anh');
    expect(root.findByProps({ testID: 'personal-months' }).props.value).toBe('6.25');
    expect(root.findByProps({ testID: 'personal-years' }).props.value).toBe('1');
    expect(root.findByProps({ testID: 'personal-dob' }).props.value).toBe('2000-01-02');
    act(() => root.findByProps({ testID: 'personal-months' }).props.onChangeText('99'));
    act(() => root.findByProps({ testID: 'personal-cancel' }).props.onPress());
    expect(request).not.toHaveBeenCalled();
    act(() => root.findByProps({ testID: 'personal-edit' }).props.onPress());
    expect(root.findByProps({ testID: 'personal-months' }).props.value).toBe('6.25');
    expect(root.findByProps({ testID: 'personal-years' }).props.value).toBe('1');
  });
  it('shares onboarding presets, validates remaining months and saves total months independently of level', async () => {
    const root = mount();
    const find = (id: string) => root.findByProps({ testID: 'personal-' + id }).props;
    const tap = (id: string) => act(() => { find(id).onPress(); });
    tap('edit');
    tap('months-0');
    expect(find('level-BEGINNER').accessibilityState.selected).toBe(true);
    tap('level-INTERMEDIATE');
    expect(find('years').value).toBe('');
    tap('months-24');
    expect(find('years').value).toBe('2');
    expect(find('months').value).toBe('0');
    expect(find('level-INTERMEDIATE').accessibilityState.selected).toBe(true);
    act(() => find('months').onChangeText('12'));
    tap('save');
    expect(find('save-error').children).toMatch(/11/);
    expect(request).not.toHaveBeenCalled();
    act(() => find('months').onChangeText('6'));
    (request as jest.Mock).mockResolvedValueOnce({ ...profile, trainingExperienceMonths: 30 });
    await act(async () => find('save').onPress());
    expect(request).toHaveBeenCalledWith('/student-profiles/me', expect.objectContaining({
      body: expect.objectContaining({ trainingExperienceMonths: 30 }),
    }));
  });
  it('retains the draft on error and retries the identical pending body with a synchronous submit lock', async () => {
    const root = mount(); act(() => root.findByProps({ testID: 'personal-edit' }).props.onPress());
    act(() => root.findByProps({ testID: 'personal-months' }).props.onChangeText('7'));
    (request as jest.Mock).mockRejectedValueOnce(new ApiError(500, 'failed'));
    await act(async () => {
      const save = root.findByProps({ testID: 'personal-save' }).props.onPress;
      await Promise.all([save(), save()]);
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(root.findByProps({ testID: 'personal-months' }).props.value).toBe('7');
    expect(root.findByProps({ testID: 'personal-save-error' })).toBeTruthy();
    (request as jest.Mock).mockResolvedValueOnce({ ...profile, trainingExperienceMonths: 19 });
    await act(async () => root.findByProps({ testID: 'personal-save' }).props.onPress());
    expect((request as jest.Mock).mock.calls[0][1].body).toBe((request as jest.Mock).mock.calls[1][1].body);
    expect(root.findAllByProps({ testID: 'personal-editor' })).toHaveLength(0);
  });
  it.each([['Nữ', 'FEMALE'], ['Không muốn tiết lộ', 'PREFER_NOT_TO_SAY']])('saves only the selected gender (%s)', async (label, gender) => {
    (request as jest.Mock).mockResolvedValueOnce({ ...profile, gender });
    const root = mount();
    act(() => root.findByProps({ testID: 'personal-edit' }).props.onPress());
    const options = root.findAll(node => node.props.accessibilityLabel?.startsWith('Giới tính: '));
    expect([...new Set(options.map(option => option.props.accessibilityLabel))]).toEqual([
      'Giới tính: Nam', 'Giới tính: Nữ', 'Giới tính: Không muốn tiết lộ',
    ]);
    act(() => root.findByProps({ accessibilityLabel: 'Giới tính: ' + label, accessibilityRole: 'radio' }).props.onPress());
    await act(async () => { await root.findByProps({ testID: 'personal-save' }).props.onPress(); });
    expect(request).toHaveBeenCalledWith('/student-profiles/me', expect.objectContaining({ method: 'PATCH', body: { gender } }));
    expect((request as jest.Mock).mock.calls).toHaveLength(1);
  });
  it('removes legacy functional hub from StudentPersonalScreen and keeps one editor', () => {
    const root = mount();
    expect(root.findAllByProps({testID:'personal-coaching'})).toHaveLength(0);
    expect(root.findAllByProps({testID:'personal-goals'})).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).not.toMatch(/Ảnh tiến độ|Thêm ảnh/);
    expect(request).not.toHaveBeenCalled();
    expect(JSON.stringify((useQuery as jest.Mock).mock.calls)).not.toMatch(/progress.?photo/i);
    expect(root.findAllByProps({ testID: 'student-profile-hub' })).toHaveLength(0);
    for (const entry of ['workout-plans', 'workout-schedule', 'workout-current', 'workout-history', 'goals', 'nutrition', 'measurements', 'progress', 'coaching', 'attention', 'notifications', 'push']) {
      expect(root.findAllByProps({ testID: 'profile-nav-' + entry })).toHaveLength(0);
    }
    expect(root.findAllByProps({ testID: 'personal-details' })).toHaveLength(0);
    act(() => root.findByProps({ testID: 'personal-edit' }).props.onPress());
    expect(root.findAllByProps({ testID: 'personal-details' })).toHaveLength(0);
    expect(root.findAllByProps({ testID: 'personal-zalo' })).toHaveLength(0);
    act(() => root.findByProps({ testID: 'personal-cancel' }).props.onPress());
    expect(mockPush).not.toHaveBeenCalled();
    expect(root.findAllByProps({ testID: 'logout-button' })).toHaveLength(0);
    act(() => root.findByProps({ testID: 'profile-settings' }).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/settings');
  });
  it('cancels logout without changing the session and prevents simultaneous logout calls', async () => {
    act(() => { tree = renderer.create(<SettingsScreen />); });
    const root = tree.root;
    act(() => root.findByProps({ testID: 'logout-button' }).props.onPress());
    act(() => root.findByProps({ testID: 'logout-cancel-button' }).props.onPress());
    expect(logout).not.toHaveBeenCalled();
    let complete!: () => void;
    logout.mockImplementationOnce(() => new Promise<void>(resolve => { complete = resolve; }));
    act(() => root.findByProps({ testID: 'logout-button' }).props.onPress());
    await act(async () => {
      const confirm = root.findByProps({ testID: 'logout-confirm-button' }).props.onPress;
      const first = confirm(); const second = confirm();
      invalidateAuthSession(); complete(); await Promise.all([first, second]);
    });
    expect(logout).toHaveBeenCalledTimes(1);
    let hubTree!: renderer.ReactTestRenderer;
    act(() => { hubTree = renderer.create(<StudentProfileFooterHub />); });
    expect(hubTree.root.findByProps({ testID: 'logout-button' })).toBeTruthy();
    act(() => hubTree.unmount());
  });

  it('shows the profile without requesting or displaying social links', () => {
    const root = mount();
    expect(root.findAllByType(Text).map(node => node.props.children)).toEqual(expect.arrayContaining(['Ngọc Anh', 'NA']));
    expect(root.findAllByProps({ testID: 'personal-edit-social' })).toHaveLength(0);
    expect(root.findAllByProps({ testID: 'personal-social-zalo' })).toHaveLength(0);
    expect((useQuery as jest.Mock).mock.calls.some(([options]) => options.queryKey[0] === 'personal-social-links')).toBe(false);
  });

  it('picks and uploads an avatar image when saving the profile editor', async () => {
    const uploadSpy = jest.spyOn(userAvatarApi, 'uploadAvatar').mockResolvedValueOnce({
      mediaId: 'media-1',
      contentType: 'image/png',
      sizeBytes: 1200,
      updatedAt: '2026-12-05T00:00:00Z',
    });
    (Picker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/avatar.png', fileName: 'avatar.png', mimeType: 'image/png', fileSize: 1200 }],
    });

    const root = mount();
    act(() => root.findByProps({ testID: 'personal-edit' }).props.onPress());
    act(() => root.findByProps({ testID: 'personal-avatar-menu' }).props.onPress());
    await act(async () => { await root.findByProps({ testID: 'personal-avatar-pick' }).props.onPress(); });
    await act(async () => { await root.findByProps({ testID: 'personal-save' }).props.onPress(); });

    expect(uploadSpy).toHaveBeenCalledWith(
      expect.objectContaining({ uri: 'file:///cache/avatar.png', mime: 'image/png', name: 'avatar.png' }),
      expect.any(Function),
    );
    uploadSpy.mockRestore();
  });

  it('does not send a trainer with a personal profile to the student hub', () => {
    (useAuth as jest.Mock).mockReturnValue({ activeCapability: 'STUDENT', sessionCapability: 'TRAINER',
      user: { id: 'trainer', capabilities: { hasStudentProfile: true, hasTrainerProfile: true, canCoach: true } },
      refreshUser, logout });
    const root = mount();
    expect(root.findAllByProps({ testID: 'personal-coaching' })).toHaveLength(0);
    act(() => root.findByProps({ testID: 'personal-edit' }).props.onPress());
    expect(root.findAllByProps({ testID: 'personal-details' })).toHaveLength(0);
  });

  it('offers activation without fetching a missing personal profile or exposing goals', () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'trainer-a', displayName: 'An', capabilities: { hasStudentProfile: false, hasTrainerProfile: true, canCoach: true } },
      refreshUser, logout,
    });
    const personalFetch = jest.fn();
    (useQuery as jest.Mock).mockImplementation(({ queryKey, enabled }) => {
      if (['personal-profile', 'personal-current-goal'].includes(queryKey[0])) {
        expect(enabled).toBe(false);
        return { isPending: true, refetch: personalFetch };
      }
      if (queryKey[0] === 'personal-trainer-profile') return {data: {bio: 'Đã lưu', verificationStatus: 'VERIFIED', activityStatus: 'ACTIVE', coachingEligibility: {eligible: true}}, refetch};
      return { refetch };
    });
    const root = mount();
    expect(root.findAllByProps({ testID: 'personal-goals' })).toHaveLength(0);
    expect(personalFetch).not.toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).not.toMatch(/Ảnh tiến độ|Thêm ảnh/);
    expect(request).not.toHaveBeenCalled();
    expect(JSON.stringify((useQuery as jest.Mock).mock.calls)).not.toMatch(/progress.?photo/i);
    act(() => root.findByProps({testID: 'personal-coach-toggle'}).props.onPress());
    act(() => root.findByProps({testID: 'personal-edit-coach'}).props.onPress());
    expect(root.findAllByProps({ testID: 'personal-details' })).toHaveLength(0);
    expect(root.findByProps({accessibilityLabel: 'Giới thiệu nghề nghiệp'}).props.value).toBe('Đã lưu');
    expect(root.findAllByProps({testID: 'personal-editor-goals'})).toHaveLength(0);
    act(() => root.findByProps({ testID: 'complete-personal-profile' }).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/(onboarding)/student');
  });

  it('expands the invitation before opening the application', () => {
    const root = mount();
    const toggle = () => root.findByProps({testID: 'personal-activate-trainer'});
    expect(toggle().props.accessibilityState.expanded).toBe(false);
    expect(root.findAllByProps({testID:'personal-register-coach'})).toHaveLength(0);
    act(() => toggle().props.onPress());
    expect(toggle().props.accessibilityState.expanded).toBe(true);
    expect(mockPush).not.toHaveBeenCalled();
    act(() => root.findByProps({testID: 'personal-register-coach'}).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/coach-application');
  });

  it.each([
    ['PENDING', 'ACTIVE', 'Chờ xét duyệt', '/coach-application'],
    ['REJECTED', 'ACTIVE', 'Bị từ chối', '/coach-application'],
    ['NOT_SUBMITTED', 'INACTIVE', 'Tiếp tục', '/coach-application'],
    ['SUSPENDED', 'ACTIVE', 'Tạm ngưng', '/trainer-profile'],
    ['VERIFIED', 'SUSPENDED', 'Tạm ngưng', '/trainer-profile'],
    ['VERIFIED', 'INACTIVE', 'Chưa hoạt động', '/trainer-profile'],
    ['VERIFIED', 'ACTIVE', 'Chưa thể huấn luyện', '/trainer-profile'],
  ])('renders %s and %s inside the profile', (verificationStatus, activityStatus, caption, path) => {
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'student-a',
        displayName: 'Ngọc Anh',
        capabilities: { hasStudentProfile: true, hasTrainerProfile: true, canCoach: verificationStatus === 'VERIFIED' },
      },
      refreshUser, logout,
    });
    (useQuery as jest.Mock).mockImplementation(({ queryKey }) => {
      if (queryKey[0] === 'personal-profile') return { data: profile, refetch };
      if (queryKey[0] === 'personal-trainer-profile') {
        return { data: { verificationStatus, activityStatus, coachingEligibility: {eligible: false} }, refetch };
      }
      return { data: { title: 'Mục tiêu thật', status: 'ACTIVE' }, refetch };
    });
    const root = mount();
    const card = root.findByProps({ testID: 'personal-trainer-application' });
    expect(card.props.accessibilityLabel).toContain(caption);
    expect(root.findAllByProps({accessibilityLabel: 'Nhận học viên mới'})).toHaveLength(0);
    act(() => card.props.onPress());
    expect(mockPush).toHaveBeenLastCalledWith(path);

    const texts = root.findAllByType(Text).map(n => n.props.children);
    expect(texts).not.toContain('HÀNH TRÌNH CỦA BẠN');
    expect(texts).not.toContain('Học viên · Nhịp tập');
    expect(texts).not.toContain('Thêm liên kết của bạn trong Chỉnh sửa');
    expect(texts).toContain('Học viên');
  });
});
