import React from 'react';
import { Text } from 'react-native';
import renderer from 'react-test-renderer';
import { TrainerWorkoutHistoryScreen } from '@/features/workout-execution/TrainerWorkoutHistoryScreen';
import { request } from '@/services/apiClient';

const mockActor = { user: { id: 'coach' }, activeCapability: 'TRAINER' };
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => mockActor }));
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }), useFocusEffect: (callback: () => void) => jest.requireActual('react').useEffect(callback, [callback]) }));
jest.mock('@/services/apiClient', () => ({ request: jest.fn(), getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }) }));
const relation = { relationship: { trainerId: 'coach', studentId: 'student', status: 'ACTIVE' } };
const history = { items: [{ executionId: 'execution', studentId: 'student', status: 'COMPLETED', performedStartedAt: '2026-12-01T10:00:00Z' }], page: 0, totalItems: 1, totalPages: 1 };

it('rechecks relationship and history and conceals old data when refresh loses access', async () => {
  (request as jest.Mock).mockResolvedValueOnce(relation).mockResolvedValueOnce(history);
  let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => { tree = renderer.create(<TrainerWorkoutHistoryScreen relationshipId="relation" />); });
  expect((request as jest.Mock).mock.calls[1][0]).toBe('/workout-executions?studentId=student&page=0&size=30');
  expect((request as jest.Mock).mock.calls[1][1].cache).toBe('no-store');
  expect(tree.root.findAllByType(Text).some(node => node.props.children === 'Đã hoàn thành')).toBe(true);
  (request as jest.Mock).mockResolvedValueOnce(relation).mockRejectedValueOnce(new Error('revoked'));
  await renderer.act(async () => tree.root.findByProps({ label: 'Cập nhật lịch sử' }).props.onPress());
  expect(tree.root.findAllByType(Text).some(node => node.props.children === 'Đã hoàn thành')).toBe(false);
  renderer.act(() => tree.unmount());
});

it('shows a timed set and conceals the selected detail immediately when access is lost', async () => {
  (request as jest.Mock).mockReset();
  (request as jest.Mock).mockResolvedValueOnce(relation).mockResolvedValueOnce(history);
  let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => { tree = renderer.create(<TrainerWorkoutHistoryScreen relationshipId="relation" />); });
  const detail = { execution: { ...history.items[0], overallRpe: null }, exercises: [{
    exerciseExecutionId: 'exercise', actualVariationPresentation: { exerciseName: 'Plank' },
    sets: [{ clientSetId: 'set', setNumber: 1, completionStatus: 'COMPLETED', durationSeconds: 30, repetitions: null, loadValue: null, distanceValue: null, rpe: null }],
  }] };
  (request as jest.Mock).mockResolvedValueOnce(relation).mockResolvedValueOnce(history).mockResolvedValueOnce(detail);
  await renderer.act(async () => tree.root.findByProps({ accessibilityLabel: 'Xem chi tiết buổi tập' }).props.onPress());
  expect((request as jest.Mock).mock.calls[4][0]).toBe('/workout-executions/execution');
  expect(tree.root.findAllByType(Text).some(node => node.props.children === '30 giây')).toBe(true);
  (request as jest.Mock).mockRejectedValueOnce(new Error('revoked'));
  await renderer.act(async () => tree.root.findByProps({ label: 'Cập nhật lịch sử' }).props.onPress());
  expect(tree.root.findAllByType(Text).some(node => node.props.children === '30 giây')).toBe(false);
  expect(tree.root.findAllByProps({ testID: 'trainer-workout-detail' })).toHaveLength(0);
  renderer.act(() => tree.unmount());
});
