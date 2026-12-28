import type { PreparedPdf, PdfAction } from './prepareInbodyPdf';
/** TypeScript fallback; Metro resolves the web/native adapters for supported targets. */
export async function exportInbodyPdf(_pdf: PreparedPdf, _isCurrent: () => boolean, _action: PdfAction): Promise<'exported' | 'cancelled' | 'unsupported'> { return 'unsupported'; }
