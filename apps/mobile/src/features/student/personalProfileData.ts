import { ApiError, CurrentUserResponse } from '@/types/auth';
import { request } from '@/services/apiClient';
import { Gender, StudentProfileResponse, UpdateStudentProfileRequest } from '@/types/student';
import { validateDateOfBirth } from './studentValidation';
import { parseDateOnly } from '@/features/shared/dateInputUtils';

export interface PersonalDraft { name: string; dob: string; months: string; gender?: Gender | null }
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

export function personalDraft(name: string, profile: StudentProfileResponse): PersonalDraft {
  return { name, dob: profile.dateOfBirth ?? '', months: profile.trainingExperienceMonths?.toString() ?? '', gender: profile.gender ?? null };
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

export function createPersonalSaveIntent(draft: PersonalDraft, name: string, profile: StudentProfileResponse): PersonalSaveIntent {
  const student: UpdateStudentProfileRequest = {};
  const dob = draft.dob.trim() || null;
  const months = draft.months.trim() ? Number(draft.months) : null;
  if (dob !== profile.dateOfBirth) student.dateOfBirth = dob;
  if (draft.gender !== undefined && draft.gender !== (profile.gender ?? null)) student.gender = draft.gender;
  if (months !== profile.trainingExperienceMonths) student.trainingExperienceMonths = months;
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
