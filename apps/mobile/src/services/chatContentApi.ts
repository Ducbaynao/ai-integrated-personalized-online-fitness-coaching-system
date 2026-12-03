import { CHAT_MEDIA_LIMITS } from "@/config/chatMedia";
import { File } from "expo-file-system";
import { Platform } from "react-native";
import {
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
  cleanup?: () => void;
};
export type Selection = {
  kind: "PLAN" | "METRICS";
  from?: string;
  until?: string;
  timezone: string;
  workouts?: boolean;
  meals?: boolean;
  measurements?: string[];
};
export type Snapshot = {
  kind: Kind;
  timezone: string;
  sections: { heading: string; items: string[] }[];
  version?: number;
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
export type ContentItem = { id: string; kind: Kind; sender: string; sharedAt: string; durationMs: number | null };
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
  async media(t: Target, draft: MediaDraft) {
    const options = scope(t);
    const body = new FormData();
    body.append("commandKey", draft.key);
    if (Platform.OS === "web") {
      const response = await fetch(draft.uri, { signal: t.signal });
      if (!response.ok) throw new Error("Không đọc được tệp đã chọn.");
      const blob = await response.blob();
      check(t);
      if (!blob.size || blob.size > MAX_BYTES)
        throw new Error("Tệp phải có nội dung và tối đa 10 MiB.");
      body.append("file", blob.slice(0, blob.size, draft.mime), draft.name);
    } else {
      const file = new File(draft.uri);
      if (!file.exists || !file.size || file.size > MAX_BYTES)
        throw new Error("Tệp không có sẵn hoặc vượt 10 MiB.");
      // Expo 58 multipart accepts bytes() file parts. RN Blob rejects typed-array construction.
      const part = {
        name: draft.name,
        type: draft.mime,
        bytes: async () => {
          check(t);
          const bytes = await file.bytes();
          check(t);
          return bytes;
        },
      };
      body.append("file", part as unknown as Blob, draft.name);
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
