import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Image } from 'react-native';
import { ProgressThumbnail } from '@/features/progress/ProgressPreview';
import { ApiError } from '@/types/auth';
import { downloadAuthenticated } from '@/services/apiClient';

jest.mock('@/services/apiClient', () => ({ downloadAuthenticated: jest.fn() }));
jest.mock('@/services/measurementApi', () => ({}));
jest.mock('@/features/progress/components/UploadProgressPhotoModal', () => ({}));
jest.mock('@/features/chat/chatMediaFiles', () => ({
  localCopy: (_bytes: unknown, _mime: string, id: string) => 'local:' + id, releaseLocal: jest.fn(),
}));
jest.mock('expo-router', () => ({ useFocusEffect: (cb: () => void) => jest.requireActual<typeof React>('react').useEffect(cb, [cb]) }));

const download = downloadAuthenticated as jest.Mock;
let tree: renderer.ReactTestRenderer;
afterEach(() => { act(() => tree.unmount()); download.mockReset(); });

it.each([[404, 'Ảnh hiện không khả dụng.'], [403, 'Bạn không có quyền xem ảnh này.'], [0, 'Không thể kết nối để tải ảnh.']] as const)(
  'explains %s without hiding another photo or disclosing server detail', async (status, message) => {
    download.mockRejectedValueOnce(new ApiError(status, 'private-key')).mockResolvedValue(new Uint8Array([137]));
    await act(async () => { tree = renderer.create(<><ProgressThumbnail id="old" large /><ProgressThumbnail id="good" /></>); });
    expect(JSON.stringify(tree.toJSON())).toContain(message);
    expect(JSON.stringify(tree.toJSON())).not.toContain('private-key');
    expect(tree.root.findByType(Image).props.source.uri).toBe('local:good');
    if (status === 403) {
      expect(JSON.stringify(tree.toJSON())).not.toContain('Thử lại');
    } else {
      await act(async () => tree.root.findByProps({ accessibilityLabel: 'Thử lại tải ảnh' }).props.onPress());
      expect(tree.root.findAllByType(Image)).toHaveLength(2);
      expect(download).toHaveBeenCalledTimes(3);
    }
  },
);

it('handles image decoding failure after a successful download', async () => {
  download.mockResolvedValue(new Uint8Array([137]));
  await act(async () => { tree = renderer.create(<ProgressThumbnail id="bad" />); });
  act(() => tree.root.findByType(Image).props.onError());
  expect(JSON.stringify(tree.toJSON())).toContain('Không đọc được ảnh.');
});
