import React from 'react';
import renderer from 'react-test-renderer';
import { useQuery } from '@tanstack/react-query';
import { StudentPersonalScreen } from '@/features/student/StudentPersonalScreen';
import { StudentProfileFooterHub } from '@/features/daily-diary/StudentProfileFooterHub';
import { useAuth } from '@/features/auth/AuthContext';
import { ApiError, invalidateAuthSession, request } from '@/services/apiClient';
const mockPush = jest.fn();
const mockReact = React;
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }), useFocusEffect: jest.fn() }));
jest.mock('@tanstack/react-query', () => ({ ...jest.requireActual('@tanstack/react-query'), useQuery: jest.fn() }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/services/apiClient', () => ({ ...jest.requireActual('@/services/apiClient'), request: jest.fn() }));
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
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'student-a', displayName: 'Ngọc Anh', capabilities: { hasStudentProfile: true } }, refreshUser, logout });
    (useQuery as jest.Mock).mockImplementation(({ queryKey }) => queryKey[0] === 'personal-profile' ? { data: profile, refetch } : { data: { title: 'Mục tiêu thật', status: 'PAUSED' }, refetch });
  });
  afterEach(() => act(() => tree?.unmount()));
  it('prefills server values, keeps months and cancelling discards the local draft without a request', () => {
    const root = mount();
    expect(root.findByProps({ testID: 'personal-experience' }).props.children).toBe('18.25 tháng');
    act(() => root.findByProps({ testID: 'personal-edit' }).props.onPress());
    expect(root.findByProps({ testID: 'personal-name' }).props.value).toBe('Ngọc Anh');
    expect(root.findByProps({ testID: 'personal-dob' }).props.value).toBe('2000-01-02');
    act(() => root.findByProps({ testID: 'personal-months' }).props.onChangeText('99'));
    act(() => root.findByProps({ testID: 'personal-cancel' }).props.onPress());
    expect(request).not.toHaveBeenCalled();
    act(() => root.findByProps({ testID: 'personal-edit' }).props.onPress());
    expect(root.findByProps({ testID: 'personal-months' }).props.value).toBe('18.25');
  });
  it('retains the draft on error and retries the identical pending body with a synchronous submit lock', async () => {
    const root = mount(); act(() => root.findByProps({ testID: 'personal-edit' }).props.onPress());
    act(() => root.findByProps({ testID: 'personal-months' }).props.onChangeText('19.5'));
    (request as jest.Mock).mockRejectedValueOnce(new ApiError(500, 'failed'));
    await act(async () => {
      const save = root.findByProps({ testID: 'personal-save' }).props.onPress;
      await Promise.all([save(), save()]);
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(root.findByProps({ testID: 'personal-months' }).props.value).toBe('19.5');
    expect(root.findByProps({ testID: 'personal-save-error' })).toBeTruthy();
    (request as jest.Mock).mockResolvedValueOnce({ ...profile, trainingExperienceMonths: 19.5 });
    await act(async () => root.findByProps({ testID: 'personal-save' }).props.onPress());
    expect((request as jest.Mock).mock.calls[0][1].body).toBe((request as jest.Mock).mock.calls[1][1].body);
    expect(root.findAllByProps({ testID: 'personal-editor' })).toHaveLength(0);
  });
  it('updates gender through the existing Student profile PATCH without replacing other profile fields', async () => {
    (request as jest.Mock).mockResolvedValueOnce({ ...profile, gender: 'FEMALE' });
    const root = mount();
    act(() => root.findByProps({ testID: 'personal-edit' }).props.onPress());
    act(() => root.findByProps({ accessibilityLabel: 'Giới tính: Nữ', accessibilityRole: 'radio' }).props.onPress());
    await act(async () => { await root.findByProps({ testID: 'personal-save' }).props.onPress(); });
    expect(request).toHaveBeenCalledWith('/student-profiles/me', expect.objectContaining({ method: 'PATCH', body: { gender: 'FEMALE' } }));
    expect((request as jest.Mock).mock.calls).toHaveLength(1);
  });
  it('removes legacy functional hub from StudentPersonalScreen while keeping Goal lifecycle and contextual profile details reachable', () => {
    const root = mount();
    act(() => root.findByProps({ testID: 'personal-goals' }).props.onPress());
    expect(mockPush).toHaveBeenLastCalledWith('/goals');
    expect(root.findAllByProps({ testID: 'student-profile-hub' })).toHaveLength(0);
    for (const entry of ['workout-plans', 'workout-schedule', 'workout-current', 'workout-history', 'goals', 'nutrition', 'measurements', 'progress', 'coaching', 'attention', 'notifications', 'push']) {
      expect(root.findAllByProps({ testID: 'profile-nav-' + entry })).toHaveLength(0);
    }
    expect(root.findAllByProps({ testID: 'personal-details' })).toHaveLength(0);
    act(() => root.findByProps({ testID: 'personal-edit' }).props.onPress());
    act(() => root.findByProps({ testID: 'personal-details' }).props.onPress());
    expect(mockPush).toHaveBeenLastCalledWith('/profile/details');
    expect(root.findByProps({ testID: 'logout-button' })).toBeTruthy();
  });
  it('cancels logout without changing the session and prevents simultaneous logout calls', async () => {
    const root = mount();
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
});
