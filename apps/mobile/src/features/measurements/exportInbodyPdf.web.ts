import type { PreparedPdf, PdfAction } from './prepareInbodyPdf';

export async function exportInbodyPdf(pdf: PreparedPdf, isCurrent: () => boolean, action: PdfAction) {
  if (!isCurrent()) return 'cancelled';
  const file = new File([new Uint8Array(pdf.bytes)], pdf.filename, { type: 'application/pdf' });
  if (action === 'share') {
    const payload = { files: [file], title: 'Phiếu InBody' };
    if (!navigator.share || !navigator.canShare?.(payload)) return 'unsupported';
    try {
      await navigator.share(payload);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return 'cancelled';
      throw error;
    }
  } else {
    const url = URL.createObjectURL(file);
    try {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = pdf.filename;
      document.body.appendChild(anchor);
      try { anchor.click(); } finally { anchor.remove(); }
    } finally { setTimeout(() => URL.revokeObjectURL(url), 10000); }
  }
  return 'exported';
}
