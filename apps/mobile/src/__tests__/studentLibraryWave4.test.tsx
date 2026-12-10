import React from 'react';
import renderer from 'react-test-renderer';
import { FlatList, Text } from 'react-native';
import { StudentLibraryScreen } from '@/features/exercise/StudentLibraryScreen';
import { useExerciseCatalog, useExerciseFilterMetadata } from '@/features/exercise/exerciseQueries';
import { ExerciseCatalogItem } from '@/types/exercise';
import { ExerciseImage } from '@/features/exercise/components/ExerciseImage';
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/features/exercise/exerciseQueries', () => ({ useExerciseCatalog: jest.fn(), useExerciseFilterMetadata: jest.fn() }));
jest.mock('@/design-system/components/AppIcon', () => ({ AppIcon: () => null }));
jest.mock('@/features/exercise/components/ExerciseImage', () => ({ ExerciseImage: () => null }));
const item = { id: 'uuid-server', name: 'Đẩy ngực', primaryMuscles: [], equipment: [], mediaAvailable: false } as unknown as ExerciseCatalogItem;
const fetchNextPage = jest.fn();
let tree: renderer.ReactTestRenderer;
const mount = () => { renderer.act(() => { tree = renderer.create(<StudentLibraryScreen />); }); return tree.root; };
describe('Student Library browse presentation', () => {
  beforeEach(() => {
    jest.useFakeTimers(); jest.clearAllMocks();
    (useExerciseCatalog as jest.Mock).mockReturnValue({ data: { pages: [{ items: [item], totalItems: 41 }] }, hasNextPage: true, fetchNextPage, refetch: jest.fn() });
    (useExerciseFilterMetadata as jest.Mock).mockReturnValue({ data: { muscleGroups: [{ code: 'CHEST', name: 'Ngực' }] } });
  });
  afterEach(() => { renderer.act(() => { tree?.unmount(); }); jest.useRealTimers(); });
  it('combines server search and metadata filter; clear preserves the filter and cancels stale debounce', () => {
    const root = mount();
    renderer.act(() => root.findByProps({ testID: 'library-muscle-CHEST' }).props.onPress());
    renderer.act(() => root.findByProps({ testID: 'library-search' }).props.onChangeText('day nguc'));
    renderer.act(() => jest.advanceTimersByTime(350));
    expect(useExerciseCatalog).toHaveBeenLastCalledWith({ query: 'day nguc', muscleGroupCodes: ['CHEST'], tagCodes: ['GYMSTAR_CURATED_42'] });
    renderer.act(() => root.findByProps({ testID: 'library-clear' }).props.onPress());
    renderer.act(() => jest.advanceTimersByTime(350));
    expect(useExerciseCatalog).toHaveBeenLastCalledWith({ query: undefined, muscleGroupCodes: ['CHEST'], tagCodes: ['GYMSTAR_CURATED_42'] });
  });
  it('defaults the Student route to the curated collection and lets the user expose legacy records', () => {
    const root = mount();
    expect(useExerciseCatalog).toHaveBeenLastCalledWith({ query: undefined, tagCodes: ['GYMSTAR_CURATED_42'] });
    renderer.act(() => root.findByProps({ testID: 'library-curated-filter' }).props.onPress());
    expect(useExerciseCatalog).toHaveBeenLastCalledWith({ query: undefined, tagCodes: [] });
    expect(root.findAllByProps({ testID: 'library-curated-filter' })).toHaveLength(0);
  });
  it('uses the authenticated image component and exposes equipment for a Student library tile', () => {
    (useExerciseCatalog as jest.Mock).mockReturnValue({ data: { pages: [{ items: [{ ...item, name: 'Bench press', mediaAvailable: true, equipment: [{ code: 'CURATED_DUMBBELL', name: 'Dumbbell' }] }], totalItems: 42 }] } });
    const root = mount();
    expect(root.findByType(ExerciseImage).props.exerciseId).toBe('uuid-server');
    expect(root.findByProps({ testID: 'library-item-uuid-server' }).props.accessibilityLabel).toContain('Dumbbell');
    expect(root.findAllByType(Text).some(node => node.props.children === 'Dumbbell')).toBe(true);
    expect(root.findAllByType(Text).some(node => node.props.children === 'Ảnh chưa khả dụng')).toBe(false);
  });
  it('renders all server identities, reports loaded versus total and keeps missing media', () => {
    const root = mount();
    expect(root.findByType(FlatList).props.numColumns).toBe(2);
    expect(root.findByProps({ testID: 'library-count' }).props.children).toBe('Đã tải 1 / 41 bài tập');
    expect(root.findByProps({ testID: 'library-media-uuid-server' }).props.accessibilityLabel).toContain('chưa khả dụng');
    renderer.act(() => root.findByProps({ testID: 'library-item-uuid-server' }).props.onPress());
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/(app)/exercises/[exerciseId]', params: { exerciseId: 'uuid-server' } });
  });
  it('loads the next page without an arbitrary cap and deduplicates overlapping page records', () => {
    (useExerciseCatalog as jest.Mock).mockReturnValue({ data: { pages: [{ items: [item], totalItems: 500 }, { items: [item], totalItems: 500 }] }, hasNextPage: true, fetchNextPage });
    const root = mount();
    expect(root.findByType(FlatList).props.data).toHaveLength(1);
    renderer.act(() => root.findByType(FlatList).props.onEndReached());
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });
  it('keeps the controls and an actionable empty state for zero results', () => {
    (useExerciseCatalog as jest.Mock).mockReturnValue({ data: { pages: [{ items: [], totalItems: 0 }] } });
    const root = mount();
    expect(root.findAllByType(Text).some(node => typeof node.props.children === 'string' && node.props.children.includes('Không tìm thấy'))).toBe(true);
    expect(root.findByProps({ testID: 'library-search' })).toBeTruthy();
  });
});
