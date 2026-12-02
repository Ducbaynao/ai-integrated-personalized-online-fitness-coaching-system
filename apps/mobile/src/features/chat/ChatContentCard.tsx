import { typography } from '@/design-system/tokens/typography';
import React, { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { AppButton } from "@/design-system/components/AppButton";
import { GymStarSheet } from "@/features/daily-diary/components/GymStarSheet";
import {
  contentApi,
  type Detail,
  type Kind,
  type Snapshot,
  type Target,
} from "@/services/chatContentApi";
import { ApiError } from "@/services/apiClient";
import { localCopy, playLocal, releaseLocal } from "./chatMediaFiles";

export function SnapshotSections({ snapshot }: { snapshot: Snapshot }) {
  return (
    <View style={{ gap: 10 }}>
      {snapshot.sections.map((section, i) => (
        <View key={i}>
          <Text style={typography.label}>{section.heading}</Text>
          {(section.items.length
            ? section.items
            : ["Chưa có mục đã lên lịch"]
          ).map((line, n) => (
            <Text key={n}>{line}</Text>
          ))}
        </View>
      ))}
    </View>
  );
}

export function ChatContentCard({
  target,
  id,
  kind,
  mine,
  revoked,
  onChange,
}: {
  target: Target;
  id: string;
  kind: Kind;
  mine: boolean;
  revoked?: boolean;
  onChange: () => void;
}) {
  const { channel, thread, live } = target;
  const [open, setOpen] = useState(false),
    [removed, setRemoved] = useState(false),
    [error, setError] = useState(""),
    [detail, setDetail] = useState<Detail | null>(null);
  const [uri, setUri] = useState(""),
    [retry, setRetry] = useState(0),
    [playing, setPlaying] = useState(false),
    [revoking, setRevoking] = useState(false);
  const player = useRef<(() => void) | null>(null),
    lock = useRef(false);
  const media = kind === "PHOTO" || kind === "VOICE";
  const gone = removed || revoked;
  useFocusEffect(
    useCallback(() => {
      let active = true,
        resource = "",
        loading = false;
      const allowed = () => active && live();
      const clear = () => {
        player.current?.();
        player.current = null;
        if (resource) releaseLocal(resource);
        resource = "";
      };
      if (gone || (!open && !media)) return;
      if (retry > 0) setError("");
      const t = { channel, thread, live: allowed };
      async function load() {
        if (loading || !allowed()) return;
        loading = true;
        try {
          const d = await contentApi.detail(t, id);
          if (!allowed()) return;
          if (media && !resource && (kind === "PHOTO" || open)) {
            const bytes = await contentApi.bytes(t, id);
            if (!allowed()) return;
            resource = localCopy(bytes, d.mime!, id);
          }
          if (allowed()) {
            setDetail(d);
            setUri(resource);
            setError("");
          }
        } catch (e) {
          if (allowed()) {
            clear();
            setUri("");
            setDetail(null);
            if (e instanceof ApiError && e.status === 410) setRemoved(true);
            else
              setError("Chưa tải được nội dung. Kiểm tra mạng và quyền xem.");
          }
        } finally {
          loading = false;
        }
      }
      void load();
      const timer = setInterval(() => void load(), 15000);
      return () => {
        active = false;
        clearInterval(timer);
        clear();
        setUri("");
        setDetail(null);
      };
    }, [channel, thread, live, id, gone, media, kind, open, retry]),
  );
  if (gone) return <Text>Nội dung đã được thu hồi</Text>;
  const label =
    kind === "PHOTO"
      ? "Mở ảnh"
      : kind === "VOICE"
        ? "Nghe tin nhắn âm thanh"
        : kind === "PLAN"
          ? "Xem lịch"
          : "Xem chỉ số";
  const title =
    kind === "PHOTO"
      ? "Ảnh"
      : kind === "VOICE"
        ? "Tin nhắn âm thanh"
        : kind === "PLAN"
          ? "Lịch được chia sẻ"
          : "Chỉ số được chia sẻ";
  const revoke = async () => {
    if (lock.current || !live()) return;
    lock.current = true;
    setRevoking(true);
    try {
      await contentApi.revoke(target, id);
      if (live()) {
        setRemoved(true);
        setOpen(false);
        onChange();
      }
    } catch {
      if (live()) setError("Chưa thu hồi được. Hãy thử lại.");
    } finally {
      lock.current = false;
      if (live()) setRevoking(false);
    }
  };
  return (
    <View
      style={{
        gap: 4,
        backgroundColor: "#F5F0FD",
        borderRadius: 10,
        padding: 8,
      }}
    >
      {kind === "PHOTO" && uri ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mở ảnh đã nhận"
          onPress={() => setOpen(true)}
        >
          <Image
            source={{ uri }}
            style={{ width: 140, height: 110, borderRadius: 8 }}
          />
        </Pressable>
      ) : null}
      <AppButton
        label={
          label +
          (kind === "VOICE" && detail?.durationMs
            ? ` · ${Math.ceil(detail.durationMs / 1000)} giây`
            : "")
        }
        variant="secondary"
        onPress={() => setOpen(true)}
      />
      {error && !open ? (
        <AppButton label="Thử tải lại" onPress={() => setRetry((x) => x + 1)} />
      ) : null}
      {open ? (
        <GymStarSheet title={title} onClose={() => setOpen(false)}>
          {error ? (
            <>
              <Text accessibilityRole="alert">{error}</Text>
              <AppButton
                label="Thử tải lại"
                onPress={() => setRetry((x) => x + 1)}
              />
            </>
          ) : !detail ? (
            <ActivityIndicator />
          ) : null}
          {kind === "PHOTO" && uri ? (
            <Image
              accessibilityLabel="Ảnh trong cuộc trò chuyện"
              resizeMode="contain"
              source={{ uri }}
              style={{ width: "100%", height: 320 }}
            />
          ) : null}
          {kind === "VOICE" && uri ? (
            <AppButton
              label={playing ? "Dừng phát" : "Phát bản ghi"}
              onPress={() => {
                try {
                  if (playing) player.current?.();
                  else {
                    player.current = playLocal(uri, () => setPlaying(false));
                    setPlaying(true);
                  }
                } catch {
                  setError("Không phát được định dạng âm thanh trên thiết bị.");
                }
              }}
            />
          ) : null}
          {detail?.snapshot ? (
            <>
              <Text>
                {new Date(detail.sharedAt).toLocaleString("vi-VN", {timeZone:detail.snapshot.timezone})} ·{" "}
                {detail.snapshot.timezone}
              </Text>
              <SnapshotSections snapshot={detail.snapshot} />
            </>
          ) : null}
          {!media && mine ? (
            <AppButton
              label="Thu hồi chia sẻ"
              tone="danger"
              disabled={revoking}
              onPress={() => void revoke()}
            />
          ) : null}
        </GymStarSheet>
      ) : null}
    </View>
  );
}
