import { SavedInbodyData } from './inbodySavedData';

export async function exportInbodyPdf(data: SavedInbodyData, isCurrent: () => boolean): Promise<'exported' | 'cancelled' | 'unsupported'> {
  const [{ loadInbodyFonts }, { generateSavedInbodyPdf }] = await Promise.all([
    import('./inbodyFont'),
    import('./inbodyPdf'),
  ]);
  const fonts = await loadInbodyFonts(isCurrent);
  if (!fonts) return 'cancelled';
  const bytes = await generateSavedInbodyPdf(data, fonts[0], fonts[1]);
  if (!isCurrent()) return 'cancelled';
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = 'gymstar-so-do-da-luu.pdf';
  document.body.appendChild(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'exported';
}
