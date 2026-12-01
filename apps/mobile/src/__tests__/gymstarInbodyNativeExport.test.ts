import { exportInbodyPdf } from '@/features/measurements/exportInbodyPdf.native';
import { loadInbodyFonts } from '@/features/measurements/inbodyFont';
import * as Sharing from 'expo-sharing';
const mockWrite = jest.fn(), mockDelete = jest.fn();
jest.mock('expo-file-system', () => ({ Paths: { cache: 'file:///cache' }, File: jest.fn().mockImplementation(() => ({ uri: 'file:///cache/this-operation.pdf', write: mockWrite, delete: mockDelete })) }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock('@/features/measurements/inbodyFont', () => ({ loadInbodyFonts: jest.fn() }));
jest.mock('@/features/measurements/inbodyPdf', () => ({ generateSavedInbodyPdf: jest.fn(async () => new Uint8Array([1, 2])) }));
const data = { name: 'Synthetic QA', values: {}, sources: [] };
beforeEach(() => { jest.clearAllMocks(); (Sharing.isAvailableAsync as jest.Mock).mockResolvedValue(true); (Sharing.shareAsync as jest.Mock).mockResolvedValue(undefined); (loadInbodyFonts as jest.Mock).mockResolvedValue([new Uint8Array(), new Uint8Array()]); });
it('does not create or share a file when the owner changes while reading the font', async () => {
  let current = true;
  (loadInbodyFonts as jest.Mock).mockImplementation(async () => { current = false; return [new Uint8Array(), new Uint8Array()]; });
  expect(await exportInbodyPdf(data, () => current)).toBe('cancelled'); expect(mockWrite).not.toHaveBeenCalled(); expect(Sharing.shareAsync).not.toHaveBeenCalled();
});
it('shares a PDF with native MIME/UTI and cleans only its own temporary file on success or failure', async () => {
  expect(await exportInbodyPdf(data, () => true)).toBe('exported');
  expect(Sharing.shareAsync).toHaveBeenCalledWith('file:///cache/this-operation.pdf', expect.objectContaining({ mimeType: 'application/pdf', UTI: 'com.adobe.pdf' })); expect(mockDelete).toHaveBeenCalledTimes(1);
  (Sharing.shareAsync as jest.Mock).mockRejectedValueOnce(new Error('Synthetic share failure'));
  await expect(exportInbodyPdf(data, () => true)).rejects.toThrow('Synthetic share failure'); expect(mockDelete).toHaveBeenCalledTimes(2);
});
