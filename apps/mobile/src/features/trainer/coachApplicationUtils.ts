import { Gender } from '@/types/student';
import {
  SubmitTrainerApplicationRequest,
  TrainerApplicationResponse,
} from '@/types/trainer';
import { selectableGenders } from '@/localization/displayLabels';
import { personalAge } from '@/features/student/personalProfileData';
import { parseDateOnly } from '@/features/shared/dateInputUtils';

export const COACH_APP_MAX_FILE_BYTES = 10 * 1024 * 1024;

export const COACH_APP_GENDERS = selectableGenders;


export interface CoachApplicationFormDraft {
  fullName: string;
  dateOfBirth: string;
  gender: Gender | '';
  contactEmail: string;
  contactPhone: string;
  yearsExperience: string;
  specialties: string;
  bio: string;
  achievements: string;
}

export type CoachApplicationFieldName =
  | 'fullName'
  | 'dateOfBirth'
  | 'gender'
  | 'contactEmail'
  | 'contactPhone'
  | 'yearsExperience'
  | 'specialties'
  | 'bio'
  | 'achievements'
  | 'certificates';

export interface CoachApplicationValidationResult {
  summaryError: string | null;
  fieldErrors: Partial<Record<CoachApplicationFieldName, string>>;
}

export type CoachApplicationStep = 1 | 2 | 3;

export const COACH_APP_STEPS: Record<CoachApplicationStep, { title: string }> = {
  1: { title: 'Thông tin cá nhân' },
  2: { title: 'Kinh nghiệm & chuyên môn' },
  3: { title: 'Chứng chỉ chuyên môn' },
};

const STEP_1_FIELDS: readonly CoachApplicationFieldName[] = [
  'fullName',
  'dateOfBirth',
  'gender',
  'contactEmail',
  'contactPhone',
];

const STEP_2_FIELDS: readonly CoachApplicationFieldName[] = [
  'yearsExperience',
  'specialties',
  'bio',
  'achievements',
];

const STEP_3_FIELDS: readonly CoachApplicationFieldName[] = [
  'certificates',
];

const EMAIL_REGEX = /^\S+@[^\s@]+\.[^\s@]+$/;
const PHONE_CHAR_REGEX = /^[+\d\s().-]+$/;

export function generateSubmissionKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const hex = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).slice(1);
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-8${hex().slice(1)}-${hex()}${hex()}${hex()}`;
}

export function formatDocumentSize(sizeBytes?: number): string {
  if (!sizeBytes || sizeBytes <= 0) return 'Chưa rõ dung lượng';
  if (sizeBytes >= 1024 * 1024) {
    return `${(sizeBytes / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '')} MB`;
  }
  return `${Math.max(1, Math.ceil(sizeBytes / 1024))} KB`;
}

export function computeApplicationAge(birthDate: string, today: string): number | null {
  if (!birthDate || !parseDateOnly(birthDate) || birthDate > today) {
    return null;
  }
  const age = personalAge(birthDate, today);
  if (age === null || age < 0 || age > 120) {
    return null;
  }
  return age;
}

export function parseYearsExperience(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const num = Number(normalized);
  if (!Number.isFinite(num)) return null;
  return num;
}

export function findFirstInvalidStep(
  fieldErrors: Partial<Record<CoachApplicationFieldName, string>>,
): CoachApplicationStep | null {
  for (const field of STEP_1_FIELDS) {
    if (fieldErrors[field]) return 1;
  }
  for (const field of STEP_2_FIELDS) {
    if (fieldErrors[field]) return 2;
  }
  for (const field of STEP_3_FIELDS) {
    if (fieldErrors[field]) return 3;
  }
  return null;
}

export function validateCoachApplicationStep(
  step: CoachApplicationStep,
  draft: CoachApplicationFormDraft,
  today: string,
  certificateIds: readonly string[] = [],
): CoachApplicationValidationResult {
  const full = validateCoachApplicationDraft(draft, today, certificateIds);
  const allowedFields =
    step === 1 ? STEP_1_FIELDS : step === 2 ? STEP_2_FIELDS : STEP_3_FIELDS;
  const fieldErrors: Partial<Record<CoachApplicationFieldName, string>> = {};
  for (const field of allowedFields) {
    if (full.fieldErrors[field]) {
      fieldErrors[field] = full.fieldErrors[field];
    }
  }
  return {
    summaryError: Object.values(fieldErrors)[0] ?? null,
    fieldErrors,
  };
}

export function validateCoachApplicationDraft(
  draft: CoachApplicationFormDraft,
  today: string,
  certificateIds: readonly string[] = [],
): CoachApplicationValidationResult {
  const fieldErrors: Partial<Record<CoachApplicationFieldName, string>> = {};
  const setErr = (field: CoachApplicationFieldName, msg: string) => {
    if (!fieldErrors[field]) fieldErrors[field] = msg;
  };

  const fullName = draft.fullName.trim();
  if (!fullName || fullName.length > 80) {
    setErr('fullName', 'Hãy nhập họ và tên (tối đa 80 ký tự).');
  }

  const age = computeApplicationAge(draft.dateOfBirth.trim(), today);
  if (age === null) {
    setErr('dateOfBirth', 'Ngày sinh không hợp lệ.');
  }

  if (!draft.gender || !COACH_APP_GENDERS.includes(draft.gender as Gender)) {
    setErr('gender', 'Hãy chọn giới tính.');
  }

  const email = draft.contactEmail.trim();
  if (!email || email.length > 160 || !EMAIL_REGEX.test(email)) {
    setErr('contactEmail', 'Hãy nhập email liên hệ hợp lệ.');
  }

  const phone = draft.contactPhone.trim();
  const digits = phone.replace(/\D/g, '');
  if (!phone || phone.length > 25 || !PHONE_CHAR_REGEX.test(phone) || digits.length < 8 || digits.length > 15) {
    setErr('contactPhone', 'Hãy nhập số điện thoại liên hệ hợp lệ (8–15 chữ số).');
  }

  const exp = parseYearsExperience(draft.yearsExperience);
  const maxAllowedExp = age === null ? 70 : Math.min(70, age);
  if (exp === null || exp < 0 || exp > maxAllowedExp) {
    setErr(
      'yearsExperience',
      age !== null && maxAllowedExp < 70
        ? `Số năm kinh nghiệm PT phải từ 0 đến ${maxAllowedExp} năm.`
        : 'Số năm kinh nghiệm PT phải từ 0 đến 70 năm.',
    );
  }

  if (draft.specialties.trim().length > 300) {
    setErr('specialties', 'Chuyên môn tối đa 300 ký tự.');
  }
  if (draft.bio.trim().length > 2000) {
    setErr('bio', 'Giới thiệu bản thân tối đa 2.000 ký tự.');
  }
  if (draft.achievements.trim().length > 2000) {
    setErr('achievements', 'Thành tích tối đa 2.000 ký tự.');
  }

  if (!certificateIds.length || certificateIds.length > 5 || new Set(certificateIds).size !== certificateIds.length || certificateIds.some(id => !id)) {
    setErr('certificates', 'Vui lòng đính kèm từ 1 đến 5 chứng chỉ chuyên môn khác nhau.');
  }

  const firstError = Object.values(fieldErrors)[0] ?? null;
  return { summaryError: firstError, fieldErrors };
}

const ALL_BACKEND_GENDERS: readonly Gender[] = [
  'MALE',
  'FEMALE',
  'NON_BINARY',
  'OTHER',
  'PREFER_NOT_TO_SAY',
];

export function buildInitialDraft(args: {
  application?: TrainerApplicationResponse | null;
  displayName?: string | null;
  email?: string | null;
  dateOfBirth?: string | null;
  gender?: Gender | null;
}): CoachApplicationFormDraft {
  const { application, displayName, email, dateOfBirth, gender } = args;
  const fallbackGender = gender && ALL_BACKEND_GENDERS.includes(gender) ? gender : '';
  if (application && (application.fullName || application.contactEmail || application.contactPhone || application.dateOfBirth)) {
    const appGender =
      application.gender && ALL_BACKEND_GENDERS.includes(application.gender as Gender)
        ? (application.gender as Gender)
        : fallbackGender;
    return {
      fullName: application.fullName ?? displayName ?? '',
      dateOfBirth: application.dateOfBirth ?? dateOfBirth ?? '',
      gender: appGender,
      contactEmail: application.contactEmail ?? email ?? '',
      contactPhone: application.contactPhone ?? '',
      yearsExperience:
        application.yearsExperience !== null && application.yearsExperience !== undefined
          ? String(application.yearsExperience)
          : '',
      specialties: application.specialties ?? '',
      bio: application.bio ?? application.applicantNote ?? '',
      achievements: application.achievements ?? '',
    };
  }
  return {
    fullName: displayName ?? '',
    dateOfBirth: dateOfBirth ?? '',
    gender: fallbackGender,
    contactEmail: email ?? '',
    contactPhone: '',
    yearsExperience: '',
    specialties: '',
    bio: application?.applicantNote ?? '',
    achievements: '',
  };
}

export function buildSubmitPayload(
  draft: CoachApplicationFormDraft,
  certificateIds: readonly string[],
  submissionKey: string,
): SubmitTrainerApplicationRequest {
  const exp = parseYearsExperience(draft.yearsExperience) ?? 0;
  return {
    fullName: draft.fullName.trim(),
    dateOfBirth: draft.dateOfBirth.trim(),
    gender: draft.gender as Gender,
    contactEmail: draft.contactEmail.trim(),
    contactPhone: draft.contactPhone.trim(),
    yearsExperience: exp,
    specialties: draft.specialties.trim() || null,
    bio: draft.bio.trim() || null,
    achievements: draft.achievements.trim() || null,
    documentMediaIds: [...certificateIds],
    submissionKey,
  };
}
