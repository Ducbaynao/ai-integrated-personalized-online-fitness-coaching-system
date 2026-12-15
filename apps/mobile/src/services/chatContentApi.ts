import { CHAT_MEDIA_LIMITS } from "@/config/chatMedia";
import { File } from "expo-file-system";
import { Platform } from "react-native";
import {
  capturePrivateAccess,
  downloadAuthenticated,
  getAuthSessionBinding,
  request,
} from "./apiClient";

export type Channel = "SOCIAL" | "COACHING";
export type Kind = "PHOTO" | "VOICE" | "PLAN" | "METRICS";
export type Target = { channel: Channel; thread: string; live: () => boolean; signal?: AbortSignal };
export type MediaDraft = {
  uri: string;
  mime: string;
  name: string;
  key: string;
  caption?: string;
  assetId?: string;
  fingerprint?: string;
  file?: Blob;
  cleanup?: () => void;
};

export function canonicalizeChatMediaMime(mime: string | null | undefined): string {
  const clean = (mime ?? "").split(";")[0].trim().toLowerCase();
  if (clean === "image/jpg") return "image/jpeg";
  return clean;
}

export function detectChatImageMime(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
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
    return "image/png";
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
    return "image/webp";
  }
  return null;
}

export function extensionForChatImageMime(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

async function resolveNativeMediaUri(draft: MediaDraft): Promise<string> {
  if (Platform.OS === "web") return draft.uri;
  if (!draft.uri.startsWith("ph://") && !draft.uri.startsWith("assets-library://")) {
    return draft.uri;
  }
  if (!draft.assetId) {
    throw new Error("Không thể đọc ảnh từ thư viện thiết bị.");
  }
  const MediaLibrary = await import("expo-media-library/legacy");
  const info = await MediaLibrary.getAssetInfoAsync(draft.assetId, {
    shouldDownloadFromNetwork: true,
  });
  const localUri = info?.localUri || info?.uri;
  if (!localUri || localUri.startsWith("ph://") || localUri.startsWith("assets-library://")) {
    throw new Error("Chưa tải được bản cục bộ của ảnh đã chọn.");
  }
  return localUri;
}
export type Selection = {
  kind: "PLAN" | "METRICS";
  from?: string;
  until?: string;
  timezone: string;
  workouts?: boolean;
  meals?: boolean;
  measurements?: string[];
  templateId?: string;
  templateVersion?: number;
};
export type Snapshot = {
  kind: Kind;
  timezone: string;
  sections: { heading: string; items: string[] }[];
  version?: number;
  template?: import('./monthlyPlannerApi').PlannerTemplate | null;
  days?:
    | {
        date: string;
        items: {
          kind: "WORKOUT" | "MEAL";
          time: string | null;
          title: string | null;
          lines: string[];
        }[];
      }[]
    | null;
};
export type Preview = { snapshot: Snapshot; version: string };
export type ContentItem = { id: string; kind: Kind; sender: string; sharedAt: string; durationMs: number | null; templateName?: string | null };
export type Detail = {
  kind: Kind;
  sharedAt: string;
  sender?: string;
  durationMs: number | null;
  mime: string | null;
  snapshot: Snapshot | null;
};
export const MAX_BYTES = CHAT_MEDIA_LIMITS.maxBytes;
export const MAX_PHOTOS = CHAT_MEDIA_LIMITS.maxPhotos;
export const MAX_SECONDS = CHAT_MEDIA_LIMITS.maxSeconds;
const base = (t: Target) =>
  `/chat-content/${t.channel}/${encodeURIComponent(t.thread)}`;
function check(t: Target) {
  if (!t.live()) throw new Error("Phiên hội thoại đã thay đổi.");
}
function scope(t: Target) {
  check(t);
  const b = getAuthSessionBinding();
  return {
    expectedAuthEpoch: b.authEpoch,
    expectedCapabilityEpoch: b.capabilityEpoch,
    shouldContinue: t.live,
    signal: t.signal,
  };
}
export const contentApi = {
  async media(target: Target, draft: MediaDraft) {
    const verified = capturePrivateAccess();
    const t = { ...target, live: () => verified() && target.live() };
    const options = scope(t);
    const body = new FormData();
    body.append("commandKey", draft.key);
    const caption = draft.caption?.trim();
    if (caption) {
      body.append("caption", caption);
    }
    const normalizedMime = canonicalizeChatMediaMime(draft.mime);
    if (Platform.OS === "web") {
      let blob: Blob;
      if (draft.file) {
        blob = draft.file;
      } else {
        const response = await fetch(draft.uri, { signal: t.signal });
        if (!response.ok) throw new Error("Không đọc được tệp đã chọn.");
        blob = await response.blob();
      }
      check(t);
      if (!blob.size || blob.size > MAX_BYTES)
        throw new Error("Tệp phải có nội dung và tối đa 10 MiB.");
      let uploadMime = normalizedMime || canonicalizeChatMediaMime(blob.type);
      if ((!uploadMime || uploadMime.startsWith("image/")) && typeof blob.slice === "function") {
        const headerSlice = blob.slice(0, 12);
        if (typeof headerSlice.arrayBuffer === "function") {
          const detected = detectChatImageMime(new Uint8Array(await headerSlice.arrayBuffer()));
          if (detected) {
            uploadMime = detected;
          } else if (uploadMime.startsWith("image/")) {
            throw new Error("Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP tối đa 10 MiB.");
          }
        }
      }
      const finalMime = uploadMime || "image/jpeg";
      const fileName = draft.name || (finalMime.startsWith("image/") ? `photo.${extensionForChatImageMime(finalMime)}` : "media");
      body.append("file", blob.slice(0, blob.size, finalMime), fileName);
    } else {
      const resolvedUri = await resolveNativeMediaUri(draft);
      check(t);
      const file = new File(resolvedUri);
      if (!file.exists) {
        throw new Error("Không tìm thấy tệp đã chọn. Vui lòng chọn lại.");
      }
      if (file.size !== null && file.size !== undefined && (file.size === 0 || file.size > MAX_BYTES)) {
        throw new Error("Tệp không có sẵn hoặc vượt 10 MiB.");
      }
      const finalMime = normalizedMime || "image/jpeg";
      const fileName = draft.name || (finalMime.startsWith("image/") ? `photo.${extensionForChatImageMime(finalMime)}` : "media");
      // Expo 58 multipart accepts bytes() file parts. RN Blob rejects typed-array construction.
      const part = {
        uri: resolvedUri,
        name: fileName,
        type: finalMime,
        bytes: async () => {
          check(t);
          const bytes = await file.bytes();
          check(t);
          if (!bytes.length || bytes.length > MAX_BYTES) {
            throw new Error("Tệp phải có nội dung và tối đa 10 MiB.");
          }
          return bytes;
        },
      };
      body.append("file", part as unknown as Blob, fileName);
    }
    check(t);
    return request<{ messageId: string }>(base(t) + "/media", {
      ...options,
      method: "POST",
      body,
    });
  },
  preview: (t: Target, selection: Selection) =>
    request<Preview>(base(t) + "/preview", {
      ...scope(t),
      method: "POST",
      body: selection,
    }),
  share: (
    t: Target,
    selection: Selection,
    version: string,
    commandKey: string,
  ) =>
    request<{ messageId: string }>(base(t) + "/shares", {
      ...scope(t),
      method: "POST",
      body: { selection, version, commandKey },
    }),
  items: (t: Target, kind: Kind, cursor: string | null) =>
    request<{ items: ContentItem[]; nextCursor: string | null }>(
      base(t) + "/items?kind=" + kind + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""), scope(t)),
  detail: (t: Target, id: string) =>
    request<Detail>(base(t) + "/" + encodeURIComponent(id), scope(t)),
  bytes: (t: Target, id: string) => {
    check(t);
    return downloadAuthenticated(
      base(t) + "/" + encodeURIComponent(id) + "/content",
      false,
      t.live,
      t.signal,
    );
  },
  revoke: (t: Target, id: string) =>
    request<void>(base(t) + "/" + encodeURIComponent(id), {
      ...scope(t),
      method: "DELETE",
    }),
};
