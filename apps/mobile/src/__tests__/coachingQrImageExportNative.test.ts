import { useCoachingQrImageExport } from '@/features/coaching/useCoachingQrImageExport.native';
import * as MediaLibrary from 'expo-media-library/legacy';

const mockRequestExport = jest.fn();
jest.mock('expo-media-library/legacy', () => ({
  usePermissions: jest.fn(() => [null, mockRequestExport]),
  saveToLibraryAsync: jest.fn(),
}));
jest.mock('expo-file-system', () => ({File: jest.fn(), Paths: {cache: ''}}));

it('defers checking QR photo access until an explicit save action', async () => {
  const {saveImage} = useCoachingQrImageExport();
  expect(MediaLibrary.usePermissions).toHaveBeenCalledWith(expect.objectContaining({get: false, writeOnly: true}));
  expect(mockRequestExport).not.toHaveBeenCalled();
  mockRequestExport.mockResolvedValueOnce({granted: false});
  await expect(saveImage(new Uint8Array([1]), 'qr.png', () => true)).resolves.toBe('permission-denied');
  expect(mockRequestExport).toHaveBeenCalledTimes(1);
  expect(MediaLibrary.saveToLibraryAsync).not.toHaveBeenCalled();
});
