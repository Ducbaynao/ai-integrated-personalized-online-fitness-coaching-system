import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as MediaLibrary from "expo-media-library/legacy";
import * as ImagePicker from "expo-image-picker";
import { usesChatSystemPhotoPicker } from './chatPhotoEnvironment';
import { File, FileMode } from "expo-file-system";
import { AppButton } from "@/design-system/components/AppButton";
import { AppIcon } from "@/design-system/components/AppIcon";
import { colors } from "@/design-system/tokens/colors";
import { typography } from "@/design-system/tokens/typography";
import {
  canonicalizeChatMediaMime,
  detectChatImageMime,
  extensionForChatImageMime,
  MAX_BYTES,
  MAX_PHOTOS,
  type MediaDraft,
} from "@/services/chatContentApi";
import { createCommandKey } from "@/services/coachingApi";
import { releaseLocal } from "./chatMediaFiles";

type AccessMode = "loading" | "all" | "limited" | "denied";

type GridItem = {
  id: string;
  uri: string;
  filename: string;
};

const ALLOWED_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;

function mimeFromFilename(name: string | null | undefined): string {
  const lower = (name ?? "").toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return "";
}

async function inspectNativeFile(uri: string): Promise<{ mime: string | null; size: number | null }> {
  try {
    const file = new File(uri);
    if (!file || !file.exists) return { mime: null, size: null };
    const size = typeof file.size === "number" ? file.size : null;
    let header: Uint8Array | null = null;
    if (typeof file.open === "function") {
      try {
        const handle = file.open(FileMode.ReadOnly);
        try {
          header = await handle.readBytes(12);
        } finally {
          handle.close();
        }
      } catch {
        // Some content:// providers do not support random-access handles; fallback below.
      }
    }
    if (!header && typeof file.bytes === "function" && (size === null || size <= MAX_BYTES)) {
      const full = await file.bytes();
      header = full.subarray(0, 12);
      return {
        mime: detectChatImageMime(header),
        size: size ?? full.length,
      };
    }
    return { mime: header ? detectChatImageMime(header) : null, size };
  } catch {
    return { mime: null, size: null };
  }
}

export async function prepareMediaPickerAssets(
  assets: ImagePicker.ImagePickerAsset[],
): Promise<MediaDraft[]> {
  const drafts: MediaDraft[] = [];
  const seen = new Set<string>();
  for (const asset of assets) {
    let mime = canonicalizeChatMediaMime(asset.mimeType ?? asset.file?.type ?? "");
    let size = asset.fileSize ?? asset.file?.size ?? 0;
    if (size > MAX_BYTES) {
      drafts.forEach((d) => d.cleanup?.());
      throw new Error("Chọn tối đa 5 ảnh JPEG, PNG hoặc WebP, mỗi ảnh tối đa 10 MiB.");
    }
    if (Platform.OS !== "web" && asset.uri) {
      const inspected = await inspectNativeFile(asset.uri);
      if (inspected.size !== null) {
        if (inspected.size > MAX_BYTES) {
          drafts.forEach((d) => d.cleanup?.());
          throw new Error("Chọn tối đa 5 ảnh JPEG, PNG hoặc WebP, mỗi ảnh tối đa 10 MiB.");
        }
        if (size === 0) size = inspected.size;
      }
      if (inspected.mime) mime = inspected.mime;
    } else if (Platform.OS === "web" && asset.file && typeof asset.file.slice === "function") {
      try {
        const header = new Uint8Array(await asset.file.slice(0, 12).arrayBuffer());
        const detected = detectChatImageMime(header);
        if (detected) mime = detected;
      } catch {
        // Fallback to declared MIME below.
      }
    }
    if (!mime) mime = mimeFromFilename(asset.fileName);
    if (!(ALLOWED_MIMES as readonly string[]).includes(mime)) {
      drafts.forEach((d) => d.cleanup?.());
      throw new Error("Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP, mỗi ảnh tối đa 10 MiB.");
    }
    const ext = extensionForChatImageMime(mime);
    const assetId = typeof asset.assetId === "string" && asset.assetId ? asset.assetId : undefined;
    const fingerprint = size > 0 && asset.fileName ? `${mime}:${size}:${asset.fileName}` : undefined;
    const dedupeTokens = [
      assetId ? `id:${assetId}` : null,
      asset.uri ? `uri:${asset.uri}` : null,
      fingerprint ? `fp:${fingerprint}` : null,
    ].filter((t): t is string => Boolean(t));
    if (dedupeTokens.some((t) => seen.has(t))) {
      releaseLocal(asset.uri);
      continue;
    }
    dedupeTokens.forEach((t) => seen.add(t));
    drafts.push({
      uri: asset.uri,
      mime,
      name: asset.fileName || `photo.${ext}`,
      key: createCommandKey(),
      assetId,
      fingerprint,
      file: asset.file,
      cleanup: () => releaseLocal(asset.uri),
    });
  }
  return drafts;
}

export function InlinePhotoPicker({
  drafts,
  busy,
  uncertain,
  error,
  live,
  onAddDrafts,
  onRemoveDraft,
  onClearError,
  onSetError,
  onSend,
}: {
  drafts: MediaDraft[];
  busy: boolean;
  uncertain: boolean;
  error: string;
  live: () => boolean;
  onAddDrafts: (next: MediaDraft[]) => void;
  onRemoveDraft: (key: string) => void;
  onClearError: () => void;
  onSetError: (message: string) => void;
  onSend: () => void;
}) {
  const usesSystemPicker = usesChatSystemPhotoPicker();
  const [access, setAccess] = useState<AccessMode>(usesSystemPicker ? "all" : "loading");
  const [canAskAgain, setCanAskAgain] = useState(true);
  const [assets, setAssets] = useState<GridItem[]>([]);
  const [endCursor, setEndCursor] = useState<string | undefined>(undefined);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loadingGrid, setLoadingGrid] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadPage = useCallback(async (after?: string) => {
    if (usesSystemPicker) return;
    if (after && loadingMoreRef.current) return;
    if (after) loadingMoreRef.current = true;
    try {
      const page = await MediaLibrary.getAssetsAsync({
        mediaType: [MediaLibrary.MediaType.photo],
        sortBy: [[MediaLibrary.SortBy.creationTime, false]],
        first: 36,
        ...(after ? { after } : {}),
      });
      if (!mountedRef.current || !live()) return;
      const mapped = page.assets.map((item) => ({
        id: item.id,
        uri: item.uri,
        filename: item.filename || "photo.jpg",
      }));
      setAssets((prev) => {
        if (!after) return mapped;
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...mapped.filter((p) => !seen.has(p.id))];
      });
      setEndCursor(page.endCursor);
      setHasNextPage(page.hasNextPage);
    } catch {
      if (mountedRef.current && live()) {
        onSetError("Chưa đọc được thư viện ảnh trên thiết bị.");
      }
    } finally {
      loadingMoreRef.current = false;
      if (mountedRef.current) setLoadingGrid(false);
    }
  }, [live, onSetError, usesSystemPicker]);

  useEffect(() => {
    if (usesSystemPicker) return;
    let cancelled = false;
    void (async () => {
      try {
        let perm = await MediaLibrary.getPermissionsAsync(false, ["photo"]);
        if (
          perm.status === "undetermined" ||
          (!perm.granted && perm.accessPrivileges !== "limited" && perm.canAskAgain)
        ) {
          perm = await MediaLibrary.requestPermissionsAsync(false, ["photo"]);
        }
        if (cancelled || !mountedRef.current || !live()) return;
        setCanAskAgain(perm.canAskAgain);
        if (perm.accessPrivileges === "limited") {
          setAccess("limited");
          await loadPage();
        } else if (perm.granted || perm.accessPrivileges === "all") {
          setAccess("all");
          await loadPage();
        } else {
          setAccess("denied");
        }
      } catch {
        if (!cancelled && mountedRef.current && live()) {
          setAccess("denied");
        }
      }
    })();
    const sub = typeof MediaLibrary.addListener === "function"
      ? MediaLibrary.addListener(() => {
          if (mountedRef.current && live()) {
            void loadPage();
          }
        })
      : null;
    return () => {
      cancelled = true;
      sub?.remove?.();
    };
  }, [live, loadPage, usesSystemPicker]);

  const openSystemPicker = async () => {
    if (busy || !live()) return;
    onClearError();
    const remaining = MAX_PHOTOS - drafts.length;
    if (remaining <= 0) {
      onSetError(`Chọn tối đa ${MAX_PHOTOS} ảnh mỗi lần.`);
      return;
    }
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: remaining,
        orderedSelection: true,
        quality: 0.9,
      });
      if (!mountedRef.current || !live()) {
        if (!result.canceled) result.assets.forEach((a) => releaseLocal(a.uri));
        return;
      }
      if (result.canceled || !result.assets.length) return;
      const sliced = result.assets.slice(0, remaining);
      const prepared = await prepareMediaPickerAssets(sliced);
      if (!mountedRef.current || !live()) {
        prepared.forEach((d) => d.cleanup?.());
        return;
      }
      onAddDrafts(prepared);
    } catch (e) {
      if (mountedRef.current && live()) {
        onSetError(e instanceof Error ? e.message : "Không mở được bộ chọn ảnh.");
      }
    }
  };

  const toggleGridAsset = async (item: GridItem) => {
    if (busy || resolvingId || !live()) return;
    onClearError();
    const existing = drafts.find((d) => d.assetId === item.id || d.uri === item.uri);
    if (existing) {
      onRemoveDraft(existing.key);
      return;
    }
    if (drafts.length >= MAX_PHOTOS) {
      onSetError(`Chọn tối đa ${MAX_PHOTOS} ảnh mỗi lần.`);
      return;
    }
    setResolvingId(item.id);
    try {
      const info = await MediaLibrary.getAssetInfoAsync(item.id, {
        shouldDownloadFromNetwork: true,
      });
      if (!mountedRef.current || !live()) return;
      const resolvedUri = info?.localUri || info?.uri || item.uri;
      if (!resolvedUri || resolvedUri.startsWith("ph://") || resolvedUri.startsWith("assets-library://")) {
        throw new Error("Không tải được ảnh từ thư viện thiết bị.");
      }
      const inspected = await inspectNativeFile(resolvedUri);
      if (!mountedRef.current || !live()) return;
      if (inspected.size !== null && (inspected.size === 0 || inspected.size > MAX_BYTES)) {
        throw new Error("Ảnh phải có nội dung và tối đa 10 MiB.");
      }
      const mime = inspected.mime || mimeFromFilename(info?.filename || item.filename);
      if (!(ALLOWED_MIMES as readonly string[]).includes(mime)) {
        throw new Error("Ảnh này chưa thuộc định dạng JPEG, PNG hoặc WebP được hỗ trợ.");
      }
      const ext = extensionForChatImageMime(mime);
      onAddDrafts([
        {
          uri: resolvedUri,
          mime,
          name: info?.filename || item.filename || `photo.${ext}`,
          key: createCommandKey(),
          assetId: item.id,
        },
      ]);
    } catch (e) {
      if (mountedRef.current && live()) {
        onSetError(e instanceof Error ? e.message : "Không đọc được ảnh đã chọn.");
      }
    } finally {
      if (mountedRef.current) setResolvingId(null);
    }
  };

  const handleChooseMoreLimited = async () => {
    if (busy || !live()) return;
    try {
      await MediaLibrary.presentPermissionsPickerAsync(["photo"]);
      if (mountedRef.current && live()) {
        await loadPage();
      }
    } catch {
      if (mountedRef.current && live()) {
        onSetError("Không thể mở danh sách chọn thêm ảnh.");
      }
    }
  };

  const selectedIndexOf = (item: GridItem) =>
    drafts.findIndex((d) => d.assetId === item.id || d.uri === item.uri);

  return (
    <View testID="inline-photo-picker" style={s.tray}>
      {!usesSystemPicker && access === "limited" ? (
        <View testID="limited-photo-banner" style={s.limitedBar}>
          <Text style={s.limitedText}>Đang chỉ cho phép truy cập một số ảnh.</Text>
          <Pressable
            testID="limited-add-more-photos"
            accessibilityRole="button"
            accessibilityLabel="Chọn thêm ảnh được phép truy cập"
            disabled={busy}
            onPress={() => void handleChooseMoreLimited()}
            style={s.linkBtn}
          >
            <Text style={s.linkText}>Chọn thêm</Text>
          </Pressable>
        </View>
      ) : null}

      {usesSystemPicker || drafts.length > 0 ? (
        <ScrollView
          testID="selected-photos-strip"
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.selectedStrip}
          keyboardShouldPersistTaps="handled"
        >
          {drafts.map((draft, index) => (
            <View key={draft.key} style={s.selectedThumbWrap}>
              <Image
                accessibilityLabel={`Ảnh đã chọn ${index + 1}`}
                source={{ uri: draft.uri }}
                resizeMode="cover"
                style={s.selectedThumb}
              />
              <View style={s.selectedOrderBadge}>
                <Text style={s.badgeText}>{index + 1}</Text>
              </View>
              {!busy ? (
                <Pressable
                  testID={`remove-selected-photo-${index + 1}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Bỏ ảnh ${index + 1}`}
                  onPress={() => onRemoveDraft(draft.key)}
                  hitSlop={6}
                  style={s.removeBadge}
                >
                  <AppIcon name="close" color={colors.neutral[0]} size={13} />
                </Pressable>
              ) : null}
            </View>
          ))}
          {usesSystemPicker && drafts.length < MAX_PHOTOS ? (
            <Pressable
              testID="web-add-photo-tile"
              accessibilityRole="button"
              accessibilityLabel="Chọn thêm ảnh từ thiết bị"
              disabled={busy}
              onPress={() => void openSystemPicker()}
              style={s.addTile}
            >
              <AppIcon name="photo" color={colors.brand[500]} size={20} />
              <Text style={s.addTileText}>Chọn thêm ảnh</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      ) : null}

      {usesSystemPicker ? null : access === "loading" || (loadingGrid && assets.length === 0) ? (
        <View style={s.stateBox}>
          <ActivityIndicator color={colors.brand[500]} />
          <Text style={s.stateText}>Đang tải ảnh...</Text>
        </View>
      ) : access === "denied" ? (
        <View testID="photo-permission-denied" style={s.stateBox}>
          <Text style={s.stateText}>
            {canAskAgain
              ? "Chưa có quyền truy cập thư viện ảnh trên thiết bị."
              : "Quyền truy cập thư viện ảnh đang bị tắt trong Cài đặt."}
          </Text>
          {!canAskAgain ? (
            <AppButton
              label="Mở Cài đặt"
              onPress={() => void Linking.openSettings()}
            />
          ) : null}
        </View>
      ) : assets.length === 0 ? (
        <View style={s.stateBox}>
          <Text style={s.stateText}>Chưa có ảnh khả dụng trong phạm vi quyền hiện tại.</Text>
          {access === "limited" ? (
            <AppButton
              label="Chọn thêm ảnh"
              variant="secondary"
              onPress={() => void handleChooseMoreLimited()}
            />
          ) : null}
        </View>
      ) : (
        <FlatList
          testID="media-library-grid"
          data={assets}
          keyExtractor={(item) => item.id}
          numColumns={3}
          style={s.gridList}
          contentContainerStyle={s.gridContent}
          keyboardShouldPersistTaps="handled"
          onEndReached={() => {
            if (hasNextPage && endCursor) void loadPage(endCursor);
          }}
          onEndReachedThreshold={0.4}
          renderItem={({ item, index }) => {
            const order = selectedIndexOf(item);
            const checked = order >= 0;
            const busyItem = resolvingId === item.id;
            return (
              <Pressable
                testID={`photo-grid-item-${item.id}`}
                accessibilityRole="checkbox"
                accessibilityState={{ checked, disabled: busy }}
                accessibilityLabel={
                  checked ? `Bỏ chọn ảnh ${order + 1}` : `Chọn ảnh ${index + 1}`
                }
                disabled={busy}
                onPress={() => void toggleGridAsset(item)}
                style={[s.gridTile, checked && s.tileSelected]}
              >
                <Image
                  source={{ uri: item.uri }}
                  resizeMode="cover"
                  style={s.tileImage}
                />
                {busyItem ? (
                  <View style={s.tileLoading}>
                    <ActivityIndicator color={colors.neutral[0]} size="small" />
                  </View>
                ) : (
                  <View style={[s.gridBadge, checked && s.gridBadgeSelected]}>
                    {checked ? <Text style={s.badgeText}>{order + 1}</Text> : null}
                  </View>
                )}
              </Pressable>
            );
          }}
        />
      )}

      {error ? (
        <Text accessibilityRole="alert" style={s.errorText}>
          {error}
        </Text>
      ) : null}

      <View style={s.footerBar}>
        <Text style={s.selectionSummary}>
          {drafts.length > 0 ? `Đã chọn ${drafts.length}/${MAX_PHOTOS} ảnh` : "Chọn tối đa 5 ảnh"}
        </Text>
        <Pressable
          testID="photo-send-button"
          accessibilityRole="button"
          accessibilityLabel={uncertain ? "Thử gửi lại" : "Gửi ảnh"}
          accessibilityState={{ disabled: busy || drafts.length === 0, busy }}
          disabled={busy || drafts.length === 0}
          onPress={onSend}
          style={({ pressed }) => [
            s.sendButton,
            (busy || drafts.length === 0) && s.sendButtonDisabled,
            pressed && !busy && drafts.length > 0 && { opacity: 0.85 },
          ]}
        >
          {busy ? (
            <ActivityIndicator color={colors.neutral[0]} size="small" />
          ) : (
            <Text style={s.sendButtonText}>
              {uncertain
                ? "Thử gửi lại"
                : drafts.length > 0
                  ? `Gửi (${drafts.length})`
                  : "Gửi"}
            </Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  tray: {
    borderTopWidth: 1,
    borderColor: colors.neutral[200],
    backgroundColor: colors.neutral[0],
  },
  limitedBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: colors.brand[50],
    borderBottomWidth: 1,
    borderColor: colors.neutral[200],
  },
  limitedText: {
    ...typography.caption,
    color: colors.neutral[700],
    flex: 1,
  },
  linkBtn: {
    minHeight: 34,
    paddingHorizontal: 10,
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: colors.neutral[0],
    borderWidth: 1,
    borderColor: colors.brand[100],
  },
  linkText: {
    ...typography.caption,
    fontWeight: "600",
    color: colors.brand[600],
  },
  selectedStrip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 10,
    borderBottomWidth: 1,
    borderColor: colors.neutral[200],
  },
  selectedThumbWrap: {
    width: 68,
    height: 68,
    borderRadius: 10,
    position: "relative",
  },
  selectedThumb: {
    width: 68,
    height: 68,
    borderRadius: 10,
    backgroundColor: colors.neutral[100],
  },
  selectedOrderBadge: {
    position: "absolute",
    left: 4,
    top: 4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: colors.brand[500],
    alignItems: "center",
    justifyContent: "center",
  },
  removeBadge: {
    position: "absolute",
    right: -4,
    top: -4,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.neutral[900],
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: colors.neutral[0],
  },
  gridList: {
    height: 212,
  },
  gridContent: {
    padding: 4,
  },
  gridTile: {
    flex: 1 / 3,
    aspectRatio: 1,
    margin: 2,
    borderRadius: 6,
    overflow: "hidden",
    backgroundColor: colors.neutral[100],
    position: "relative",
  },
  addTile: {
    width: 76,
    height: 68,
    borderRadius: 10,
    paddingHorizontal: 4,
    borderWidth: 1,
    borderColor: colors.brand[100],
    borderStyle: "dashed",
    backgroundColor: colors.brand[50],
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  addTileText: {
    ...typography.caption,
    fontSize: 11,
    textAlign: "center",
    color: colors.brand[600],
  },
  tileSelected: {
    borderWidth: 2,
    borderColor: colors.brand[500],
  },
  tileImage: {
    width: "100%",
    height: "100%",
  },
  tileLoading: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(0,0,0,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  gridBadge: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.neutral[0],
    backgroundColor: "rgba(0, 0, 0, 0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  gridBadgeSelected: {
    backgroundColor: colors.brand[500],
    borderColor: colors.neutral[0],
  },
  badgeText: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: "700",
    color: colors.neutral[0],
  },
  stateBox: {
    padding: 16,
    alignItems: "center",
    gap: 10,
    minHeight: 140,
    justifyContent: "center",
  },
  stateText: {
    ...typography.bodySmall,
    color: colors.neutral[500],
    textAlign: "center",
  },
  errorText: {
    ...typography.bodySmall,
    color: colors.danger[700],
    paddingHorizontal: 12,
    paddingTop: 6,
  },
  footerBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderColor: colors.neutral[200],
    backgroundColor: colors.neutral[0],
  },
  selectionSummary: {
    ...typography.bodySmall,
    color: colors.neutral[500],
  },
  sendButton: {
    minHeight: 44,
    minWidth: 92,
    paddingHorizontal: 18,
    borderRadius: 22,
    backgroundColor: colors.brand[500],
    alignItems: "center",
    justifyContent: "center",
  },
  sendButtonDisabled: {
    opacity: 0.45,
  },
  sendButtonText: {
    ...typography.label,
    color: colors.neutral[0],
    fontWeight: "700",
  },
});
