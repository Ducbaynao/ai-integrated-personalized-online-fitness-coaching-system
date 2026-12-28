import { File, FileMode } from 'expo-file-system';
import { Platform } from 'react-native';
import { AuthSessionBinding, downloadAuthenticated as download, request as regular } from '@/services/apiClient';
import {
  AiConversationDetail,
  AiConversationPage,
  AiConversationSummary,
  AiConversationTurn,
  ClarifyWorkflowDraftRequest,
  MealPlanReferenceDetail,
  MealPlanReferenceSummary,
  PatchWorkflowDraftRequest,
  UploadedAiExerciseImage,
  WorkflowCapabilitiesView,
  WorkflowCommandResponse,
  WorkflowDecisionRequest,
  WorkflowDraftView,
} from '@/types/aiAgent';

import { agentQa, qaRequest } from './agentQa';
import { readTurnStream, type TurnStreamEvent } from './aiTurnStream';

const request: typeof regular = agentQa ? qaRequest : regular;
const downloadAuthenticated: typeof download = agentQa ? async () => { throw new Error('QA'); } : download;

export interface AiAgentRequestScope extends AuthSessionBinding {
  shouldContinue?: () => boolean;
}

export interface AiAgentCallOptions {
  signal?: AbortSignal;
  scope?: AiAgentRequestScope;
  retryOn401?: boolean;
}

function buildScopeOptions(options?: AiAgentCallOptions) {
  return {
    signal: options?.signal,
    ...(options?.scope
      ? {
          expectedAuthEpoch: options.scope.authEpoch,
          expectedCapabilityEpoch: options.scope.capabilityEpoch,
          shouldContinue: options.scope.shouldContinue,
        }
      : {}),
    ...(options?.retryOn401 !== undefined ? { retryOn401: options.retryOn401 } : {}),
  };
}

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

async function buildImageUploadFormData(
  params: { fileUri: string; fileName: string; mimeType: 'image/jpeg' | 'image/png' },
  signal?: AbortSignal,
): Promise<FormData> {
  const formData = new FormData();

  if (Platform.OS !== 'web' && !/^(blob:|data:|https?:)/i.test(params.fileUri)) {
    const localFile = new File(params.fileUri);
    if (!localFile.exists || localFile.size <= 0) {
      throw new Error('Ảnh đã chọn không có dữ liệu hợp lệ.');
    }
    if (localFile.size > AI_EXERCISE_IMAGE_MAX_BYTES) {
      throw new Error('Ảnh vượt quá giới hạn 10 MB.');
    }
    let headerBytes: Uint8Array;
    if (typeof localFile.open === 'function') {
      const handle = localFile.open(FileMode.ReadOnly);
      try {
        headerBytes = await handle.readBytes(8);
      } finally {
        handle.close();
      }
    } else {
      headerBytes = (await localFile.bytes()).subarray(0, 8);
    }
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
  return formData;
}

export const aiAgentApi = {
  createConversation(
    params?: {
      actorRole?: 'STUDENT' | 'TRAINER' | 'ADMIN';
      subjectId?: string;
      title?: string;
    },
    options?: AiAgentCallOptions,
  ): Promise<AiConversationSummary> {
    return request<AiConversationSummary>('/ai/conversations', {
      method: 'POST',
      body: params ?? {},
      ...buildScopeOptions(options),
    });
  },

  async listConversationsPage(
    options?: {
      cursor?: string | null;
      limit?: number;
      signal?: AbortSignal;
      scope?: AiAgentRequestScope;
      retryOn401?: boolean;
    },
  ): Promise<AiConversationPage> {
    const params = new URLSearchParams();
    if (options?.cursor) params.set('cursor', options.cursor);
    if (typeof options?.limit === 'number') params.set('limit', String(options.limit));
    const suffix = params.toString() ? `?${params.toString()}` : '';
    const raw = await request<AiConversationPage | AiConversationSummary[]>(`/ai/conversations${suffix}`, {
      method: 'GET',
      ...buildScopeOptions(options),
    });
    if (Array.isArray(raw)) {
      return { items: raw, nextCursor: null, hasMore: false };
    }
    return {
      items: Array.isArray(raw?.items) ? raw.items : [],
      nextCursor: raw?.nextCursor ?? null,
      hasMore: Boolean(raw?.hasMore),
    };
  },

  async listConversations(signal?: AbortSignal): Promise<AiConversationSummary[]> {
    const page = await aiAgentApi.listConversationsPage({ signal });
    return page.items;
  },

  async getConversation(
    conversationId: string,
    signalOrOptions?:
      | AbortSignal
      | {
          cursor?: string | null;
          limit?: number;
          signal?: AbortSignal;
          scope?: AiAgentRequestScope;
          retryOn401?: boolean;
        },
  ): Promise<AiConversationDetail> {
    const opts =
      signalOrOptions && 'aborted' in signalOrOptions
        ? { signal: signalOrOptions }
        : (signalOrOptions ?? {});
    const params = new URLSearchParams();
    if (opts.cursor) params.set('cursor', opts.cursor);
    if (typeof opts.limit === 'number') params.set('limit', String(opts.limit));
    const suffix = params.toString() ? `?${params.toString()}` : '';
    const detail = await request<AiConversationDetail>(`/ai/conversations/${conversationId}${suffix}`, {
      method: 'GET',
      ...buildScopeOptions(opts),
    });
    return {
      ...detail,
      turns: Array.isArray(detail?.turns) ? detail.turns : [],
      nextCursor: detail?.nextCursor ?? null,
      hasMore: Boolean(detail?.hasMore),
    };
  },

  async uploadExerciseImage(
    params: { fileUri: string; fileName: string; mimeType: 'image/jpeg' | 'image/png' },
    signal?: AbortSignal,
    options?: AiAgentCallOptions,
  ): Promise<UploadedAiExerciseImage> {
    const formData = await buildImageUploadFormData(params, signal);
    return request<UploadedAiExerciseImage>('/ai/media/exercise-images', {
      method: 'POST',
      requiresAuth: true,
      body: formData,
      ...buildScopeOptions({
        signal,
        scope: options?.scope,
        retryOn401: options?.retryOn401,
      }),
    });
  },

  async uploadInbodyImage(
    params: { fileUri: string; fileName: string; mimeType: 'image/jpeg' | 'image/png' },
    signal?: AbortSignal,
    options?: AiAgentCallOptions,
  ): Promise<UploadedAiExerciseImage> {
    const formData = await buildImageUploadFormData(params, signal);
    return request<UploadedAiExerciseImage>('/ai/media/inbody-images', {
      method: 'POST',
      requiresAuth: true,
      body: formData,
      ...buildScopeOptions({
        signal,
        scope: options?.scope,
        retryOn401: options?.retryOn401,
      }),
    });
  },

  downloadExerciseImageBytes(
    mediaId: string,
    live: () => boolean = () => true,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    return downloadAuthenticated(
      `/ai/media/exercise-images/${encodeURIComponent(mediaId)}/bytes`,
      false,
      live,
      signal,
    );
  },

  downloadInbodyImageBytes(
    mediaId: string,
    live: () => boolean = () => true,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    return downloadAuthenticated(
      `/ai/media/inbody-images/${encodeURIComponent(mediaId)}/bytes`,
      false,
      live,
      signal,
    );
  },

  sendTurn(
    conversationId: string,
    message: string,
    signal?: AbortSignal,
    options?: {
      turnId?: string;
      operationKey?: string;
      mediaId?: string;
      scope?: AiAgentRequestScope;
      retryOn401?: boolean;
      onStream?: (event: TurnStreamEvent) => void;
    },
  ): Promise<AiConversationTurn> {
    const onStream = !agentQa && options?.onStream;
    return request<AiConversationTurn>(`/ai/conversations/${conversationId}/turns`, {
      method: 'POST',
      ...(onStream ? {
        headers: { Accept: 'text/event-stream, application/json;q=0.9' },
        parseEventStream: (response: Response, checkAccess: () => void) =>
          readTurnStream(response, onStream, checkAccess),
      } : {}),
      body: {
        message,
        turnId: options?.turnId,
        operationKey: options?.operationKey,
        ...(options?.mediaId ? { mediaId: options.mediaId } : {}),
      },
      ...buildScopeOptions({
        signal,
        scope: options?.scope,
        retryOn401: onStream ? false : options?.retryOn401,
      }),
    });
  },

  cancelTurn(conversationId: string, turnId: string, options?: AiAgentCallOptions): Promise<AiConversationTurn> {
    return request<AiConversationTurn>(
      `/ai/conversations/${conversationId}/turns/${turnId}/cancel`,
      { method: 'POST', ...buildScopeOptions(options) },
    );
  },

  getWorkflowCapabilities(options?: AiAgentCallOptions): Promise<WorkflowCapabilitiesView> {
    return request<WorkflowCapabilitiesView>('/ai/workflows/capabilities', {
      method: 'GET',
      ...buildScopeOptions(options),
    });
  },

  getWorkflowDraft(
    draftId: string,
    options?: AiAgentCallOptions & { revision?: number },
  ): Promise<WorkflowDraftView> {
    const suffix = typeof options?.revision === 'number' ? `?revision=${options.revision}` : '';
    return request<WorkflowDraftView>(`/ai/workflows/drafts/${draftId}${suffix}`, {
      method: 'GET',
      ...buildScopeOptions(options),
    });
  },

  listConversationWorkflowDrafts(
    conversationId: string,
    options?: AiAgentCallOptions,
  ): Promise<WorkflowDraftView[]> {
    return request<WorkflowDraftView[]>(`/ai/workflows/conversations/${conversationId}/drafts`, {
      method: 'GET',
      ...buildScopeOptions(options),
    });
  },

  patchWorkflowDraft(
    draftId: string,
    body: PatchWorkflowDraftRequest,
    options?: AiAgentCallOptions,
  ): Promise<WorkflowCommandResponse> {
    return request<WorkflowCommandResponse>(`/ai/workflows/drafts/${draftId}`, {
      method: 'PATCH',
      body,
      ...buildScopeOptions(options),
    });
  },

  clarifyWorkflowDraft(
    draftId: string,
    body: ClarifyWorkflowDraftRequest,
    options?: AiAgentCallOptions,
  ): Promise<WorkflowCommandResponse> {
    return request<WorkflowCommandResponse>(`/ai/workflows/drafts/${draftId}/clarify`, {
      method: 'POST',
      body,
      ...buildScopeOptions(options),
    });
  },

  decideWorkflowDraft(
    draftId: string,
    body: WorkflowDecisionRequest,
    options?: AiAgentCallOptions,
  ): Promise<WorkflowCommandResponse> {
    return request<WorkflowCommandResponse>(`/ai/workflows/drafts/${draftId}/decision`, {
      method: 'POST',
      body,
      ...buildScopeOptions(options),
    });
  },

  listNutritionMealPlanReferences(
    options?: AiAgentCallOptions,
  ): Promise<MealPlanReferenceSummary[]> {
    return request<MealPlanReferenceSummary[]>('/nutrition/meal-plans', {
      method: 'GET',
      ...buildScopeOptions(options),
    });
  },

  getNutritionMealPlanReference(
    planId: string,
    options?: AiAgentCallOptions,
  ): Promise<MealPlanReferenceDetail> {
    return request<MealPlanReferenceDetail>(`/nutrition/meal-plans/${planId}`, {
      method: 'GET',
      ...buildScopeOptions(options),
    });
  },
  editNutritionMealTimes(planId: string, body: { expectedVersion: number; commandKey: string; changes: { date: string; mealId: string; time: string }[] }, options?: AiAgentCallOptions): Promise<MealPlanReferenceDetail> {
    return request<MealPlanReferenceDetail>(`/nutrition/meal-plans/${planId}/meal-times`, {
      method: 'PATCH', body, ...buildScopeOptions(options),
    });
  },
};
