import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { downloadAuthenticated, getAuthSessionBinding, request } from './apiClient';

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
export const ALLOWED_AVATAR_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export interface AvatarUploadResponse {
  mediaId: string;
  contentType: string;
  sizeBytes: number;
  updatedAt: string;
}

export interface UserSocialLinksResponse {
  version: number;
  zaloUrl: string | null;
  facebookUrl: string | null;
  instagramUrl: string | null;
  updatedAt: string | null;
}

export interface UpdateUserSocialLinksRequest {
  commandKey: string;
  expectedVersion?: number | null;
  zaloUrl?: string | null;
  facebookUrl?: string | null;
  instagramUrl?: string | null;
}

export function detectImageMime(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export function releaseAvatarUri(uri: string | null | undefined): void {
  if (!uri) return;
  if (Platform.OS === 'web') {
    if (uri.startsWith('blob:')) URL.revokeObjectURL(uri);
    return;
  }
  const cachePrefix = Paths.cache.uri.replace(/\/$/, '') + '/';
  if (uri.startsWith(cachePrefix) && !uri.includes('/../')) {
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch {
      /* Ignore OS cache cleanup failures. */
    }
  }
}

export function createLocalAvatarUri(bytes: Uint8Array, id: string): string {
  const mime = detectImageMime(bytes) ?? 'image/jpeg';
  if (Platform.OS === 'web') {
    return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
  }
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const file = new File(Paths.cache, `avatar-${id}-${Date.now()}.${ext}`);
  try {
    file.create();
    file.write(bytes);
    return file.uri;
  } catch (error) {
    releaseAvatarUri(file.uri);
    throw error;
  }
}

export const userAvatarApi = {
  async loadOwnAvatarUri(mediaId: string, live: () => boolean, signal?: AbortSignal): Promise<string> {
    const bytes = await downloadAuthenticated('/users/me/avatar', false, live, signal);
    if (!live()) {
      const abortError = new Error('The operation was aborted');
      abortError.name = 'AbortError';
      throw abortError;
    }
    return createLocalAvatarUri(bytes, mediaId);
  },

  async uploadAvatar(
    draft: { uri: string; name: string; mime: string; file?: Blob; sizeBytes?: number },
    shouldContinue: () => boolean,
  ): Promise<AvatarUploadResponse> {
    const binding = getAuthSessionBinding();
    const check = () => {
      if (!shouldContinue()) {
        const abortError = new Error('The operation was aborted');
        abortError.name = 'AbortError';
        throw abortError;
      }
    };
    check();
    const body = new FormData();
    if (Platform.OS === 'web') {
      let blob: Blob;
      if (draft.file) {
        blob = draft.file;
      } else {
        const response = await fetch(draft.uri);
        if (!response.ok) throw new Error('Không đọc được ảnh đã chọn.');
        blob = await response.blob();
      }
      check();
      if (!blob.size || blob.size > MAX_AVATAR_BYTES) {
        throw new Error('Chọn ảnh JPG, PNG hoặc WebP không quá 2 MB.');
      }
      const mime = (blob.type || draft.mime || '').toLowerCase();
      if (!(ALLOWED_AVATAR_MIMES as readonly string[]).includes(mime)) {
        throw new Error('Chọn ảnh JPG, PNG hoặc WebP không quá 2 MB.');
      }
      body.append('file', blob.slice(0, blob.size, mime), draft.name || 'avatar');
    } else {
      const file = new File(draft.uri);
      if (!file.exists || !file.size || file.size > MAX_AVATAR_BYTES) {
        throw new Error('Chọn ảnh JPG, PNG hoặc WebP không quá 2 MB.');
      }
      const part = {
        name: draft.name || 'avatar.jpg',
        type: draft.mime || 'image/jpeg',
        bytes: async () => {
          check();
          const bytes = await file.bytes();
          check();
          return bytes;
        },
      };
      body.append('file', part as unknown as Blob, draft.name || 'avatar.jpg');
    }
    check();
    return request<AvatarUploadResponse>('/users/me/avatar', {
      method: 'POST',
      requiresAuth: true,
      expectedAuthEpoch: binding.authEpoch,
      expectedCapabilityEpoch: binding.capabilityEpoch,
      shouldContinue,
      body,
    });
  },

  async deleteAvatar(shouldContinue: () => boolean): Promise<void> {
    const binding = getAuthSessionBinding();
    return request<void>('/users/me/avatar', {
      method: 'DELETE',
      requiresAuth: true,
      expectedAuthEpoch: binding.authEpoch,
      expectedCapabilityEpoch: binding.capabilityEpoch,
      shouldContinue,
    });
  },
};

export const socialLinksApi = {
  async getMySocialLinks(): Promise<UserSocialLinksResponse> {
    return request<UserSocialLinksResponse>('/users/me/social-links', {
      method: 'GET',
      requiresAuth: true,
    });
  },

  async updateMySocialLinks(
    payload: UpdateUserSocialLinksRequest,
    shouldContinue: () => boolean,
  ): Promise<UserSocialLinksResponse> {
    const binding = getAuthSessionBinding();
    return request<UserSocialLinksResponse>('/users/me/social-links', {
      method: 'PUT',
      requiresAuth: true,
      expectedAuthEpoch: binding.authEpoch,
      expectedCapabilityEpoch: binding.capabilityEpoch,
      shouldContinue,
      body: payload,
    });
  },
};
