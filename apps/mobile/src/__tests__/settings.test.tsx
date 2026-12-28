import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AppearanceContext } from '@/design-system/appearance';
import SettingsScreen from '@/features/settings/SettingsScreen';
import { useAuth } from '@/features/auth/AuthContext';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '7.8.9' } } }));

describe.each(['STUDENT', 'TRAINER'])('settings for %s', role => {
  let tree: renderer.ReactTestRenderer;
  const logout = jest.fn();
  const choose = jest.fn();
  const press = (testID: string) => act(() => {
    tree.root.findByProps({ testID }).props.onPress({ nativeEvent: { pageX: 131, pageY: 225 } });
  });
  beforeEach(() => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({ activeCapability: role, user: { id: role }, logout });
  });
  afterEach(() => act(() => tree.unmount()));

  it.each([false, true])('keeps the same controls in dark=%s, with local mode and a single route to preferences', dark => {
    act(() => {
      tree = renderer.create(
        <AppearanceContext.Provider value={{ mode: 'system', dark, choose, error: false }}>
          <SettingsScreen />
        </AppearanceContext.Provider>
      );
    });
    expect(tree.root.findByProps({ testID: 'settings-mode-system' }).props.accessibilityState.checked).toBe(true);
    press('settings-mode-dark');
    expect(choose).toHaveBeenCalledWith('dark', { x: 131, y: 225 });
    press('settings-about');
    const detail = tree.root.findByProps({ testID: 'settings-about-detail' });
    expect(detail.findAll(node => Array.isArray(node.props.children) && node.props.children.includes('7.8.9'))).not.toHaveLength(0);
    press('gymstar-sheet-close');
    expect(tree.root.findAllByProps({ testID: 'settings-about-detail' })).toHaveLength(0);
    press('settings-notifications');
    expect(mockRouter.push).toHaveBeenCalledWith('/notifications/push');
    press('logout-button');
    press('logout-cancel-button');
    expect(logout).not.toHaveBeenCalled();
  });

  it('returns to the previous screen or the profile for a cold link', () => {
    act(() => { tree = renderer.create(<SettingsScreen />); });
    const back = tree.root.findByProps({ accessibilityLabel: 'Quay lại' }).props.onPress;
    mockRouter.canGoBack.mockReturnValueOnce(true).mockReturnValueOnce(false);
    act(() => back());
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    act(() => back());
    expect(mockRouter.replace).toHaveBeenCalledWith('/(app)/(tabs)/profile');
  });
});
