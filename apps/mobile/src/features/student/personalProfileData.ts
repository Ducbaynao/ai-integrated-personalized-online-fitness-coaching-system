import { ApiError, CurrentUserResponse } from '@/types/auth';
import { request } from '@/services/apiClient';
import { Gender, StudentProfileResponse, UpdateStudentProfileRequest } from '@/types/student';
import { validateDateOfBirth } from './studentValidation';
import { parseDateOnly } from '@/features/shared/dateInputUtils';

export interface PersonalDraft { name: string; dob: string; months: string; level?: StudentProfileResponse['trainingExperienceLevel']; gender?: Gender | null }
export function personalInitials(name: string): string {
  return (name.match(/[\p{L}\p{N}]+/gu) ?? []).slice(-2).map(word => Array.from(word)[0]).join('').toUpperCase() || '?';
}
export function personalAge(birthDate: string, today: string): number | null {
  const birth = parseDateOnly(birthDate), at = parseDateOnly(today);
  if (!birth || !at || birth.year < 1) return null;
  const age = at.year - birth.year - (at.month < birth.month || at.month === birth.month && at.day < birth.day ? 1 : 0);
  return age < 0 ? null : age;
}
export interface PersonalSaveIntent {
  name?: string;
  student?: UpdateStudentProfileRequest;
  nameDone: boolean;
  studentDone: boolean;
}

export function personalDraft(name: string, profile: StudentProfileResponse | undefined): PersonalDraft {
  if (!profile) return {name, dob: '', months: '', gender: null};
  return { name, level: profile.trainingExperienceLevel, dob: profile.dateOfBirth ?? '', months: profile.trainingExperienceMonths?.toString() ?? '', gender: profile.gender ?? null };
}

export function validatePersonalDraft(draft: PersonalDraft): string | null {
  if (!draft.name.trim() || draft.name.trim().length > 160) return 'Tên cần từ 1 đến 160 ký tự.';
  if (draft.gender != null && !['MALE', 'FEMALE', 'NON_BINARY', 'OTHER', 'PREFER_NOT_TO_SAY'].includes(draft.gender)) return 'Giới tính chưa hợp lệ.';
  const dateError = validateDateOfBirth(draft.dob);
  if (dateError) return dateError;
  // Database nonnegative_numeric is numeric(18,6): reject silent rounding/overflow.
  const months = draft.months.trim();
  if (months && (!/^\d{1,12}(\.\d{1,6})?$/.test(months) || !Number.isFinite(Number(months)))) return 'Kinh nghiệm cần là số tháng không âm, tối đa 12 chữ số và 6 số thập phân.';
  const canonicalDecimal = (value: string) => { const [whole, fraction = ''] = value.split('.'); return (whole.replace(/^0+(?=\d)/, '') || '0') + '.' + fraction.padEnd(6, '0'); };
  if (months && canonicalDecimal(months) !== Number(months).toFixed(6)) return 'Số tháng quá lớn để giữ chính xác phần thập phân. Vui lòng giảm số chữ số.';
  return null;
}

export function createPersonalSaveIntent(draft: PersonalDraft, name: string, profile: StudentProfileResponse | undefined): PersonalSaveIntent {
  if (!profile) {
    const nextName = draft.name.trim() !== name ? draft.name.trim() : undefined;
    return {name: nextName, nameDone: !nextName, studentDone: true};
  }
  const student: UpdateStudentProfileRequest = {};
  const dob = draft.dob.trim() || null;
  const months = draft.months.trim() ? Number(draft.months) : null;
  if (dob !== profile.dateOfBirth) student.dateOfBirth = dob;
  if (draft.gender !== undefined && draft.gender !== (profile.gender ?? null)) student.gender = draft.gender;
  if (months !== profile.trainingExperienceMonths) student.trainingExperienceMonths = months;
  if (draft.level !== undefined && draft.level !== profile.trainingExperienceLevel) {
    student.trainingExperienceLevel = draft.level;
  }
  const nextName = draft.name.trim() !== name ? draft.name.trim() : undefined;
  return { name: nextName, student: Object.keys(student).length ? student : undefined, nameDone: !nextName, studentDone: !Object.keys(student).length };
}

export const personalProfileApi = {
  updateName: (displayName: string, shouldContinue: () => boolean) => request<CurrentUserResponse>('/users/me', { method: 'PATCH', requiresAuth: true, body: { displayName }, shouldContinue }),
  updateStudent: (body: UpdateStudentProfileRequest, shouldContinue: () => boolean) => request<StudentProfileResponse>('/student-profiles/me', { method: 'PATCH', requiresAuth: true, body, shouldContinue }),
};

/** Absolute PATCHes have no command key. Retry only the frozen uncertain step; never resend a known success. */
export async function executePersonalSave(intent: PersonalSaveIntent, live: () => boolean, onStudent: (profile: StudentProfileResponse) => void) {
  if (!live()) return;
  if (!intent.nameDone && intent.name !== undefined) {
    await personalProfileApi.updateName(intent.name, live);
    if (!live()) return;
    intent.nameDone = true;
  }
  if (!live()) return;
  if (!intent.studentDone && intent.student) {
    const saved = await personalProfileApi.updateStudent(intent.student, live);
    if (!live()) return;
    intent.studentDone = true;
    onStudent(saved);
  }
}

export function isDefinitiveProfileFailure(error: unknown) {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 && ![408, 429].includes(error.status);
}

export type SocialPlatform = 'zalo' | 'facebook' | 'instagram';

export const SOCIAL_DOMAINS: Record<SocialPlatform, string> = {
  zalo: 'zalo.me',
  facebook: 'facebook.com',
  instagram: 'instagram.com',
};

export const SOCIAL_LABELS: Record<SocialPlatform, string> = {
  zalo: 'Zalo',
  facebook: 'Facebook',
  instagram: 'Instagram',
};

export interface SocialLinksDraft {
  zaloUrl: string;
  facebookUrl: string;
  instagramUrl: string;
}

export function isValidSocialUrl(raw: string, platform: SocialPlatform): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 512) return false;
  try {
    const parsed = new URL(trimmed);
    const domain = SOCIAL_DOMAINS[platform];
    const host = parsed.hostname.toLowerCase();
    return (
      parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password &&
      (host === domain || host.endsWith('.' + domain))
    );
  } catch {
    return false;
  }
}

export function validateSocialLinksDraft(draft: SocialLinksDraft): string | null {
  const checks: [SocialPlatform, string][] = [
    ['zalo', draft.zaloUrl],
    ['facebook', draft.facebookUrl],
    ['instagram', draft.instagramUrl],
  ];
  for (const [platform, value] of checks) {
    if (!isValidSocialUrl(value, platform)) {
      return `Liên kết ${SOCIAL_LABELS[platform]} cần dùng https://${SOCIAL_DOMAINS[platform]}/…`;
    }
  }
  return null;
}

export function hasSocialLinksChanged(
  draft: SocialLinksDraft,
  baseline: { zaloUrl: string | null; facebookUrl: string | null; instagramUrl: string | null },
): boolean {
  return (
    (draft.zaloUrl.trim() || null) !== (baseline.zaloUrl ?? null) ||
    (draft.facebookUrl.trim() || null) !== (baseline.facebookUrl ?? null) ||
    (draft.instagramUrl.trim() || null) !== (baseline.instagramUrl ?? null)
  );
}

export function createSocialCommandKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `social-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
