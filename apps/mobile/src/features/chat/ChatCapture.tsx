import { SafeAreaView, ActivityIndicator, Pressable, Text, View } from '@/design-system/surfaces';
import React, { useEffect, useRef, useState } from "react";
import { Modal } from '@/design-system/FeedbackModal';
import { Image, Linking, Platform, StyleSheet } from 'react-native';

import { CameraView, useCameraPermissions } from "expo-camera";
import { AppButton } from "@/design-system/components/AppButton";
import { AppIcon } from "@/design-system/components/AppIcon";
import { colors } from "@/design-system/tokens/colors";
import { typography } from "@/design-system/tokens/typography";
import { createCommandKey } from "@/services/coachingApi";
import type { MediaDraft } from "@/services/chatContentApi";
import { releaseLocal } from "./chatMediaFiles";

type ChatCaptureModalProps = {
  visible: boolean;
  sending: boolean;
  error: string;
  onClose: () => void;
  onSend: (draft: MediaDraft) => Promise<boolean>;
  onResetError: () => void;
};

export function ChatCaptureModal({
  visible,
  sending,
  error,
  onClose,
  onSend,
  onResetError,
}: ChatCaptureModalProps) {
  const [captured, setCaptured] = useState<MediaDraft | null>(null);
  const [previewLoadError, setPreviewLoadError] = useState("");
  const capturedRef = useRef<MediaDraft | null>(null);
  const sendingRef = useRef(false);

  const replaceCaptured = (next: MediaDraft | null) => {
    if (capturedRef.current && capturedRef.current !== next) {
      capturedRef.current.cleanup?.();
    }
    capturedRef.current = next;
    setPreviewLoadError("");
    setCaptured(next);
  };

  useEffect(() => {
    if (!visible && capturedRef.current) {
      capturedRef.current.cleanup?.();
      capturedRef.current = null;
      setCaptured(null);
    }
  }, [visible]);

  useEffect(() => {
    return () => {
      capturedRef.current?.cleanup?.();
      capturedRef.current = null;
    };
  }, []);

  if (!visible) return null;

  const handleBackFromPreview = () => {
    if (sending || sendingRef.current) return;
    onResetError();
    replaceCaptured(null);
  };

  const handleSend = async () => {
    const draft = capturedRef.current;
    if (!draft || sending || sendingRef.current) return;
    sendingRef.current = true;
    // Transfer file ownership before onSend may close the modal (visible=false)
    // so useEffect([visible]) does not delete the captured temp file prematurely.
    capturedRef.current = null;
    setCaptured(null);
    try {
      const ok = await onSend(draft);
      if (!ok) {
        capturedRef.current = draft;
        setCaptured(draft);
      }
    } finally {
      sendingRef.current = false;
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={() => {
        if (capturedRef.current) {
          handleBackFromPreview();
        } else if (!sending && !sendingRef.current) {
          onClose();
        }
      }}
    >
      <View testID="chat-capture-modal" style={s.root}>
        {captured ? (
          <View testID="capture-preview-screen" style={s.root}>
            <Image
              testID="capture-preview-image"
              accessibilityLabel="Ảnh vừa chụp"
              source={{ uri: captured.uri }}
              resizeMode="contain"
              onError={() => setPreviewLoadError("Không thể hiển thị ảnh vừa chụp. Vui lòng chụp lại.")}
              style={[StyleSheet.absoluteFill, s.previewImage]}
            />
            <SafeAreaView
              edges={["top", "bottom"]}
              pointerEvents="box-none"
              style={s.previewOverlay}
            >
              <View style={s.previewTopRow} pointerEvents="box-none">
                <Pressable
                  testID="capture-preview-back"
                  accessibilityRole="button"
                  accessibilityLabel="Quay lại chụp ảnh"
                  disabled={sending}
                  onPress={handleBackFromPreview}
                  style={({ pressed }) => [s.backPill, pressed && s.pressed]}
                >
                  <AppIcon name="back" color={colors.neutral[0]} size={24} />
                </Pressable>
              </View>

              <View style={s.previewBottomArea} pointerEvents="box-none">
                {(error || previewLoadError) ? (
                  <View style={s.previewErrorBox}>
                    <Text accessibilityRole="alert" style={s.previewErrorText}>
                      {error || previewLoadError}
                    </Text>
                  </View>
                ) : null}
                <View style={s.previewBottomRow} pointerEvents="box-none">
                  <Pressable
                    testID="capture-preview-send"
                    accessibilityRole="button"
                    accessibilityLabel={error ? "Thử gửi lại" : "Gửi"}
                    accessibilityState={{ disabled: sending, busy: sending }}
                    disabled={sending}
                    onPress={() => void handleSend()}
                    style={({ pressed }) => [
                      s.sendPill,
                      sending && s.sendPillDisabled,
                      pressed && !sending && s.pressed,
                    ]}
                  >
                    {sending ? (
                      <ActivityIndicator color={colors.neutral[0]} size="small" />
                    ) : null}
                    <Text style={s.sendPillText}>Gửi</Text>
                  </Pressable>
                </View>
              </View>
            </SafeAreaView>
          </View>
        ) : Platform.OS === "web" ? (
          <WebCameraViewfinder
            onClose={onClose}
            onCapture={(draft) => {
              onResetError();
              replaceCaptured(draft);
            }}
          />
        ) : (
          <NativeCameraViewfinder
            onClose={onClose}
            onCapture={(draft) => {
              onResetError();
              replaceCaptured(draft);
            }}
          />
        )}
      </View>
    </Modal>
  );
}

function NativeCameraViewfinder({
  onClose,
  onCapture,
}: {
  onClose: () => void;
  onCapture: (draft: MediaDraft) => void;
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<"back" | "front">("back");
  const [ready, setReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const cameraRef = useRef<React.ComponentRef<typeof CameraView> | null>(null);
  const askedRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!permission || permission.granted || !permission.canAskAgain || askedRef.current) return;
    askedRef.current = true;
    void requestPermission().catch(() => {
      if (mountedRef.current) setCameraError("Chưa cấp quyền camera.");
    });
  }, [permission, requestPermission]);

  const takePicture = async () => {
    if (!cameraRef.current || !ready || capturing) return;
    setCapturing(true);
    setCameraError("");
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.88 });
      if (!mountedRef.current) {
        if (photo?.uri) releaseLocal(photo.uri);
        return;
      }
      if (!photo?.uri) {
        setCameraError("Không chụp được ảnh. Vui lòng thử lại.");
        return;
      }
      const uri = photo.uri.startsWith("/") ? `file://${photo.uri}` : photo.uri;
      onCapture({
        uri,
        mime: "image/jpeg",
        name: `photo-${Date.now()}.jpg`,
        key: createCommandKey(),
        cleanup: () => releaseLocal(uri),
      });
    } catch {
      if (mountedRef.current) {
        setCameraError("Không chụp được ảnh. Vui lòng thử lại.");
      }
    } finally {
      if (mountedRef.current) setCapturing(false);
    }
  };

  return (
    <View style={s.root}>
      {permission?.granted ? (
        <CameraView
          ref={cameraRef}
          testID="chat-capture-camera"
          style={StyleSheet.absoluteFill}
          facing={facing}
          onCameraReady={() => setReady(true)}
          onMountError={() => setCameraError("Không khởi động được camera.")}
        />
      ) : null}

      <SafeAreaView edges={["top", "bottom"]} style={s.cameraOverlay} pointerEvents="box-none">
        <View style={s.cameraTopRow}>
          <Pressable
            testID="capture-close"
            accessibilityRole="button"
            accessibilityLabel="Đóng máy ảnh"
            onPress={onClose}
            style={({ pressed }) => [s.backPill, pressed && s.pressed]}
          >
            <AppIcon name="back" color={colors.neutral[0]} size={24} />
          </Pressable>
          {permission?.granted ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đổi camera"
              onPress={() => setFacing((prev) => (prev === "back" ? "front" : "back"))}
              style={({ pressed }) => [s.backPill, pressed && s.pressed]}
            >
              <AppIcon name="refresh" color={colors.neutral[0]} size={22} />
            </Pressable>
          ) : null}
        </View>

        {!permission ? (
          <View style={s.centerCard}>
            <ActivityIndicator color={colors.neutral[0]} />
          </View>
        ) : !permission.granted ? (
          <View style={s.centerCard}>
            <Text style={s.permissionText}>
              Ứng dụng cần quyền máy ảnh để chụp ảnh gửi trong cuộc trò chuyện.
            </Text>
            {permission.canAskAgain ? (
              <AppButton
                label="Cấp quyền máy ảnh"
                onPress={() => void requestPermission()}
              />
            ) : (
              <AppButton
                label="Mở Cài đặt"
                onPress={() => void Linking.openSettings()}
              />
            )}
            <AppButton label="Đóng" variant="secondary" onPress={onClose} />
          </View>
        ) : (
          <View style={s.cameraBottomArea}>
            {cameraError ? (
              <View style={s.previewErrorBox}>
                <Text accessibilityRole="alert" style={s.previewErrorText}>
                  {cameraError}
                </Text>
              </View>
            ) : null}
            <Pressable
              testID="capture-shutter"
              accessibilityRole="button"
              accessibilityLabel="Chụp ảnh"
              disabled={!ready || capturing}
              onPress={() => void takePicture()}
              style={({ pressed }) => [
                s.shutterOuter,
                (!ready || capturing) && s.sendPillDisabled,
                pressed && s.pressed,
              ]}
            >
              <View style={s.shutterInner} />
            </Pressable>
          </View>
        )}
      </SafeAreaView>
    </View>
  );
}

function WebCameraViewfinder({
  onClose,
  onCapture,
}: {
  onClose: () => void;
  onCapture: (draft: MediaDraft) => void;
}) {
  const video = useRef<HTMLVideoElement | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [facing, setFacing] = useState<"environment" | "user">("environment");

  useEffect(() => {
    let active = true;
    let stream: MediaStream | undefined;
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("unavailable");
        const media = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing },
          audio: false,
        });
        if (!active) {
          media.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = media;
        setError("");
        if (video.current) {
          video.current.srcObject = media;
          await video.current.play();
        }
      } catch {
        if (active) {
          setError("Camera không khả dụng. Kiểm tra quyền camera hoặc chọn ảnh từ thư viện.");
        }
      }
    })();
    return () => {
      active = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [facing]);

  const capture = () => {
    const source = video.current;
    if (!source?.videoWidth || !source?.videoHeight) return;
    const canvas = document.createElement("canvas");
    canvas.width = source.videoWidth;
    canvas.height = source.videoHeight;
    canvas.getContext("2d")?.drawImage(source, 0, 0);
    if (typeof canvas.toBlob === "function") {
      canvas.toBlob(
        (blob) => {
          if (!blob) return;
          const uri = URL.createObjectURL(blob);
          onCapture({
            uri,
            mime: "image/jpeg",
            name: `photo-${Date.now()}.jpg`,
            key: createCommandKey(),
            file: blob,
            cleanup: () => URL.revokeObjectURL(uri),
          });
        },
        "image/jpeg",
        0.88,
      );
      return;
    }
    const uri = canvas.toDataURL("image/jpeg", 0.88);
    onCapture({
      uri,
      mime: "image/jpeg",
      name: `photo-${Date.now()}.jpg`,
      key: createCommandKey(),
    });
  };

  return (
    <View style={s.root}>
      {!error ? (
        <video
          ref={video}
          muted
          playsInline
          onLoadedData={() => setReady(true)}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            backgroundColor: "#000000",
          }}
        />
      ) : null}
      <SafeAreaView edges={["top", "bottom"]} style={s.cameraOverlay} pointerEvents="box-none">
        <View style={s.cameraTopRow}>
          <Pressable
            testID="capture-close"
            accessibilityRole="button"
            accessibilityLabel="Đóng máy ảnh"
            onPress={onClose}
            style={({ pressed }) => [s.backPill, pressed && s.pressed]}
          >
            <AppIcon name="back" color={colors.neutral[0]} size={24} />
          </Pressable>
          {!error ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đổi camera"
              onPress={() => {
                setReady(false);
                setError("");
                setFacing((prev) => (prev === "environment" ? "user" : "environment"));
              }}
              style={({ pressed }) => [s.backPill, pressed && s.pressed]}
            >
              <AppIcon name="refresh" color={colors.neutral[0]} size={22} />
            </Pressable>
          ) : null}
        </View>
        {error ? (
          <View style={s.centerCard}>
            <Text accessibilityRole="alert" style={s.permissionText}>
              {error}
            </Text>
            <AppButton label="Đóng" variant="secondary" onPress={onClose} />
          </View>
        ) : (
          <View style={s.cameraBottomArea}>
            <Pressable
              testID="capture-shutter"
              accessibilityRole="button"
              accessibilityLabel="Chụp ảnh"
              disabled={!ready}
              onPress={capture}
              style={({ pressed }) => [
                s.shutterOuter,
                !ready && s.sendPillDisabled,
                pressed && s.pressed,
              ]}
            >
              <View style={s.shutterInner} />
            </Pressable>
          </View>
        )}
      </SafeAreaView>
    </View>
  );
}

/** Legacy export kept only if referenced directly. */
export function ChatCapture({
  picked,
  album,
}: {
  picked: (uri: string) => void;
  album: () => void;
}) {
  return (
    <WebCameraViewfinder
      onClose={album}
      onCapture={(draft) => picked(draft.uri)}
    />
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#000000",
  },
  previewImage: {
    width: "100%",
    height: "100%",
  },
  cameraOverlay: {
    flex: 1,
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  cameraTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cameraBottomArea: {
    alignItems: "center",
    gap: 12,
    paddingBottom: 16,
  },
  shutterOuter: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    borderColor: colors.neutral[0],
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.18)",
  },
  shutterInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.neutral[0],
  },
  centerCard: {
    marginHorizontal: 20,
    padding: 20,
    borderRadius: 18,
    backgroundColor: "rgba(20, 20, 28, 0.9)",
    gap: 12,
    alignItems: "center",
  },
  permissionText: {
    ...typography.bodySmall,
    color: colors.neutral[0],
    textAlign: "center",
  },
  previewOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  previewTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
  },
  backPill: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 22,
    backgroundColor: "rgba(0, 0, 0, 0.48)",
    alignItems: "center",
    justifyContent: "center",
  },
  previewBottomArea: {
    gap: 10,
    paddingBottom: 8,
  },
  previewBottomRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
  },
  sendPill: {
    minHeight: 44,
    minWidth: 96,
    paddingHorizontal: 24,
    paddingVertical: 11,
    borderRadius: 999,
    backgroundColor: colors.brand[500],
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  sendPillDisabled: {
    opacity: 0.6,
  },
  sendPillText: {
    ...typography.label,
    fontSize: 15,
    fontWeight: "700",
    color: colors.neutral[0],
  },
  previewErrorBox: {
    alignSelf: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: "rgba(184, 46, 56, 0.92)",
  },
  previewErrorText: {
    ...typography.bodySmall,
    color: colors.neutral[0],
    textAlign: "center",
  },
  pressed: {
    opacity: 0.8,
  },
});
