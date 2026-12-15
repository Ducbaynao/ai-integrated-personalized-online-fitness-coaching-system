import React from 'react';
import { AppState, Pressable, Text } from 'react-native';
import renderer from 'react-test-renderer';
import { AuthProvider, useAuth } from '@/features/auth/AuthContext';
import { authApi, registerSessionExpiredHandler } from '@/services/apiClient';
import { queryClient } from '@/services/queryClient';
import { tokenStorage } from '@/services/storage';
import { CurrentUserResponse } from '@/types/auth';

let sessionExpiredHandler: (() => void) | null = null;

jest.mock('@/services/apiClient', () => ({
  authApi: {
    getCurrentUser: jest.fn(),
    login: jest.fn(),
    logout: jest.fn(),
    register: jest.fn(),
    confirmEmail: jest.fn(),
  },
  registerSessionExpiredHandler: jest.fn((handler) => {
    sessionExpiredHandler = handler;
  }),
}));

const user = (id: string): CurrentUserResponse => ({
  id,
  email: `${id}@example.com`,
  displayName: id,
  status: 'ACTIVE',
  preferredLocale: 'vi-VN',
  timezone: 'Asia/Ho_Chi_Minh',
  emailVerifiedAt: '2026-09-28T00:00:00Z',
  createdAt: '2026-09-28T00:00:00Z',
  phoneNumber: null,
  roles: ['STUDENT'],
  permissions: [],
  capabilities: { hasStudentProfile: true, hasTrainerProfile: false, canCoach: false },
  settings: {
    weekStartsOn: 1,
    measurementSystem: 'METRIC',
    accessibilityPreferences: {},
    privacyPreferences: {},
  },
});

const exerciseDetailKey = [
  'exercise-catalog',
  'detail',
  '10000000-0000-0000-0000-000000000001',
] as const;

function Consumer() {
  const { user: currentUser, privateGate, login, logout, refreshUser } = useAuth();
  return (
    <>
      <Text testID="user-id">{currentUser?.id ?? 'NONE'}</Text>
      <Text testID="gate">{privateGate ?? 'open'}</Text>
      <Pressable testID="login" onPress={() => login({ email: 'user-2@example.com', password: 'test' })} />
      <Pressable testID="logout" onPress={() => logout()} />
      <Pressable testID="refresh" onPress={() => refreshUser()} />
    </>
  );
}

describe('authenticated query cache lifecycle', () => {
  const initialAppState = AppState.currentState;
  afterAll(() => { AppState.currentState = initialAppState; });

  beforeEach(async () => {
    AppState.currentState = 'active';
    jest.clearAllMocks();
    sessionExpiredHandler = null;
    queryClient.clear();
    await tokenStorage.saveTokens('access', 'refresh');
    (authApi.logout as jest.Mock).mockResolvedValue(undefined);
  });

  it('clears server state on logout', async () => {
    (authApi.getCurrentUser as jest.Mock).mockResolvedValueOnce(user('user-1'));
    let tree: renderer.ReactTestRenderer;
    await renderer.act(async () => {
      tree = renderer.create(<AuthProvider><Consumer /></AuthProvider>);
    });
    queryClient.setQueryData(['exercise-catalog'], { private: true });
    queryClient.setQueryData(exerciseDetailKey, { privateDetail: true });

    await renderer.act(async () => tree!.root.findByProps({ testID: 'logout' }).props.onPress());
    expect(queryClient.getQueryData(['exercise-catalog'])).toBeUndefined();
    expect(queryClient.getQueryData(exerciseDetailKey)).toBeUndefined();
  });

  it('rejects an identity mismatch on refresh and clears private cache without adopting the other user', async () => {
    (authApi.getCurrentUser as jest.Mock)
      .mockResolvedValueOnce(user('user-1'))
      .mockResolvedValueOnce(user('user-2'));
    let tree: renderer.ReactTestRenderer;
    await renderer.act(async () => {
      tree = renderer.create(<AuthProvider><Consumer /></AuthProvider>);
    });
    queryClient.setQueryData(['exercise-catalog'], { private: true });
    queryClient.setQueryData(exerciseDetailKey, { privateDetail: true });

    await renderer.act(async () => {
      await expect(tree!.root.findByProps({ testID: 'refresh' }).props.onPress()).rejects.toMatchObject({ status: 403 });
    });
    expect(tree!.root.findByProps({ testID: 'user-id' }).props.children).toBe('user-1');
    expect(tree!.root.findByProps({ testID: 'gate' }).props.children).toBe('denied');
    expect(queryClient.getQueryData(['exercise-catalog'])).toBeUndefined();
    expect(queryClient.getQueryData(exerciseDetailKey)).toBeUndefined();
  });

  it('clears server state when an explicit login changes the authenticated identity', async () => {
    (authApi.getCurrentUser as jest.Mock).mockResolvedValueOnce(user('user-1'));
    (authApi.login as jest.Mock).mockResolvedValueOnce({ user: user('user-2') });
    let tree: renderer.ReactTestRenderer;
    await renderer.act(async () => {
      tree = renderer.create(<AuthProvider><Consumer /></AuthProvider>);
    });
    queryClient.setQueryData(['exercise-catalog'], { private: true });
    queryClient.setQueryData(exerciseDetailKey, { privateDetail: true });

    await renderer.act(async () => { await tree!.root.findByProps({ testID: 'login' }).props.onPress(); });
    expect(tree!.root.findByProps({ testID: 'user-id' }).props.children).toBe('user-2');
    expect(tree!.root.findByProps({ testID: 'gate' }).props.children).toBe('open');
    expect(queryClient.getQueryData(['exercise-catalog'])).toBeUndefined();
    expect(queryClient.getQueryData(exerciseDetailKey)).toBeUndefined();
  });

  it('clears server state on forced logout', async () => {
    (authApi.getCurrentUser as jest.Mock).mockResolvedValueOnce(user('user-1'));
    await renderer.act(async () => {
      renderer.create(<AuthProvider><Consumer /></AuthProvider>);
    });
    queryClient.setQueryData(['exercise-catalog'], { private: true });
    queryClient.setQueryData(exerciseDetailKey, { privateDetail: true });

    expect(registerSessionExpiredHandler).toHaveBeenCalled();
    renderer.act(() => sessionExpiredHandler?.());
    expect(queryClient.getQueryData(['exercise-catalog'])).toBeUndefined();
    expect(queryClient.getQueryData(exerciseDetailKey)).toBeUndefined();
  });
});

