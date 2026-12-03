import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { SavedInbodyData } from './inbodySavedData';
import { generateSavedInbodyPdf } from './inbodyPdf';
import { loadInbodyFonts } from './inbodyFont';

export async function exportInbodyPdf(data: SavedInbodyData, isCurrent: () => boolean): Promise<'exported' | 'cancelled' | 'unsupported'> {
  if (!isCurrent()) return 'cancelled';
  const available = await Sharing.isAvailableAsync();
  if (!isCurrent()) return 'cancelled';
  if (!available) return 'unsupported';
  const fonts = await loadInbodyFonts(isCurrent);
  if (!fonts) return 'cancelled';
  const bytes = await generateSavedInbodyPdf(data, fonts[0], fonts[1]);
  if (!isCurrent()) return 'cancelled';
  const temporary = new File(Paths.cache, `gymstar-inbody-${Date.now()}.pdf`);
  try {
    temporary.write(bytes);
    if (!isCurrent()) return 'cancelled';
    await Sharing.shareAsync(temporary.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Chia sẻ số đo đã lưu' });
    return isCurrent() ? 'exported' : 'cancelled';
  } finally { try { temporary.delete(); } catch { /* Cleanup only this operation's cache file. */ } }
}
