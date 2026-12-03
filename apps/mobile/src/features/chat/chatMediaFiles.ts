import * as Sharing from "expo-sharing";
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import { createAudioPlayer } from "expo-audio";

export function releaseLocal(uri: string) {
  if (Platform.OS === "web") {
    if (uri.startsWith("blob:")) URL.revokeObjectURL(uri);
  } else if (
    uri.startsWith(Paths.cache.uri.replace(/\/$/, "") + "/") &&
    !uri.includes("/../")
  ) {
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch {
      /* OS may already have reclaimed the cache. */
    }
  }
}
export function localCopy(bytes: Uint8Array, mime: string, id: string) {
  if (Platform.OS === "web")
    return URL.createObjectURL(
      new Blob([new Uint8Array(bytes)], { type: mime }),
    );
  const ext = (
    {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "audio/webm": "webm",
      "audio/mp4": "m4a",
    } as Record<string, string>
  )[mime];
  if (!ext) throw new Error("Định dạng chưa được hỗ trợ.");
  const file = new File(Paths.cache, `chat-${id}-${Date.now()}.${ext}`);
  try {
    file.create();
    file.write(bytes);
    return file.uri;
  } catch (error) {
    releaseLocal(file.uri);
    throw error;
  }
}
let stopCurrent: (() => void) | undefined;
export function stopPlayback() {
  stopCurrent?.();
}
export function claimPlayback(stop: () => void) {
  stopPlayback();
  stopCurrent = stop;
  return () => { if (stopCurrent === stop) stopCurrent = undefined; };
}
export function playLocal(uri: string, ended: () => void, failed?: () => void) {
  stopPlayback();
  if (Platform.OS === "web") {
    const audio = new Audio(uri);
    const stop = () => {
      if (stopCurrent !== stop) return;
      stopCurrent = undefined;
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      ended();
    };
    audio.onended = stop;
    audio.onerror = () => {
      stop();
      failed?.();
    };
    stopCurrent = stop;
    void audio.play().catch(() => {
      stop();
      failed?.();
    });
    return stop;
  }
  const player = createAudioPlayer(uri);
  const stop = () => {
    if (stopCurrent !== stop) return;
    stopCurrent = undefined;
    listener.remove();
    player.remove();
    ended();
  };
  const listener = player.addListener("playbackStatusUpdate", (status) => {
    if (status.didJustFinish) stop();
  });
  stopCurrent = stop;
  try {
    player.play();
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}

// Download is a separate authenticated read, never a new send command.
export async function saveMedia(
  bytes: Uint8Array,
  mime: string,
  id: string,
  live: () => boolean,
) {
  const ext: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "audio/mp4": "m4a",
    "audio/webm": "webm",
  };
  if (!ext[mime]) throw new Error("Định dạng tải xuống chưa được hỗ trợ.");
  if (!live()) throw new Error("Phiên hội thoại đã thay đổi.");
  if (Platform.OS === "web") {
    const uri = localCopy(bytes, mime, id);
    try {
      if (!live()) return;
      const link = document.createElement("a");
      link.href = uri;
      link.download = `gymstar-${id}.${ext[mime]}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // A separate copy belongs to this download; viewer keeps its own URI.
      setTimeout(() => releaseLocal(uri), 60000);
    } catch (error) {
      releaseLocal(uri);
      throw error;
    }
  } else {
    if (!(await Sharing.isAvailableAsync()))
      throw new Error("Thiết bị chưa hỗ trợ lưu/chia sẻ tệp.");
    if (!live()) return;
    const uri = localCopy(bytes, mime, id);
    try {
      if (live())
        await Sharing.shareAsync(uri, {
          mimeType: mime,
          dialogTitle: "Lưu hoặc chia sẻ tệp",
        });
    } finally {
      releaseLocal(uri);
    }
  }
}
