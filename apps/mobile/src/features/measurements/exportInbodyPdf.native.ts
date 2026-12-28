import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { PreparedPdf, PdfAction } from './prepareInbodyPdf';

export async function exportInbodyPdf(pdf: PreparedPdf, isCurrent: () => boolean, action: PdfAction) {
  if (!isCurrent()) return 'cancelled';
  if (action === 'download') {
    let directory: Directory;
    try {
      directory = await Directory.pickDirectoryAsync();
    } catch (error) {
      if (error instanceof Error && /cancel|dismiss/i.test(error.message)) return 'cancelled';
      throw error;
    }
    if (!isCurrent()) return 'cancelled';
    const file = directory.createFile(pdf.filename, 'application/pdf');
    file.write(pdf.bytes);
    return 'exported';
  }
  if (!(await Sharing.isAvailableAsync())) return 'unsupported';
  if (!isCurrent()) return 'cancelled';
  const temporary = new File(Paths.cache, Date.now() + '-' + pdf.filename);
  try {
    temporary.write(pdf.bytes);
    if (!isCurrent()) return 'cancelled';
    await Sharing.shareAsync(temporary.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Chia sẻ phiếu InBody' });
    return isCurrent() ? 'exported' : 'cancelled';
  } finally { try { temporary.delete(); } catch { /* Only this operation's cache file. */ } }
}
