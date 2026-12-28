import { CoachingQrRole } from '@/types/coaching';

export interface PendingCoachingQrIntent {
  channel?: 'SOCIAL';
  publicCode: string;
  payloadVersion: 1;
  targetRole?: CoachingQrRole;
}

// In-memory only: preserves unauthenticated QR deep-link target across login without persisting raw tokens.
let pendingIntent: PendingCoachingQrIntent | null = null;

export function setPendingCoachingQrIntent(intent: PendingCoachingQrIntent): void {
  pendingIntent = intent;
}

export function getPendingCoachingQrIntent(): PendingCoachingQrIntent | null {
  return pendingIntent;
}

export function clearPendingCoachingQrIntent(): void {
  pendingIntent = null;
}

/** Apply the same format gate before and after sign-in. Only identify can authorize an action. */
export function socialQrIntent(version: unknown, code: unknown): PendingCoachingQrIntent | null {
  return version === '1' && typeof code === 'string' && /^[0-9a-f]{48}$/.test(code)
    ? {channel:'SOCIAL', publicCode:code, payloadVersion:1} : null;
}
