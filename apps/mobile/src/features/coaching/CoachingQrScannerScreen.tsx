import { useWorkspaceNavigation } from '@/design-system/WorkspacePresentation';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { BarcodeScanningResult, Camera, CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { useAuth } from '@/features/auth/AuthContext';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { StudentBottomNav, STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { useStudentTabShell } from '@/features/daily-diary/StudentTabShellContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { CoachingQrRole } from '@/types/coaching';
import { parseCoachingQrUri } from './coachingQrCodec';
import { clearPendingCoachingQrIntent } from './pendingQrIntent';


interface DecodedCandidate {
  raw: string;
  publicCode: string;
  payloadVersion: number;
}

function parseErrorMessage(reason: 'EMPTY' | 'INVALID_URI' | 'UNSUPPORTED_VERSION' | 'INVALID_CODE'): string {
  switch (reason) {
    case 'EMPTY':
      return 'Không tìm thấy nội dung mã QR.';
    case 'UNSUPPORTED_VERSION':
      return 'Phiên bản mã QR không được hỗ trợ.';
    case 'INVALID_CODE':
    case 'INVALID_URI':
    default:
      return 'Mã QR này không thuộc hệ thống huấn luyện hợp lệ.';
  }
}

export function CoachingQrScannerScreen({ embedded = false, extraContent }: { embedded?: boolean; extraContent?: React.ReactNode } = {}) {
  const router = useRouter();
  const hasWorkspaceHeader = useWorkspaceNavigation();
  const params = useLocalSearchParams<{ targetRole?: string; c?: string; v?: string }>();
  const { activeCapability, user } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();

  const paramTarget: CoachingQrRole | null =
    params.targetRole === 'TRAINER' || params.targetRole === 'STUDENT' ? params.targetRole : null;
  const derivedTarget: CoachingQrRole =
    paramTarget ?? (activeCapability === 'TRAINER' ? 'STUDENT' : 'TRAINER');

  const dualRole =
    Boolean(user?.capabilities?.hasStudentProfile) && Boolean(user?.capabilities?.hasTrainerProfile);

  const deepLinkRaw =
    typeof params.c === 'string' || typeof params.v === 'string'
      ? `ai-fitness-coaching://coaching/qr?v=${encodeURIComponent(params.v ?? '')}&c=${encodeURIComponent(params.c ?? '')}`
      : null;
  const deepLinkParsed = deepLinkRaw ? parseCoachingQrUri(deepLinkRaw) : null;

  const [targetRoleOverride, setTargetRoleOverride] = useState<{ userId: string | undefined; role: CoachingQrRole } | null>(null);
  const targetRole: CoachingQrRole =
    paramTarget ??
    (targetRoleOverride && targetRoleOverride.userId === user?.id ? targetRoleOverride.role : derivedTarget);
  const setTargetRole = (role: CoachingQrRole) => setTargetRoleOverride({ userId: user?.id, role });
  const [cameraActive, setCameraActive] = useState(false);
  const [scanLocked, setScanLocked] = useState(false);
  const [decodingImage, setDecodingImage] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    deepLinkParsed && !deepLinkParsed.ok ? parseErrorMessage(deepLinkParsed.reason) : null
  );
  const [multipleCandidates, setMultipleCandidates] = useState<DecodedCandidate[]>([]);
  const mountedRef = useRef(true);
  const scanLockRef = useRef(false);
  const deepLinkHandledRef = useRef<string | null>(null);
  const currentContextKey = `${user?.id ?? ''}:${activeCapability ?? ''}:${targetRole}`;
  const session = getAuthSessionBinding();
  const fullContextKey = currentContextKey + ':' + session.authEpoch + ':' + session.capabilityEpoch;
  const [focused, setFocused] = useState(false);
  const isLive = useDiaryScope(fullContextKey, focused);
  const openingCamera = useRef(false);
  const imageOperation = useRef(0);
  const imageLocked = useRef(false);
  const [torch, setTorch] = useState(false);
  const [zoom, setZoom] = useState(0);
  const [trackWidth, setTrackWidth] = useState(1);
  const tabShell = useStudentTabShell();
  useLayoutEffect(() => {
    imageOperation.current += 1; imageLocked.current = false; openingCamera.current = false;
    queueMicrotask(() => { setCameraActive(false); setDecodingImage(false); setMultipleCandidates([]); setTorch(false); setZoom(0); });
    return () => { imageOperation.current += 1; };
  }, [fullContextKey]);

  const userIdRef = useRef(user?.id);
  const contextKeyRef = useRef(currentContextKey);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    userIdRef.current = user?.id;
    contextKeyRef.current = currentContextKey;
  }, [user?.id, currentContextKey]);

  // Stop camera when leaving screen or backgrounding app
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      scanLockRef.current = false;
      setScanLocked(false);
      return () => {
        imageOperation.current += 1; imageLocked.current = false; openingCamera.current = false;
        setDecodingImage(false);
        setFocused(false);
        setTorch(false);
        setCameraActive(false);
      };
    }, [])
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        setCameraActive(false); setTorch(false);
      }
    });
    return () => subscription.remove();
  }, []);

  const navigateToPreview = useCallback(
    (publicCode: string, payloadVersion: number, replace = false) => {
      if (!isLive()) return;
      clearPendingCoachingQrIntent();
      setCameraActive(false);
      setMultipleCandidates([]);
      setErrorMessage(null);
      const dest = {
        pathname: '/coaching/qr-profile',
        params: {
          publicCode,
          targetRole,
          payloadVersion: String(payloadVersion),
        },
      } as never;
      if (replace) {
        router.replace(dest);
      } else {
        router.push(dest);
      }
    },
    [router, targetRole, isLive]
  );

  const handleCancelDeepLink = useCallback(() => {
    clearPendingCoachingQrIntent();
    setCameraActive(false);
    setMultipleCandidates([]);
    setErrorMessage(null);
    router.replace('/(app)/coaching' as never);
  }, [router]);

  useEffect(() => {
    if (!isLive() || !deepLinkRaw || !deepLinkParsed || !deepLinkParsed.ok) return;
    if (dualRole && !paramTarget && !targetRoleOverride) return;
    if (deepLinkHandledRef.current === deepLinkRaw) return;
    deepLinkHandledRef.current = deepLinkRaw;
    navigateToPreview(deepLinkParsed.publicCode, deepLinkParsed.payloadVersion, true);
  }, [deepLinkRaw, deepLinkParsed, dualRole, paramTarget, targetRoleOverride, navigateToPreview, isLive]);

  const handleOpenCamera = async () => {
    if (openingCamera.current || !isLive()) return;
    openingCamera.current = true;
    setErrorMessage(null); setMultipleCandidates([]);
    try {
      if (!permission?.granted) {
        const result = await requestPermission();
        if (!isLive()) return;
        if (!result.granted) { setCameraActive(false); return; }
      }
      if (!isLive()) return;
      scanLockRef.current = false; setScanLocked(false); setCameraActive(true);
    } catch { if (isLive()) setErrorMessage('Không mở được máy ảnh. Bạn vẫn có thể chọn ảnh QR.'); }
    finally { if (isLive()) openingCamera.current = false; }
  };

  const handleBarcodeScanned = (result: BarcodeScanningResult) => {
    if (!isLive() || scanLockRef.current || scanLocked) return;
    scanLockRef.current = true;
    setScanLocked(true);
    const parsed = parseCoachingQrUri(result.data ?? '');
    if (!parsed.ok) {
      setCameraActive(false);
      setErrorMessage(parseErrorMessage(parsed.reason));
      return;
    }
    navigateToPreview(parsed.publicCode, parsed.payloadVersion);
  };

  const handlePickImage = async () => {
    if (imageLocked.current || !isLive()) return;
    imageLocked.current = true; const operation = ++imageOperation.current;
    const startedUserId = user?.id;
    const startedContextKey = currentContextKey;
    setCameraActive(false);
    setErrorMessage(null);
    setMultipleCandidates([]);

    setDecodingImage(true);
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
      });
      if (!isLive() || operation !== imageOperation.current || !mountedRef.current || userIdRef.current !== startedUserId || contextKeyRef.current !== startedContextKey) {
        return;
      }
      if (picked.canceled || !picked.assets?.[0]?.uri) {
        return;
      }

      const scanned = await Camera.scanFromURLAsync(picked.assets[0].uri, ['qr']);
      if (!isLive() || operation !== imageOperation.current || !mountedRef.current || userIdRef.current !== startedUserId || contextKeyRef.current !== startedContextKey) {
        return;
      }

      if (!scanned || scanned.length === 0) {
        setErrorMessage('Ảnh đã chọn không chứa mã QR.');
        return;
      }

      const validCandidates: DecodedCandidate[] = [];
      const seenCodes = new Set<string>();
      for (const item of scanned) {
        const parsed = parseCoachingQrUri(item.data ?? '');
        if (parsed.ok && !seenCodes.has(parsed.publicCode)) {
          seenCodes.add(parsed.publicCode);
          validCandidates.push({
            raw: item.data,
            publicCode: parsed.publicCode,
            payloadVersion: parsed.payloadVersion,
          });
        }
      }

      if (validCandidates.length === 0) {
        setErrorMessage('Không tìm thấy mã QR huấn luyện hợp lệ trong ảnh đã chọn.');
        return;
      }
      if (validCandidates.length === 1) {
        navigateToPreview(validCandidates[0].publicCode, validCandidates[0].payloadVersion);
        return;
      }
      setMultipleCandidates(validCandidates);
    } catch {
      if (isLive() && operation === imageOperation.current && mountedRef.current && userIdRef.current === startedUserId && contextKeyRef.current === startedContextKey) {
        setErrorMessage('Không thể mở thư viện ảnh hoặc giải mã ảnh đã chọn. Vui lòng thử lại.');
      }
    } finally {
      if (isLive() && operation === imageOperation.current && mountedRef.current) {
        imageLocked.current = false; setDecodingImage(false);
      }
    }
  };

  const hardwareControls = Platform.OS !== 'web' && cameraActive;
  const liveCameraOn = cameraActive && Boolean(permission?.granted);
  const changeZoom = (value: number) => { if (hardwareControls && isLive()) setZoom(Math.round(Math.max(0, Math.min(1, value)) * 10) / 10); };
  const goBack = () => {
    if (embedded) {
      if (tabShell?.hostedInTabs) tabShell.navigateToTab('home');
      else router.replace('/(app)' as never);
    } else if (router.canGoBack?.()) router.back();
    else router.replace('/coaching' as never);
  };
  return <SafeAreaView edges={hasWorkspaceHeader ? ['bottom'] : ['top']} style={localStyles.root}>
    <ScrollView testID="coaching-qr-scanner-screen" contentContainerStyle={[localStyles.content, { paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE + 24 }]}>
      <View style={localStyles.header}>
        {!hasWorkspaceHeader || embedded ? <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={goBack} style={localStyles.icon}><AppIcon name="back" color={palette.textPrimary} /></Pressable> : null}
        <Text accessibilityRole="header" style={localStyles.title}>Quét mã QR</Text>
        <Pressable testID="scanner-flash" accessibilityRole="button" accessibilityLabel={Platform.OS === 'web' ? 'Đèn flash chưa hỗ trợ trên web' : torch ? 'Tắt đèn flash' : 'Bật đèn flash'} accessibilityState={{ disabled: !hardwareControls, selected: torch }} disabled={!hardwareControls} onPress={() => setTorch(value => !value)} style={[localStyles.icon, !hardwareControls && { opacity: 0.4 }]}><AppIcon name="flash" color={torch ? palette.warningText : palette.textPrimary} /></Pressable>
      </View>
      <Text style={localStyles.intro}>Quét mã để xem hồ sơ và gửi lời mời.</Text>
      <View style={localStyles.brand}><Text style={localStyles.brandName}>GymStar</Text><Text style={localStyles.brandRole}>{targetRole === 'TRAINER' ? 'Kết nối HLV' : 'Kết nối học viên'}</Text></View>
      {dualRole && !paramTarget ? <View testID="scanner-target-role-switcher" style={{ gap: 8 }}><AppButton isDark={false} testID="scanner-target-trainer" label="Tìm huấn luyện viên" variant={targetRole === 'TRAINER' ? 'primary' : 'secondary'} onPress={() => setTargetRole('TRAINER')} /><AppButton isDark={false} testID="scanner-target-student" label="Tìm học viên" variant={targetRole === 'STUDENT' ? 'primary' : 'secondary'} onPress={() => setTargetRole('STUDENT')} /></View> : null}
      {dualRole && !paramTarget && deepLinkParsed?.ok && !targetRoleOverride ? <View testID="deep-link-dual-role-prompt"><Text style={localStyles.note}>Chọn tư cách để mở liên kết QR. Tư cách được máy chủ kiểm tra lại.</Text><AppButton isDark={false} testID="deep-link-cancel-button" label="Hủy" variant="secondary" onPress={handleCancelDeepLink} /></View> : null}
      <View testID="camera-preview-card" style={[localStyles.cameraBox, liveCameraOn ? localStyles.cameraBoxLive : localStyles.cameraBoxIdle]}>
        {liveCameraOn ? <CameraView testID="qr-camera-view" style={StyleSheet.absoluteFill} facing="back" enableTorch={torch} zoom={zoom} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={scanLocked ? undefined : handleBarcodeScanned} /> : <View style={localStyles.cameraEmpty}><Text style={localStyles.note}>{targetRole === 'TRAINER' ? 'Đặt mã QR của huấn luyện viên trong khung' : 'Đặt mã QR của học viên trong khung'}</Text><AppButton isDark={false} testID="open-camera-button" label="Mở camera quét QR" disabled={decodingImage} onPress={handleOpenCamera} /></View>}
        <View style={localStyles.pickImage}><AppButton isDark={false} testID="pick-qr-image-button" label={decodingImage ? 'Đang giải mã ảnh…' : 'Chọn từ ảnh'} variant="secondary" icon="photo" loading={decodingImage} onPress={handlePickImage} /></View>
      </View>
      {cameraActive ? <AppButton isDark={false} testID="stop-camera-button" label="Tắt camera" variant="secondary" onPress={() => { setCameraActive(false); setTorch(false); }} /> : null}
      {permission?.status === 'denied' ? <View testID="camera-permission-denied" style={{ gap: 8 }}><Text style={localStyles.note}>Chưa có quyền máy ảnh. Bạn có thể chọn ảnh QR hoặc cấp quyền trong cài đặt {Platform.OS === 'web' ? 'trình duyệt' : 'thiết bị'}.</Text>{!permission.canAskAgain && Platform.OS !== 'web' ? <AppButton isDark={false} testID="open-settings-button" label="Mở cài đặt" variant="secondary" onPress={() => { void Linking.openSettings(); }} /> : null}</View> : null}
      <View style={localStyles.zoomRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="Thu nhỏ camera" disabled={!hardwareControls} style={localStyles.zoomIconButton} onPress={() => changeZoom(zoom - 0.1)}><Text style={localStyles.zoomGlyph}>−</Text></Pressable>
        <Pressable testID="scanner-zoom" accessibilityRole="adjustable" accessibilityLabel="Mức thu phóng camera" accessibilityValue={{ min: 0, max: 100, now: Math.round(zoom * 100) }} accessibilityState={{ disabled: !hardwareControls }} accessibilityActions={[{ name: 'increment', label: 'Phóng to' }, { name: 'decrement', label: 'Thu nhỏ' }]} onAccessibilityAction={event => changeZoom(zoom + (event.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))} disabled={!hardwareControls} onLayout={event => setTrackWidth(event.nativeEvent.layout.width)} onTouchStart={() => tabShell?.acquireSwipeLock('qr-zoom')} onTouchEnd={() => tabShell?.releaseSwipeLock('qr-zoom')} onTouchCancel={() => tabShell?.releaseSwipeLock('qr-zoom')} onPress={event => changeZoom(event.nativeEvent.locationX / trackWidth)} style={localStyles.zoomTrack}><View pointerEvents="none" style={localStyles.zoomLine} /><View pointerEvents="none" style={[localStyles.zoomThumb, { left: String(zoom * 90) + '%' as `${number}%` }]} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Phóng to camera" disabled={!hardwareControls} style={localStyles.zoomIconButton} onPress={() => changeZoom(zoom + 0.1)}><Text style={localStyles.zoomGlyph}>+</Text></Pressable>
      </View>
      <Text style={localStyles.note}>{hardwareControls ? Math.round(zoom * 100) + '% · Mức thu/phóng của camera' : Platform.OS === 'web' ? 'Flash và điều khiển zoom chỉ hỗ trợ trên ứng dụng di động. Ảnh QR được giải mã tại thiết bị.' : 'Mở camera để điều khiển flash và thu/phóng.'}</Text>
      {decodingImage ? <View testID="decoding-image-state" style={localStyles.decodingBox}><ActivityIndicator color={palette.primary} /><Text style={localStyles.note}>Đang đọc mã QR trên thiết bị…</Text></View> : null}
      {errorMessage ? <View testID="scanner-error-state" accessibilityRole="alert" style={{ gap: 8 }}><Text style={localStyles.error}>{errorMessage}</Text><AppButton isDark={false} label="Thử lại mã QR" variant="secondary" onPress={() => setErrorMessage(null)} /></View> : null}
      {multipleCandidates.length > 1 ? <View testID="multiple-qr-picker" style={{ gap: 10 }}><Text style={localStyles.note}>Có nhiều mã QR hợp lệ. Hãy chọn mã muốn xem; chưa có lời mời nào được gửi.</Text>{multipleCandidates.map((candidate, index) => <AppButton isDark={false} key={candidate.publicCode} testID={'qr-candidate-' + index} label={'Xem mã QR ' + (index + 1)} variant="secondary" onPress={() => navigateToPreview(candidate.publicCode, candidate.payloadVersion)} />)}</View> : null}
      <AppButton isDark={false} testID="scanner-my-qr" label={activeCapability === 'TRAINER' ? 'Mã QR huấn luyện viên của tôi' : 'Mã QR học viên của tôi'} icon="qr" variant="secondary" onPress={() => { setCameraActive(false); setTorch(false); router.push('/coaching/my-qr' as never); }} />
      {extraContent}
    </ScrollView>
    {!embedded && !tabShell?.hostedInTabs ? <StudentBottomNav activeTab="messages" variant="light" /> : null}
  </SafeAreaView>;
}

const localStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.canvas }, content: { paddingHorizontal: 16, paddingTop: 20, gap: 18 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 }, icon: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, alignItems: 'center', justifyContent: 'center' }, title: { ...typography.h2, fontSize: 23, color: palette.textPrimary, flex: 1 },
  intro: { ...typography.body, color: palette.textSecondary, textAlign: 'center', lineHeight: 24, paddingHorizontal: 12 }, brand: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12 }, brandName: { fontFamily: fontFamily.bold, fontWeight: '700', fontSize: 17, color: palette.primary, letterSpacing: 1 }, brandRole: { ...typography.caption, color: palette.textSecondary, flexShrink: 1, borderLeftWidth: 1, borderColor: palette.borderStrong, paddingLeft: 12 },
  cameraBox: { height: 330, borderRadius: 28, overflow: 'hidden' }, cameraBoxIdle: { backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border }, cameraBoxLive: { backgroundColor: '#000000' }, cameraEmpty: { padding: 20, paddingBottom: 76, flex: 1, gap: 28, justifyContent: 'center' }, pickImage: { position: 'absolute', bottom: 16, left: 24, right: 24 }, note: { ...typography.bodySmall, color: palette.textSecondary, textAlign: 'center' }, error: { ...typography.bodySmall, color: palette.dangerText },
  decodingBox: { alignItems: 'center', gap: 6 },
  zoomRow: { flexDirection: 'row', alignItems: 'center', gap: 12 }, zoomIconButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, alignItems: 'center', justifyContent: 'center' }, zoomGlyph: { fontSize: 24, color: palette.textPrimary }, zoomTrack: { flex: 1, minHeight: 44, justifyContent: 'center' }, zoomLine: { height: 3, backgroundColor: palette.borderStrong }, zoomThumb: { position: 'absolute', width: 20, height: 20, borderRadius: 10, backgroundColor: palette.surface, borderWidth: 3, borderColor: palette.primary },
});
