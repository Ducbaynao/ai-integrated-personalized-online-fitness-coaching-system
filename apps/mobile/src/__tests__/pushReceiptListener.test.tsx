import React from 'react';
import renderer from 'react-test-renderer';
import { PushReceiptListener } from '@/features/chat/PushReceiptListener';

const mockNativePushLoad = jest.fn();
jest.mock('expo', () => ({ isRunningInExpoGo: () => true }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { appOwnership: null } }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/services/pushApi', () => ({ pushApi: { acknowledgeReceived: jest.fn() } }));
jest.mock('expo-notifications', () => {
  mockNativePushLoad();
  throw new Error('Expo Go must not evaluate the native push module');
});

it('does not evaluate native push in Expo Go when legacy appOwnership is null', () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<PushReceiptListener actor="student-test" />); });
  expect(tree.toJSON()).toBeNull();
  expect(mockNativePushLoad).not.toHaveBeenCalled();
  renderer.act(() => tree.unmount());
});
