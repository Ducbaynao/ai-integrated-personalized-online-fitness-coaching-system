import React from 'react';
import renderer, { act } from 'react-test-renderer';
import * as Notifications from 'expo-notifications';
import { PushReceiptListener } from '@/features/chat/PushReceiptListener';
import { pushApi } from '@/services/pushApi';

const mockRouter = { push: jest.fn() };
jest.mock('expo', () => ({ isRunningInExpoGo: () => false }));
let mockEpoch = 1;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { appOwnership: 'standalone' } }));
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ authEpoch: mockEpoch, capabilityEpoch: 1 }) }));
jest.mock('@/services/pushApi', () => ({ pushApi: { acknowledgeReceived: jest.fn(async () => undefined) } }));
jest.mock('expo-notifications', () => ({ addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })), addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })) }));

it('ignores queued native callbacks after actor/session change or unmount and never trusts a payload route', async () => {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<PushReceiptListener actor="actor-a" />); });
  const oldReceived = (Notifications.addNotificationReceivedListener as jest.Mock).mock.calls[0][0];
  const oldOpened = (Notifications.addNotificationResponseReceivedListener as jest.Mock).mock.calls[0][0];
  const event = { request: { content: { data: { notificationId: '11111111-1111-1111-1111-111111111111', route: '/unexpected-payload-route' } } } };
  oldReceived(event); oldOpened(event);
  expect(pushApi.acknowledgeReceived).toHaveBeenCalledTimes(1);
  expect(mockRouter.push).toHaveBeenLastCalledWith('/notifications');
  await act(async () => tree.update(<PushReceiptListener actor="actor-b" />));
  oldReceived(event); oldOpened(event);
  expect(pushApi.acknowledgeReceived).toHaveBeenCalledTimes(1);
  expect(mockRouter.push).toHaveBeenCalledTimes(1);
  const received = (Notifications.addNotificationReceivedListener as jest.Mock).mock.calls.at(-1)[0];
  const opened = (Notifications.addNotificationResponseReceivedListener as jest.Mock).mock.calls.at(-1)[0];
  mockEpoch++;
  received(event); opened(event);
  expect(pushApi.acknowledgeReceived).toHaveBeenCalledTimes(1);
  await act(async () => tree.unmount()); received(event); opened(event);
  expect(mockRouter.push).toHaveBeenCalledTimes(1);
});
