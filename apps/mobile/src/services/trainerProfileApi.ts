import * as apiClient from '@/services/apiClient';
import {
  CreateTrainerProfileRequest,
  TrainerProfileResponse,
  UpdateTrainerProfileRequest,
} from '@/types/trainer';

export interface TrainerProfileRequestOptions {
  sessionBinding?: apiClient.AuthSessionBinding;
  shouldContinue?: () => boolean;
}

export const trainerProfileApi = {
  /**
   * Activate Trainer capability and create initial Trainer Profile.
   * Path: /trainer-profiles (API base URL includes /api/v1).
   */
  async createTrainerProfile(
    data: CreateTrainerProfileRequest,
    options?: TrainerProfileRequestOptions,
  ): Promise<TrainerProfileResponse> {
    return apiClient.request<TrainerProfileResponse>('/trainer-profiles', {
      method: 'POST',
      requiresAuth: true,
      body: data,
      ...(options
        ? {
            expectedAuthEpoch: options.sessionBinding?.authEpoch,
            expectedCapabilityEpoch: options.sessionBinding?.capabilityEpoch,
            shouldContinue: options.shouldContinue,
            retryOn401: false,
          }
        : {}),
    });
  },

  /**
   * Get current authenticated user's Trainer Profile.
   * Path: /trainer-profiles/me.
   */
  async getMyTrainerProfile(): Promise<TrainerProfileResponse> {
    return apiClient.request<TrainerProfileResponse>('/trainer-profiles/me', {
      method: 'GET',
      requiresAuth: true,
    });
  },

  /**
   * Partially update current user's Trainer Profile.
   * Path: /trainer-profiles/me.
   */
  async updateMyTrainerProfile(data: UpdateTrainerProfileRequest): Promise<TrainerProfileResponse> {
    return apiClient.request<TrainerProfileResponse>('/trainer-profiles/me', {
      method: 'PATCH',
      requiresAuth: true,
      body: data,
    });
  },
};
