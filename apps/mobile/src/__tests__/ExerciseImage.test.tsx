import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AppState, Text } from 'react-native';
import { ExerciseImage } from '@/features/exercise/components/ExerciseImage';
import { ExerciseImageGallery } from '@/features/exercise/components/ExerciseImageGallery';
import { loadExerciseImage, releaseExerciseImage } from '@/services/exerciseImageApi';
import { invalidateAuthSession } from '@/services/apiClient';
import { ExerciseDetail } from '@/types/exercise';

jest.mock('@/services/exerciseImageApi', () => ({ loadExerciseImage: jest.fn(), releaseExerciseImage: jest.fn() }));
jest.mock('expo-image', () => ({ Image: 'ExerciseNativeImage' }));
const exerciseId = '10000000-0000-0000-0000-000000000001';
let tree: renderer.ReactTestRenderer;
const imageMock = loadExerciseImage as jest.Mock;
beforeEach(() => { jest.clearAllMocks(); imageMock.mockResolvedValue('blob:test-image'); });
afterEach(() => { if (tree) act(() => tree.unmount()); });

it('loads authenticated image, preserves the pose and releases it on unmount', async () => {
  await act(async () => { tree = renderer.create(<ExerciseImage exerciseId={exerciseId} name="Squat" />); });
  const image = tree.root.findByType('ExerciseNativeImage' as never);
  expect(image.props.source.uri).toBe('blob:test-image');
  expect(image.props.contentFit).toBe('contain');
  expect(image.props.cachePolicy).toBe('none');
  const signal = imageMock.mock.calls[0][3] as AbortSignal;
  act(() => tree.unmount());
  expect(signal.aborted).toBe(true);
  expect(releaseExerciseImage).toHaveBeenCalledWith('blob:test-image');
});

it('does not request a missing image', async () => {
  await act(async () => { tree = renderer.create(<ExerciseImage exerciseId={exerciseId} name="Squat" available={false} />); });
  expect(imageMock).not.toHaveBeenCalled();
  expect(tree.root.findAllByType(Text).some(node => node.props.children === 'Chưa có ảnh minh họa')).toBe(true);
});

it('shows an error and retries the authorized read', async () => {
  imageMock.mockRejectedValueOnce(new Error('offline'));
  await act(async () => { tree = renderer.create(<ExerciseImage exerciseId={exerciseId} name="Squat" />); });
  await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Thử tải lại ảnh Squat' }).props.onPress(); });
  expect(imageMock).toHaveBeenCalledTimes(2);
  expect(tree.root.findByType('ExerciseNativeImage' as never).props.source.uri).toBe('blob:test-image');
});

it('aborts stale requests and never displays a previous session image', async () => {
  let resolve!: (uri: string) => void;
  imageMock.mockReturnValueOnce(new Promise<string>(done => { resolve = done; }));
  await act(async () => { tree = renderer.create(<ExerciseImage exerciseId={exerciseId} name="Squat" />); });
  const signal = imageMock.mock.calls[0][3] as AbortSignal;
  await act(async () => { invalidateAuthSession(); resolve('blob:old-session'); });
  expect(signal.aborted).toBe(true);
  expect(releaseExerciseImage).toHaveBeenCalledWith('blob:old-session');
  expect(tree.root.findByType('ExerciseNativeImage' as never).props.source.uri).toBe('blob:test-image');
});

it('aborts and clears an image in background, rechecking on resume', async () => {
  let listener!: (state: string) => void;
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, callback) => {
    listener = callback as typeof listener;
    return { remove: jest.fn() };
  });
  await act(async () => { tree = renderer.create(<ExerciseImage exerciseId={exerciseId} name="Squat" />); });
  await act(async () => { listener('background'); });
  expect(tree.root.findAllByType('ExerciseNativeImage' as never)).toHaveLength(0);
  expect(releaseExerciseImage).toHaveBeenCalled();
  await act(async () => { listener('active'); });
  expect(imageMock).toHaveBeenCalledTimes(2);
  spy.mockRestore();
});

it('navigates ordered gallery images without loading video or all frames at once', async () => {
  const detail = {
    id: exerciseId, name: 'Squat', variations: [{ name: 'Standard', defaultVariation: true, media: [
      { mediaId: '20000000-0000-0000-0000-000000000002', purpose: 'DEMO_IMAGE', sortOrder: 2, available: true, contentType: 'image/png' },
      { mediaId: '20000000-0000-0000-0000-000000000001', purpose: 'DEMO_IMAGE', sortOrder: 1, available: true, contentType: 'image/png' },
      { mediaId: '20000000-0000-0000-0000-000000000003', purpose: 'DEMO_VIDEO', sortOrder: 3, available: true, contentType: 'video/mp4' },
    ] }],
  } as ExerciseDetail;
  await act(async () => { tree = renderer.create(<ExerciseImageGallery detail={detail} />); });
  expect(imageMock).toHaveBeenCalledTimes(1);
  expect(imageMock.mock.calls[0][1]).toBe('20000000-0000-0000-0000-000000000001');
  await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Ảnh tiếp theo' }).props.onPress(); });
  expect(imageMock.mock.calls[1][1]).toBe('20000000-0000-0000-0000-000000000002');
});
