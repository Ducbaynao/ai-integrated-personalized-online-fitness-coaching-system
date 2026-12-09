import React from 'react';
import renderer from 'react-test-renderer';
import { ExerciseImage } from '@/features/exercise/components/ExerciseImage';
import { downloadAuthenticated } from '@/services/apiClient';
import { createLocalAvatarUri, releaseAvatarUri } from '@/services/userProfileMediaApi';

jest.mock('expo-router', () => ({ useFocusEffect: (callback: () => void) => jest.requireActual('react').useEffect(callback, [callback]) }));
jest.mock('@/services/apiClient', () => ({ downloadAuthenticated: jest.fn(), getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }) }));
jest.mock('@/services/userProfileMediaApi', () => ({ createLocalAvatarUri: jest.fn(() => 'blob:exercise'), releaseAvatarUri: jest.fn() }));

describe('authenticated exercise images', () => {
  beforeEach(() => jest.clearAllMocks());
  it('drops late bytes after unmount without creating a local copy', async () => {
    let resolve!: (value: Uint8Array) => void;
    (downloadAuthenticated as jest.Mock).mockReturnValue(new Promise(done => { resolve = done; }));
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => { tree = renderer.create(<ExerciseImage exerciseId="exercise" mediaId="start" label="Bench press" />); });
    renderer.act(() => tree.unmount());
    await renderer.act(async () => { resolve(new Uint8Array([1, 2])); });
    expect(createLocalAvatarUri).not.toHaveBeenCalled();
    expect((downloadAuthenticated as jest.Mock).mock.calls[0][0]).toBe('/exercises/exercise/media/start/content');
    expect((downloadAuthenticated as jest.Mock).mock.calls[0][3].aborted).toBe(true);
  });
  it('releases the previous image when the ordered frame changes', async () => {
    (downloadAuthenticated as jest.Mock).mockResolvedValue(new Uint8Array([1, 2]));
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => { tree = renderer.create(<ExerciseImage exerciseId="exercise" mediaId="start" label="Bench press" />); });
    await renderer.act(async () => tree.update(<ExerciseImage exerciseId="exercise" mediaId="end" label="Bench press" />));
    expect(releaseAvatarUri).toHaveBeenCalledWith('blob:exercise');
    expect((downloadAuthenticated as jest.Mock).mock.calls[1][0]).toBe('/exercises/exercise/media/end/content');
    renderer.act(() => tree.unmount());
  });
});
