import { Pressable, Text, View } from '@/design-system/surfaces';
import { Reveal } from './MotionSurface';
import { emitChatDiagnostic, useChatDiagnosticTrace } from './chatDiagnostics';
import { resolveDiaryTimezone } from '@/features/daily-diary/dailyDiaryCalendar';
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, BackHandler, Keyboard, StyleSheet } from 'react-native';
import { useFocusEffect } from "expo-router";
import * as Picker from "expo-image-picker";
import { usesChatSystemPhotoPicker } from './chatPhotoEnvironment';
import { AppIcon, type AppIconName } from "@/design-system/components/AppIcon";
import { colors } from "@/design-system/tokens/colors";
import { typography } from "@/design-system/tokens/typography";
import { GymStarSheet } from "@/features/daily-diary/components/GymStarSheet";
import {
  contentApi,
  MAX_PHOTOS,
  type MediaDraft,
  type Target,
} from "@/services/chatContentApi";
import { useChatPhotoPickerActivity } from './ChatPhotoReturn';
import { useAuth } from "@/features/auth/AuthContext";
import { ApiError } from "@/types/auth";
import { apiErrorMessage } from "@/localization/displayLabels";
import { ChatCaptureModal } from "./ChatCapture";
import { ChatSharePicker } from "./ChatSharePicker";
import { InlinePhotoPicker, prepareMediaPickerAssets } from "./InlinePhotoPicker";
import { releaseLocal, stopPlayback } from "./chatMediaFiles";

type InlinePanel = "plus" | "photo" | "emoji" | null;
type ModalSheet = "PLAN" | "METRICS" | null;

const EMOJIS = ["😊", "💪", "👍", "❤️", "🔥", "🎉", "👏", "✅", "🙂", "💜", "🏋️", "🥗"];

function describeUploadError(error: unknown): string {
  if (error instanceof ApiError) {
    return apiErrorMessage(error, "Chưa gửi được ảnh. Hãy thử lại.");
  }
  if (error instanceof Error && error.message) return error.message;
  return "Chưa gửi được ảnh. Hãy thử lại.";
}

export function ChatContentComposer({
  target,
  recipient,
  group,
  refresh,
  entry,
  onInsertEmoji,
  ensureThread,
  onThreadResolved,
  onPhotoDraftChange, onCoverChange,
  onPickDocument,
  onOpenResources,
  onWorkout, trainer,
  legacyTools,
  disabled: parentDisabled = false,
  plusAccessibilityLabel = "Đính kèm và chia sẻ",
}: {
  target: Target;
  recipient: string;
  group?: boolean;
  refresh: () => void;
  entry?: React.ReactNode;
  onInsertEmoji?: (emoji: string) => void;
  ensureThread?: () => Promise<string>;
  onThreadResolved?: (threadId: string) => void;
  onCoverChange?: (active: boolean) => void;
  onPhotoDraftChange?: (active: boolean) => void;
  onPickDocument?: () => void;
  onWorkout?: () => void;
  trainer?: boolean;
  onOpenResources?: () => void;
  legacyTools?: () => void;
  disabled?: boolean;
  plusAccessibilityLabel?: string;
}) {
  const { user, privateGate } = useAuth();
  const gated = useRef(!!privateGate);
  React.useLayoutEffect(() => { gated.current = !!privateGate; }, [privateGate]);
  const disabled = parentDisabled || !!privateGate;
  const [panel, setPanel] = useState<InlinePanel>(null);
  const [sheet, setSheet] = useState<ModalSheet>(null);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [error, setError] = useState("");
  const covered = !!sheet || captureOpen;
  useEffect(() => {
    onCoverChange?.(covered);
    return () => onCoverChange?.(false);
  }, [covered, onCoverChange]);
  const [captureError, setCaptureError] = useState("");
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<MediaDraft[]>([]);
  const [uncertain, setUncertain] = useState(false);

  useChatDiagnosticTrace('COMPOSER', {});
  const owned = useRef<MediaDraft[]>([]);
  const lock = useRef(false);
  const picking = useRef(false);
  const finishPicker = useRef<((cancel: boolean) => void) | undefined>(undefined);
  const beginPicker = useChatPhotoPickerActivity();
  const traceKind = target.channel === 'COACHING' ? 'COACHING' : group ? 'GROUP' : 'SOCIAL';
  const generation = useRef(0);
  const [metricsSent, setMetricsSent] = useState(false);
  useEffect(() => {
    if (!metricsSent) return;
    const timer = setTimeout(() => setMetricsSent(false), 2200);
    return () => clearTimeout(timer);
  }, [metricsSent]);

  // A newly opened coaching thread can appear in the inbox during a batch.
  // Keep ownership of the remaining files and command keys through retries.
  const hasPhotoDraft = drafts.length > 0 || captureOpen || panel === "photo";
  React.useLayoutEffect(() => {
    if (!hasPhotoDraft || !onPhotoDraftChange) return;
    onPhotoDraftChange(true);
    return () => onPhotoDraftChange(false);
  }, [hasPhotoDraft, onPhotoDraftChange]);

  const replaceDrafts = (rows: MediaDraft[]) => {
    owned.current = rows;
    setDrafts(rows);
  };

  const clear = useCallback(() => {
    emitChatDiagnostic('COMPOSER_CLEAR', {}, 'COMPOSER');
    setMetricsSent(false);
    generation.current++;
    finishPicker.current?.(true);
    finishPicker.current = undefined;
    picking.current = false;
    stopPlayback();
    owned.current.forEach((d) => d.cleanup?.());
    owned.current = [];
    setDrafts([]);
    setPanel(null);
    setSheet(null);
    setCaptureOpen(false);
    setError("");
    setCaptureError("");
    setBusy(false);
    setUncertain(false);
    lock.current = false;
  }, []);
  React.useLayoutEffect(() => clear, [clear, target.channel, target.thread, user?.id]);

  useFocusEffect(
    useCallback(() => {
      emitChatDiagnostic('FOCUS_START', {}, 'COMPOSER');
      const sub = AppState.addEventListener("change", (state) => {
        emitChatDiagnostic('APP_STATE', { foreground: state === 'active' }, 'COMPOSER');
        if (state === "background") stopPlayback();
      });
      return () => {
        sub.remove();
        emitChatDiagnostic('FOCUS_CLEANUP', {}, 'COMPOSER');
        clear();
      };
    }, [clear]),
  );

  useEffect(() => {
    if (!panel || captureOpen || sheet) return;
    if (typeof BackHandler?.addEventListener !== "function") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!lock.current) {
        setPanel(null);
      }
      return true;
    });
    return () => {
      sub?.remove?.();
    };
  }, [panel, captureOpen, sheet]);

  const resolveThreadId = async (live: () => boolean): Promise<string> => {
    if (target.thread) return target.thread;
    if (ensureThread) {
      const id = await ensureThread();
      if (!live()) throw new Error("Phiên hội thoại đã thay đổi.");
      return id;
    }
    throw new Error("Chưa xác định được cuộc trò chuyện.");
  };

  const sendPhotoBatch = async () => {
    if (disabled || gated.current || lock.current || picking.current || !owned.current.length || !target.live()) return;
    const epoch = generation.current;
    const live = () => epoch === generation.current && target.live();
    lock.current = true;
    setBusy(true);
    setUncertain(true);
    setError("");
    stopPlayback();

    const queue = [...owned.current];
    try {
      const threadId = await resolveThreadId(live);
      const scopedTarget: Target = { ...target, thread: threadId, live };
      for (const draft of queue) {
        if (!live() || gated.current) return;
        emitChatDiagnostic('PHOTO_SEND', {}, traceKind);
        await contentApi.media(scopedTarget, draft);
        emitChatDiagnostic('PHOTO_SENT', {}, traceKind);
        if (!live()) return;
        draft.cleanup?.();
        replaceDrafts(owned.current.filter((d) => d !== draft));
        refresh();
      }
      if (!live()) return;
      clear();
      onThreadResolved?.(threadId);
    } catch (e) {
      if (live()) {
        emitChatDiagnostic('PHOTO_FAILED', { httpStatus: e instanceof ApiError ? e.status : undefined }, traceKind);
        setError(describeUploadError(e));
      }
    } finally {
      if (live()) {
        lock.current = false;
        setBusy(false);
      }
    }
  };

  const sendCapturedPhoto = async (draft: MediaDraft): Promise<boolean> => {
    if (disabled || gated.current || lock.current || !target.live()) return false;
    const epoch = generation.current;
    const live = () => epoch === generation.current && target.live();
    lock.current = true;
    setBusy(true);
    setCaptureError("");
    stopPlayback();
    try {
      const threadId = await resolveThreadId(live);
      if (!live() || gated.current) return false;
      await contentApi.media({ ...target, thread: threadId, live }, draft);
      if (!live()) return false;
      draft.cleanup?.();
      refresh();
      setCaptureOpen(false);
      setCaptureError("");
      onThreadResolved?.(threadId);
      return true;
    } catch (e) {
      if (live()) {
        setCaptureError(describeUploadError(e));
      }
      return false;
    } finally {
      if (live()) {
        lock.current = false;
        setBusy(false);
      }
    }
  };

  const togglePlusPanel = () => {
    if (busy || disabled) return;
    Keyboard.dismiss();
    setError("");
    setPanel((prev) => (prev === "plus" ? null : "plus"));
  };

  // The first selection and the add-more tile have one owner and one lock.
  // A gate pauses sending, but a picker result can arrive before verification.
  const pickPhotos = async () => {
    if (picking.current || lock.current || disabled || gated.current || !target.live()) return;
    const remaining = MAX_PHOTOS - owned.current.length;
    if (remaining <= 0) return;
    const epoch = generation.current;
    const live = () => epoch === generation.current && target.live();
    picking.current = true;
    finishPicker.current = beginPicker(target.channel + ":" + target.thread, live);
    let added = false;
    setError("");
    emitChatDiagnostic('PHOTO_OPEN', { systemPicker: true }, traceKind);
    let assets: Picker.ImagePickerAsset[] = [];
    try {
      const picked = await Picker.launchImageLibraryAsync({
        mediaTypes: ["images"], allowsMultipleSelection: true,
        selectionLimit: remaining, orderedSelection: true, quality: 0.9,
      });
      emitChatDiagnostic('PHOTO_RESULT', { rows: picked.assets?.length ?? 0 }, traceKind);
      if (picked.canceled) {
        // Release the empty composer so a newly discovered thread can open.
        if (live() && !owned.current.length) setPanel(null);
        return;
      }
      const retained = new Set(owned.current.map(d => d.uri));
      assets = picked.assets.filter(asset => !retained.has(asset.uri));
      if (!live() || !assets.length) return;
      const prepared = await prepareMediaPickerAssets(assets.slice(0, remaining));
      if (!live()) return;
      handleAddDrafts(prepared);
      added = true;
    } catch (e) {
      emitChatDiagnostic('PHOTO_PICK_FAILED', { error: true }, traceKind);
      if (live()) setError(assets.length && e instanceof Error ? e.message
        : "Không mở được bộ chọn ảnh. Hãy kiểm tra quyền truy cập ảnh và thử lại.");
    } finally {
      for (const asset of assets) {
        if (!owned.current.some(d => d.uri === asset.uri)) releaseLocal(asset.uri);
      }
      if (epoch === generation.current) {
        picking.current = false;
        finishPicker.current?.(!added);
      }
    }
  };

  const togglePhotoPanel = () => {
    if (busy || disabled || picking.current || !target.live()) return;
    Keyboard.dismiss();
    setError("");
    if (panel === "photo") {
      setPanel(null);
      return;
    }
    setPanel("photo");
    if (usesChatSystemPhotoPicker()) {
      if (!owned.current.length) void pickPhotos();
    } else {
      emitChatDiagnostic('PHOTO_OPEN', { systemPicker: false }, traceKind);
    }
  };

  const openCameraCapture = () => {
    if (busy || disabled) return;
    Keyboard.dismiss();
    setError("");
    setCaptureError("");
    setPanel(null);
    setCaptureOpen(true);
  };

  const handleAddDrafts = (next: MediaDraft[]) => {
    setError("");
    setUncertain(false);
    const merged = [...owned.current];
    for (const item of next) {
      if (merged.length >= MAX_PHOTOS) {
        item.cleanup?.();
        setError(`Chọn tối đa ${MAX_PHOTOS} ảnh mỗi lần.`);
        continue;
      }
      const isDuplicate = merged.some(
        (m) =>
          (item.assetId && m.assetId === item.assetId) ||
          m.uri === item.uri ||
          (item.fingerprint && m.fingerprint === item.fingerprint),
      );
      if (!isDuplicate) {
        merged.push(item);
      } else if (!merged.some(m => m.uri === item.uri)) {
        item.cleanup?.();
      }
    }
    replaceDrafts(merged);
  };

  const handleRemoveDraft = (key: string) => {
    if (busy) return;
    const found = owned.current.find((d) => d.key === key);
    if (found) found.cleanup?.();
    const next = owned.current.filter((d) => d.key !== key);
    replaceDrafts(next);
    if (next.length === 0) {
      setUncertain(false);
    }
    setError("");
  };

  const collapseInlinePanels = () => {
    if (busy) return;
    setPanel(null);
  };

  const [typing, setTyping] = useState(false);
  const renderedEntry =
    React.isValidElement(entry)
      ? React.cloneElement(
          entry as React.ReactElement<{
            onEmoji?: () => void;
            onFocus?: () => void;
            onBlur?: () => void;
          }>,
          {
            ...(onInsertEmoji
              ? {
                  onEmoji: () => {
                    if (busy || disabled) return;
                    Keyboard.dismiss();
                    setError("");
                    setPanel((prev) => (prev === "emoji" ? null : "emoji"));
                  },
                }
              : {}),
            onFocus: () => {setTyping(true);collapseInlinePanels();},
            onBlur: () => setTyping(false),
          },
        )
      : entry;

  const sheetTitle = sheet === "PLAN" ? "Chia sẻ giáo án" : "Chia sẻ số đo";

  return (
    <View style={s.root}>
      {metricsSent && !panel && !sheet && (
        <View pointerEvents="none" style={s.notice}>
          <Reveal y={6} style={s.noticeBody}>
            <AppIcon name="tick" color="#12634E" size={16} />
            <Text accessibilityRole="alert" style={s.noticeText}>Đã gửi số đo</Text>
          </Reveal>
        </View>
      )}
      <View testID="chat-composer-row" style={s.composerRow}>
        <Tool
          testID="chat-plus-button"
          icon="plus"
          label={plusAccessibilityLabel}
          active={panel === "plus"}
          busy={busy || disabled}
          onPress={togglePlusPanel}
        />
        {!typing && panel !== "plus" && <>
        <Tool
          testID="chat-camera-button"
          icon="camera"
          label="Chụp ảnh"
          busy={busy || disabled}
          onPress={openCameraCapture}
        />
        <Tool
          testID="chat-album-button"
          icon="photo"
          label="Chọn ảnh từ album"
          active={panel === "photo"}
          busy={busy || disabled}
          onPress={togglePhotoPanel}
        />
        </>}
        {renderedEntry}
      </View>

      {error && panel !== "photo" ? (
        <Text accessibilityRole="alert" style={s.inlineError}>
          {error}
        </Text>
      ) : null}

      {panel === "plus" ? (
        <View testID="chat-plus-tray" style={s.tray}>
          <View style={s.tileGrid}>
            {(trainer ? ['workout','plan','photo','metrics'] : ['metrics','workout','photo','plan']).map(kind=>{
              const locked = busy || disabled;
              const choose = (next:()=>void)=>()=>{setPanel(null);next();};
              switch(kind){
                case 'workout': return onWorkout ? <TrayTile key={kind} testID="plus-tile-workout" icon="workout" label="Buổi tập" accessibilityLabel="Chia sẻ buổi tập" disabled={locked} onPress={choose(onWorkout)}/> : null;
                case 'metrics': return <TrayTile key={kind} testID="plus-tile-metrics" icon="measurement" label="Số đo của tôi" accessibilityLabel="Chia sẻ số đo" disabled={locked} onPress={choose(()=>setSheet("METRICS"))}/>;
                case 'photo': return <TrayTile key={kind} testID="plus-tile-photo" icon="photo" label="Ảnh" disabled={locked} onPress={togglePhotoPanel}/>;
                default: return <TrayTile key={kind} testID="plus-tile-plan" icon="calendar" label="Giáo án" accessibilityLabel="Chia sẻ giáo án" disabled={locked} onPress={choose(()=>setSheet("PLAN"))}/>;
              }
            })}
            <TrayTile testID="plus-tile-camera" icon="camera" label="Máy ảnh" disabled={busy || disabled} onPress={openCameraCapture}/>
            {onPickDocument ? (
              <TrayTile
                testID="plus-tile-document"
                icon="summary"
                label="Tệp tin"
                accessibilityLabel="Chọn JPEG, PNG hoặc PDF"
                disabled={busy || disabled}
                onPress={() => { setPanel(null); onPickDocument(); }}
              />
            ) : null}
            {onOpenResources || legacyTools ? (
              <TrayTile
                testID="plus-tile-resources"
                icon="link"
                label="Liên kết"
                accessibilityLabel="Gửi liên kết"
                disabled={busy || disabled}
                onPress={() => {
                  if (onOpenResources) { setPanel(null); onOpenResources(); }
                  else {
                    setPanel(null);
                    legacyTools?.();
                  }
                }}
              />
            ) : null}
          </View>
        </View>
      ) : null}

      {panel === "photo" ? (
        <InlinePhotoPicker
          drafts={drafts}
          busy={busy || disabled}
          uncertain={uncertain}
          error={error}
          live={target.live}
          onAddDrafts={handleAddDrafts}
          onPickMore={() => void pickPhotos()}
          onRemoveDraft={handleRemoveDraft}
          onClearError={() => setError("")}
          onSetError={setError}
          onSend={() => void sendPhotoBatch()}
        />
      ) : null}

      {panel === "emoji" && onInsertEmoji ? (
        <View testID="chat-emoji-tray" style={s.tray}>
          <View style={s.emojiGrid}>
            {EMOJIS.map((value) => (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityLabel={`Chèn ${value}`}
                disabled={busy || disabled}
                onPress={() => onInsertEmoji(value)}
                style={s.emojiCell}
              >
                <Text style={s.emojiGlyph}>{value}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {sheet ? (
        <GymStarSheet
          customBody
          title={sheetTitle}
          onClose={() => {
            if (!lock.current) setSheet(null);
          }}
        >
          <ChatSharePicker
            onSending={(value) => {
              lock.current = value;
            }}
            kind={sheet}
            onLeaveForProfile={() => setSheet(null)}
            hasStudentProfile={user?.capabilities?.hasStudentProfile}
            target={target}
            recipient={recipient}
            group={group}
            timezone={
              resolveDiaryTimezone(user?.timezone)
            }
            done={() => {
              clear();
              if (sheet === "METRICS") setMetricsSent(true);
              refresh();
            }}
          />
        </GymStarSheet>
      ) : null}

      <ChatCaptureModal
        visible={captureOpen}
        sending={busy}
        error={captureError}
        onResetError={() => setCaptureError("")}
        onClose={() => {
          if (!lock.current) {
            setCaptureOpen(false);
            setCaptureError("");
          }
        }}
        onSend={sendCapturedPhoto}
      />
    </View>
  );
}

function Tool({
  testID,
  icon,
  label,
  active = false,
  busy,
  onPress,
}: {
  testID?: string;
  icon: AppIconName;
  label: string;
  active?: boolean;
  busy: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy, selected: active }}
      disabled={busy}
      onPress={onPress}
      style={[s.tool, active && s.toolActive]}
    >
      <AppIcon name={icon} color={colors.brand[500]} />
    </Pressable>
  );
}

function TrayTile({
  testID,
  icon,
  label,
  accessibilityLabel,
  disabled,
  onPress,
}: {
  testID?: string;
  icon: AppIconName;
  label: string;
  accessibilityLabel?: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.tile, pressed && { opacity: 0.78 }]}
    >
      <View style={s.tileIconBox}>
        <AppIcon name={icon} color={colors.brand[500]} size={24} />
      </View>
      <Text numberOfLines={2} style={s.tileLabel}>
        {label}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  notice: { position: 'absolute', bottom: '100%', alignSelf: 'center', paddingBottom: 8 },
  noticeBody: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 18,
    paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.success[100] },
  noticeText: { ...typography.label, color: '#12634E' },
  root: {
    backgroundColor: colors.neutral[50],
  },
  composerRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 2,
    paddingVertical: 4,
    borderTopWidth: 1,
    borderColor: colors.neutral[200],
    backgroundColor: colors.neutral[0],
  },
  tool: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  toolActive: {
    backgroundColor: colors.brand[50],
  },
  inlineError: {
    ...typography.bodySmall,
    color: colors.danger[700],
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  tray: {
    borderTopWidth: 1,
    borderColor: colors.neutral[200],
    backgroundColor: colors.neutral[0],
    paddingVertical: 12,
  },
  tileGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 8,
    gap: 4,
  },
  tile: {
    flexGrow: 1,
    flexBasis: "23%",
    maxWidth: "32%",
    minHeight: 80,
    alignItems: "center",
    gap: 6,
    paddingVertical: 4,
  },
  tileIconBox: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100],
    alignItems: "center",
    justifyContent: "center",
  },
  tileLabel: {
    ...typography.caption,
    color: colors.neutral[900],
    textAlign: "center",
  },
  emojiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 12,
    gap: 8,
  },
  emojiCell: {
    width: "15%",
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50],
    borderRadius: 12,
  },
  emojiGlyph: {
    fontSize: 22,
  },
});
