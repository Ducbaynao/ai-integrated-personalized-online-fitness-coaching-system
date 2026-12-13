import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Svg, { Path } from 'react-native-svg';
import {
  CaptureTipIllustration,
  FacePoseGuideIllustration,
  GuideIdCardIllustration,
  GuideNoMaskIllustration,
  GuideOpenEyesIllustration,
  GuideStraightFaceIllustration,
  SuccessCheckIllustration,
} from './CoachIdentityIllustrations';
import {
  ClassifiedIdentityError,
  classifyIdentityError,
  IdentitySlotType,
} from './coachApplicationUtils';

export type IdentityFlowStage =
  | 'GUIDE'
  | 'ID_FRONT'
  | 'ID_BACK'
  | 'FACE_CAPTURE'
  | 'RESULT_FAILURE'
  | 'RESULT_SUCCESS';

export type IdentityFlowMode = 'sequential' | 'single-slot';

export interface IdentityCapturedAsset {
  uri: string;
  width?: number;
  height?: number;
  name: string;
  mimeType?: string;
}

export type IdentityUploadOutcome =
  | { ok: true }
  | { ok: false; error: ClassifiedIdentityError };

interface CoachIdentityFlowModalProps {
  visible: boolean;
  initialStage: IdentityFlowStage;
  mode: IdentityFlowMode;
  sessionBindingEpoch: string;
  onClose: () => void;
  onCompleteToSummary: () => void;
  onUploadPhoto: (
    slotType: IdentitySlotType,
    asset: IdentityCapturedAsset,
  ) => Promise<IdentityUploadOutcome>;
}

function CloseXIcon({ color = '#FFFFFF' }: { color?: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6 6l12 12M18 6L6 18"
        stroke={color}
        strokeWidth={2.3}
        strokeLinecap="round"
      />
    </Svg>
  );
}

const PURPLE = '#7055DB';
const PURPLE_LIGHT = '#9B82F3';
const INK = '#252038';
const MUTED = '#6E5B86';
const LIGHT_BG = '#FAF9FD';
const DARK_BG = '#0D0B14';
const ERROR_RED = '#D92D4B';
const ERROR_BG = '#FFF1F4';
const ERROR_BORDER = '#F6BAC6';

export function CoachIdentityFlowModal({
  visible,
  initialStage,
  mode,
  sessionBindingEpoch,
  onClose,
  onCompleteToSummary,
  onUploadPhoto,
}: CoachIdentityFlowModalProps) {
  const insets = useSafeAreaInsets();
  const { width: viewportWidth } = useWindowDimensions();
  const [permission, requestPermission] = useCameraPermissions();

  const [stage, setStage] = useState<IdentityFlowStage>(initialStage);
  const [permissionDeniedNotice, setPermissionDeniedNotice] = useState(false);
  const [appIsActive, setAppIsActive] = useState(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive',
  );
  const [cameraMountError, setCameraMountError] = useState<string | null>(null);

  const [idPreview, setIdPreview] = useState<IdentityCapturedAsset | null>(null);
  const [idUploadError, setIdUploadError] = useState<ClassifiedIdentityError | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [selfieAttemptCount, setSelfieAttemptCount] = useState(0);
  const [lastFailedFaceUri, setLastFailedFaceUri] = useState<string | null>(null);
  const [faceFailureError, setFaceFailureError] = useState<ClassifiedIdentityError | null>(null);

  const cameraRef = useRef<CameraView | null>(null);
  const prevVisibleRef = useRef(false);
  const prevEpochRef = useRef(sessionBindingEpoch);

  const resetInternalState = useCallback((nextStage: IdentityFlowStage) => {
    setStage(nextStage);
    setPermissionDeniedNotice(false);
    setCameraMountError(null);
    setIdPreview(null);
    setIdUploadError(null);
    setCapturing(false);
    setUploading(false);
    setSelfieAttemptCount(0);
    setLastFailedFaceUri(null);
    setFaceFailureError(null);
  }, []);

  useEffect(() => {
    if (visible && !prevVisibleRef.current) {
      resetInternalState(initialStage);
    }
    prevVisibleRef.current = visible;
  }, [visible, initialStage, resetInternalState]);

  useEffect(() => {
    if (prevEpochRef.current !== sessionBindingEpoch) {
      prevEpochRef.current = sessionBindingEpoch;
      if (visible) {
        onClose();
      }
    }
  }, [sessionBindingEpoch, visible, onClose]);

  useEffect(() => {
    if (!visible) return undefined;
    const sub = AppState.addEventListener('change', nextState => {
      setAppIsActive(nextState === 'active');
    });
    return () => {
      sub.remove();
    };
  }, [visible]);

  const handleClose = useCallback(() => {
    if (uploading || capturing) return;
    setIdPreview(null);
    setIdUploadError(null);
    setCameraMountError(null);
    onClose();
  }, [uploading, capturing, onClose]);

  const handleGuideUnderstand = async () => {
    setPermissionDeniedNotice(false);
    if (permission?.granted) {
      setCameraMountError(null);
      setStage('ID_FRONT');
      return;
    }
    const res = await requestPermission().catch(() => null);
    if (res?.granted) {
      setPermissionDeniedNotice(false);
      setCameraMountError(null);
      setStage('ID_FRONT');
    } else {
      setPermissionDeniedNotice(true);
    }
  };

  const handleRequestPermissionInCamera = async () => {
    const res = await requestPermission().catch(() => null);
    if (res?.granted) {
      setPermissionDeniedNotice(false);
      setCameraMountError(null);
    } else {
      setPermissionDeniedNotice(true);
    }
  };

  const handleCaptureIdCard = async (slotType: 'ID_CARD_FRONT' | 'ID_CARD_BACK') => {
    if (capturing || uploading || !cameraRef.current) return;
    setCapturing(true);
    setIdUploadError(null);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.88 });
      if (!photo?.uri) {
        setIdUploadError(classifyIdentityError(new Error('Không thu được dữ liệu ảnh từ camera.'), 'capture'));
        return;
      }
      setIdPreview({
        uri: photo.uri,
        width: photo.width,
        height: photo.height,
        name: slotType === 'ID_CARD_FRONT' ? 'id-card-front.jpg' : 'id-card-back.jpg',
        mimeType: 'image/jpeg',
      });
    } catch (err) {
      setIdUploadError(classifyIdentityError(err, 'capture'));
    } finally {
      setCapturing(false);
    }
  };

  const handleConfirmIdCard = async (slotType: 'ID_CARD_FRONT' | 'ID_CARD_BACK') => {
    if (!idPreview || uploading) return;
    setUploading(true);
    setIdUploadError(null);
    const outcome = await onUploadPhoto(slotType, idPreview);
    setUploading(false);

    if (!outcome.ok) {
      setIdUploadError(outcome.error);
      return;
    }

    setIdPreview(null);
    setIdUploadError(null);
    setCameraMountError(null);
    if (mode === 'single-slot') {
      onCompleteToSummary();
      return;
    }
    setStage(slotType === 'ID_CARD_FRONT' ? 'ID_BACK' : 'FACE_CAPTURE');
  };

  const handleCaptureFace = async () => {
    if (capturing || uploading || !cameraRef.current) return;
    setCapturing(true);
    let capturedUri: string | null = null;
    let photoAsset: IdentityCapturedAsset | null = null;

    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.88 });
      if (!photo?.uri) {
        throw new Error('Không chụp được ảnh từ camera trước. Vui lòng thử lại.');
      }
      capturedUri = photo.uri;
      photoAsset = {
        uri: photo.uri,
        width: photo.width,
        height: photo.height,
        name: 'face-capture.jpg',
        mimeType: 'image/jpeg',
      };
    } catch (err) {
      setCapturing(false);
      setSelfieAttemptCount(c => c + 1);
      setLastFailedFaceUri(null);
      setFaceFailureError(classifyIdentityError(err, 'capture'));
      setStage('RESULT_FAILURE');
      return;
    }

    setCapturing(false);
    setUploading(true);
    const outcome = await onUploadPhoto('FACE_CAPTURE', photoAsset);
    setUploading(false);

    if (outcome.ok) {
      setLastFailedFaceUri(null);
      setFaceFailureError(null);
      setStage('RESULT_SUCCESS');
    } else {
      setSelfieAttemptCount(c => c + 1);
      setLastFailedFaceUri(capturedUri);
      setFaceFailureError(outcome.error);
      setStage('RESULT_FAILURE');
    }
  };

  const cardWidth = Math.min(viewportWidth - 36, 360);
  const cardHeight = Math.round(cardWidth / 1.586);
  const ovalWidth = Math.min(Math.round(viewportWidth * 0.66), 258);
  const ovalHeight = Math.round(ovalWidth * 1.26);

  const renderCameraPermissionFallback = (darkSurface: boolean) => (
    <View
      testID="coach-id-camera-permission"
      style={[styles.permissionBox, darkSurface && styles.permissionBoxDark]}
    >
      <Text style={[styles.permissionTitle, darkSurface && { color: '#FFFFFF' }]}>
        Cần quyền sử dụng camera
      </Text>
      <Text style={[styles.permissionBody, darkSurface && { color: '#CFC8E0' }]}>
        Ứng dụng chỉ thu thập ảnh chụp trực tiếp trong phiên này (không dùng ảnh từ thư viện). Hãy cấp quyền camera để tiếp tục.
      </Text>
      <View style={styles.permissionBtns}>
        {permission?.canAskAgain !== false ? (
          <Pressable
            testID="coach-id-perm-grant"
            accessibilityRole="button"
            onPress={() => void handleRequestPermissionInCamera()}
            style={styles.primaryPillBtn}
          >
            <Text style={styles.primaryPillBtnText}>Cấp quyền camera</Text>
          </Pressable>
        ) : Platform.OS !== 'web' ? (
          <Pressable
            testID="coach-id-perm-settings"
            accessibilityRole="button"
            onPress={() => void Linking.openSettings()}
            style={styles.primaryPillBtn}
          >
            <Text style={styles.primaryPillBtnText}>Mở cài đặt</Text>
          </Pressable>
        ) : null}
        <Pressable
          testID="coach-id-perm-later"
          accessibilityRole="button"
          onPress={handleClose}
          style={[styles.secondaryPillBtn, darkSurface && styles.secondaryPillBtnDark]}
        >
          <Text style={[styles.secondaryPillBtnText, darkSurface && { color: '#FFFFFF' }]}>Để sau</Text>
        </Pressable>
      </View>
    </View>
  );

  const renderGuideStage = () => (
    <SafeAreaView style={styles.lightScreen} edges={['top', 'bottom', 'left', 'right']}>
      <View style={styles.lightTopBar}>
        <View style={styles.headerSpacer} />
        <Pressable
          testID="coach-id-flow-later"
          accessibilityRole="button"
          accessibilityLabel="Để sau"
          onPress={handleClose}
          style={styles.laterBtn}
        >
          <Text style={styles.laterBtnText}>Để sau</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.guideScrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Text testID="coach-id-guide-title" style={styles.guideTitle}>
          Định danh cá nhân
        </Text>
        <Text style={styles.guideLead}>
          Vui lòng chuẩn bị sẵn bản gốc thẻ căn cước còn hiệu lực và chọn nơi có ánh sáng đầy đủ trước khi chụp ảnh hồ sơ HLV.
        </Text>

        <View style={styles.guideListCard}>
          <View style={styles.guideRow}>
            <GuideIdCardIllustration />
            <View style={styles.guideRowText}>
              <Text style={styles.guideItemTitle}>Bản gốc căn cước còn hiệu lực</Text>
              <Text style={styles.guideItemSub}>Chụp trực tiếp hai mặt thẻ nguyên vẹn, không dùng bản photo hoặc ảnh chụp màn hình.</Text>
            </View>
          </View>

          <View style={styles.guideDivider} />

          <View style={styles.guideRow}>
            <GuideNoMaskIllustration />
            <View style={styles.guideRowText}>
              <Text style={styles.guideItemTitle}>Không mang khẩu trang</Text>
              <Text style={styles.guideItemSub}>Bỏ khẩu trang, kính râm hoặc vật che khuất khuôn mặt khi chụp chân dung.</Text>
            </View>
          </View>

          <View style={styles.guideDivider} />

          <View style={styles.guideRow}>
            <GuideOpenEyesIllustration />
            <View style={styles.guideRowText}>
              <Text style={styles.guideItemTitle}>Không nhắm mắt</Text>
              <Text style={styles.guideItemSub}>Mở mắt tự nhiên và nhìn rõ về phía camera trước.</Text>
            </View>
          </View>

          <View style={styles.guideDivider} />

          <View style={styles.guideRow}>
            <GuideStraightFaceIllustration />
            <View style={styles.guideRowText}>
              <Text style={styles.guideItemTitle}>Không nghiêng mặt</Text>
              <Text style={styles.guideItemSub}>Giữ đầu thẳng ở giữa khung hình, tránh lóa sáng hoặc ngược sáng.</Text>
            </View>
          </View>
        </View>

        <View testID="coach-id-guide-privacy" style={styles.guidePrivacyBox}>
          <Text style={styles.guidePrivacyTitle}>Thông tin thu thập & quyền riêng tư</Text>
          <Text style={styles.guidePrivacyText}>
            Ảnh căn cước và ảnh khuôn mặt chỉ dùng để quản trị viên xét duyệt hồ sơ HLV, được lưu trữ riêng tư và xóa khi bạn yêu cầu xóa tài khoản hoặc dữ liệu. Bấm “Đã hiểu” để cấp quyền camera và bắt đầu chụp.
          </Text>
        </View>

        {permissionDeniedNotice ? (
          <View accessibilityRole="alert" testID="coach-id-guide-perm-error" style={styles.inlineErrorCard}>
            <Text style={styles.inlineErrorTitle}>Chưa có quyền truy cập camera</Text>
            <Text style={styles.inlineErrorText}>
              Kiểm tra camera và cấp quyền trong cài đặt thiết bị hoặc trình duyệt, sau đó thử lại.
            </Text>
            {permission?.canAskAgain === false && Platform.OS !== 'web' ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void Linking.openSettings()}
                style={[styles.secondaryPillBtn, { marginTop: 8 }]}
              >
                <Text style={styles.secondaryPillBtnText}>Mở cài đặt thiết bị</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.bottomCtaBar, { paddingBottom: Math.max(16, insets.bottom + 8) }]}>
        <Pressable
          testID="coach-id-guide-understand"
          accessibilityRole="button"
          accessibilityLabel="Đã hiểu"
          onPress={() => void handleGuideUnderstand()}
          style={({ pressed }) => [styles.fullPrimaryBtn, pressed && { opacity: 0.9 }]}
        >
          <Text style={styles.fullPrimaryBtnText}>Đã hiểu</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );

  const renderIdCardCaptureStage = (slotType: 'ID_CARD_FRONT' | 'ID_CARD_BACK') => {
    const isFront = slotType === 'ID_CARD_FRONT';
    const shutterTestId = isFront ? 'coach-id-front-shutter' : 'coach-id-back-shutter';
    const retakeTestId = isFront ? 'coach-id-front-retake' : 'coach-id-back-retake';
    const useTestId = isFront ? 'coach-id-front-use' : 'coach-id-back-use';

    return (
      <View
        testID={isFront ? 'coach-id-stage-front' : 'coach-id-stage-back'}
        style={styles.cameraScreen}
      >
        {permission?.granted && appIsActive && !idPreview ? (
          <CameraView
            ref={cameraRef}
            facing="back"
            style={StyleSheet.absoluteFill}
            onMountError={() =>
              setCameraMountError('Không khởi tạo được camera sau trên thiết bị.')
            }
          />
        ) : null}

        <View
          style={[
            styles.cameraDimBackdrop,
            {
              paddingTop: Math.max(insets.top + 8, 20),
              paddingBottom: Math.max(insets.bottom + 14, 22),
            },
          ]}
        >
          <View style={styles.cameraTopBar}>
            <View style={styles.headerSpacer} />
            <Text style={styles.cameraTitle} numberOfLines={2}>
              {isFront
                ? 'Chụp mặt trước giấy tờ tùy thân'
                : 'Chụp mặt sau giấy tờ tùy thân'}
            </Text>
            <Pressable
              testID="coach-id-flow-close"
              accessibilityRole="button"
              accessibilityLabel="Đóng"
              disabled={uploading || capturing}
              onPress={handleClose}
              style={styles.closeXBtn}
            >
              <CloseXIcon />
            </Pressable>
          </View>

          {!permission?.granted ? (
            <View style={styles.centerFlex}>{renderCameraPermissionFallback(true)}</View>
          ) : !appIsActive ? (
            <View style={styles.centerFlex}>
              <Text style={styles.pausedCameraText}>
                Camera đã tạm dừng khi ứng dụng ra nền. Quay lại ứng dụng để tiếp tục chụp.
              </Text>
            </View>
          ) : (
            <>
              <View style={styles.cameraMiddle}>
                <Text style={styles.cameraSubtitle}>
                  {idPreview
                    ? 'Kiểm tra ảnh chụp đủ bốn góc, rõ thông tin và không bị lóa sáng.'
                    : isFront
                    ? 'Đưa mặt trước căn cước vào khung chữ nhật bên dưới'
                    : 'Đưa mặt sau căn cước vào khung chữ nhật bên dưới'}
                </Text>

                <View
                  testID={isFront ? 'coach-id-front-frame' : 'coach-id-back-frame'}
                  style={[
                    styles.idRectFrame,
                    { width: cardWidth, height: cardHeight },
                  ]}
                >
                  {idPreview ? (
                    <Image
                      source={{ uri: idPreview.uri }}
                      style={StyleSheet.absoluteFill}
                      resizeMode="cover"
                      accessibilityLabel={isFront ? 'Xem trước mặt trước căn cước' : 'Xem trước mặt sau căn cước'}
                    />
                  ) : (
                    <>
                      {isFront ? (
                        <View testID="coach-id-portrait-guide" style={styles.portraitGuideBox}>
                          <View style={styles.portraitHeadCircle} />
                          <View style={styles.portraitShoulders} />
                          <Text style={styles.portraitGuideLabel}>Ảnh thẻ</Text>
                        </View>
                      ) : null}
                      <View style={[styles.cornerTick, styles.cornerTL]} />
                      <View style={[styles.cornerTick, styles.cornerTR]} />
                      <View style={[styles.cornerTick, styles.cornerBL]} />
                      <View style={[styles.cornerTick, styles.cornerBR]} />
                    </>
                  )}
                </View>

                {cameraMountError ? (
                  <View style={styles.darkErrorBanner}>
                    <Text style={styles.darkErrorText}>{cameraMountError}</Text>
                  </View>
                ) : null}

                {idUploadError ? (
                  <View testID="coach-id-upload-error" style={styles.darkErrorBanner}>
                    <Text style={styles.darkErrorTitle}>{idUploadError.headline}</Text>
                    <Text style={styles.darkErrorText}>{idUploadError.detail}</Text>
                  </View>
                ) : null}

                <View style={styles.tipsRow}>
                  <View style={styles.tipItem}>
                    <CaptureTipIllustration type="blur" />
                    <Text style={styles.tipLabel}>Không chụp quá mờ</Text>
                  </View>
                  <View style={styles.tipItem}>
                    <CaptureTipIllustration type="corners" />
                    <Text style={styles.tipLabel}>Không chụp mất góc</Text>
                  </View>
                  <View style={styles.tipItem}>
                    <CaptureTipIllustration type="glare" />
                    <Text style={styles.tipLabel}>Không chụp quá sáng</Text>
                  </View>
                </View>
              </View>

              <View style={styles.cameraBottomBar}>
                {idPreview ? (
                  <View style={styles.reviewActionRow}>
                    <Pressable
                      testID={retakeTestId}
                      accessibilityRole="button"
                      disabled={uploading}
                      onPress={() => {
                        setIdPreview(null);
                        setIdUploadError(null);
                      }}
                      style={[styles.reviewSecondaryBtn, uploading && { opacity: 0.5 }]}
                    >
                      <Text style={styles.reviewSecondaryText}>Chụp lại</Text>
                    </Pressable>
                    <Pressable
                      testID={useTestId}
                      accessibilityRole="button"
                      disabled={uploading}
                      onPress={() => void handleConfirmIdCard(slotType)}
                      style={[styles.reviewPrimaryBtn, uploading && { opacity: 0.65 }]}
                    >
                      {uploading ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <Text style={styles.reviewPrimaryText}>
                          {idUploadError ? 'Thử tải lại' : 'Sử dụng ảnh'}
                        </Text>
                      )}
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    testID={shutterTestId}
                    accessibilityRole="button"
                    accessibilityLabel={isFront ? 'Chụp mặt trước căn cước' : 'Chụp mặt sau căn cước'}
                    disabled={capturing || Boolean(cameraMountError)}
                    onPress={() => void handleCaptureIdCard(slotType)}
                    style={({ pressed }) => [
                      styles.shutterOuter,
                      pressed && { transform: [{ scale: 0.95 }] },
                      (capturing || Boolean(cameraMountError)) && { opacity: 0.55 },
                    ]}
                  >
                    <View style={styles.shutterInner}>
                      {capturing ? <ActivityIndicator color={PURPLE} /> : null}
                    </View>
                  </Pressable>
                )}
              </View>
            </>
          )}
        </View>
      </View>
    );
  };

  const renderFaceCaptureStage = () => (
    <View testID="coach-id-stage-face" style={styles.faceScreen}>
      <View
        style={[
          styles.faceScreenInner,
          {
            paddingTop: Math.max(insets.top + 8, 20),
            paddingBottom: Math.max(insets.bottom + 14, 22),
          },
        ]}
      >
        <View style={styles.cameraTopBar}>
          <View style={styles.headerSpacer} />
          <Text style={styles.cameraTitle}>Chụp khuôn mặt trực tiếp</Text>
          <Pressable
            testID="coach-id-flow-close"
            accessibilityRole="button"
            accessibilityLabel="Đóng"
            disabled={uploading || capturing}
            onPress={handleClose}
            style={styles.closeXBtn}
          >
            <CloseXIcon />
          </Pressable>
        </View>

        {!permission?.granted ? (
          <View style={styles.centerFlex}>{renderCameraPermissionFallback(true)}</View>
        ) : !appIsActive ? (
          <View style={styles.centerFlex}>
            <Text style={styles.pausedCameraText}>
              Camera trước đã được giải phóng khi ứng dụng chuyển nền.
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.faceMiddle}>
              <Text testID="coach-id-face-prompt" style={styles.faceGuideTitle}>
                Đưa khuôn mặt của bạn vào trong khung
              </Text>
              <Text style={styles.faceGuideSub}>
                Giữ điện thoại ngang tầm mắt, nhìn thẳng và đủ ánh sáng. Không sử dụng ảnh từ thư viện.
              </Text>

              <View
                style={[
                  styles.faceOvalContainer,
                  {
                    width: ovalWidth,
                    height: ovalHeight,
                    borderRadius: Math.round(ovalWidth / 2),
                  },
                ]}
              >
                <CameraView
                  ref={cameraRef}
                  facing="front"
                  style={StyleSheet.absoluteFill}
                  onMountError={() =>
                    setCameraMountError('Camera trước không khả dụng trên thiết bị này.')
                  }
                />
                {uploading ? (
                  <View style={styles.faceUploadingOverlay}>
                    <ActivityIndicator size="large" color="#FFFFFF" />
                    <Text style={styles.faceUploadingText}>Đang tải ảnh và kiểm tra…</Text>
                  </View>
                ) : null}
              </View>

              {cameraMountError ? (
                <View style={styles.darkErrorBanner}>
                  <Text style={styles.darkErrorText}>{cameraMountError}</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.cameraBottomBar}>
              <Pressable
                testID="coach-id-face-shutter"
                accessibilityRole="button"
                accessibilityLabel="Chụp ảnh khuôn mặt"
                disabled={capturing || uploading || Boolean(cameraMountError)}
                onPress={() => void handleCaptureFace()}
                style={({ pressed }) => [
                  styles.shutterOuter,
                  pressed && { transform: [{ scale: 0.95 }] },
                  (capturing || uploading || Boolean(cameraMountError)) && { opacity: 0.55 },
                ]}
              >
                <View style={styles.shutterInner}>
                  {capturing ? <ActivityIndicator color={PURPLE} /> : null}
                </View>
              </Pressable>
            </View>
          </>
        )}
      </View>
    </View>
  );

  const renderFailureStage = () => {
    const err = faceFailureError ?? {
      kind: 'CAPTURE_FAILED' as const,
      headline: 'Không chụp được ảnh',
      detail: 'Vui lòng thử chụp lại khuôn mặt rõ nét và đủ ánh sáng.',
    };

    return (
      <SafeAreaView testID="coach-id-stage-failure" style={styles.lightScreen} edges={['top', 'bottom', 'left', 'right']}>
        <View style={styles.lightTopBar}>
          <View style={styles.headerSpacer} />
          <Text testID="coach-id-failure-title" style={styles.resultHeaderTitle}>
            Hình chụp chân dung
          </Text>
          <Pressable
            testID="coach-id-flow-close"
            accessibilityRole="button"
            accessibilityLabel="Đóng"
            onPress={handleClose}
            style={styles.closeXBtnLight}
          >
            <CloseXIcon color={INK} />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.resultScrollContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.resultSubtitle}>
            Hãy kiểm tra điều kiện ánh sáng và giữ khuôn mặt thẳng trong khung trước khi chụp lại. Hai ảnh căn cước trước đó vẫn được giữ nguyên.
          </Text>

          <View style={styles.compareRow}>
            <View style={styles.compareCol}>
              <Text style={styles.compareLabel}>Ảnh của bạn</Text>
              <View style={styles.compareBox}>
                {lastFailedFaceUri ? (
                  <Image
                    source={{ uri: lastFailedFaceUri }}
                    style={styles.compareImage}
                    resizeMode="cover"
                    accessibilityLabel="Ảnh khuôn mặt bạn vừa chụp"
                  />
                ) : (
                  <View style={styles.noPhotoFallback}>
                    <Text style={styles.noPhotoFallbackText}>Chưa thu được ảnh</Text>
                  </View>
                )}
              </View>
            </View>

            <View style={styles.compareCol}>
              <Text style={styles.compareLabel}>Ảnh hướng dẫn</Text>
              <View style={styles.compareBox}>
                <FacePoseGuideIllustration />
              </View>
            </View>
          </View>

          <Text style={styles.compareFootnote}>
            Ảnh hướng dẫn chỉ minh họa tư thế chụp, không dùng để đối sánh danh tính.
          </Text>

          <View testID="coach-id-failure-banner" style={styles.failureAlertBox} accessibilityRole="alert">
            <Text style={styles.failureAlertTitle}>{err.headline}</Text>
            <Text style={styles.failureAlertBody}>{err.detail}</Text>
            {selfieAttemptCount > 0 ? (
              <Text testID="coach-id-attempt-count" style={styles.failureAttemptMeta}>
                Số lần thử trong phiên: {selfieAttemptCount}
              </Text>
            ) : null}
          </View>

          <View style={styles.reminderCard}>
            <Text style={styles.reminderCardTitle}>Lưu ý khi chụp lại</Text>
            <View style={styles.reminderItem}>
              <GuideNoMaskIllustration size={28} />
              <Text style={styles.reminderItemText}>Không mang khẩu trang</Text>
            </View>
            <View style={styles.reminderItem}>
              <GuideOpenEyesIllustration size={28} />
              <Text style={styles.reminderItemText}>Không nhắm mắt</Text>
            </View>
            <View style={styles.reminderItem}>
              <GuideStraightFaceIllustration size={28} />
              <Text style={styles.reminderItemText}>Không nghiêng mặt</Text>
            </View>
          </View>
        </ScrollView>

        <View style={[styles.bottomCtaBar, { paddingBottom: Math.max(16, insets.bottom + 8) }]}>
          <Pressable
            testID="coach-id-failure-retry"
            accessibilityRole="button"
            accessibilityLabel="Thử lại"
            onPress={() => {
              setCameraMountError(null);
              setStage('FACE_CAPTURE');
            }}
            style={({ pressed }) => [styles.fullPrimaryBtn, pressed && { opacity: 0.9 }]}
          >
            <Text style={styles.fullPrimaryBtnText}>Thử lại</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  };

  const renderSuccessStage = () => (
    <SafeAreaView testID="coach-id-stage-success" style={styles.lightScreen} edges={['top', 'bottom', 'left', 'right']}>
      <View style={styles.lightTopBar}>
        <View style={styles.headerSpacer} />
        <View style={styles.headerSpacer} />
        <Pressable
          testID="coach-id-flow-close"
          accessibilityRole="button"
          accessibilityLabel="Đóng"
          onPress={onCompleteToSummary}
          style={styles.closeXBtnLight}
        >
          <CloseXIcon color={INK} />
        </Pressable>
      </View>

      <View style={styles.successCenterBody}>
        <SuccessCheckIllustration />
        <Text testID="coach-id-success-title" style={styles.successTitle}>
          Chụp ảnh thành công
        </Text>
        <Text style={styles.successBody}>
          Hai mặt căn cước và ảnh khuôn mặt của bạn đã được tải lên hệ thống lưu trữ riêng tư cho hồ sơ này.
        </Text>
        <View style={styles.successStatusNotice}>
          <Text style={styles.successStatusNoticeText}>
            Trạng thái hiện tại: Ảnh đã được ghi nhận (chưa xác minh danh tính tự động). Vui lòng quay lại hồ sơ để kiểm tra lại thông tin và bấm “Gửi hồ sơ” cho quản trị viên xét duyệt.
          </Text>
        </View>
      </View>

      <View style={[styles.bottomCtaBar, { paddingBottom: Math.max(16, insets.bottom + 8) }]}>
        <Pressable
          testID="coach-id-success-continue"
          accessibilityRole="button"
          accessibilityLabel="Tiếp tục"
          onPress={onCompleteToSummary}
          style={({ pressed }) => [styles.fullPrimaryBtn, pressed && { opacity: 0.9 }]}
        >
          <Text style={styles.fullPrimaryBtnText}>Tiếp tục</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );

  return (
    <Modal
      visible={visible}
      animationType="none"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <View testID="coach-id-flow-modal" accessibilityViewIsModal style={styles.modalRoot}>
        {stage === 'GUIDE' && renderGuideStage()}
        {stage === 'ID_FRONT' && renderIdCardCaptureStage('ID_CARD_FRONT')}
        {stage === 'ID_BACK' && renderIdCardCaptureStage('ID_CARD_BACK')}
        {stage === 'FACE_CAPTURE' && renderFaceCaptureStage()}
        {stage === 'RESULT_FAILURE' && renderFailureStage()}
        {stage === 'RESULT_SUCCESS' && renderSuccessStage()}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    backgroundColor: DARK_BG,
  },
  lightScreen: {
    flex: 1,
    backgroundColor: LIGHT_BG,
  },
  lightTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  headerSpacer: {
    width: 44,
    height: 44,
  },
  laterBtn: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  laterBtnText: {
    color: PURPLE,
    fontSize: 15,
    fontWeight: '600',
  },
  guideScrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  guideTitle: {
    color: INK,
    fontSize: 25,
    fontWeight: '800',
    marginTop: 4,
  },
  guideLead: {
    color: MUTED,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 8,
    marginBottom: 16,
  },
  guideListCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E9E1F2',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  guideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
  },
  guideRowText: {
    flex: 1,
  },
  guideItemTitle: {
    color: INK,
    fontSize: 15,
    fontWeight: '700',
  },
  guideItemSub: {
    color: MUTED,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 2,
  },
  guideDivider: {
    height: 1,
    backgroundColor: '#F1EAF9',
  },
  guidePrivacyBox: {
    marginTop: 14,
    backgroundColor: '#F3EEFC',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E1D4F4',
    padding: 12,
  },
  guidePrivacyTitle: {
    color: INK,
    fontSize: 12.5,
    fontWeight: '700',
  },
  guidePrivacyText: {
    color: MUTED,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
  inlineErrorCard: {
    marginTop: 12,
    backgroundColor: ERROR_BG,
    borderWidth: 1,
    borderColor: ERROR_BORDER,
    borderRadius: 14,
    padding: 12,
  },
  inlineErrorTitle: {
    color: ERROR_RED,
    fontSize: 13.5,
    fontWeight: '700',
  },
  inlineErrorText: {
    color: INK,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 4,
  },
  bottomCtaBar: {
    paddingHorizontal: 20,
    paddingTop: 12,
    backgroundColor: LIGHT_BG,
    borderTopWidth: 1,
    borderTopColor: '#EFEAF8',
  },
  fullPrimaryBtn: {
    width: '100%',
    minHeight: 52,
    borderRadius: 26,
    backgroundColor: PURPLE,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  fullPrimaryBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  cameraScreen: {
    flex: 1,
    backgroundColor: '#000000',
  },
  cameraDimBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(13, 11, 20, 0.56)',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
  },
  cameraTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cameraTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  closeXBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeXBtnLight: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F1ECF9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraMiddle: {
    alignItems: 'center',
    gap: 16,
  },
  cameraSubtitle: {
    color: 'rgba(255, 255, 255, 0.92)',
    fontSize: 13.5,
    lineHeight: 19,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  idRectFrame: {
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    overflow: 'hidden',
    position: 'relative',
  },
  portraitGuideBox: {
    position: 'absolute',
    left: '6%',
    top: '22%',
    width: '27%',
    height: '58%',
    borderRadius: 8,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(255, 255, 255, 0.85)',
    backgroundColor: 'rgba(112, 85, 219, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  portraitHeadCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  portraitShoulders: {
    width: 34,
    height: 14,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderWidth: 1.5,
    borderBottomWidth: 0,
    borderColor: '#FFFFFF',
  },
  portraitGuideLabel: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '600',
  },
  cornerTick: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderColor: PURPLE_LIGHT,
  },
  cornerTL: { top: 6, left: 6, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 4 },
  cornerTR: { top: 6, right: 6, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 4 },
  cornerBL: { bottom: 6, left: 6, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 4 },
  cornerBR: { bottom: 6, right: 6, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 4 },
  tipsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    gap: 8,
    marginTop: 4,
  },
  tipItem: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  tipLabel: {
    color: 'rgba(255, 255, 255, 0.92)',
    fontSize: 11.5,
    textAlign: 'center',
    lineHeight: 16,
  },
  cameraBottomBar: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 80,
  },
  shutterOuter: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  shutterInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewActionRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 12,
  },
  reviewSecondaryBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  reviewSecondaryText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  reviewPrimaryBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 25,
    backgroundColor: PURPLE,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  reviewPrimaryText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  darkErrorBanner: {
    width: '100%',
    backgroundColor: 'rgba(217, 45, 75, 0.9)',
    borderRadius: 12,
    padding: 10,
  },
  darkErrorTitle: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  darkErrorText: {
    color: '#FFFFFF',
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  faceScreen: {
    flex: 1,
    backgroundColor: DARK_BG,
  },
  faceScreenInner: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 18,
  },
  faceMiddle: {
    alignItems: 'center',
    gap: 14,
  },
  faceGuideTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  faceGuideSub: {
    color: '#C7BEDB',
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  faceOvalContainer: {
    overflow: 'hidden',
    borderWidth: 3.5,
    borderColor: PURPLE_LIGHT,
    backgroundColor: '#1A1628',
    position: 'relative',
  },
  faceUploadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(13, 11, 20, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  faceUploadingText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  centerFlex: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pausedCameraText: {
    color: '#FFFFFF',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  permissionBox: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 20,
    gap: 10,
  },
  permissionBoxDark: {
    backgroundColor: '#1C172B',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  permissionTitle: {
    color: INK,
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  permissionBody: {
    color: MUTED,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
  },
  permissionBtns: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  primaryPillBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 22,
    backgroundColor: PURPLE,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  primaryPillBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  secondaryPillBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E1D4F4',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  secondaryPillBtnDark: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderColor: 'rgba(255,255,255,0.3)',
  },
  secondaryPillBtnText: {
    color: INK,
    fontSize: 14,
    fontWeight: '600',
  },
  resultHeaderTitle: {
    color: INK,
    fontSize: 18,
    fontWeight: '800',
  },
  resultScrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  resultSubtitle: {
    color: MUTED,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 14,
  },
  compareRow: {
    flexDirection: 'row',
    gap: 12,
  },
  compareCol: {
    flex: 1,
    gap: 6,
  },
  compareLabel: {
    color: INK,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  compareBox: {
    height: 162,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E4DCF2',
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  },
  compareImage: {
    width: '100%',
    height: '100%',
  },
  noPhotoFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    backgroundColor: '#F8F5FC',
  },
  noPhotoFallbackText: {
    color: MUTED,
    fontSize: 12,
    textAlign: 'center',
  },
  compareFootnote: {
    color: MUTED,
    fontSize: 11.5,
    lineHeight: 16,
    textAlign: 'center',
    marginTop: 8,
  },
  failureAlertBox: {
    marginTop: 14,
    backgroundColor: ERROR_BG,
    borderWidth: 1,
    borderColor: ERROR_BORDER,
    borderRadius: 14,
    padding: 12,
    gap: 4,
  },
  failureAlertTitle: {
    color: ERROR_RED,
    fontSize: 14,
    fontWeight: '700',
  },
  failureAlertBody: {
    color: '#8E1E36',
    fontSize: 12.5,
    lineHeight: 18,
  },
  failureAttemptMeta: {
    color: '#8E1E36',
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 2,
  },
  reminderCard: {
    marginTop: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E9E1F2',
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  reminderCardTitle: {
    color: INK,
    fontSize: 13,
    fontWeight: '700',
  },
  reminderItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  reminderItemText: {
    color: INK,
    fontSize: 13,
    fontWeight: '500',
  },
  successCenterBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 14,
  },
  successTitle: {
    color: INK,
    fontSize: 23,
    fontWeight: '800',
    textAlign: 'center',
    marginTop: 4,
  },
  successBody: {
    color: MUTED,
    fontSize: 14.5,
    lineHeight: 22,
    textAlign: 'center',
  },
  successStatusNotice: {
    backgroundColor: '#F3EEFC',
    borderWidth: 1,
    borderColor: '#E1D4F4',
    borderRadius: 14,
    padding: 12,
    marginTop: 4,
  },
  successStatusNoticeText: {
    color: INK,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
  },
});
