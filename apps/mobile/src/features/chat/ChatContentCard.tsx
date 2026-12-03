import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { AppButton } from "@/design-system/components/AppButton";
import { AppIcon } from "@/design-system/components/AppIcon";
import { colors } from "@/design-system/tokens/colors";
import { typography } from "@/design-system/tokens/typography";
import { GymStarSheet } from "@/features/daily-diary/components/GymStarSheet";
import {
  contentApi,
  type Detail,
  type Kind,
  type Target,
} from "@/services/chatContentApi";
import { ApiError } from "@/services/apiClient";
import {
  localCopy,
  playLocal,
  releaseLocal,
  saveMedia,
} from "./chatMediaFiles";
import { SharedSnapshotView, snapshotSummary } from "./SharedSnapshotView";
export { SharedSnapshotView as SnapshotSections } from "./SharedSnapshotView";

export function ChatContentCard({
  target,
  id,
  kind,
  mine,
  revoked,
  onChange,
  senderName,
}: {
  target: Target;
  id: string;
  kind: Kind;
  mine: boolean;
  revoked?: boolean;
  onChange: () => void;
  senderName?: string;
}) {
  const { channel, thread, live } = target;
  const [open, setOpen] = useState(false),
    [removed, setRemoved] = useState(false),
    [error, setError] = useState(""),
    [detail, setDetail] = useState<Detail | null>(null),
    [uri, setUri] = useState(""),
    [retry, setRetry] = useState(0),
    [playing, setPlaying] = useState(false),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState(false);
  const [visible, setVisible] = useState(false);
  const node = useRef<React.ElementRef<typeof View>>(null),
    player = useRef<(() => void) | null>(null),
    lock = useRef(false),
    active = useRef(false),
    epoch = useRef(0);
  const media = kind === "PHOTO" || kind === "VOICE",
    gone = removed || revoked;
  useEffect(() => {
    if (visible) return;
    if (Platform.OS !== "web") {
      let watching = true;
      const timer = setInterval(() => {
        if (!active.current || !live()) return;
        node.current?.measureInWindow((_x, y, width, height) => {
          if (watching && active.current && live() && width > 0 && height > 0 && y + height > 0 && y < Dimensions.get("window").height) {
            setVisible(true);
            clearInterval(timer);
          }
        });
      }, 750);
      return () => { watching = false; clearInterval(timer); };
    }
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    });
    if (node.current) observer.observe(node.current as unknown as Element);
    return () => observer.disconnect();
  }, [live, visible]);
  useFocusEffect(
    useCallback(() => {
      active.current = true;
      epoch.current++;
      let current = true,
        resource = "";
      const allowed = () => current && live();
      const clear = () => {
        player.current?.();
        player.current = null;
        if (resource) releaseLocal(resource);
        resource = "";
        setPlaying(false);
      };
      if (!gone && (open || visible))
        void (async () => {
          setError("");
          setUri("");
          setDetail(null);
          try {
            const t = { channel, thread, live: allowed };
            const d = await contentApi.detail(t, id);
            if (!allowed()) return;
            if (media && (kind === "PHOTO" || open)) {
              const bytes = await contentApi.bytes(t, id);
              if (!allowed()) return;
              resource = localCopy(bytes, d.mime!, `${id}-${retry}`);
            }
            if (allowed()) {
              setDetail(d);
              setUri(resource);
            }
          } catch (e) {
            if (allowed()) {
              clear();
              setUri("");
              if (e instanceof ApiError && e.status === 410) setRemoved(true);
              else
                setError(
                  e instanceof ApiError && [403, 404].includes(e.status)
                    ? "Bạn không còn quyền xem nội dung này."
                    : e instanceof ApiError && e.status === 503
                      ? "Dịch vụ media tạm thời chưa sẵn sàng."
                      : "Chưa tải được nội dung. Hãy kiểm tra mạng và thử tải lại.",
                );
            }
          }
        })();
      return () => {
        active.current = false;
        epoch.current++;
        lock.current = false;
        setBusy(false);
        current = false;
        clear();
        setUri("");
        setDetail(null);
      };
    }, [channel, thread, live, id, gone, kind, media, open, visible, retry]),
  );
  const allowed = () => active.current && live();
  const download = async () => {
    if (lock.current || !allowed()) return;
    const started = epoch.current;
    const valid = () => allowed() && started === epoch.current;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const t = { channel, thread, live: valid };
      const d = await contentApi.detail(t, id);
      const bytes = await contentApi.bytes(t, id);
      if (valid()) await saveMedia(bytes, d.mime!, id, valid);
    } catch {
      if (valid())
        setError("Chưa tải xuống được. Kiểm tra quyền và thử lại.");
    } finally {
      if (valid()) { lock.current = false; setBusy(false); }
    }
  };
  const revoke = async () => {
    if (lock.current || !allowed()) return;
    lock.current = true;
    setBusy(true);
    try {
      await contentApi.revoke({ ...target, live: allowed }, id);
      if (allowed()) {
        setRemoved(true);
        setOpen(false);
        onChange();
      }
    } catch {
      if (allowed()) setError("Chưa thu hồi được. Hãy thử lại.");
    } finally {
      lock.current = false;
      if (allowed()) setBusy(false);
    }
  };
  const play = () => {
    if (!uri || !allowed()) return;
    try {
      if (playing) player.current?.();
      else {
        player.current = playLocal(
          uri,
          () => setPlaying(false),
          () => {
            if (allowed()) {
              setPlaying(false);
              setError(
                "Đã tải bản ghi nhưng không phát được định dạng âm thanh trên thiết bị.",
              );
            }
          },
        );
        setPlaying(true);
      }
    } catch {
      setPlaying(false);
      setError(
        "Đã tải bản ghi nhưng không phát được định dạng âm thanh trên thiết bị.",
      );
    }
  };
  if (gone) return <Text style={s.meta}>Nội dung đã được thu hồi</Text>;
  const title =
    kind === "PHOTO"
      ? "Ảnh"
      : kind === "VOICE"
        ? "Tin nhắn âm thanh"
        : kind === "PLAN"
          ? "Lịch được chia sẻ"
          : "Chỉ số được chia sẻ";
  const time =
    detail && Number.isFinite(Date.parse(detail.sharedAt))
      ? new Date(detail.sharedAt)
      : null;
  return (
    <View ref={node} style={s.content}>
      {kind === "PHOTO" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mở ảnh đã nhận"
          onPress={() => setOpen(true)}
          style={s.thumbnail}
        >
          {uri ? (
            <Image
              accessibilityLabel="Ảnh thu nhỏ"
              onError={() => {
                setUri("");
                setError("Không giải mã được ảnh. Hãy thử tải lại.");
              }}
              source={{ uri }}
              style={s.image}
            />
          ) : error ? (
            <Text style={s.meta}>Ảnh chưa tải được</Text>
          ) : visible ? (
            <ActivityIndicator color={colors.brand[500]} />
          ) : (
            <AppIcon name="photo" color={colors.brand[500]} />
          )}
        </Pressable>
      ) : kind === "VOICE" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing ? "Dừng phát" : "Nghe tin nhắn âm thanh"}
          onPress={() => {
            if (uri) play();
            else setOpen(true);
          }}
          style={s.audio}
        >
          <AppIcon
            name={playing ? "pause" : "play"}
            color={colors.brand[500]}
          />
          <Text style={s.title}>
            {playing ? "Dừng phát" : "Phát bản ghi"}
            {detail?.durationMs != null
              ? ` · ${Math.ceil(detail.durationMs / 1000)} giây`
              : ""}
          </Text>
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={kind === "PLAN" ? "Xem lịch" : "Xem chỉ số"}
          onPress={() => setOpen(true)}
          style={s.card}
        >
          <Text style={s.title}>{title}</Text>
          {detail?.snapshot && kind === "PLAN" ? (
            <Text style={s.meta}>{snapshotSummary(detail.snapshot)}</Text>
          ) : null}
          <Text style={s.link}>
            {kind === "PLAN" ? "Xem lịch" : "Xem chỉ số"} →
          </Text>
        </Pressable>
      )}
      {error && !open ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Thử tải lại"
          onPress={() => {
            setVisible(true);
            setRetry((x) => x + 1);
          }}
          style={s.retry}
        >
          <Text style={s.link}>Thử tải lại</Text>
        </Pressable>
      ) : null}
      {open ? (
        <GymStarSheet
          title={title}
          onClose={() => {
            setOpen(false);
            setConfirm(false);
          }}
        >
          {error ? (
            <Text accessibilityRole="alert" style={s.meta}>
              {error}
            </Text>
          ) : null}
          {!detail && !error ? (
            <ActivityIndicator color={colors.brand[500]} />
          ) : null}
          {error ? (
            <AppButton
              label="Thử tải lại"
              variant="secondary"
              onPress={() => setRetry((x) => x + 1)}
            />
          ) : null}
          {kind === "PHOTO" && uri ? (
            <Image
              accessibilityLabel="Ảnh trong cuộc trò chuyện"
              resizeMode="contain"
              source={{ uri }}
              onError={() => setError("Không giải mã được ảnh.")}
              style={{ width: "100%", height: 360 }}
            />
          ) : null}
          {kind === "VOICE" && uri ? (
            <AppButton
              label={playing ? "Dừng phát" : "Phát bản ghi"}
              onPress={play}
            />
          ) : null}
          {media && detail ? (
            <AppButton
              label={kind === "PHOTO" ? "Tải ảnh" : "Tải âm thanh"}
              variant="secondary"
              loading={busy}
              disabled={busy}
              onPress={() => void download()}
            />
          ) : null}
          {detail?.snapshot ? (
            <>
              <Text style={s.meta}>
                {mine ? "Bạn" : senderName || "Người gửi"}
                {time
                  ? ` · Chia sẻ lúc ${time.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: detail.snapshot.timezone })} · ${time.toLocaleDateString("vi-VN", { timeZone: detail.snapshot.timezone })}`
                  : ""}
              </Text>
              <SharedSnapshotView snapshot={detail.snapshot} />
            </>
          ) : null}
          {!media && mine && detail ? (
            <View style={{ gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Thu hồi chia sẻ"
                disabled={busy}
                onPress={() => setConfirm(true)}
                style={s.retry}
              >
                <Text style={s.link}>Thu hồi chia sẻ…</Text>
              </Pressable>
              {confirm ? (
                <>
                  <Text style={s.meta}>
                    Thu hồi nội dung trong hội thoại? Bản người nhận đã lưu bên
                    ngoài không bị xóa.
                  </Text>
                  <AppButton
                    label="Xác nhận thu hồi"
                    tone="danger"
                    variant="secondary"
                    disabled={busy}
                    onPress={() => void revoke()}
                  />
                  <AppButton
                    label="Giữ chia sẻ"
                    variant="secondary"
                    onPress={() => setConfirm(false)}
                  />
                </>
              ) : null}
            </View>
          ) : null}
        </GymStarSheet>
      ) : null}
    </View>
  );
}
const s = StyleSheet.create({
  content: { gap: 6, minWidth: 160, maxWidth: "100%" },
  thumbnail: {
    width: 200,
    maxWidth: "100%",
    height: 150,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: colors.brand[50],
    alignItems: "center",
    justifyContent: "center",
  },
  image: { width: "100%", height: "100%" },
  card: {
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: colors.brand[100],
    borderRadius: 16,
    backgroundColor: colors.brand[50],
  },
  audio: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 20,
    backgroundColor: colors.brand[50],
  },
  title: { ...typography.label, color: colors.neutral[900], flexShrink: 1 },
  meta: { ...typography.bodySmall, color: colors.neutral[500] },
  link: { ...typography.label, color: colors.brand[600] },
  retry: { minHeight: 44, justifyContent: "center" },
});
