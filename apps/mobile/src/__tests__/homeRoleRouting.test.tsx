import React from 'react';
import renderer, { act } from 'react-test-renderer';
import AppHomeRoute from '@/app/(app)/(tabs)/index';
import { useAuth } from '@/features/auth/AuthContext';

jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }) }));
jest.mock('@/features/daily-diary/StudentDailyDiaryHome', () => ({ StudentDailyDiaryHome: () => 'Student Home' }));
jest.mock('@/features/trainer/TrainerHomeScreen', () => ({ TrainerHomeScreen: () => 'Trainer Home' }));

it.each(['STUDENT', 'TRAINER'])('opens the %s home for the authenticated workspace', capability => {
  (useAuth as jest.Mock).mockReturnValue({
    activeCapability: capability,
    user: { id: 'dual-profile', capabilities: { hasStudentProfile: true, hasTrainerProfile: true } },
  });
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<AppHomeRoute />); });
  expect(tree.toJSON()).toBe(capability === 'TRAINER' ? 'Trainer Home' : 'Student Home');
  act(() => tree.unmount());
});
