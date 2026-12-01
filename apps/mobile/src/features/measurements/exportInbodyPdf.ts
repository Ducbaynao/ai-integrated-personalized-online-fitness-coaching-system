import { SavedInbodyData } from './inbodySavedData';
/** TypeScript fallback; Metro resolves the web/native adapters for supported targets. */
export async function exportInbodyPdf(_data: SavedInbodyData, _isCurrent: () => boolean): Promise<'exported' | 'cancelled' | 'unsupported'> { return 'unsupported'; }
