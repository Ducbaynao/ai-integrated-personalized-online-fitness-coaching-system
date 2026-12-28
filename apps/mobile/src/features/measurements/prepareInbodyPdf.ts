import type { SavedInbodyData } from './inbodySavedData';
import type { PdfMark } from './inbodyPdf';

export type PreparedPdf = { bytes: Uint8Array; pages: PdfMark[][]; filename: string };
export type PdfAction = 'download' | 'share';

export async function prepareInbodyPdf(data: SavedInbodyData, current: () => boolean): Promise<PreparedPdf | null> {
  const [{ generateSavedInbodyPdf }, { loadInbodyFonts }, Font, fonts] = await Promise.all([
    import('./inbodyPdf'), import('./inbodyFont'), import('expo-font'), import('@expo-google-fonts/be-vietnam-pro'),
  ]);
  if (!current()) return null;
  const [files] = await Promise.all([
    loadInbodyFonts(current),
    Font.loadAsync({ InbodyRegular: fonts.BeVietnamPro_400Regular, InbodyBold: fonts.BeVietnamPro_700Bold }),
  ]);
  if (!files || !current()) return null;
  const pages: PdfMark[][] = [];
  const bytes = await generateSavedInbodyPdf(data, files[0], files[1], pages);
  const measured = String(data.values.measuredAt ?? '').slice(0, 10);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(measured) ? measured : new Date().toISOString().slice(0, 10);
  return current() ? { bytes, pages, filename: 'GymStar_InBody_' + date.split('-').reverse().join('-') + '.pdf' } : null;
}
