import { infiniteQueryOptions, queryOptions, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { coachingApi, COACHING_PAGE_SIZE } from '@/services/coachingApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { ApiError } from '@/types/auth';
import { CoachingQrRole } from '@/types/coaching';

export const coachingQueryKeys = {
  all: ['coaching'] as const,
  trainers: (query: string) => [...coachingQueryKeys.all, 'trainers', query.trim().toLocaleLowerCase('vi-VN')] as const,
  relationships: () => [...coachingQueryKeys.all, 'relationships'] as const,
  detail: (relationshipId: string) => [...coachingQueryKeys.all, 'relationship', relationshipId] as const,
  history: (relationshipId: string) => [...coachingQueryKeys.all, 'relationship', relationshipId, 'history'] as const,
  sharing: (relationshipId: string) => [...coachingQueryKeys.all, 'sharing', relationshipId] as const,
  qr: () => [...coachingQueryKeys.all, 'qr'] as const,
  myQr: (userId: string | undefined, role: CoachingQrRole) =>
    [...coachingQueryKeys.qr(), 'me', userId ?? 'anonymous', role] as const,
  qrPreview: (userId: string | undefined, publicCode: string, expectedTargetRole: CoachingQrRole) =>
    [...coachingQueryKeys.qr(), 'resolve', userId ?? 'anonymous', expectedTargetRole, publicCode] as const,
};

export function trainerDirectoryOptions(query: string) {
  const normalized = query.trim().toLocaleLowerCase('vi-VN');
  return infiniteQueryOptions({
    queryKey: coachingQueryKeys.trainers(normalized),
    queryFn: ({ pageParam }) => coachingApi.getTrainers(normalized, pageParam, COACHING_PAGE_SIZE),
    initialPageParam: 0,
    getNextPageParam: (last) => last.items.length === last.size ? last.page + 1 : undefined,
    staleTime: 30_000,
  });
}

export function relationshipCollectionOptions(studentName = '', trainerId = '') {
  const name = studentName.trim();
  return infiniteQueryOptions({
    queryKey: name ? [...coachingQueryKeys.relationships(), 'students', trainerId, name] : coachingQueryKeys.relationships(),
    queryFn: ({ pageParam }) => name
      ? coachingApi.getRelationships(pageParam, COACHING_PAGE_SIZE, undefined, name)
      : coachingApi.getRelationships(pageParam, COACHING_PAGE_SIZE),
    ...(name ? { gcTime: 0, enabled: Boolean(trainerId) } : {}),
    initialPageParam: 0,
    getNextPageParam: (last) => last.items.length === last.size ? last.page + 1 : undefined,
    staleTime: 15_000,
  });
}

export function relationshipDetailOptions(relationshipId: string) {
  return queryOptions({
    queryKey: coachingQueryKeys.detail(relationshipId),
    queryFn: () => coachingApi.getRelationship(relationshipId),
    enabled: Boolean(relationshipId),
    staleTime: 10_000,
  });
}

export function sharingSummaryOptions(relationshipId: string) {
  return queryOptions({
    queryKey: coachingQueryKeys.sharing(relationshipId),
    queryFn: () => coachingApi.getSharingSummary(relationshipId),
    enabled: Boolean(relationshipId),
    staleTime: 10_000,
  });
}

export function relationshipHistoryOptions(relationshipId: string) {
  return infiniteQueryOptions({
    queryKey: coachingQueryKeys.history(relationshipId),
    queryFn: ({ pageParam }) => coachingApi.getRelationshipHistory(relationshipId, pageParam, COACHING_PAGE_SIZE),
    initialPageParam: 0,
    getNextPageParam: (last) => last.items.length === last.size ? last.page + 1 : undefined,
    enabled: Boolean(relationshipId),
    staleTime: 15_000,
  });
}

export const useTrainerDirectory = (query: string) => useInfiniteQuery(trainerDirectoryOptions(query));
export const useRelationships = (studentName = '', trainerId = '') =>
  useInfiniteQuery(relationshipCollectionOptions(studentName, trainerId));
export const useRelationshipDetail = (id: string, requireFreshRead = false) => useQuery({
  ...relationshipDetailOptions(id),
  refetchInterval: requireFreshRead ? 30000 : false,
  refetchOnMount: requireFreshRead ? 'always' : undefined,
});
export const useRelationshipHistory = (id: string) => useInfiniteQuery(relationshipHistoryOptions(id));
export const useSharingSummary = (id: string, watch = false) => useQuery({
  ...sharingSummaryOptions(id),
  refetchInterval: watch ? 10_000 : false,
  refetchOnMount: watch ? 'always' : undefined,
});

export function myCoachingQrOptions(userId: string | undefined, role: CoachingQrRole, shouldContinue?: () => boolean) {
  return queryOptions({
    queryKey: coachingQueryKeys.myQr(userId, role),
    queryFn: async () => {
      const scope = { ...getAuthSessionBinding(), shouldContinue: shouldContinue ?? (() => true) };
      try {
        return await coachingApi.getMyQr(role, scope);
      } catch (error) {
        if (
          error instanceof ApiError &&
          error.status === 404 &&
          error.errorResponse?.errorCode === 'COACHING_QR_NOT_FOUND'
        ) {
          return coachingApi.issueMyQr(role, scope);
        }
        throw error;
      }
    },
    staleTime: 60_000,
  });
}

export const useMyCoachingQr = (userId: string | undefined, role: CoachingQrRole, enabled = true) => {
  const live = useDiaryScope((userId ?? '') + ':my-qr:' + role, enabled);
  return useQuery({ ...myCoachingQrOptions(userId, role, live), enabled: enabled && Boolean(userId) });
};

export function resolveCoachingQrOptions(
  userId: string | undefined,
  publicCode: string,
  expectedTargetRole: CoachingQrRole,
  payloadVersion = 1
) {
  return queryOptions({
    queryKey: coachingQueryKeys.qrPreview(userId, publicCode, expectedTargetRole),
    queryFn: () => coachingApi.resolveQr(publicCode, expectedTargetRole, payloadVersion),
    enabled: Boolean(userId) && Boolean(publicCode),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}

export const useResolveCoachingQr = (
  userId: string | undefined,
  publicCode: string,
  expectedTargetRole: CoachingQrRole,
  payloadVersion = 1
) => useQuery(resolveCoachingQrOptions(userId, publicCode, expectedTargetRole, payloadVersion));

