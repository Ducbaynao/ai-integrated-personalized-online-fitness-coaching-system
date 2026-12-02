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
export function playLocal(uri: string, ended: () => void) {
  stopPlayback();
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
