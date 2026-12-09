import React from 'react';
import renderer from 'react-test-renderer';
import { ExerciseGallery } from '@/features/exercise/components/ExerciseGallery';
import { ExerciseDetail } from '@/types/exercise';

jest.mock('@/features/exercise/components/ExerciseImage', () => ({
  ExerciseImage: (props: { mediaId?: string; frameWidth?: number }) =>
    jest.requireActual('react').createElement(jest.requireActual('react-native').View, { ...props, testID: 'loaded-exercise-frame' }),
}));
const media = (mediaId: string, sortOrder: number) => ({ mediaId, sortOrder, purpose: 'DEMO_IMAGE', available: true, contentType: 'image/jpeg', sizeBytes: 20 });
const detail = { id: 'exercise', code: 'curated-tamadu-73', name: 'Bench press', variations: [{ media: [media('end', 1), media('start', 0)] }] } as ExerciseDetail;

it('orders frames, enlarges with pan space, and mounts only one binary image while expanded', () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<ExerciseGallery detail={detail} />); });
  const frames = () => tree.root.findAllByType(jest.requireMock('@/features/exercise/components/ExerciseImage').ExerciseImage);
  expect(frames()).toHaveLength(1);
  expect(frames()[0].props.mediaId).toBe('start');
  renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Xem ảnh lớn' }).props.onPress());
  expect(frames()).toHaveLength(1);
  const width = frames()[0].props.frameWidth;
  renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Phóng to ảnh' }).props.onPress());
  expect(frames()[0].props.frameWidth).toBe(width * 2);
  renderer.act(() => tree.root.findAll(node => node.props.accessibilityLabel === 'Ảnh tiếp theo' && typeof node.props.onPress === 'function').at(-1)!.props.onPress());
  expect(frames()).toHaveLength(1);
  expect(frames()[0].props.mediaId).toBe('end');
  renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Đóng ảnh lớn' }).props.onPress());
  expect(frames()).toHaveLength(1);
  expect(frames()[0].props.mediaId).toBe('end');
  renderer.act(() => tree.unmount());
});
