import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { request } from '@/services/apiClient';
import {
  AiConversationDetail,
  AiConversationSummary,
  AiConversationTurn,
  UploadedAiExerciseImage,
} from '@/types/aiAgent';

export const AI_EXERCISE_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const AI_EXERCISE_IMAGE_MAX_DIMENSION = 4096;
export const AI_EXERCISE_IMAGE_MAX_PIXELS = 16_777_216;

export function detectAllowedImageMagicMime(bytes: Uint8Array): 'image/jpeg' | 'image/png' | null {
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
  return null;
}

export const aiAgentApi = {
  createConversation(params?: {
    actorRole?: 'STUDENT' | 'TRAINER' | 'ADMIN';
    subjectId?: string;
    title?: string;
  }): Promise<AiConversationSummary> {
    return request<AiConversationSummary>('/ai/conversations', {
      method: 'POST',
      body: params ?? {},
    });
  },

  listConversations(signal?: AbortSignal): Promise<AiConversationSummary[]> {
    return request<AiConversationSummary[]>('/ai/conversations', {
      method: 'GET',
      signal,
    });
  },

  getConversation(conversationId: string, signal?: AbortSignal): Promise<AiConversationDetail> {
    return request<AiConversationDetail>(`/ai/conversations/${conversationId}`, {
      method: 'GET',
      signal,
    });
  },

  async uploadExerciseImage(
    params: { fileUri: string; fileName: string; mimeType: 'image/jpeg' | 'image/png' },
    signal?: AbortSignal,
  ): Promise<UploadedAiExerciseImage> {
    const formData = new FormData();

    if (Platform.OS !== 'web' && !/^(blob:|data:|https?:)/i.test(params.fileUri)) {
      const localFile = new File(params.fileUri);
      if (!localFile.exists || localFile.size <= 0) {
        throw new Error('Ảnh đã chọn không có dữ liệu hợp lệ.');
      }
      if (localFile.size > AI_EXERCISE_IMAGE_MAX_BYTES) {
        throw new Error('Ảnh vượt quá giới hạn 10 MB.');
      }
      const headerBytes = (await localFile.bytes()).subarray(0, 8);
      const detectedMime = detectAllowedImageMagicMime(headerBytes);
      if (!detectedMime || detectedMime !== params.mimeType) {
        throw new Error('Định dạng thực tế của tệp không phải ảnh JPEG hoặc PNG hợp lệ.');
      }
      formData.append('file', localFile, params.fileName);
    } else {
      const localResponse = await fetch(params.fileUri, { signal });
      if (!localResponse.ok) {
        throw new Error('Không thể đọc ảnh đã chọn. Vui lòng chọn lại ảnh.');
      }
      const localBlob = await localResponse.blob();
      if (localBlob.size <= 0) {
        throw new Error('Ảnh đã chọn không có dữ liệu hợp lệ.');
      }
      if (localBlob.size > AI_EXERCISE_IMAGE_MAX_BYTES) {
        throw new Error('Ảnh vượt quá giới hạn 10 MB.');
      }
      if (typeof localBlob.slice === 'function') {
        const headerSlice = localBlob.slice(0, 8);
        if (typeof headerSlice.arrayBuffer === 'function') {
          const headerBytes = new Uint8Array(await headerSlice.arrayBuffer());
          const detectedMime = detectAllowedImageMagicMime(headerBytes);
          if (!detectedMime || detectedMime !== params.mimeType) {
            throw new Error('Định dạng thực tế của tệp không phải ảnh JPEG hoặc PNG hợp lệ.');
          }
        }
      }
      formData.append('file', localBlob.slice(0, localBlob.size, params.mimeType), params.fileName);
    }

    return request<UploadedAiExerciseImage>('/ai/media/exercise-images', {
      method: 'POST',
      requiresAuth: true,
      body: formData,
      signal,
    });
  },

  sendTurn(
    conversationId: string,
    message: string,
    signal?: AbortSignal,
    options?: { turnId?: string; operationKey?: string; mediaId?: string },
  ): Promise<AiConversationTurn> {
    return request<AiConversationTurn>(`/ai/conversations/${conversationId}/turns`, {
      method: 'POST',
      body: {
        message,
        turnId: options?.turnId,
        operationKey: options?.operationKey,
        ...(options?.mediaId ? { mediaId: options.mediaId } : {}),
      },
      signal,
    });
  },

  cancelTurn(conversationId: string, turnId: string): Promise<AiConversationTurn> {
    return request<AiConversationTurn>(
      `/ai/conversations/${conversationId}/turns/${turnId}/cancel`,
      { method: 'POST' },
    );
  },
};
