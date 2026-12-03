import React, { useCallback, useRef, useState } from "react";
import { AppState, Image, Platform, Pressable, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import * as Picker from "expo-image-picker";
import { AppButton } from "@/design-system/components/AppButton";
import { AppIcon } from "@/design-system/components/AppIcon";
import { GymStarSheet } from "@/features/daily-diary/components/GymStarSheet";
import { createCommandKey } from "@/services/coachingApi";
import {
  contentApi,
  MAX_PHOTOS,
  MAX_BYTES,
  type MediaDraft,
  type Target,
} from "@/services/chatContentApi";
import { useAuth } from "@/features/auth/AuthContext";
import { ChatVoicePlayer } from "./ChatVoicePlayer";
import { InlineMicrophone, InlineVoiceRecorder, useInlineVoice } from "./InlineVoiceRecorder";
import { ChatCapture } from "./ChatCapture";
import { ChatSharePicker } from "./ChatSharePicker";
import { stopPlayback, releaseLocal } from "./chatMediaFiles";

type Panel =
  "choose" | "PLAN" | "METRICS" | "camera" | "preview" | null;
export function ChatContentComposer({
  target,
  recipient,
  refresh,
  entry,
  legacyTools,
  disabled = false,
}: {
  target: Target;
  recipient: string;
  refresh: () => void;
  entry?: React.ReactNode;
  legacyTools?: () => void;
  disabled?: boolean;
}) {
  const { user } = useAuth();
  const voice = useInlineVoice(target, refresh);
  const voiceActive = voice.state.phase !== "idle";
  const [panel, setPanel] = useState<Panel>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<MediaDraft[]>([]),
    [uncertain, setUncertain] = useState(false);
  const owned = useRef<MediaDraft[]>([]),
    lock = useRef(false),
    generation = useRef(0);
  const replace = (rows: MediaDraft[]) => {
    owned.current = rows;
    setDrafts(rows);
  };
  const clear = useCallback(() => {
    generation.current++;
    stopPlayback();
    owned.current.forEach((d) => d.cleanup?.());
    owned.current = [];
    setDrafts([]);
    setPanel(null);
    setError("");
    setBusy(false);
    setUncertain(false);
    lock.current = false;
  }, []);
  useFocusEffect(
    useCallback(() => {
      const sub = AppState.addEventListener("change", (state) => {
        if (state === "background") stopPlayback();
      });
      return () => {
        sub.remove();
        clear();
      };
    }, [clear]),
  );
  const photos = async (camera: boolean) => {
    if (lock.current || !target.live()) return;
    const epoch = generation.current;
    const live = () => target.live() && epoch === generation.current;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (camera && Platform.OS === "web") {
        setPanel("camera");
        return;
      }
      if (camera && !(await Picker.requestCameraPermissionsAsync()).granted)
        throw new Error(
          "Chưa có quyền camera. Bạn vẫn có thể chọn ảnh từ album.",
        );
      if (!live()) return;
      const options = {
        mediaTypes: ["images"] as Picker.MediaType[],
        quality: 0.9,
      };
      const result = camera
        ? await Picker.launchCameraAsync(options)
        : await Picker.launchImageLibraryAsync({
            ...options,
            allowsMultipleSelection: true,
            selectionLimit: MAX_PHOTOS,
            orderedSelection: true,
          });
      if (result.canceled) {
        if (live()) setError("Đã hủy chọn ảnh.");
        return;
      }
      const assets = result.assets;
      if (!live()) {
        assets.forEach((a) => releaseLocal(a.uri));
        return;
      }
      const picked = assets.map((a) => {
        const mime = a.mimeType ?? a.file?.type ?? "";
        return {
          uri: a.uri,
          mime,
          name: a.fileName || "photo",
          key: createCommandKey(),
          cleanup: () => releaseLocal(a.uri),
        };
      });
      if (
        assets.length > MAX_PHOTOS ||
        assets.some(
          (a, i) =>
            !["image/jpeg", "image/png", "image/webp"].includes(
              picked[i].mime,
            ) || (a.fileSize ?? a.file?.size ?? 0) > MAX_BYTES,
        )
      ) {
        picked.forEach((d) => d.cleanup());
        throw new Error(
          "Chọn tối đa 5 ảnh JPEG, PNG hoặc WebP, mỗi ảnh tối đa 10 MiB.",
        );
      }
      replace(picked);
      setPanel("preview");
    } catch (e) {
      if (live())
        setError(e instanceof Error ? e.message : "Không mở được bộ chọn ảnh.");
    } finally {
      if (live()) {
        lock.current = false;
        setBusy(false);
      }
    }
  };
  const send = async () => {
    if (lock.current || !owned.current.length || !target.live()) return;
    const epoch = generation.current;
    const live = () => epoch === generation.current && target.live();
    lock.current = true;
    setBusy(true);
    setUncertain(true);
    setError("");
    stopPlayback();
    try {
      for (const draft of [...owned.current]) {
        await contentApi.media({ ...target, live }, draft);
        if (!live()) return;
        draft.cleanup?.();
        replace(owned.current.filter((d) => d !== draft));
        refresh();
      }
      if (live()) clear();
    } catch (e) {
      if (live())
        setError(
          e instanceof Error ? e.message : "Chưa gửi được. Hãy thử lại.",
        );
    } finally {
      if (live()) {
        lock.current = false;
        setBusy(false);
      }
    }
  };
  const sheetTitle =
    panel === "PLAN"
      ? "Chia sẻ lịch"
      : panel === "METRICS"
        ? "Chia sẻ chỉ số"
        : panel === "camera"
            ? "Camera"
            : panel === "preview"
              ? "Xem trước khi gửi"
              : "Chia sẻ để xem";
  return (
    <View style={{ backgroundColor: "#FBF9FF" }}>
      <View
        testID="chat-composer-row"
        accessibilityElementsHidden={voiceActive}
        importantForAccessibility={voiceActive ? "no-hide-descendants" : "auto"}
        style={{
          flexDirection: "row",
          alignItems: "flex-end",
          paddingHorizontal: 2,
          paddingVertical: 4,
          borderTopWidth: 1,
          borderColor: "#EEEDF3",
          backgroundColor: "white",
          ...(voiceActive ? { position: "absolute", bottom: 0, left: 0, right: 0, opacity: 0, pointerEvents: "none" } as const : {}),
        }}
      >
        <Tool
          icon="plus"
          label="Chia sẻ lịch hoặc chỉ số"
          busy={busy || disabled || voiceActive}
          onPress={() => setPanel("choose")}
        />
        <Tool
          icon="camera"
          label="Chụp ảnh"
          busy={busy || disabled || voiceActive}
          onPress={() => void photos(true)}
        />
        <Tool
          icon="photo"
          label="Chọn ảnh từ album"
          busy={busy || disabled || voiceActive}
          onPress={() => void photos(false)}
        />
        <InlineMicrophone session={voice.session} disabled={busy || disabled} hidden={voiceActive} />
        {voiceActive && React.isValidElement(entry)
          ? React.cloneElement(entry as React.ReactElement<{ locked?: boolean; busy?: boolean }>, { locked: true, busy: true }) : entry}
      </View>
      {voiceActive ? <InlineVoiceRecorder voice={voice} target={target} /> : voice.state.error ? <Text accessibilityRole="alert">{voice.state.error}</Text> : null}
      {error && !panel ? <Text accessibilityRole="alert">{error}</Text> : null}
      {panel ? (
        <GymStarSheet
          title={sheetTitle}
          onClose={() => {
            if (!lock.current) clear();
          }}
        >
          {panel === "choose" ? (
            <>
              {legacyTools ? (
                <AppButton
                  label="Tệp PDF và tài nguyên huấn luyện"
                  variant="secondary"
                  onPress={() => {
                    setPanel(null);
                    legacyTools();
                  }}
                />
              ) : null}
              <AppButton
                label="Chia sẻ lịch"
                onPress={() => setPanel("PLAN")}
              />
              <AppButton
                label="Chia sẻ chỉ số"
                onPress={() => setPanel("METRICS")}
              />
            </>
          ) : null}
          {panel === "PLAN" || panel === "METRICS" ? (
            <ChatSharePicker
              onSending={(value) => {
                lock.current = value;
              }}
              kind={panel}
              target={target}
              recipient={recipient}
              timezone={
                user?.timezone ||
                Intl.DateTimeFormat().resolvedOptions().timeZone
              }
              done={() => {
                clear();
                refresh();
              }}
            />
          ) : null}
          {panel === "camera" && Platform.OS === "web" ? (
            <ChatCapture
              album={() => void photos(false)}
              picked={(uri) => {
                replace([
                  {
                    uri,
                    mime: "image/jpeg",
                    name: "photo.jpg",
                    key: createCommandKey(),
                  },
                ]);
                setPanel("preview");
              }}
            />
          ) : null}
          {panel === "preview" ? (
            <>
              <Text>Gửi đến {recipient}</Text>
              {drafts.map((d, i) => (
                <View key={d.key} style={{ gap: 4 }}>
                  {d.mime.startsWith("image/") ? (
                    <Image
                      accessibilityLabel={`Ảnh ${i + 1} trong ${drafts.length}`}
                      source={{ uri: d.uri }}
                      resizeMode="contain"
                      style={{ width: "100%", height: 140 }}
                    />
                  ) : (
                    <ChatVoicePlayer target={target} id={d.key} draftUri={d.uri} />
                  )}
                  {!uncertain ? (
                    <AppButton
                      label={`Bỏ ${d.mime.startsWith("image/") ? "ảnh " + (i + 1) : "bản ghi"}`}
                      variant="secondary"
                      onPress={() => {
                        if (drafts.length === 1) {
                          clear();
                          return;
                        }
                        d.cleanup?.();
                        replace(drafts.filter((x) => x !== d));
                      }}
                    />
                  ) : null}
                </View>
              ))}
              <AppButton
                label={uncertain ? "Thử gửi lại" : "Xác nhận gửi"}
                loading={busy}
                disabled={busy}
                onPress={() => void send()}
              />
            </>
          ) : null}
          {error ? <Text accessibilityRole="alert">{error}</Text> : null}
        </GymStarSheet>
      ) : null}
    </View>
  );
}

function Tool({
  icon,
  label,
  busy,
  onPress,
}: {
  icon: React.ComponentProps<typeof AppIcon>["name"];
  label: string;
  busy: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy}
      onPress={onPress}
      style={{
        width: 44,
        height: 44,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <AppIcon name={icon} color="#7055A5" />
    </Pressable>
  );
}
