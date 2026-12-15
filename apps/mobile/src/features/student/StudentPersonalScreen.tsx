import { AppIcon } from '@/design-system/components/AppIcon';
import { CoachRing } from '@/features/chat/CoachRing';
import { trainerApplicationApi } from '@/services/trainerApplicationApi';
import type { TrainerProfileResponse } from '@/types/trainer';
import { genderLabels } from '@/localization/displayLabels';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Switch,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import * as Picker from 'expo-image-picker';
import Svg, { Defs, LinearGradient as SvgLinearGradient, Rect, Stop } from 'react-native-svg';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { useStudentTabShell } from '@/features/daily-diary/StudentTabShellContext';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { DateInputField } from '@/components/ui/DateInputField';
import { getTodayDateOnly } from '@/features/shared/dateInputUtils';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { studentProfileApi } from '@/services/studentProfileApi';
import { fitnessGoalApi } from '@/services/fitnessGoalApi';
import { trainerProfileApi } from '@/services/trainerProfileApi';
import {
  ALLOWED_AVATAR_MIMES,
  MAX_AVATAR_BYTES,
  releaseAvatarUri,
  socialLinksApi,
  userAvatarApi,
  type UserSocialLinksResponse,
} from '@/services/userProfileMediaApi';
import { shouldRetryQuery } from '@/services/queryClient';
import { ApiError } from '@/types/auth';
import { StudentProfileResponse } from '@/types/student';
import { BodyMap } from '@/features/measurements/BodyMap';
import { StudentLogoutAction } from './StudentLogoutAction';
import { EditPencilIcon, SocialPlatformIcon } from './SocialContactIcons';
import {
  createPersonalSaveIntent,
  createSocialCommandKey,
  executePersonalSave,
  hasSocialLinksChanged,
  isDefinitiveProfileFailure,
  isValidSocialUrl,
  personalDraft,
  personalInitials,
  PersonalSaveIntent,
  SOCIAL_LABELS,
  SocialLinksDraft,
  SocialPlatform,
  validatePersonalDraft,
  validateSocialLinksDraft,
} from './personalProfileData';

type AvatarDraft =
  | { kind: 'unchanged' }
  | { kind: 'remove' }
  | { kind: 'replace'; uri: string; name: string; mime: string; file?: Blob; sizeBytes?: number };

interface CombinedSaveOperation {
  profileIntent: PersonalSaveIntent;
  socialPayload?: {
    commandKey: string;
    expectedVersion: number;
    zaloUrl: string | null;
    facebookUrl: string | null;
    instagramUrl: string | null;
  };
  socialDone: boolean;
  avatarAction: AvatarDraft;
  avatarDone: boolean;
  professionalDone: boolean;
}

function inferAvatarMime(uri: string, fileName?: string | null, mimeType?: string | null): string {
  const raw = (mimeType ?? '').split(';')[0].trim().toLowerCase();
  if (raw === 'image/jpg') return 'image/jpeg';
  if ((ALLOWED_AVATAR_MIMES as readonly string[]).includes(raw)) return raw;
  const source = (fileName || uri).toLowerCase();
  if (source.endsWith('.png')) return 'image/png';
  if (source.endsWith('.webp')) return 'image/webp';
  if (source.endsWith('.jpg') || source.endsWith('.jpeg')) return 'image/jpeg';
  return raw;
}

function PersonalEditor({
  name,
  profile,
  socialLinks,
  currentAvatarUri,
  hasExistingAvatar,
  actorId,
  onClose,
  onSaved,
  onOpenDetails,
  onOpenGoals, professional, hideGoals,
}: {
  name: string;
  profile?: StudentProfileResponse;
  socialLinks: UserSocialLinksResponse;
  currentAvatarUri: string | null;
  hasExistingAvatar: boolean;
  actorId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onOpenDetails: () => void;
  onOpenGoals: () => void;
  professional?: TrainerProfileResponse;
  hideGoals: boolean;
}) {
  const { refreshUser } = useAuth();
  const [bioHeight, setBioHeight] = useState(120);
  const [bio, setBio] = useState(professional?.bio ?? '');
  const [years, setYears] = useState(professional?.yearsExperience?.toString() ?? '');
  const [draft, setDraft] = useState(() => personalDraft(name, profile));
  const [socialDraft, setSocialDraft] = useState<SocialLinksDraft>(() => ({
    zaloUrl: socialLinks.zaloUrl ?? '',
    facebookUrl: socialLinks.facebookUrl ?? '',
    instagramUrl: socialLinks.instagramUrl ?? '',
  }));
  const [avatarDraft, setAvatarDraft] = useState<AvatarDraft>({ kind: 'unchanged' });
  const [pickingAvatar, setPickingAvatar] = useState(false);
  const [baselineName, setBaselineName] = useState(name);
  const [baselineProfile, setBaselineProfile] = useState(profile);
  const [baselineSocial, setBaselineSocial] = useState(socialLinks);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const attemptedSave = useRef(false);
  const operationRef = useRef<CombinedSaveOperation | null>(null);
  const pickedUriRef = useRef<string | null>(null);
  const isLive = useDiaryScope(actorId + ':personal-editor');

  useEffect(() => {
    return () => {
      if (pickedUriRef.current) {
        releaseAvatarUri(pickedUriRef.current);
        pickedUriRef.current = null;
      }
    };
  }, []);

  const close = () => {
    if (lock.current || !isLive()) return;
    if (attemptedSave.current) {
      void refreshUser().catch(() => undefined);
      void onSaved().catch(() => undefined);
    }
    onClose();
  };

  const pickAvatar = async () => {
    if (busy || uncertain || pickingAvatar || !isLive()) return;
    setPickingAvatar(true);
    setError(null);
    try {
      const result = await Picker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.9,
      });
      if (!isLive() || result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      const fileBlob = (asset as { file?: Blob }).file;
      const sizeBytes = asset.fileSize ?? fileBlob?.size;
      const mime = inferAvatarMime(asset.uri, asset.fileName, asset.mimeType ?? fileBlob?.type);
      if (!(ALLOWED_AVATAR_MIMES as readonly string[]).includes(mime)) {
        setError('Chọn ảnh JPG, PNG hoặc WebP không quá 2 MB.');
        return;
      }
      if (sizeBytes != null && sizeBytes > MAX_AVATAR_BYTES) {
        setError('Chọn ảnh JPG, PNG hoặc WebP không quá 2 MB.');
        return;
      }
      if (pickedUriRef.current && pickedUriRef.current !== asset.uri) {
        releaseAvatarUri(pickedUriRef.current);
      }
      pickedUriRef.current = asset.uri;
      setAvatarDraft({
        kind: 'replace',
        uri: asset.uri,
        name: asset.fileName || (mime === 'image/png' ? 'avatar.png' : mime === 'image/webp' ? 'avatar.webp' : 'avatar.jpg'),
        mime,
        file: fileBlob,
        sizeBytes,
      });
    } catch {
      if (isLive()) setError('Không đọc được ảnh. Hãy thử chọn lại.');
    } finally {
      if (isLive()) setPickingAvatar(false);
    }
  };

  const removeAvatarDraft = () => {
    if (busy || uncertain || !isLive()) return;
    if (pickedUriRef.current) {
      releaseAvatarUri(pickedUriRef.current);
      pickedUriRef.current = null;
    }
    setAvatarDraft(hasExistingAvatar ? { kind: 'remove' } : { kind: 'unchanged' });
    setError(null);
  };

  const save = async () => {
    if (lock.current || pickingAvatar || !isLive()) return;
    if (professional && years && !/^\d{1,2}$/.test(years)) {
      setError('Kiểm tra lại số năm huấn luyện.');
      return;
    }
    const invalidProfile = validatePersonalDraft(draft);
    if (invalidProfile) {
      setError(invalidProfile);
      return;
    }
    const invalidSocial = validateSocialLinksDraft(socialDraft);
    if (invalidSocial) {
      setError(invalidSocial);
      return;
    }

    lock.current = true;
    setBusy(true);
    setError(null);
    attemptedSave.current = true;

    let op = operationRef.current;
    if (!op) {
      const profileIntent = createPersonalSaveIntent(draft, baselineName, baselineProfile);
      const socialChanged = hasSocialLinksChanged(socialDraft, baselineSocial);
      op = {
        profileIntent,
        socialPayload: socialChanged
          ? {
              commandKey: createSocialCommandKey(),
              expectedVersion: baselineSocial.version ?? 0,
              zaloUrl: socialDraft.zaloUrl.trim() || null,
              facebookUrl: socialDraft.facebookUrl.trim() || null,
              instagramUrl: socialDraft.instagramUrl.trim() || null,
            }
          : undefined,
        socialDone: !socialChanged,
        avatarAction: avatarDraft,
        professionalDone: !professional || (bio.trim() === (professional.bio ?? '') && years === (professional.yearsExperience?.toString() ?? '')),
        avatarDone: avatarDraft.kind === 'unchanged',
      };
      operationRef.current = op;
    }

    try {
      await executePersonalSave(op.profileIntent, isLive, saved => setBaselineProfile(saved));
      if (!isLive()) return;
      if (op.profileIntent.nameDone && op.profileIntent.name) {
        setBaselineName(op.profileIntent.name);
      }

      if (!op.socialDone && op.socialPayload) {
        const updatedSocial = await socialLinksApi.updateMySocialLinks(op.socialPayload, isLive);
        if (!isLive()) return;
        op.socialDone = true;
        setBaselineSocial(updatedSocial);
      }

      if (!op.avatarDone) {
        if (op.avatarAction.kind === 'replace') {
          await userAvatarApi.uploadAvatar(op.avatarAction, isLive);
        } else if (op.avatarAction.kind === 'remove') {
          await userAvatarApi.deleteAvatar(isLive);
        }
        if (!isLive()) return;
        op.avatarDone = true;
      }

      if (!op.professionalDone && professional) {
        await trainerProfileApi.updateMyTrainerProfile({
          bio: bio.trim() || null, yearsExperience: years ? Number(years) : null,
        });
        if (!isLive()) return;
        op.professionalDone = true;
      }
      await refreshUser();
      if (!isLive()) return;
      await onSaved();
      if (isLive()) onClose();
    } catch (failure) {
      if (!isLive()) return;
      if (op.profileIntent.nameDone && op.profileIntent.name) {
        setBaselineName(op.profileIntent.name);
      }
      const allDone = op.profileIntent.nameDone && op.profileIntent.studentDone && op.socialDone && op.avatarDone && op.professionalDone;
      const definitive = isDefinitiveProfileFailure(failure) && !allDone;
      if (definitive) {
        operationRef.current = null;
      }
      setUncertain(!definitive);
      if (definitive) {
        const msg = !op.professionalDone && op.avatarDone && op.socialDone && op.profileIntent.studentDone ? 'Chưa lưu được thông tin huấn luyện. Phần cá nhân đã lưu được giữ nguyên.' : null;
        setError(msg || 'Không lưu được hồ sơ. Kiểm tra thông tin và thử lại. Phần đã lưu thành công vẫn được giữ.');
      } else if (allDone) {
        setError('Đã lưu trên máy chủ nhưng chưa tải lại được. Thử lại để cập nhật hiển thị.');
      } else {
        setError('Chưa xác nhận được kết quả. Thử lại với đúng nội dung đang chờ; phần đã lưu sẽ không bị gửi lại.');
      }
    } finally {
      lock.current = false;
      if (isLive()) setBusy(false);
    }
  };

  const disabled = busy || uncertain;
  const previewUri =
    avatarDraft.kind === 'replace'
      ? avatarDraft.uri
      : avatarDraft.kind === 'remove'
      ? null
      : currentAvatarUri;
  const canRemoveAvatar =
    avatarDraft.kind === 'replace' || (avatarDraft.kind === 'unchanged' && (hasExistingAvatar || Boolean(currentAvatarUri)));

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <SafeAreaView style={styles.backdrop}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalLayout}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Đóng chỉnh sửa hồ sơ" onPress={close} />
        <View accessibilityViewIsModal style={styles.modal} testID="personal-editor">
          <View style={styles.modalHeader}>
            <Text accessibilityRole="header" style={styles.modalTitle}>Chỉnh sửa hồ sơ</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đóng chỉnh sửa hồ sơ"
              disabled={busy}
              onPress={close}
              hitSlop={6}
              style={styles.closeCircle}
            >
              <Text style={styles.closeGlyph}>×</Text>
            </Pressable>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
            <View style={styles.editAvatarRow}>
              <View style={styles.editAvatarCircle}>
                {previewUri ? (
                  <Image source={{ uri: previewUri }} style={styles.avatarImage} resizeMode="cover" accessibilityLabel="Xem trước ảnh đại diện" />
                ) : (
                  <Text style={styles.editAvatarInitials}>{personalInitials(draft.name)}</Text>
                )}
              </View>
              <View style={styles.editAvatarControls}>
                <View style={styles.editAvatarButtons}>
                  <Pressable
                    testID="personal-avatar-pick"
                    accessibilityRole="button"
                    accessibilityLabel="Thay ảnh đại diện"
                    disabled={disabled || pickingAvatar}
                    onPress={() => { void pickAvatar(); }}
                    style={({ pressed }) => [styles.avatarPickButton, pressed && { opacity: 0.85 }, (disabled || pickingAvatar) && { opacity: 0.55 }]}
                  >
                    <Text style={styles.avatarPickText}>{pickingAvatar ? 'Đang chọn...' : 'Thay ảnh đại diện'}</Text>
                  </Pressable>
                  {canRemoveAvatar ? (
                    <Pressable
                      testID="personal-avatar-remove"
                      accessibilityRole="button"
                      accessibilityLabel="Xóa ảnh đại diện"
                      disabled={disabled || pickingAvatar}
                      onPress={removeAvatarDraft}
                      style={styles.avatarRemoveButton}
                    >
                      <Text style={styles.avatarRemoveText}>Xóa ảnh</Text>
                    </Pressable>
                  ) : null}
                </View>
                <Text style={styles.avatarCaption}>JPG, PNG, WebP · Tối đa 2 MB</Text>
              </View>
            </View>

            <Text style={styles.fieldLabel}>Họ và tên</Text>
            <TextInput
              testID="personal-name"
              accessibilityLabel="Họ và tên"
              style={styles.input}
              value={draft.name}
              maxLength={160}
              editable={!disabled}
              onChangeText={value => setDraft(previous => ({ ...previous, name: value }))}
            />

            {profile ? <>
            <Text style={styles.fieldLabel}>Giới tính</Text>
            <View style={styles.genderChoices}>
              {(
                [
                  { value: null, label: 'Chưa cập nhật' },
                  { value: 'MALE', label: 'Nam' },
                  { value: 'FEMALE', label: 'Nữ' },
                  { value: 'NON_BINARY', label: 'Phi nhị nguyên' },
                  { value: 'OTHER', label: 'Khác' },
                  { value: 'PREFER_NOT_TO_SAY', label: 'Không muốn nêu' },
                ] as const
              ).map(option => (
                <Pressable
                  key={option.value ?? 'unknown'}
                  accessibilityRole="radio"
                  accessibilityLabel={`Giới tính: ${option.label}`}
                  accessibilityState={{ selected: draft.gender === option.value, disabled }}
                  disabled={disabled}
                  onPress={() => setDraft(previous => ({ ...previous, gender: option.value }))}
                  style={[
                    styles.genderChoice,
                    draft.gender === option.value && { borderColor: palette.primary, backgroundColor: palette.brandSoft },
                  ]}
                >
                  <Text style={[styles.genderChoiceText, draft.gender === option.value && { color: palette.primary, fontWeight: '600' }]}>
                    {option.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            <DateInputField
              isDark={false}
              testID="personal-dob"
              label="Ngày sinh"
              value={draft.dob}
              onChange={value => setDraft(previous => ({ ...previous, dob: value }))}
              allowClear
              disabled={disabled}
              maxDate={getTodayDateOnly()}
            />

            <Text style={styles.fieldLabel}>Kinh nghiệm tập luyện (tháng)</Text>
            <TextInput
              testID="personal-months"
              accessibilityLabel="Kinh nghiệm tập luyện (tháng)"
              style={styles.input}
              value={draft.months}
              placeholder="Chưa cập nhật"
              placeholderTextColor={palette.textSecondary}
              keyboardType="decimal-pad"
              editable={!disabled}
              onChangeText={value => setDraft(previous => ({ ...previous, months: value }))}
            />

            </> : null}
            {professional ? <>
              <Text accessibilityRole="header" style={[styles.coachHeading, { marginTop: 24 }]}>Thông tin huấn luyện</Text>
              <Text style={styles.fieldLabel}>Kinh nghiệm huấn luyện (năm)</Text>
              <TextInput accessibilityLabel="Số năm huấn luyện" keyboardType="number-pad" value={years} editable={!disabled} style={styles.input} onChangeText={setYears} />
              <Text style={styles.fieldLabel}>Giới thiệu nghề nghiệp</Text>
              <TextInput accessibilityLabel="Giới thiệu nghề nghiệp" multiline scrollEnabled={false} textAlignVertical="top"
                value={bio} editable={!disabled} style={[styles.input, styles.bioInput, { height: bioHeight }]}
                onContentSizeChange={({ nativeEvent }) => setBioHeight(Math.max(120, Math.ceil(nativeEvent.contentSize.height) + (Platform.OS === 'web' ? 2 : 0)))} onChangeText={setBio} />
            </> : null}
            {profile ? <View style={styles.goalInfoBox}>
              {!hideGoals ? <Text style={styles.goalInfoText}>
                Mục tiêu thể chất được quản lý theo phiên bản và quy tắc phê duyệt riêng để bảo toàn lịch sử.
              </Text> : null}
              <View style={styles.contextualLinks}>
                {!hideGoals ? <Pressable
                  testID="personal-editor-goals"
                  accessibilityRole="button"
                  accessibilityLabel="Mở quản lý mục tiêu và phiên bản"
                  disabled={busy}
                  onPress={onOpenGoals}
                  style={styles.contextLink}
                >
                  <Text style={styles.contextLinkText}>Quản lý mục tiêu ›</Text>
                </Pressable> : null}
                <Pressable
                  testID="personal-details"
                  accessibilityRole="button"
                  accessibilityLabel="Thông tin hồ sơ chi tiết"
                  disabled={busy}
                  onPress={onOpenDetails}
                  style={styles.contextLink}
                >
                  <Text style={styles.contextLinkText}>Hồ sơ chi tiết ›</Text>
                </Pressable>
              </View>
            </View> : null}

            <Text style={styles.socialFormCaption}>LIÊN KẾT MẠNG XÃ HỘI · KHÔNG BẮT BUỘC</Text>

            <Text style={styles.fieldLabel}>Zalo</Text>
            <TextInput
              testID="personal-zalo"
              accessibilityLabel="Liên kết Zalo"
              style={styles.input}
              value={socialDraft.zaloUrl}
              placeholder="https://zalo.me/…"
              placeholderTextColor="#B0A6BE"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              maxLength={512}
              editable={!disabled}
              onChangeText={value => setSocialDraft(previous => ({ ...previous, zaloUrl: value }))}
            />

            <Text style={styles.fieldLabel}>Facebook</Text>
            <TextInput
              testID="personal-facebook"
              accessibilityLabel="Liên kết Facebook"
              style={styles.input}
              value={socialDraft.facebookUrl}
              placeholder="https://www.facebook.com/…"
              placeholderTextColor="#B0A6BE"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              maxLength={512}
              editable={!disabled}
              onChangeText={value => setSocialDraft(previous => ({ ...previous, facebookUrl: value }))}
            />

            <Text style={styles.fieldLabel}>Instagram</Text>
            <TextInput
              testID="personal-instagram"
              accessibilityLabel="Liên kết Instagram"
              style={styles.input}
              value={socialDraft.instagramUrl}
              placeholder="https://www.instagram.com/…"
              placeholderTextColor="#B0A6BE"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              maxLength={512}
              editable={!disabled}
              onChangeText={value => setSocialDraft(previous => ({ ...previous, instagramUrl: value }))}
            />

            {error ? (
              <View style={styles.errorBanner}>
                <Text testID="personal-save-error" accessibilityRole="alert" style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <View style={styles.modalActions}>
              <Pressable
                testID="personal-cancel"
                accessibilityRole="button"
                accessibilityLabel="Hủy"
                disabled={busy}
                onPress={close}
                style={({ pressed }) => [styles.cancelButton, pressed && { backgroundColor: '#FAF9FD' }]}
              >
                <Text style={styles.cancelButtonText}>Hủy</Text>
              </Pressable>
              <Pressable
                testID="personal-save"
                accessibilityRole="button"
                accessibilityLabel={uncertain ? 'Thử lại' : 'Lưu thay đổi'}
                accessibilityState={{ disabled: busy, busy }}
                disabled={busy}
                onPress={() => { void save(); }}
                style={({ pressed }) => [styles.saveButton, pressed && { opacity: 0.9 }, busy && { opacity: 0.7 }]}
              >
                {busy ? (
                  <ActivityIndicator color={colors.neutral[0]} size="small" />
                ) : (
                  <Text style={styles.saveButtonText}>{uncertain ? 'Thử lại' : 'Lưu thay đổi'}</Text>
                )}
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function trainerEntryCopy(
  hasTrainerProfile: boolean,
  canCoach: boolean,
  verificationStatus?: string,
  activityStatus?: string,
): { title: string; caption: string } {
  if (!hasTrainerProfile) {
    return {
      title: 'Trở thành huấn luyện viên',
      caption: 'Đăng ký và gửi hồ sơ',
    };
  }
  switch (verificationStatus) {
    case 'PENDING':
      return {
        title: 'Hồ sơ đăng ký HLV',
        caption: 'Chờ xét duyệt',
      };
    case 'REJECTED':
      return {
        title: 'Hồ sơ đăng ký HLV',
        caption: 'Cần bổ sung hồ sơ',
      };
    case 'NOT_SUBMITTED':
      return {
        title: 'Hồ sơ đăng ký HLV',
        caption: 'Hoàn thiện hồ sơ',
      };
    case 'VERIFIED':
      return {
        title: 'Hồ sơ huấn luyện viên',
        caption: canCoach
          ? 'Đã xác minh · Đủ điều kiện huấn luyện'
          : activityStatus && activityStatus !== 'ACTIVE'
          ? 'Hồ sơ đang tạm ngưng hoạt động · Xem chi tiết'
          : 'Đã xác minh · Xem hồ sơ huấn luyện viên',
      };
    case 'SUSPENDED':
      return {
        title: 'Hồ sơ huấn luyện viên',
        caption: 'Hồ sơ đang bị tạm ngưng · Xem chi tiết',
      };
    default:
      return {
        title: 'Hồ sơ huấn luyện viên',
        caption: 'Xem trạng thái hồ sơ và xác minh',
      };
  }
}

export function StudentPersonalScreen({ contentBottomInset = 0 }: { contentBottomInset?: number }) {
  const { user, refreshUser, activeCapability, sessionCapability } = useAuth();
  const router = useRouter();
  const tabShell = useStudentTabShell();
  const [editing, setEditing] = useState(false);
  const [rulerScrollLocked, setRulerScrollLocked] = useState(false);
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [avatarTick, setAvatarTick] = useState(0);
  const [socialNotice, setSocialNotice] = useState<string | null>(null);
  const avatarUriRef = useRef<string | null>(null);

  const hasTrainerProfile = Boolean(user?.capabilities?.hasTrainerProfile);
  const canCoach = Boolean(user?.capabilities?.canCoach);
  const [switchBusy, setSwitchBusy] = useState(false);
  const [switchError, setSwitchError] = useState(false);
  const stillHere = useDiaryScope('accepting:' + user?.id);
  const application = useQuery({
    queryKey: ['professional-summary', user?.id], enabled: canCoach, retry: false, gcTime: 0,
    queryFn: async () => {
      const { specialties, certificateTitle } = await trainerApplicationApi.getCurrentApplication();
      return { specialties, certificateTitle };
    },
  });
  const needsPersonalProfile = hasTrainerProfile && !user?.capabilities?.hasStudentProfile;
  const editProfile = () => {
    setEditing(true);
  };
  const canCrossActivateTrainer = Boolean(user?.capabilities?.hasStudentProfile) && !hasTrainerProfile;

  const profile = useQuery({
    queryKey: ['personal-profile', user?.id],
    queryFn: () => studentProfileApi.getMyStudentProfile(),
    enabled: !!user?.id && !needsPersonalProfile,
    retry: shouldRetryQuery,
  });
  const goal = useQuery({
    queryKey: ['personal-current-goal', user?.id],
    queryFn: () => fitnessGoalApi.getCurrentGoal(),
    enabled: !!user?.id && !needsPersonalProfile && !canCoach,
    retry: shouldRetryQuery,
  });
  const socialLinksQuery = useQuery({
    queryKey: ['personal-social-links', user?.id],
    queryFn: () => socialLinksApi.getMySocialLinks(),
    enabled: !!user?.id,
    retry: shouldRetryQuery,
  });
  const trainerProfileQuery = useQuery({
    queryKey: ['personal-trainer-profile', user?.id],
    queryFn: () => trainerProfileApi.getMyTrainerProfile(),
    enabled: !!user?.id && hasTrainerProfile,
    retry: shouldRetryQuery,
  });

  const refetchProfile = profile.refetch;
  const refetchGoal = goal.refetch;
  const refetchSocial = socialLinksQuery.refetch;
  const refetchTrainer = trainerProfileQuery.refetch;

  useFocusEffect(
    useCallback(() => {
      if (!needsPersonalProfile) {
        void refetchProfile();
        if (!canCoach) void refetchGoal();
      }
      void refetchSocial();
      if (hasTrainerProfile) {
        void refetchTrainer();
      }
      setAvatarTick(t => t + 1);
    }, [needsPersonalProfile, canCoach, refetchProfile, refetchGoal, refetchSocial, refetchTrainer, hasTrainerProfile]),
  );

  useEffect(() => {
    if (!tabShell) return;
    if (editing) tabShell.acquireSwipeLock('personal-editor');
    else tabShell.releaseSwipeLock('personal-editor');
    return () => tabShell.releaseSwipeLock('personal-editor');
  }, [tabShell, editing]);

  const avatarMediaId = user?.avatarMediaId ?? null;
  useEffect(() => {
    if (user?.id && user.avatarMediaId === undefined) {
      void refreshUser().catch(() => {});
    }
  }, [user?.id, user?.avatarMediaId, refreshUser]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const clearCurrent = () => {
      if (avatarUriRef.current) {
        releaseAvatarUri(avatarUriRef.current);
        avatarUriRef.current = null;
      }
      setAvatarUri(null);
    };

    if (!user?.id || !avatarMediaId) {
      clearCurrent();
      return () => {
        active = false;
        controller.abort();
      };
    }

    void userAvatarApi
      .loadOwnAvatarUri(avatarMediaId, () => active, controller.signal)
      .then(nextUri => {
        if (!active) {
          releaseAvatarUri(nextUri);
          return;
        }
        const prev = avatarUriRef.current;
        avatarUriRef.current = nextUri;
        setAvatarUri(nextUri);
        if (prev && prev !== nextUri) {
          releaseAvatarUri(prev);
        }
      })
      .catch(() => {
        if (active) {
          clearCurrent();
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [user?.id, avatarMediaId, avatarTick]);

  useEffect(() => {
    return () => {
      if (avatarUriRef.current) {
        releaseAvatarUri(avatarUriRef.current);
        avatarUriRef.current = null;
      }
    };
  }, []);

  const name = user?.displayName ?? '';
  const missingGoal = goal.error instanceof ApiError && goal.error.status === 404;
  const resolvedBottomInset = tabShell?.hostedInTabs ? STUDENT_BOTTOM_NAV_CLEARANCE : contentBottomInset;

  const socialData: UserSocialLinksResponse = {
    version: typeof socialLinksQuery.data?.version === 'number' ? socialLinksQuery.data.version : 0,
    zaloUrl: typeof socialLinksQuery.data?.zaloUrl === 'string' ? socialLinksQuery.data.zaloUrl : null,
    facebookUrl: typeof socialLinksQuery.data?.facebookUrl === 'string' ? socialLinksQuery.data.facebookUrl : null,
    instagramUrl: typeof socialLinksQuery.data?.instagramUrl === 'string' ? socialLinksQuery.data.instagramUrl : null,
    updatedAt: typeof socialLinksQuery.data?.updatedAt === 'string' ? socialLinksQuery.data.updatedAt : null,
  };

  const openSocialLink = async (platform: SocialPlatform, rawUrl: string | null) => {
    setSocialNotice(null);
    if (!rawUrl || !isValidSocialUrl(rawUrl, platform)) return;
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.open(rawUrl, '_blank', 'noopener,noreferrer');
        return;
      }
      await Linking.openURL(rawUrl);
    } catch {
      setSocialNotice(`Không thể mở liên kết ${SOCIAL_LABELS[platform]}.`);
    }
  };

  const socialItems: { platform: SocialPlatform; url: string | null }[] = [
    { platform: 'zalo', url: socialData.zaloUrl },
    { platform: 'facebook', url: socialData.facebookUrl },
    { platform: 'instagram', url: socialData.instagramUrl },
  ];

  const trainerCopy = trainerEntryCopy(
    hasTrainerProfile,
    canCoach,
    trainerProfileQuery.data?.verificationStatus,
    trainerProfileQuery.data?.activityStatus,
  );

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <ScrollView
        testID="student-personal-screen"
        scrollEnabled={!rulerScrollLocked}
        contentContainerStyle={[styles.content, { paddingBottom: resolvedBottomInset + spacing.xl }]}
      >
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>Cá nhân</Text>
          <Pressable
            testID="personal-edit"
            accessibilityRole="button"
            accessibilityLabel="Chỉnh sửa hồ sơ"
            disabled={!needsPersonalProfile && (!profile.data || profile.isError)}
            onPress={editProfile}
            style={({ pressed }) => [
              styles.editButton,
              pressed && { backgroundColor: '#F4F1FF' },
              !needsPersonalProfile && (!profile.data || profile.isError) && { opacity: 0.5 },
            ]}
          >
            <EditPencilIcon color={palette.primary} size={17} />
            <Text style={styles.editButtonText}>Chỉnh sửa</Text>
          </Pressable>
        </View>

        <View style={styles.heroCard}>
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Svg width="100%" height="100%">
              <Defs>
                <SvgLinearGradient id="studentHeroGrad" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor="#F1EBFF" />
                  <Stop offset="0.85" stopColor="#FFFFFF" />
                  <Stop offset="1" stopColor="#FFFFFF" />
                </SvgLinearGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill="url(#studentHeroGrad)" />
            </Svg>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={canCoach ? 'Ảnh đại diện huấn luyện viên. Chạm để chỉnh sửa hồ sơ.' : 'Ảnh đại diện học viên. Chạm để chỉnh sửa hồ sơ.'}
            disabled={!needsPersonalProfile && (!profile.data || profile.isError)}
            onPress={editProfile}
            style={[styles.avatar, canCoach && { borderWidth: 0 }]}
          >
            {avatarUri ? (
              <Image source={{ uri: avatarUri }} style={styles.avatarImage} resizeMode="cover" accessibilityLabel={canCoach ? "Ảnh đại diện huấn luyện viên" : "Ảnh đại diện học viên"} />
            ) : (
              <Text style={styles.initials}>{personalInitials(name)}</Text>
            )}
            {canCoach ? <CoachRing size={98} /> : null}
          </Pressable>

          <Text style={styles.name}>{name || 'Chưa cập nhật tên'}</Text>
          {!needsPersonalProfile ? <Text style={styles.gender}>
            {!profile.isError && profile.data?.gender
              ? genderLabels[profile.data.gender] ?? 'Chưa cập nhật giới tính'
              : 'Chưa cập nhật giới tính'}
          </Text> : null}
          <Text style={styles.roleLabel}>{canCoach ? 'Huấn luyện viên' : 'Học viên'}</Text>

          <View style={styles.socialsRow}>
            {socialItems.map(({ platform, url }) => {
              const title = SOCIAL_LABELS[platform];
              const configured = Boolean(url && isValidSocialUrl(url, platform));
              return (
                <Pressable
                  key={platform}
                  testID={`personal-social-${platform}`}
                  accessibilityRole={configured ? 'link' : 'button'}
                  accessibilityLabel={configured ? `Mở ${title} của bạn` : `Chưa thêm liên kết ${title}`}
                  accessibilityState={{ disabled: !configured }}
                  disabled={!configured}
                  onPress={() => { void openSocialLink(platform, url); }}
                  style={({ pressed }) => [
                    styles.socialButton,
                    !configured && styles.socialButtonDisabled,
                    configured && pressed && styles.socialButtonPressed,
                  ]}
                >
                  <SocialPlatformIcon platform={platform} color="#1877F2" size={27} />
                </Pressable>
              );
            })}
          </View>
          {socialNotice ? (
            <Text accessibilityRole="alert" style={styles.socialNotice}>{socialNotice}</Text>
          ) : null}
        </View>

        {needsPersonalProfile ? (
          <Pressable accessibilityRole="button" testID="complete-personal-profile" onPress={() => router.push('/(onboarding)/student')} style={[styles.goalCard, styles.goalHeading]}>
            <Text style={styles.coachHeading}>Hoàn thiện hồ sơ cá nhân</Text><AppIcon name="chevron" color={palette.primary} />
          </Pressable>
        ) : profile.isPending ? (
          <View style={styles.loadingState}>
            <ActivityIndicator accessibilityLabel="Đang tải hồ sơ" color={palette.primary} />
          </View>
        ) : profile.isError ? (
          <View accessibilityRole="alert" style={styles.errorCard}>
            <Text style={styles.errorText}>Không tải được hồ sơ.</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Thử lại hồ sơ"
              onPress={() => { void profile.refetch(); }}
              style={styles.retryButton}
            >
              <Text style={styles.retryButtonText}>Thử lại hồ sơ</Text>
            </Pressable>
          </View>
        ) : profile.data ? (
          <View style={styles.facts}>
            <View style={styles.fact}>
              <Text style={styles.factLabel}>Ngày sinh</Text>
              <Text style={styles.factValue}>
                {profile.data.dateOfBirth?.split('-').reverse().join('/') ?? 'Chưa cập nhật'}
              </Text>
            </View>
            <View style={styles.fact}>
              <Text style={styles.factLabel}>Kinh nghiệm tập luyện</Text>
              <Text testID="personal-experience" style={styles.factValue}>
                {profile.data.trainingExperienceMonths === null
                  ? 'Chưa cập nhật'
                  : `${profile.data.trainingExperienceMonths} tháng`}
              </Text>
            </View>
          </View>
        ) : null}

        {!needsPersonalProfile && !hasTrainerProfile ? <Pressable
          testID="personal-goals"
          accessibilityRole="button"
          accessibilityLabel={goal.isError && !missingGoal ? 'Thử lại mục tiêu' : 'Mục tiêu thể chất. Chạm để quản lý mục tiêu và phiên bản.'}
          onPress={() => goal.isError && !missingGoal ? void goal.refetch() : router.push('/goals' as never)}
          style={({ pressed }) => [styles.goalCard, pressed && { borderColor: '#D6CBEF' }]}
        >
          <View style={styles.goalHeading}>
            <View style={styles.goalSymbol} accessible={false} aria-hidden>
              <Text style={styles.goalSymbolText}>◎</Text>
            </View>
            <Text style={styles.goalTitle}>Mục tiêu thể chất</Text>
            <Text style={styles.goalChevron} accessible={false} aria-hidden>›</Text>
          </View>
          {goal.isPending ? (
            <ActivityIndicator color={palette.primary} style={{ alignSelf: 'flex-start' }} />
          ) : goal.isError && !missingGoal ? (
            <View accessibilityRole="alert" style={styles.goalErrorRow}>
              <Text style={styles.errorText}>Chưa tải được mục tiêu.</Text>
              <Text style={styles.retryButtonText}>Thử lại mục tiêu</Text>
            </View>
          ) : (
            <Text style={styles.goalBody}>
              {goal.data?.title
                ? `${goal.data.title}${goal.data.status === 'PAUSED' ? ' · Đang tạm dừng' : ''}`
                : 'Chưa có mục tiêu. Chạm để thêm mục tiêu của bạn.'}
            </Text>
          )}
        </Pressable> : null}

        {!needsPersonalProfile ? <BodyMap onGestureLockChange={setRulerScrollLocked} /> : null}
        {canCoach && trainerProfileQuery.data && !trainerProfileQuery.isError ? <View style={[styles.goalCard, {gap: 12}]}>
          <Text style={styles.coachHeading}>Thông tin huấn luyện</Text>
          {[
            ['Chuyên môn', application.data?.specialties],
            ['Kinh nghiệm', trainerProfileQuery.data.yearsExperience != null ? trainerProfileQuery.data.yearsExperience + ' năm' : null],
            ['Giới thiệu', trainerProfileQuery.data.bio],
            ['Chứng chỉ', application.data?.certificateTitle],
          ].map(([label, value]) => value ? <View key={label} style={{gap: 4}}>
            <Text style={styles.coachLabel}>{label}</Text>
            <Text style={styles.coachBody}>{value}</Text>
          </View> : null)}
          <View style={styles.goalHeading}><Text style={[styles.coachLabel, { flex: 1 }]}>Nhận học viên mới</Text>
            <Switch thumbColor={colors.neutral[0]} ios_backgroundColor={palette.border}
              {...(Platform.OS === 'web' ? { activeThumbColor: colors.neutral[0], activeTrackColor: palette.primary } : {})}
              style={{ opacity: switchBusy || !trainerProfileQuery.data.coachingEligibility?.eligible ? 0.45 : 1 }}
              trackColor={{true: palette.primary, false: palette.border}} accessibilityLabel="Nhận học viên mới" disabled={switchBusy || !trainerProfileQuery.data.coachingEligibility?.eligible}
              value={trainerProfileQuery.data.acceptingStudents} onValueChange={async acceptingStudents => {
                if (switchBusy || !stillHere()) return;
                setSwitchBusy(true); setSwitchError(false);
                try {
                  await trainerProfileApi.updateMyTrainerProfile({ acceptingStudents });
                  if (stillHere()) await refetchTrainer({ throwOnError: true });
                } catch { if (stillHere()) setSwitchError(true); }
                finally { if (stillHere()) setSwitchBusy(false); }
              }} />
          </View>
          {switchError ? <Text accessibilityRole="alert" style={styles.errorText}>Chưa cập nhật được. Vui lòng thử lại.</Text> : null}
        </View> : null}
        {(sessionCapability ?? activeCapability) === 'STUDENT' && user?.capabilities?.hasStudentProfile ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Huấn luyện viên của tôi" testID="personal-coaching"
            onPress={() => router.push('/coaching' as never)}
            style={({ pressed }) => [styles.coachEntryCard, pressed && { opacity: 0.9 }]}>
            <View style={styles.coachEntryIconBox}><AppIcon name="coaching" color={palette.primary} /></View>
            <View style={styles.coachEntryText}>
              <Text style={styles.coachEntryTitle}>Huấn luyện viên của tôi</Text>
              <Text style={styles.coachEntryCaption}>Lời mời, quan hệ hiện tại và lịch sử</Text>
            </View>
            <AppIcon name="chevron" color={palette.primary} />
          </Pressable>
        ) : null}
        {canCrossActivateTrainer || hasTrainerProfile ? (
          <Pressable
            testID={canCrossActivateTrainer ? 'personal-activate-trainer' : 'personal-trainer-application'}
            accessibilityRole="button"
            accessibilityLabel={`${canCoach ? 'Trạng thái huấn luyện' : trainerCopy.title}. ${trainerCopy.caption}`}
            onPress={() => {
              const verificationStatus = trainerProfileQuery.data?.verificationStatus;
              const openTrainerManage =
                canCoach ||
                verificationStatus === 'VERIFIED' ||
                verificationStatus === 'SUSPENDED';
              router.push((openTrainerManage ? '/trainer-profile' : '/coach-application') as never);
            }}
            style={({ pressed }) => [styles.coachEntryCard, pressed && { opacity: 0.9 }]}
          >
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Svg width="100%" height="100%">
                <Defs>
                  <SvgLinearGradient id="coachEntryGrad" x1="0" y1="0" x2="1" y2="0.4">
                    <Stop offset="0" stopColor="#EEE6FB" />
                    <Stop offset="1" stopColor="#FAF7FF" />
                  </SvgLinearGradient>
                </Defs>
                <Rect x="0" y="0" width="100%" height="100%" fill="url(#coachEntryGrad)" />
              </Svg>
            </View>
            <View style={styles.coachEntryIconBox} accessible={false} aria-hidden>
              <Text style={styles.coachEntrySparkle}>✧</Text>
            </View>
            <View style={styles.coachEntryText}>
              <Text style={styles.coachEntryTitle}>{canCoach ? 'Trạng thái huấn luyện' : trainerCopy.title}</Text>
              <Text style={styles.coachEntryCaption}>{trainerCopy.caption}</Text>
            </View>
            <AppIcon name="chevron" color={palette.primary} />
          </Pressable>
        ) : null}

        <StudentLogoutAction isDark={false} />
      </ScrollView>

      {editing && (needsPersonalProfile || profile.data) && user ? (
        <PersonalEditor
          hideGoals={hasTrainerProfile}
          professional={canCoach ? trainerProfileQuery.data : undefined}
          name={name}
          profile={needsPersonalProfile ? undefined : profile.data}
          socialLinks={socialData}
          currentAvatarUri={avatarUri}
          hasExistingAvatar={Boolean(avatarMediaId)}
          actorId={user.id}
          onClose={() => setEditing(false)}
          onOpenDetails={() => {
            setEditing(false);
            router.push('/profile/details' as never);
          }}
          onOpenGoals={() => {
            setEditing(false);
            router.push('/goals' as never);
          }}
          onSaved={async () => {
            await Promise.all([
              ...(needsPersonalProfile ? [] : [profile.refetch({ throwOnError: true })]),
              socialLinksQuery.refetch(),
              ...(canCoach ? [refetchTrainer({ throwOnError: true })] : []),
              refreshUser(),
            ]);
            setAvatarTick(t => t + 1);
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.canvas },
  content: {
    width: '100%',
    maxWidth: layout.prototypeContentMaxWidth,
    alignSelf: 'center',
    paddingHorizontal: layout.prototypeScreenPadding,
    paddingTop: 14,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
  },
  title: {
    ...typography.h1,
    fontSize: 29,
    lineHeight: 35,
    letterSpacing: -1,
    color: palette.textPrimary,
    flexShrink: 1,
  },
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#E2D9F6',
    borderRadius: 12,
    backgroundColor: colors.neutral[0],
  },
  editButtonText: {
    ...typography.label,
    fontSize: 13,
    fontWeight: '600',
    color: palette.primary,
  },
  heroCard: {
    borderRadius: 23,
    borderWidth: 1,
    borderColor: palette.border,
    overflow: 'hidden',
    paddingTop: 27,
    paddingBottom: 22,
    paddingHorizontal: 20,
    marginBottom: 19,
    alignItems: 'center',
    backgroundColor: colors.neutral[0],
  },
  avatar: {
    width: 98,
    height: 98,
    borderRadius: 49,
    borderWidth: 5,
    borderColor: colors.neutral[0],
    backgroundColor: '#DCD0F7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 15,
    overflow: 'hidden',
    shadowColor: '#7055DB',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 3,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  initials: {
    ...typography.h1,
    fontSize: 30,
    fontWeight: '700',
    color: '#6B50AD',
  },
  name: {
    ...typography.h2,
    fontSize: 26,
    lineHeight: 32,
    color: palette.textPrimary,
    textAlign: 'center',
    marginBottom: 4,
  },
  gender: {
    ...typography.bodySmall,
    fontSize: 13,
    color: '#A69AB2',
    marginBottom: 5,
    textAlign: 'center',
  },
  roleLabel: {
    ...typography.bodySmall,
    fontSize: 14,
    color: palette.textSecondary,
    textAlign: 'center',
  },
  socialsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
    marginTop: 18,
  },
  socialButton: {
    width: 48,
    height: 48,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#E4E8F5',
    backgroundColor: '#F4F7FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  socialButtonPressed: {
    backgroundColor: '#E8EEFF',
    borderColor: '#B5C6F1',
  },
  socialButtonDisabled: {
    opacity: 0.4,
  },
  socialNotice: {
    ...typography.caption,
    color: palette.dangerText,
    marginTop: 6,
    textAlign: 'center',
  },
  loadingState: {
    paddingVertical: 18,
    alignItems: 'center',
  },
  errorCard: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#F2CDD3',
    backgroundColor: '#FFF3F4',
    gap: 10,
    marginBottom: 19,
  },
  retryButton: {
    alignSelf: 'flex-start',
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2D9F6',
    backgroundColor: colors.neutral[0],
    justifyContent: 'center',
  },
  retryButtonText: {
    ...typography.label,
    fontSize: 13,
    color: palette.primary,
  },
  coachHeading: { ...typography.label, fontSize: 16, fontWeight: '600', color: palette.textPrimary },
  coachLabel: { ...typography.label, fontSize: 14, fontWeight: '500', color: palette.textPrimary },
  coachBody: { ...typography.bodySmall, fontSize: 14, lineHeight: 21, fontWeight: '400', textAlign: 'left', color: palette.textSecondary },
  facts: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 19,
  },
  fact: {
    flex: 1,
    paddingVertical: 18,
    paddingHorizontal: 10,
    backgroundColor: colors.neutral[0],
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  factLabel: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '400',
    color: palette.textSecondary,
    marginBottom: 6,
    textAlign: 'center',
  },
  factValue: {
    ...typography.label,
    fontSize: 17,
    fontWeight: '700',
    color: palette.textPrimary,
    textAlign: 'center',
  },
  goalCard: {
    backgroundColor: colors.neutral[0],
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 20,
    padding: 20,
    marginBottom: 13,
  },
  goalHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 12,
  },
  goalSymbol: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: palette.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goalSymbolText: {
    fontSize: 16,
    color: palette.primary,
  },
  goalTitle: {
    ...typography.h3,
    fontSize: 17,
    fontWeight: '700',
    color: palette.textPrimary,
    flex: 1,
  },
  goalChevron: {
    fontSize: 22,
    lineHeight: 24,
    color: '#9785BC',
  },
  goalBody: {
    ...typography.body,
    fontSize: 15,
    lineHeight: 27,
    color: '#756C86',
  },
  goalErrorRow: {
    gap: 8,
  },
  coachEntryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    width: '100%',
    minHeight: 74,
    padding: 17,
    marginTop: 24,
    borderWidth: 1,
    borderColor: '#E2D6F4',
    borderRadius: 17,
    overflow: 'hidden',
    backgroundColor: '#FAF7FF',
  },
  coachEntryIconBox: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: 'rgba(255, 255, 255, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coachEntrySparkle: {
    fontSize: 24,
    color: palette.primary,
  },
  coachEntryText: {
    flex: 1,
  },
  coachEntryTitle: {
    ...typography.label,
    fontSize: 14,
    fontWeight: '700',
    color: palette.primary,
  },
  coachEntryCaption: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '400',
    color: '#A18CB5',
    marginTop: 5,
  },
  coachEntryArrow: {
    fontSize: 22,
    color: palette.primary,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(37, 32, 56, 0.5)',
  },
  modalLayout: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
  },
  modal: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '90%',
    backgroundColor: colors.neutral[0],
    borderRadius: 26,
    overflow: 'hidden',
    flexShrink: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
    backgroundColor: colors.neutral[0],
  },
  modalTitle: {
    ...typography.h2,
    fontSize: 22,
    color: palette.textPrimary,
  },
  closeCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F5F4F8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeGlyph: {
    fontSize: 22,
    lineHeight: 24,
    color: '#746E82',
  },
  form: {
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 24,
  },
  editAvatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
    marginBottom: 16,
  },
  editAvatarCircle: {
    width: 70,
    height: 70,
    borderRadius: 35,
    borderWidth: 5,
    borderColor: colors.neutral[0],
    backgroundColor: '#DCD0F7',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
    shadowColor: '#7055DB',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 2,
  },
  editAvatarInitials: {
    ...typography.h2,
    fontSize: 22,
    color: '#6B50AD',
  },
  editAvatarControls: {
    flex: 1,
    gap: 5,
  },
  editAvatarButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  avatarPickButton: {
    borderWidth: 1,
    borderColor: '#E4DCF5',
    backgroundColor: palette.brandSoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 38,
    borderRadius: 9,
    justifyContent: 'center',
  },
  avatarPickText: {
    ...typography.label,
    fontSize: 13,
    fontWeight: '600',
    color: palette.primary,
  },
  avatarRemoveButton: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    minHeight: 36,
    justifyContent: 'center',
  },
  avatarRemoveText: {
    ...typography.caption,
    fontSize: 12,
    color: '#CD3F53',
    fontWeight: '600',
  },
  avatarCaption: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '400',
    color: palette.textSecondary,
  },
  fieldLabel: {
    ...typography.label,
    fontSize: 13,
    fontWeight: '600',
    color: palette.textPrimary,
    marginTop: 13,
    marginBottom: 5,
  },
  bioInput: { minHeight: 120, textAlign: 'left', fontWeight: '400' },
  input: {
    ...typography.body,
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#E3E0EA',
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 10,
    backgroundColor: colors.neutral[0],
    color: palette.textPrimary,
    fontSize: 15,
  },
  genderChoices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  genderChoice: {
    minHeight: 42,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#E3E0EA',
    borderRadius: 10,
    backgroundColor: colors.neutral[0],
  },
  genderChoiceText: {
    ...typography.bodySmall,
    fontSize: 13,
    color: palette.textSecondary,
  },
  goalInfoBox: {
    marginTop: 14,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FAF8FD',
    borderWidth: 1,
    borderColor: palette.border,
    gap: 8,
  },
  goalInfoText: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '400',
    lineHeight: 18,
    color: palette.textSecondary,
  },
  contextualLinks: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  contextLink: {
    minHeight: 36,
    justifyContent: 'center',
  },
  contextLinkText: {
    ...typography.label,
    fontSize: 13,
    color: palette.primary,
  },
  socialFormCaption: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '600',
    color: palette.textSecondary,
    letterSpacing: 0.4,
    marginTop: 19,
    marginBottom: 4,
  },
  errorBanner: {
    backgroundColor: '#FFF1F3',
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 10,
    marginTop: 14,
  },
  errorText: {
    ...typography.bodySmall,
    fontSize: 13,
    color: '#BC3B50',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 24,
  },
  cancelButton: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#E4DFEC',
    borderRadius: 12,
    padding: 12,
    backgroundColor: colors.neutral[0],
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButtonText: {
    ...typography.label,
    fontSize: 15,
    fontWeight: '600',
    color: palette.textSecondary,
  },
  saveButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    padding: 12,
    backgroundColor: palette.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonText: {
    ...typography.label,
    fontSize: 15,
    fontWeight: '600',
    color: colors.neutral[0],
  },
});
