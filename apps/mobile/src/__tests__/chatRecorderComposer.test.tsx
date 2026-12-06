import React, { useState } from 'react';
import renderer, { act } from 'react-test-renderer';
import { ChatContentComposer } from '@/features/chat/ChatContentComposer';
import { ChatContentCard } from '@/features/chat/ChatContentCard';
import { ChatTextEntry } from '@/features/chat/ChatTextEntry';

jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ user: { timezone: 'Asia/Ho_Chi_Minh' } }) }));
jest.mock('@/services/chatContentApi', () => ({
  ...jest.requireActual('@/services/chatContentApi'),
  contentApi: { media: jest.fn(), detail: jest.fn(), bytes: jest.fn(), revoke: jest.fn() },
}));
jest.mock('@/features/chat/chatMediaFiles', () => ({
  claimPlayback: () => jest.fn(),
  stopPlayback: jest.fn(),
  releaseLocal: jest.fn(),
  localCopy: jest.fn(),
  saveMedia: jest.fn(),
}));
jest.mock('@/features/chat/ChatVoicePlayer', () => {
  const { View, Text } = require('react-native');
  return {
    ChatVoicePlayer: ({ id }: { id: string }) => (
      <View testID={`voice-player-${id}`}><Text>Phát tin nhắn thoại</Text></View>
    ),
  };
});

const live = () => true;
const refresh = jest.fn();
let tree: renderer.ReactTestRenderer;

function Harness() {
  const [text, setText] = useState('Text đang soạn 😊');
  return (
    <>
      <ChatContentCard target={{ channel: 'SOCIAL', thread: 'a', live }} id="historic-voice-1" kind="VOICE" mine={false} onChange={refresh} />
      <ChatContentComposer
        recipient="Fixture"
        target={{ channel: 'SOCIAL', thread: 'a', live }}
        refresh={refresh}
        entry={<ChatTextEntry value={text} onChange={setText} onSend={jest.fn()} onEmoji={jest.fn()} locked={false} busy={false} />}
      />
    </>
  );
}

afterEach(() => { act(() => tree?.unmount()); });

it('removes voice recording controls from composer and trays while keeping historical voice playback', async () => {
  act(() => { tree = renderer.create(<Harness />); });

  expect(
    tree.root
      .findAllByProps({ testID: 'voice-player-historic-voice-1' })
      .filter((n) => typeof n.type !== 'function'),
  ).toHaveLength(1);
  expect(tree.root.findAllByProps({ accessibilityLabel: 'Ghi tin nhắn âm thanh' })).toHaveLength(0);
  expect(tree.root.findAllByProps({ testID: 'inline-recorder' })).toHaveLength(0);

  await act(async () => {
    tree.root.findByProps({ testID: 'chat-plus-button' }).props.onPress();
  });
  expect(tree.root.findAllByProps({ accessibilityLabel: 'Ghi tin nhắn âm thanh' })).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).not.toContain('Bắt đầu ghi');
});
