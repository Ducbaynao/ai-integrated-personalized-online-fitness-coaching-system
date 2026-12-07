import React from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  formatDocumentSize,
  IdentitySlotState,
  IdentityVerificationBundle,
} from './coachApplicationUtils';

const COACH_PURPLE = '#7055DB';
const COACH_INK = '#252038';
const COACH_MUTED = '#8A7B9E';
const COACH_HINT = '#A18CB5';
const COACH_CARD_BORDER = '#E9E1F2';
const COACH_INPUT_BG = '#FCFAFF';
const COACH_INPUT_BORDER = '#E8E0EF';
const COACH_ERROR_TEXT = '#B8496A';

interface SummarySlotCardProps {
  testID: string;
  title: string;
  slot: IdentitySlotState;
  previewUri?: string | null;
  editable: boolean;
  disabled: boolean;
  lockedReason?: string | null;
  errorText?: string;
  actionButtonTestID?: string;
  actionLabel?: string;
  onActionPress?: () => void;
}

function SummarySlotCard({
  testID,
  title,
  slot,
  previewUri,
  editable,
  disabled,
  lockedReason,
  errorText,
  actionButtonTestID,
  actionLabel,
  onActionPress,
}: SummarySlotCardProps) {
  const effectivePreview = slot.previewUri || previewUri || null;
  const effectiveError = slot.error || errorText || null;

  return (
    <View
      testID={testID}
      style={[
        styles.slotCard,
        effectiveError ? styles.slotCardError : null,
      ]}
    >
      <View style={styles.slotHeader}>
        <Text style={styles.slotTitle}>{title}</Text>
        {slot.uploading ? (
          <View style={styles.badgeUploading}>
            <Text style={styles.badgeUploadingText}>Đang tải lên…</Text>
          </View>
        ) : slot.mediaId ? (
          <View style={styles.badgeReady}>
            <Text style={styles.badgeReadyText}>
              {testID === 'coach-app-face-card' ? 'Đã chụp trong phiên' : 'Đã tải lên'}
            </Text>
          </View>
        ) : (
          <View style={styles.badgePending}>
            <Text style={styles.badgePendingText}>Chưa chụp</Text>
          </View>
        )}
      </View>

      {lockedReason && editable ? (
        <Text testID={`${testID}-locked`} style={styles.lockedText}>
          {lockedReason}
        </Text>
      ) : slot.uploading ? (
        <View style={styles.uploadingBox}>
          <ActivityIndicator color={COACH_PURPLE} />
          <Text style={styles.uploadingText}>Đang tải lên và kiểm tra tệp…</Text>
        </View>
      ) : effectivePreview ? (
        <View style={styles.previewWrap}>
          <Image
            source={{ uri: effectivePreview }}
            style={styles.previewImage}
            resizeMode="cover"
            accessibilityLabel={`Xem trước ${title}`}
          />
          {slot.filename ? (
            <Text style={styles.fileMeta} numberOfLines={1}>
              {slot.filename} · {formatDocumentSize(slot.sizeBytes)}
            </Text>
          ) : null}
        </View>
      ) : slot.mediaId ? (
        <View style={styles.uploadedPlaceholder}>
          <Text style={styles.uploadedFileText} numberOfLines={1}>
            {slot.filename || 'Ảnh đã lưu riêng tư'}
          </Text>
          <Text style={styles.fileMeta}>{formatDocumentSize(slot.sizeBytes)}</Text>
        </View>
      ) : (
        <Text style={styles.slotHint}>
          Chụp trực tiếp bằng camera (JPG/PNG · tối đa 10 MB · không dùng thư viện)
        </Text>
      )}

      {effectiveError ? (
        <Text style={styles.slotErrorText}>{effectiveError}</Text>
      ) : null}

      {editable && !lockedReason && onActionPress && actionLabel ? (
        <View style={styles.slotActions}>
          <Pressable
            testID={actionButtonTestID}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            disabled={disabled || slot.uploading}
            onPress={onActionPress}
            style={({ pressed }) => [
              slot.mediaId ? styles.slotBtnSecondary : styles.slotBtnPrimary,
              pressed && { opacity: 0.85 },
              (disabled || slot.uploading) && { opacity: 0.55 },
            ]}
          >
            <Text style={slot.mediaId ? styles.slotBtnSecondaryText : styles.slotBtnPrimaryText}>
              {actionLabel}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

export function CoachIdentityVerificationSection({
  bundle,
  previewUris,
  editable,
  disabled,
  fieldErrors,
  reCaptureNotice,
  onStartGuidedFlow,
  onRetakeFrontCamera,
  onRetakeBackCamera,
  onRetakeFaceCamera,
}: {
  bundle: IdentityVerificationBundle;
  previewUris: Partial<Record<'ID_CARD_FRONT' | 'ID_CARD_BACK' | 'FACE_CAPTURE', string>>;
  editable: boolean;
  disabled: boolean;
  fieldErrors: { idCardFront?: string; idCardBack?: string; faceCapture?: string };
  reCaptureNotice?: string | null;
  onStartGuidedFlow: () => void;
  onRetakeFrontCamera: () => void;
  onRetakeBackCamera: () => void;
  onRetakeFaceCamera: () => void;
}) {
  const frontReady = Boolean(bundle.front.mediaId);
  const backReady = Boolean(bundle.back.mediaId);
  const allReady = Boolean(frontReady && backReady && bundle.face.mediaId);

  return (
    <View style={styles.container}>
      <View testID="coach-app-privacy-notice" style={styles.privacyNotice}>
        <Text style={styles.privacyTitle}>Thông báo thu thập & bảo mật tài liệu</Text>
        <Text style={styles.privacyBody}>
          Ảnh hai mặt căn cước và ảnh khuôn mặt chỉ dùng để quản trị viên xét duyệt hồ sơ HLV, được lưu trữ riêng tư và xóa khi bạn yêu cầu xóa tài khoản hoặc dữ liệu theo chính sách nền tảng.
        </Text>
      </View>

      {editable ? (
        <View testID="coach-app-guided-banner" style={styles.guidedBanner}>
          <Text style={styles.guidedBannerTitle}>
            {allReady ? 'Đã đủ bộ ảnh chụp trong phiên' : 'Quy trình chụp định danh trực tiếp'}
          </Text>
          <Text style={styles.guidedBannerSub}>
            {allReady
              ? 'Hệ thống đã lưu riêng tư 3 ảnh phục vụ hồ sơ. Đây là bước ghi nhận ảnh chờ quản trị viên xét duyệt, chưa phải xác minh danh tính tự động.'
              : 'Thực hiện lần lượt: Hướng dẫn → Chụp mặt trước → Chụp mặt sau → Chụp khuôn mặt trực tiếp bằng camera.'}
          </Text>
          <Pressable
            testID="coach-app-start-identity-flow"
            accessibilityRole="button"
            accessibilityLabel={allReady ? 'Chụp lại toàn bộ định danh' : 'Bắt đầu chụp định danh'}
            disabled={disabled}
            onPress={onStartGuidedFlow}
            style={({ pressed }) => [
              allReady ? styles.slotBtnSecondary : styles.slotBtnPrimary,
              { marginTop: 10, flex: 0, width: '100%' },
              pressed && { opacity: 0.88 },
              disabled && { opacity: 0.55 },
            ]}
          >
            <Text style={allReady ? styles.slotBtnSecondaryText : styles.slotBtnPrimaryText}>
              {allReady ? 'Chụp lại toàn bộ quy trình' : 'Bắt đầu chụp định danh'}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {reCaptureNotice ? (
        <View style={styles.noticeBanner}>
          <Text style={styles.noticeBannerText}>{reCaptureNotice}</Text>
        </View>
      ) : null}

      <SummarySlotCard
        testID="coach-app-id-front"
        title="Mặt trước căn cước"
        slot={bundle.front}
        previewUri={previewUris.ID_CARD_FRONT}
        editable={editable}
        disabled={disabled}
        errorText={fieldErrors.idCardFront}
        actionButtonTestID="coach-app-id-front-camera"
        actionLabel={frontReady ? 'Chụp lại mặt trước' : 'Chụp mặt trước'}
        onActionPress={onRetakeFrontCamera}
      />

      <SummarySlotCard
        testID="coach-app-id-back"
        title="Mặt sau căn cước"
        slot={bundle.back}
        previewUri={previewUris.ID_CARD_BACK}
        editable={editable}
        disabled={disabled}
        lockedReason={!frontReady ? 'Hoàn tất chụp mặt trước căn cước để tiếp tục chụp mặt sau.' : null}
        errorText={fieldErrors.idCardBack}
        actionButtonTestID="coach-app-id-back-camera"
        actionLabel={backReady ? 'Chụp lại mặt sau' : 'Chụp mặt sau'}
        onActionPress={onRetakeBackCamera}
      />

      <SummarySlotCard
        testID="coach-app-face-card"
        title="Ảnh khuôn mặt"
        slot={bundle.face}
        previewUri={previewUris.FACE_CAPTURE}
        editable={editable}
        disabled={disabled}
        lockedReason={
          !(frontReady && backReady)
            ? 'Hoàn tất chụp mặt trước và mặt sau căn cước để mở bước chụp khuôn mặt trực tiếp.'
            : null
        }
        errorText={fieldErrors.faceCapture}
        actionButtonTestID="coach-app-face-open"
        actionLabel={bundle.face.mediaId ? 'Chụp lại khuôn mặt' : 'Mở camera trước'}
        onActionPress={onRetakeFaceCamera}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 8,
  },
  privacyNotice: {
    backgroundColor: '#F3EEFC',
    borderWidth: 1,
    borderColor: '#E1D4F4',
    borderRadius: 13,
    padding: 12,
    marginBottom: 12,
  },
  privacyTitle: {
    color: COACH_INK,
    fontSize: 12,
    fontWeight: '700',
  },
  privacyBody: {
    color: '#6E5B86',
    fontSize: 11.5,
    lineHeight: 17,
    marginTop: 4,
  },
  guidedBanner: {
    backgroundColor: '#FAF7FF',
    borderWidth: 1,
    borderColor: '#E3D7F7',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  guidedBannerTitle: {
    color: COACH_INK,
    fontSize: 14,
    fontWeight: '700',
  },
  guidedBannerSub: {
    color: COACH_MUTED,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
  noticeBanner: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 11,
    padding: 10,
    marginBottom: 12,
  },
  noticeBannerText: {
    color: '#92400E',
    fontSize: 12,
    lineHeight: 18,
  },
  slotCard: {
    backgroundColor: COACH_INPUT_BG,
    borderWidth: 1,
    borderColor: COACH_INPUT_BORDER,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  slotCardError: {
    borderColor: COACH_ERROR_TEXT,
    backgroundColor: '#FFF9FA',
  },
  slotHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  slotTitle: {
    color: COACH_INK,
    fontSize: 14,
    fontWeight: '700',
  },
  badgeReady: {
    backgroundColor: '#ECFDF3',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeReadyText: {
    color: '#15803D',
    fontSize: 11,
    fontWeight: '600',
  },
  badgePending: {
    backgroundColor: '#F4EFFA',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgePendingText: {
    color: COACH_MUTED,
    fontSize: 11,
    fontWeight: '600',
  },
  badgeUploading: {
    backgroundColor: '#F0E9FC',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeUploadingText: {
    color: COACH_PURPLE,
    fontSize: 11,
    fontWeight: '600',
  },
  slotHint: {
    color: COACH_HINT,
    fontSize: 12,
    lineHeight: 17,
  },
  lockedText: {
    color: COACH_MUTED,
    fontSize: 12,
    lineHeight: 18,
  },
  uploadingBox: {
    paddingVertical: 14,
    alignItems: 'center',
    gap: 8,
  },
  uploadingText: {
    color: COACH_PURPLE,
    fontSize: 12,
    fontWeight: '600',
  },
  previewWrap: {
    gap: 6,
  },
  previewImage: {
    width: '100%',
    height: 145,
    borderRadius: 10,
    backgroundColor: '#EDE7F6',
  },
  uploadedPlaceholder: {
    backgroundColor: '#F4EFFA',
    borderRadius: 10,
    padding: 10,
    gap: 2,
  },
  uploadedFileText: {
    color: COACH_INK,
    fontSize: 12,
    fontWeight: '600',
  },
  fileMeta: {
    color: COACH_MUTED,
    fontSize: 11,
  },
  slotErrorText: {
    color: COACH_ERROR_TEXT,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 6,
  },
  slotActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  slotBtnPrimary: {
    flex: 1,
    minHeight: 44,
    borderRadius: 11,
    backgroundColor: COACH_PURPLE,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  slotBtnPrimaryText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  slotBtnSecondary: {
    flex: 1,
    minHeight: 44,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COACH_CARD_BORDER,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  slotBtnSecondaryText: {
    color: COACH_INK,
    fontSize: 13.5,
    fontWeight: '600',
  },
});
