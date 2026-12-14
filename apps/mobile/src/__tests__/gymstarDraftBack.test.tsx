import React, { useState } from 'react';
import { AccessibilityInfo, Pressable, Text, View } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { ExpoRoot } from 'expo-router/build/ExpoRoot';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { navigationRef } from 'expo-router/build/global-state/navigationRef';
import { router, Stack } from 'expo-router';
import { invalidateAuthSession } from '@/services/apiClient';
import { DraftDiscardSheet, useDraftDiscard } from '@/features/shared/useDraftDiscard';
import { InbodyScreen } from '@/features/measurements/InbodyScreen';

jest.unmock('expo-router');
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'synthetic-draft-owner', displayName: 'Synthetic QA' } }) }));
jest.mock('@/features/measurements/exportInbodyPdf', () => ({ exportInbodyPdf: jest.fn() }));
jest.mock('@/features/measurements/useBodySnapshot', () => ({ useBodySnapshot: () => ({ catalog: { isPending: false, isError: false }, queries: [], rows: {} }) }));
jest.mock('expo-linking', () => ({
  ...jest.requireActual('expo-linking'), createURL: (path: string) => 'fitness-test://' + path,
  resolveScheme: () => 'fitness-test', addEventListener: () => ({ remove() {} }),
}));

function Draft() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const guard = useDraftDiscard(Boolean(text) || busy, () => setText(''), 'synthetic-draft', busy);
  return <View><Text testID="draft-content">{text}</Text>
    <Pressable testID="edit-draft" onPress={() => setText('Bản nhập chưa lưu')}><Text>Nhập</Text></Pressable>
    <Pressable testID="saving-draft" onPress={() => setBusy(true)}><Text>Bắt đầu lưu</Text></Pressable>
    <Pressable testID="saved-draft" onPress={() => guard.release(() => router.replace('/saved' as never))}><Text>Kết quả lưu thành công</Text></Pressable>
    <DraftDiscardSheet guard={guard} />
  </View>;
}

describe('draft Back through the real Expo navigator', () => {
  let tree: renderer.ReactTestRenderer;
  beforeEach(async () => {
    process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const context = getMockContext({ _layout: () => <Stack screenOptions={{ animation: 'none', headerShown: false }} />,
      index: () => <Text testID="home-content">Home</Text>, inbody: Draft, saved: () => <Text testID="saved-content">Saved</Text> });
    await act(async () => { tree = renderer.create(<ExpoRoot context={context} location="/" />); });
    await act(async () => router.push('/inbody'));
  });
  afterEach(async () => { await act(async () => tree.unmount()); jest.restoreAllMocks(); });
  const edit = async () => act(async () => tree.root.findByProps({ testID: 'edit-draft' }).props.onPress());
  it('lets a clean draft go Back and intercepts dirty native/router Back until the exact confirmed action', async () => {
    await act(async () => router.back());
    expect(tree.root.findByProps({ testID: 'home-content' })).toBeTruthy();
    await act(async () => router.push('/inbody'));
    await edit(); await act(async () => router.back());
    expect(tree.root.findByProps({ testID: 'draft-content' }).props.children).toBe('Bản nhập chưa lưu');
    const cancelledConfirm = tree.root.findByProps({ label: 'Bỏ bản nhập' }).props.onPress;
    await act(async () => tree.root.findByProps({ label: 'Tiếp tục nhập' }).props.onPress());
    await act(async () => cancelledConfirm());
    expect(tree.root.findByProps({ testID: 'draft-content' }).props.children).toBe('Bản nhập chưa lưu');
    await act(async () => router.back());
    const confirm = tree.root.findByProps({ label: 'Bỏ bản nhập' }).props.onPress;
    await act(async () => { confirm(); confirm(); });
    expect(tree.root.findByProps({ testID: 'home-content' })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: 'draft-content' })).toHaveLength(0);
  });
  it('does not replay a retained confirmation after authentication changes', async () => {
    await edit(); await act(async () => router.back());
    const confirm = tree.root.findByProps({ label: 'Bỏ bản nhập' }).props.onPress;
    invalidateAuthSession();
    await act(async () => confirm());
    expect(tree.root.findByProps({ testID: 'draft-content' }).props.children).toBe('Bản nhập chưa lưu');
    // The auth gate must still be able to remove an expired screen without draft interception.
    await act(async () => router.replace('/'));
    let state = navigationRef.getRootState()!;
    while (state.routes[state.index!]?.state) state = state.routes[state.index!].state as typeof state;
    expect(state.routes[state.index!].name).toBe('index');
    expect(tree.root.findAllByProps({ testID: 'draft-content' })).toHaveLength(0);
  });
  it('waits for a pending save and lets its successful result navigate without a discard prompt', async () => {
    await edit(); await act(async () => router.back());
    const retained = tree.root.findByProps({ label: 'Bỏ bản nhập' }).props.onPress;
    await act(async () => tree.root.findByProps({ testID: 'saving-draft' }).props.onPress());
    await act(async () => retained());
    expect(tree.root.findByProps({ testID: 'draft-content' }).props.children).toBe('Bản nhập chưa lưu');
    expect(tree.root.findByProps({ label: 'Bỏ bản nhập' }).props.disabled).toBe(true);
    await act(async () => tree.root.findByProps({ testID: 'saved-draft' }).props.onPress());
    expect(tree.root.findByProps({ testID: 'saved-content' })).toBeTruthy();
    await act(async () => retained());
    expect(tree.root.findAllByProps({ testID: 'draft-content' })).toHaveLength(0);
  });
  it('protects the actual InBody Back button on a cold deep link and falls back to Profile after discard', async () => {
    await act(async () => tree.unmount());
    const context = getMockContext({ _layout: () => <Stack screenOptions={{ animation: 'none', headerShown: false }} />,
      inbody: InbodyScreen, profile: () => <Text testID="profile-content">Profile</Text> });
    await act(async () => { tree = renderer.create(<ExpoRoot context={context} location="/inbody" />); });
    await act(async () => tree.root.findByProps({ accessibilityLabel: 'Tỷ lệ mỡ cơ thể' }).props.onChangeText('10'));
    await act(async () => tree.root.findByProps({ accessibilityRole: 'button', accessibilityLabel: 'Quay lại' }).props.onPress());
    expect(tree.root.findByProps({ accessibilityLabel: 'Tỷ lệ mỡ cơ thể' }).props.value).toBe('10');
    await act(async () => tree.root.findByProps({ label: 'Tiếp tục nhập' }).props.onPress());
    expect(tree.root.findByProps({ accessibilityLabel: 'Tỷ lệ mỡ cơ thể' }).props.value).toBe('10');
    await act(async () => tree.root.findByProps({ accessibilityRole: 'button', accessibilityLabel: 'Quay lại' }).props.onPress());
    await act(async () => tree.root.findByProps({ label: 'Bỏ bản nhập' }).props.onPress());
    expect(tree.root.findByProps({ testID: 'profile-content' })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: 'inbody-screen' })).toHaveLength(0);
  });
});
