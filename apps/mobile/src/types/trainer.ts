import type { Gender } from '@/types/student';

export type TrainerVerificationStatus =
  | 'NOT_SUBMITTED'
  | 'PENDING'
  | 'VERIFIED'
  | 'REJECTED'
  | 'SUSPENDED';

export type TrainerActivityStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';

export type CoachingBlockingReason =
  | 'PROFILE_NOT_FOUND'
  | 'APPLICATION_NOT_SUBMITTED'
  | 'VERIFICATION_PENDING'
  | 'VERIFICATION_REJECTED'
  | 'VERIFICATION_EXPIRED'
  | 'VERIFICATION_REVOKED'
  | 'ACTIVITY_SUSPENDED'
  | 'ACTIVITY_INACTIVE'
  | 'POLICY_RESTRICTION';

export interface CoachingEligibility {
  eligible: boolean;
  blockingReasons: CoachingBlockingReason[];
}

export interface TrainerProfileResponse {
  userId: string;
  publicSlug: string | null;
  bio: string | null;
  yearsExperience: number | null;
  acceptingStudents: boolean;
  verificationStatus: TrainerVerificationStatus;
  activityStatus: TrainerActivityStatus;
  coachingEligibility: CoachingEligibility;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTrainerProfileRequest {
  publicSlug?: string | null;
  bio?: string | null;
  yearsExperience?: number | null;
  acceptingStudents?: boolean;
}

export interface UpdateTrainerProfileRequest {
  publicSlug?: string | null;
  bio?: string | null;
  yearsExperience?: number | null;
  acceptingStudents?: boolean;
}

export type TrainerIdentityDocumentType =
  | 'VERIFICATION_DOCUMENT'
  | 'ID_CARD_FRONT'
  | 'ID_CARD_BACK'
  | 'FACE_CAPTURE';

export interface TrainerDocumentUploadResponse {
  id: string;
  originalFilename: string;
  contentType: string;
  sizeBytes: number;
  scanStatus: string;
  documentType?: TrainerIdentityDocumentType | string;
  createdAt: string;
}

export interface TrainerApplicationResponse {
  id: string;
  trainerId: string;
  status: TrainerVerificationStatus;
  submittedAt: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  applicantNote?: string | null;
  fullName?: string | null;
  dateOfBirth?: string | null;
  gender?: Gender | string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  yearsExperience?: number | null;
  specialties?: string | null;
  bio?: string | null;
  achievements?: string | null;
  certificateTitle?: string | null;
  documentMediaIds?: string[];
  documents?: TrainerDocumentUploadResponse[];
  updatedAt: string | null;
}

export interface SubmitTrainerApplicationRequest {
  certificateIds?: string[];
  documentMediaIds?: string[];
  applicantNote?: string;
  fullName?: string;
  dateOfBirth?: string;
  gender?: Gender;
  contactEmail?: string;
  contactPhone?: string;
  yearsExperience?: number;
  specialties?: string | null;
  bio?: string | null;
  achievements?: string | null;
  certificateTitle?: string | null;
  submissionKey?: string;
  idCardFrontMediaId?: string | null;
  idCardBackMediaId?: string | null;
  faceCaptureMediaId?: string | null;
  collectionSessionId?: string | null;
}
