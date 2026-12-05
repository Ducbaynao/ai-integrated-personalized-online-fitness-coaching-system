/** Limits shared by composer, file validation and the versioned chat API contract. */
export const CHAT_MEDIA_LIMITS = {
  maxBytes: 10 * 1024 * 1024,
  maxPhotos: 5,
  maxSeconds: 120,
} as const;
