import React from 'react';
import renderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import PushSettingsScreen from '@/features/chat/PushSettingsScreen';
import { useAuth } from '@/features/auth/AuthContext';
import { pushApi, reminderApi } from '@/services/pushApi';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ canGoBack: () => false, replace: mockReplace }) }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/features/workout-schedule-proposals/proposalTime', () => ({
  proposalTimezones: () => ['Asia/Ho_Chi_Minh'],
}));
jest.mock('@/services/pushApi', () => ({
  pushCategories: [['CHAT', 'Tin nhắn']],
  pushApi: { list: jest.fn(), set: jest.fn() },
  reminderApi: { list: jest.fn(), set: jest.fn() },
}));

describe('B08 push settings screen', () => {
  it('shows default OFF and requires an explicit IANA timezone before opt-in', async () => {
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'student-1' }, activeCapability: 'STUDENT' });
    (pushApi.list as jest.Mock).mockResolvedValue([]);
    (reminderApi.list as jest.Mock).mockResolvedValue([]);
    (reminderApi.set as jest.Mock).mockResolvedValue({ type: 'WORKOUT_REMINDER', enabled: true });
    (pushApi.set as jest.Mock).mockResolvedValue({ eventType: 'CHAT', enabled: true });
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } } });
    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(<QueryClientProvider client={cache}><PushSettingsScreen /></QueryClientProvider>);
    });
    await renderer.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(JSON.stringify(tree.toJSON())).not.toContain('Lịch hẹn');
    await renderer.act(async () => {
      tree.root.findByProps({accessibilityLabel:'Nhắc buổi tập trong ứng dụng'}).props.onValueChange(true);
      await new Promise(resolve=>setTimeout(resolve,20));
    });
    expect(reminderApi.set).toHaveBeenCalledWith('WORKOUT_REMINDER',true);
    renderer.act(()=>tree.root.findByProps({testID:'push-target-category-CHAT'}).props.onPress());
    expect(pushApi.set).not.toHaveBeenCalled();
    await renderer.act(async()=>{
      await tree.root.findByProps({testID:'push-confirm-timezone-button'}).props.onPress();
      await new Promise(resolve=>setTimeout(resolve,20));
    });
    expect(pushApi.set).toHaveBeenCalledWith('CHAT',expect.objectContaining({enabled:true,timezone:expect.any(String)}));
    renderer.act(() => tree.root.findByProps({accessibilityLabel:'Quay lại cài đặt'}).props.onPress());
    expect(mockReplace).toHaveBeenCalledWith('/settings');
    renderer.act(()=>tree.unmount());
    cache.clear();
  });
});
