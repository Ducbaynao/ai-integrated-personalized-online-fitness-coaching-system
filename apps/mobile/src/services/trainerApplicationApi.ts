import { Platform } from 'react-native';
import * as apiClient from '@/services/apiClient';
import { ApiError } from '@/types/auth';
import {
  SubmitTrainerApplicationRequest,
  TrainerApplicationResponse,
  TrainerDocumentUploadResponse,
  TrainerIdentityDocumentType,
} from '@/types/trainer';

export interface UploadDocumentOptions {
  sessionBinding?: apiClient.AuthSessionBinding;
  shouldContinue?: () => boolean;
  documentType?: TrainerIdentityDocumentType;
  collectionSessionId?: string;
}

export const trainerApplicationApi = {
  /**
   * Submit an initial or resubmitted Trainer verification application.
   * Path: /trainer-applications (API base URL includes /api/v1).
   */
  async submitApplication(data: SubmitTrainerApplicationRequest, options?: UploadDocumentOptions): Promise<TrainerApplicationResponse> {
    return apiClient.request<TrainerApplicationResponse>('/trainer-applications', {
      method: 'POST',
      requiresAuth: true,
      body: data,
      ...(options ? { expectedAuthEpoch: options.sessionBinding?.authEpoch, expectedCapabilityEpoch: options.sessionBinding?.capabilityEpoch, shouldContinue: options.shouldContinue, retryOn401: false } : {}),
    });
  },

  /**
   * Upload a verification document (PDF, PNG, JPEG).
   * Path: /trainer-applications/documents (API base URL includes /api/v1).
   */
  async uploadDocument(
    fileUri: string,
    filename: string,
    mimeType: string,
    fileBlob?: Blob,
    optionsOrGuard?: (() => boolean) | UploadDocumentOptions,
  ): Promise<TrainerDocumentUploadResponse> {
    const options: UploadDocumentOptions =
      typeof optionsOrGuard === 'function'
        ? { shouldContinue: optionsOrGuard }
        : (optionsOrGuard ?? {});
    const initialBinding = options.sessionBinding ?? apiClient.getAuthSessionBinding?.();
    const assertSameSession = () => {
      if (initialBinding && apiClient.getAuthSessionBinding) {
        const current = apiClient.getAuthSessionBinding();
        if (
          current.authEpoch !== initialBinding.authEpoch ||
          current.capabilityEpoch !== initialBinding.capabilityEpoch
        ) {
          throw new ApiError(401, 'Phiên đăng nhập đã thay đổi.');
        }
      }
      if (options.shouldContinue && !options.shouldContinue()) {
        const abortError = new Error('The operation was aborted');
        abortError.name = 'AbortError';
        throw abortError;
      }
    };

    assertSameSession();
    const formData = new FormData();
    // Expo SDK 57 fetch serializes Blob/File bytes, not React Native's legacy { uri } form part.
    if (fileBlob) {
      formData.append('file', fileBlob, filename);
    } else {
      const localResponse = await fetch(fileUri);
      assertSameSession();
      if (!localResponse.ok) {
        throw new Error('Không thể đọc tệp tài liệu đã chọn. Vui lòng chọn lại.');
      }
      const localBlob = await localResponse.blob();
      assertSameSession();
      formData.append('file', localBlob.slice(0, localBlob.size, mimeType), filename);
    }

    assertSameSession();
    const params: string[] = [];
    if (options.documentType) {
      params.push(`documentType=${encodeURIComponent(options.documentType)}`);
    }
    if (options.collectionSessionId) {
      params.push(`collectionSessionId=${encodeURIComponent(options.collectionSessionId)}`);
    }
    const querySuffix = params.length > 0 ? `?${params.join('&')}` : '';
    return apiClient.request<TrainerDocumentUploadResponse>(`/trainer-applications/documents${querySuffix}`, {
      method: 'POST',
      requiresAuth: true,
      ...(initialBinding
        ? {
            expectedAuthEpoch: initialBinding.authEpoch,
            expectedCapabilityEpoch: initialBinding.capabilityEpoch,
          }
        : {}),
      ...(options.shouldContinue ? { shouldContinue: options.shouldContinue } : {}),
      retryOn401: false,
      body: formData,
    });
  },

  /**
   * Get current authenticated trainer's verification application.
   * Path: /trainer-applications/me/current.
   */
  async getCurrentApplication(): Promise<TrainerApplicationResponse> {
    return apiClient.request<TrainerApplicationResponse>('/trainer-applications/me/current', {
      method: 'GET',
      requiresAuth: true,
    });
  },

  async loadOwnDocumentPreviewUri(
    mediaId: string,
    shouldContinue: () => boolean,
    signal?: AbortSignal,
  ): Promise<string | null> {
    const bytes = await apiClient.downloadAuthenticated(
      `/trainer-applications/documents/${encodeURIComponent(mediaId)}/download`,
      false,
      shouldContinue,
      signal,
    );
    if (!shouldContinue()) return null;
    if (Platform.OS === 'web' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      return URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer]));
    }
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    if (typeof btoa === 'function') {
      return `data:image/jpeg;base64,${btoa(binary)}`;
    }
    return null;
  },
};
