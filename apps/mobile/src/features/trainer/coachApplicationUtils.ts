import { ApiError } from '@/types/auth';
import { Gender } from '@/types/student';
import {
  SubmitTrainerApplicationRequest,
  TrainerApplicationResponse,
  TrainerDocumentUploadResponse,
} from '@/types/trainer';
import { apiErrorMessage } from '@/localization/displayLabels';
import { personalAge } from '@/features/student/personalProfileData';
import { parseDateOnly } from '@/features/shared/dateInputUtils';

export const COACH_APP_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const COACH_APP_MIN_IMAGE_DIM = 200;
export const COACH_APP_IMAGE_MIMES = ['image/jpeg', 'image/png'] as const;

export const COACH_APP_GENDERS: Gender[] = [
  'MALE',
  'FEMALE',
  'OTHER',
];

export type IdentitySlotType = 'ID_CARD_FRONT' | 'ID_CARD_BACK' | 'FACE_CAPTURE';

export interface IdentitySlotState {
  mediaId?: string;
  previewUri?: string;
  filename?: string;
  mimeType?: string;
  sizeBytes?: number;
  scanStatus?: string;
  collectionSessionId?: string;
  uploading?: boolean;
  error?: string | null;
}

export interface IdentityVerificationBundle {
  front: IdentitySlotState;
  back: IdentitySlotState;
  face: IdentitySlotState;
}

export const EMPTY_IDENTITY_BUNDLE: IdentityVerificationBundle = {
  front: {},
  back: {},
  face: {},
};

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
  | 'idCardFront'
  | 'idCardBack'
  | 'faceCapture';

export interface CoachApplicationValidationResult {
  summaryError: string | null;
  fieldErrors: Partial<Record<CoachApplicationFieldName, string>>;
}

export type CoachApplicationStep = 1 | 2 | 3;

export const COACH_APP_STEPS: Record<CoachApplicationStep, { title: string }> = {
  1: { title: 'Thông tin cá nhân' },
  2: { title: 'Kinh nghiệm & chuyên môn' },
  3: { title: 'Xác minh danh tính' },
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
  'idCardFront',
  'idCardBack',
  'faceCapture',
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

export function inferIdentityImageMime(
  filename?: string | null,
  mimeType?: string | null,
): 'image/jpeg' | 'image/png' | null {
  const normalizedMime = mimeType?.trim().toLowerCase();
  if (normalizedMime === 'image/jpg' || normalizedMime === 'image/jpeg') return 'image/jpeg';
  if (normalizedMime === 'image/png') return 'image/png';
  const lowerName = filename?.trim().toLowerCase() ?? '';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  if (lowerName.endsWith('.png')) return 'image/png';
  return null;
}

export function validateIdentityImageCandidate(file: {
  name: string;
  mimeType?: string | null;
  sizeBytes?: number | null;
  width?: number | null;
  height?: number | null;
}): string | null {
  const mime = inferIdentityImageMime(file.name, file.mimeType);
  if (!mime) {
    return `Ảnh "${file.name}" không đúng định dạng. Chỉ hỗ trợ ảnh JPG hoặc PNG.`;
  }
  if (file.sizeBytes !== undefined && file.sizeBytes !== null) {
    if (file.sizeBytes <= 0) {
      return `Ảnh "${file.name}" rỗng hoặc không đọc được.`;
    }
    if (file.sizeBytes > COACH_APP_MAX_FILE_BYTES) {
      return `Ảnh "${file.name}" vượt quá giới hạn 10 MB.`;
    }
  }
  if (
    typeof file.width === 'number' &&
    typeof file.height === 'number' &&
    file.width > 0 &&
    file.height > 0 &&
    (file.width < COACH_APP_MIN_IMAGE_DIM || file.height < COACH_APP_MIN_IMAGE_DIM)
  ) {
    return `Ảnh "${file.name}" có độ phân giải quá nhỏ. Hãy chụp ảnh rõ nét hơn (tối thiểu ${COACH_APP_MIN_IMAGE_DIM}×${COACH_APP_MIN_IMAGE_DIM} px).`;
  }
  return null;
}

export function formatDocumentSize(sizeBytes?: number): string {
  if (!sizeBytes || sizeBytes <= 0) return 'Chưa rõ dung lượng';
  if (sizeBytes >= 1024 * 1024) {
    return `${(sizeBytes / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '')} MB`;
  }
  return `${Math.max(1, Math.ceil(sizeBytes / 1024))} KB`;
}

export type IdentityUploadErrorKind =
  | 'QUALITY_INVALID'
  | 'CAPTURE_FAILED'
  | 'NETWORK_UPLOAD'
  | 'SERVICE_UNAVAILABLE';

export interface ClassifiedIdentityError {
  kind: IdentityUploadErrorKind;
  headline: string;
  detail: string;
}

export function classifyIdentityError(
  err: unknown,
  phase: 'capture' | 'upload' = 'upload',
): ClassifiedIdentityError {
  if (phase === 'capture') {
    const detail =
      err instanceof Error && err.message
        ? err.message
        : 'Không chụp được ảnh từ camera trên thiết bị. Vui lòng thử lại.';
    return {
      kind: 'CAPTURE_FAILED',
      headline: 'Không chụp được ảnh',
      detail,
    };
  }

  if (err instanceof ApiError) {
    const code = err.errorResponse?.errorCode ?? '';
    const fieldCode = err.errorResponse?.fieldErrors?.[0]?.code ?? '';
    if (
      err.status === 502 ||
      err.status === 503 ||
      err.status === 504 ||
      code === 'SCANNER_UNAVAILABLE' ||
      code === 'STORAGE_UNAVAILABLE'
    ) {
      return {
        kind: 'SERVICE_UNAVAILABLE',
        headline: 'Dịch vụ kiểm tra tạm thời không khả dụng',
        detail:
          'Hệ thống quét tệp hoặc lưu trữ ảnh đang tạm gián đoạn. Ảnh của bạn chưa được xác nhận; vui lòng thử lại sau ít phút.',
      };
    }

    if (err.status === 0 || err.status === 408) {
      return {
        kind: 'NETWORK_UPLOAD',
        headline: 'Lỗi mạng khi tải ảnh lên',
        detail:
          'Không thể kết nối tới máy chủ trong lúc tải ảnh. Hãy kiểm tra đường truyền mạng và thử lại.',
      };
    }

    if (
      err.status === 400 ||
      code === 'VALIDATION_FAILED' ||
      fieldCode === 'INVALID_IDENTITY_IMAGE' ||
      fieldCode === 'IMAGE_TOO_SMALL' ||
      fieldCode === 'INVALID_CONTENT_TYPE' ||
      fieldCode === 'Size' ||
      fieldCode === 'MALWARE_DETECTED'
    ) {
      let detail = apiErrorMessage(err);
      if (fieldCode === 'IMAGE_TOO_SMALL') {
        detail = `Độ phân giải ảnh quá nhỏ (tối thiểu ${COACH_APP_MIN_IMAGE_DIM}×${COACH_APP_MIN_IMAGE_DIM} px). Hãy đưa camera gần hơn và chụp lại.`;
      } else if (fieldCode === 'INVALID_IDENTITY_IMAGE') {
        detail = 'Tệp ảnh bị lỗi hoặc không đọc được. Vui lòng chụp lại ảnh rõ nét.';
      } else if (fieldCode === 'INVALID_CONTENT_TYPE') {
        detail = 'Định dạng ảnh không được hỗ trợ. Chỉ chấp nhận ảnh JPG hoặc PNG.';
      } else if (fieldCode === 'MALWARE_DETECTED') {
        detail = 'Tệp ảnh không vượt qua bước kiểm tra an toàn tệp.';
      }
      return {
        kind: 'QUALITY_INVALID',
        headline: 'Ảnh chưa đạt yêu cầu chất lượng',
        detail,
      };
    }

    if (err.status >= 500) {
      return {
        kind: 'SERVICE_UNAVAILABLE',
        headline: 'Dịch vụ kiểm tra tạm thời không khả dụng',
        detail: apiErrorMessage(err),
      };
    }

    return {
      kind: 'QUALITY_INVALID',
      headline: 'Không thể xử lý ảnh',
      detail: apiErrorMessage(err),
    };
  }

  if (err instanceof Error) {
    const lower = err.message.toLowerCase();
    if (
      err.name === 'AbortError' ||
      lower.includes('network') ||
      lower.includes('timeout') ||
      lower.includes('fetch') ||
      lower.includes('kết nối')
    ) {
      return {
        kind: 'NETWORK_UPLOAD',
        headline: 'Lỗi mạng khi tải ảnh lên',
        detail:
          'Mất kết nối hoặc quá thời gian chờ khi tải ảnh lên máy chủ. Vui lòng thử lại.',
      };
    }
    return {
      kind: 'QUALITY_INVALID',
      headline: 'Ảnh chưa đạt yêu cầu chất lượng',
      detail: err.message,
    };
  }

  return {
    kind: 'NETWORK_UPLOAD',
    headline: 'Lỗi mạng khi tải ảnh lên',
    detail: 'Không tải được ảnh lên máy chủ. Vui lòng kiểm tra kết nối và thử lại.',
  };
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
  identityBundle: IdentityVerificationBundle = EMPTY_IDENTITY_BUNDLE,
): CoachApplicationValidationResult {
  const full = validateCoachApplicationDraft(draft, today, identityBundle);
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
  identityBundle: IdentityVerificationBundle = EMPTY_IDENTITY_BUNDLE,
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

  if (identityBundle.front.uploading) {
    setErr('idCardFront', 'Ảnh mặt trước căn cước đang được tải lên. Vui lòng đợi.');
  } else if (!identityBundle.front.mediaId) {
    setErr('idCardFront', 'Hãy tải lên ảnh mặt trước căn cước.');
  }

  if (identityBundle.back.uploading) {
    setErr('idCardBack', 'Ảnh mặt sau căn cước đang được tải lên. Vui lòng đợi.');
  } else if (!identityBundle.back.mediaId) {
    setErr('idCardBack', 'Hãy tải lên ảnh mặt sau căn cước.');
  }

  if (identityBundle.face.uploading) {
    setErr('faceCapture', 'Ảnh khuôn mặt đang được tải lên. Vui lòng đợi.');
  } else if (!identityBundle.face.mediaId) {
    setErr('faceCapture', 'Hãy hoàn tất bước chụp khuôn mặt bằng camera trước.');
  } else if (
    identityBundle.face.mediaId === identityBundle.front.mediaId ||
    identityBundle.face.mediaId === identityBundle.back.mediaId ||
    (identityBundle.front.mediaId && identityBundle.front.mediaId === identityBundle.back.mediaId)
  ) {
    setErr('faceCapture', 'Mỗi bước xác minh phải dùng một ảnh riêng biệt.');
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

export function mapDocumentsToIdentityBundle(
  docs?: TrainerDocumentUploadResponse[] | null,
): IdentityVerificationBundle {
  if (!docs || docs.length === 0) return EMPTY_IDENTITY_BUNDLE;
  const toSlot = (doc: TrainerDocumentUploadResponse): IdentitySlotState => ({
    mediaId: doc.id,
    filename: doc.originalFilename,
    mimeType: doc.contentType,
    sizeBytes: doc.sizeBytes,
    scanStatus: doc.scanStatus,
  });

  const frontDoc = docs.find(d => d.documentType === 'ID_CARD_FRONT');
  const backDoc = docs.find(d => d.documentType === 'ID_CARD_BACK');
  const faceDoc = docs.find(d => d.documentType === 'FACE_CAPTURE');

  return {
    front: frontDoc ? toSlot(frontDoc) : {},
    back: backDoc ? toSlot(backDoc) : {},
    face: faceDoc ? toSlot(faceDoc) : {},
  };
}

export function buildSubmitPayload(
  draft: CoachApplicationFormDraft,
  identityBundle: IdentityVerificationBundle,
  submissionKey: string,
  collectionSessionId?: string | null,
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
    idCardFrontMediaId: identityBundle.front.mediaId ?? null,
    idCardBackMediaId: identityBundle.back.mediaId ?? null,
    faceCaptureMediaId: identityBundle.face.mediaId ?? null,
    submissionKey,
    ...(collectionSessionId ? { collectionSessionId } : {}),
  };
}
