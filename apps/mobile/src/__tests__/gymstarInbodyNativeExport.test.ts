import { exportInbodyPdf } from '@/features/measurements/exportInbodyPdf.native';
import { Directory } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
const mockWrite = jest.fn(), mockDelete = jest.fn();
jest.mock('expo-file-system', () => ({ Directory: { pickDirectoryAsync: jest.fn() }, Paths: { cache: 'file:///cache' }, File: jest.fn().mockImplementation(() => ({ uri: 'file:///cache/this-operation.pdf', write: mockWrite, delete: mockDelete })) }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
const data = { bytes: new Uint8Array([1,2]), filename: 'test.pdf', pages: [[]] };
beforeEach(() => {
  jest.clearAllMocks();
  (Sharing.isAvailableAsync as jest.Mock).mockResolvedValue(true);
  (Sharing.shareAsync as jest.Mock).mockResolvedValue(undefined);
});
it('does not write when the owner changes during folder selection', async () => {
  let current = true;
  (Directory.pickDirectoryAsync as jest.Mock).mockImplementationOnce(async () => { current = false; return {}; });
  expect(await exportInbodyPdf(data, () => current, 'download')).toBe('cancelled');
  expect(mockWrite).not.toHaveBeenCalled();
});
it('writes identical preview bytes to the selected folder', async () => {
  const write = jest.fn();
  (Directory.pickDirectoryAsync as jest.Mock).mockResolvedValueOnce({ createFile: () => ({ write }) });
  expect(await exportInbodyPdf(data, () => true, 'download')).toBe('exported');
  expect(write).toHaveBeenCalledWith(data.bytes);
});
it('shares a PDF with native MIME/UTI and cleans only its own temporary file on success or failure', async () => {
  expect(await exportInbodyPdf(data, () => true, 'share')).toBe('exported');
  expect(Sharing.shareAsync).toHaveBeenCalledWith('file:///cache/this-operation.pdf', expect.objectContaining({ mimeType: 'application/pdf', UTI: 'com.adobe.pdf' })); expect(mockDelete).toHaveBeenCalledTimes(1);
  (Sharing.shareAsync as jest.Mock).mockRejectedValueOnce(new Error('Synthetic share failure'));
  await expect(exportInbodyPdf(data, () => true, 'share')).rejects.toThrow('Synthetic share failure'); expect(mockDelete).toHaveBeenCalledTimes(2);
});
