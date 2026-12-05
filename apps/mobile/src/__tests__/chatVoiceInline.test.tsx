import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { ChatVoicePlayer } from '@/features/chat/ChatVoicePlayer';
import { contentApi } from '@/services/chatContentApi';
import { createVoicePlayback } from '@/features/chat/chatVoicePlayback';
import { releaseLocal } from '@/features/chat/chatMediaFiles';
jest.mock('expo-router', () => ({useFocusEffect: (f: () => void) => jest.requireActual('react').useEffect(f, [f])}));
jest.mock('@/services/chatContentApi', () => ({contentApi: {detail: jest.fn(), bytes: jest.fn(), media: jest.fn()}}));
jest.mock('@/features/chat/chatVoicePlayback', () => ({createVoicePlayback: jest.fn()}));
jest.mock('@/features/chat/chatMediaFiles', () => {
  let current: (() => void) | undefined;
  return {claimPlayback: (stop: () => void) => { current?.(); current = stop; return () => {if(current === stop) current = undefined;}; },
    localCopy: jest.fn(() => 'blob:voice'), releaseLocal: jest.fn()};
});
const target = {channel: 'SOCIAL' as const, thread: 'thread', live: () => true};
let tree: renderer.ReactTestRenderer;
let update: (state: unknown) => void;
let playback: { play: jest.Mock; pause: jest.Mock; dispose: jest.Mock };
const button = (name: string) => tree.root.findAll(n => n.props?.accessibilityLabel === name && typeof n.props.onPress === 'function')[0];
const press = async (name: string) => { await act(async () => button(name).props.onPress()); };
beforeEach(() => {
  jest.clearAllMocks();
  (contentApi.detail as jest.Mock).mockResolvedValue({mime: 'audio/mp4'});
  (contentApi.bytes as jest.Mock).mockResolvedValue(new Uint8Array([1]));
  playback = {play: jest.fn(async () => {}), pause: jest.fn(), dispose: jest.fn()};
  (createVoicePlayback as jest.Mock).mockImplementation((_uri, report) => {update = report; return playback;});
});
afterEach(() => {act(() => tree?.unmount());});
it('does not autoplay; one tap reads and plays inline, and pause/resume rechecks authority without resending', async () => {
  act(() => {tree = renderer.create(<ChatVoicePlayer target={target} id="m" />);});
  expect(contentApi.bytes).not.toHaveBeenCalled(); expect(playback.play).not.toHaveBeenCalled();
  await press('Phát tin nhắn thoại'); expect(playback.play).toHaveBeenCalledTimes(1);
  act(() => update({playing:true,position:3,duration:12,ended:false}));
  expect(tree.root.findAll(n => n.props?.accessibilityLabel === 'Tiến trình phát')[0].props.accessibilityValue).toEqual(expect.objectContaining({min:0,max:12,now:3}));
  await press('Tạm dừng bản ghi'); expect(playback.pause).toHaveBeenCalledTimes(1);
  act(() => update({playing:false,position:3,duration:12,ended:false}));
  await press('Phát tin nhắn thoại');
  expect(contentApi.detail).toHaveBeenCalledTimes(2); expect(contentApi.bytes).toHaveBeenCalledTimes(1);
  expect(playback.play).toHaveBeenCalledTimes(2);expect(contentApi.media).not.toHaveBeenCalled();
});
it('drops a late response after thread change and aborts the old request', async () => {
  let resolve!: (v: unknown) => void;
  (contentApi.bytes as jest.Mock).mockImplementationOnce(() => new Promise(r => {resolve = r;}));
  act(() => {tree = renderer.create(<ChatVoicePlayer target={target} id="m" />);});
  await press('Phát tin nhắn thoại');
  const request = (contentApi.bytes as jest.Mock).mock.calls[0][0];
  act(() => tree.update(<ChatVoicePlayer target={{...target,thread:'other'}} id="n" />));
  expect(request.signal.aborted).toBe(true);
  await act(async () => {resolve(new Uint8Array([1]));});
  expect(playback.play).not.toHaveBeenCalled();
});
it('retries a failed binary GET inline and releases resources on unmount', async () => {
  (contentApi.bytes as jest.Mock).mockRejectedValueOnce(new Error('offline'));
  act(() => {tree = renderer.create(<ChatVoicePlayer target={target} id="m" />);});
  await press('Phát tin nhắn thoại');await press('Thử phát lại bản ghi');
  expect(contentApi.bytes).toHaveBeenCalledTimes(2);expect(contentApi.media).not.toHaveBeenCalled();
  act(() => tree.unmount());expect(playback.dispose).toHaveBeenCalled();expect(releaseLocal).toHaveBeenCalledWith('blob:voice');
});
it('a second player cancels the first pending download before it can start', async () => {
  let resolve!: (v: unknown) => void;
  (contentApi.bytes as jest.Mock).mockImplementationOnce(() => new Promise(r => {resolve = r;}));
  act(() => {tree = renderer.create(<><ChatVoicePlayer target={target} id="a" /><ChatVoicePlayer target={target} id="b" draftUri="blob:draft" /></>);});
  await press('Phát tin nhắn thoại');await press('Nghe bản nháp');
  await act(async () => {resolve(new Uint8Array([1]));});
  expect(createVoicePlayback).toHaveBeenCalledTimes(1);expect(createVoicePlayback).toHaveBeenCalledWith('blob:draft',expect.any(Function),expect.any(Function));
});
