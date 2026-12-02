import React, { useEffect, useRef, useState } from "react";
import { AppState, Platform, Text } from "react-native";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import { AppButton } from "@/design-system/components/AppButton";
import { createCommandKey } from "@/services/coachingApi";
import { MAX_SECONDS, type MediaDraft } from "@/services/chatContentApi";
import { releaseLocal, stopPlayback } from "./chatMediaFiles";

export function ChatVoiceRecorder({
  live,
  ready,
  cancel,
}: {
  live: () => boolean;
  ready: (draft: MediaDraft) => void;
  cancel: () => void;
}) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [state, setState] = useState<
    "idle" | "starting" | "recording" | "stopping"
  >("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const mounted = useRef(true),
    busy = useRef(false),
    active = useRef(false);
  const started = useRef(0);
  const finish = async (keep: boolean) => {
    if (!active.current) return;
    active.current = false;
    if (mounted.current) setState("stopping");
    try {
      if (recorder.isRecording || !recorder.uri) await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error("Chưa thu được âm thanh.");
      if (keep && mounted.current && live()) {
        const web = Platform.OS === "web";
        ready({
          uri,
          key: createCommandKey(),
          name: web ? "voice.webm" : "voice.m4a",
          mime: web ? "audio/webm" : "audio/mp4",
          cleanup: () => releaseLocal(uri),
        });
      } else releaseLocal(uri);
    } catch {
      if (mounted.current && live())
        setError("Không thể lưu bản ghi. Bạn có thể thu lại.");
    } finally {
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      busy.current = false;
      if (mounted.current) setState("idle");
    }
  };
  const stopRef = useRef(finish);
  useEffect(() => {
    stopRef.current = finish;
  });
  useEffect(() => {
    mounted.current = true;
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "background") cancel();
    });
    return () => {
      mounted.current = false;
      sub.remove();
      void stopRef.current(false);
    };
  }, [cancel]);
  useEffect(() => {
    if (state !== "recording") return;
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - started.current) / 1000);
      setSeconds(Math.min(elapsed, MAX_SECONDS));
      if (Date.now() - started.current >= MAX_SECONDS * 1000 - 350)
        void stopRef.current(true);
    }, 100);
    return () => clearInterval(timer);
  }, [state]);
  const start = async () => {
    if (busy.current || !live()) return;
    busy.current = true;
    setError("");
    setState("starting");
    stopPlayback();
    try {
      if (
        Platform.OS === "web" &&
        (typeof MediaRecorder === "undefined" ||
          !MediaRecorder.isTypeSupported("audio/webm;codecs=opus"))
      )
        throw new Error("Trình duyệt chưa hỗ trợ ghi WebM/Opus.");
      if (!(await requestRecordingPermissionsAsync()).granted)
        throw new Error(
          "Chưa có quyền micro. Bạn có thể cấp quyền trong cài đặt.",
        );
      if (!mounted.current || !live()) return;
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      if (!mounted.current || !live()) {
        await setAudioModeAsync({ allowsRecording: false });
        return;
      }
      await recorder.prepareToRecordAsync();
      active.current = true;
      if (!mounted.current || !live()) {
        await finish(false);
        return;
      }
      recorder.record({ forDuration: MAX_SECONDS });
      started.current = Date.now();
      setSeconds(0);
      setState("recording");
    } catch (e) {
      if (active.current) await finish(false);
      else await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      busy.current = false;
      if (mounted.current) {
        setState("idle");
        setError(e instanceof Error ? e.message : "Micro không khả dụng.");
      }
    }
  };
  return (
    <>
      <Text>
        {state === "recording"
          ? `Đang ghi · ${seconds} / ${MAX_SECONDS} giây`
          : "Tối đa 120 giây"}
      </Text>
      <AppButton
        label={state === "recording" ? "Dừng và nghe lại" : "Bắt đầu ghi"}
        disabled={state === "starting" || state === "stopping"}
        onPress={() => {
          if (state === "recording") void finish(true);
          else void start();
        }}
      />
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    </>
  );
}
