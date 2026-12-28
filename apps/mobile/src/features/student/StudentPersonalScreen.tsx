import { useMotion } from '@/design-system/feedback';
import { ChangeCue } from '@/design-system/ChangeCue';
import { nightColor } from '@/design-system/nightPalette';
import { SafeAreaView, ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from '@/design-system/surfaces';
import { useAppearance } from '@/design-system/appearance';
import { AppearanceControls } from '@/design-system/AppearanceControls';
import { AppIcon } from '@/design-system/components/AppIcon';
import { activeCoach, CoachProfileEntry } from './CoachProfileEntry';
import { CoachRing } from '@/features/chat/CoachRing';
import { trainerApplicationApi } from '@/services/trainerApplicationApi';
import type { TrainerProfileResponse } from '@/types/trainer';
import { WelcomeIcon } from './WelcomeArt';
import { periodError, splitPeriod, totalMonths, TrainingPeriodFields } from './TrainingPeriodFields';
import { Reveal } from '@/features/chat/MotionSurface';
import { experienceLabels, genderLabels, genderOptions } from '@/localization/displayLabels';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { Animated, Easing, Switch, Image, Platform, StyleSheet } from 'react-native';

import { useFocusEffect, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import * as Picker from 'expo-image-picker';
import Svg, { Defs, LinearGradient as SvgLinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { useTabCommands } from '@/features/daily-diary/StudentTabShellContext';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { DateInputField } from '@/components/ui/DateInputField';
import { getTodayDateOnly } from '@/features/shared/dateInputUtils';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { studentProfileApi } from '@/services/studentProfileApi';
import { trainerProfileApi } from '@/services/trainerProfileApi';
import {
  ALLOWED_AVATAR_MIMES,
  MAX_AVATAR_BYTES,
  releaseAvatarUri,
  userAvatarApi,
} from '@/services/userProfileMediaApi';
import { shouldRetryQuery } from '@/services/queryClient';
import { StudentProfileResponse } from '@/types/student';
import { BodyMap } from '@/features/measurements/BodyMap';
import { ExperienceCard } from '@/features/experience/ExperienceCard';
import { EditPencilIcon } from './SocialContactIcons';
import {
  createPersonalSaveIntent,
  executePersonalSave,
  isDefinitiveProfileFailure,
  personalDraft,
  personalInitials,
  PersonalSaveIntent,
  validatePersonalDraft,
} from './personalProfileData';

type AvatarDraft =
  | { kind: 'unchanged' }
  | { kind: 'remove' }
  | { kind: 'replace'; uri: string; name: string; mime: string; file?: Blob; sizeBytes?: number };

interface CombinedSaveOperation {
  profileIntent: PersonalSaveIntent;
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
  currentAvatarUri,
  hasExistingAvatar,
  actorId,
  onClose,
  onSaved,
  professional,
  section,
}: {
  name: string;
  profile?: StudentProfileResponse;
  currentAvatarUri: string | null;
  hasExistingAvatar: boolean;
  actorId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
  professional?: TrainerProfileResponse;
  section: 'profile' | 'coach';
}) {
  const { dark: appearanceDark } = useAppearance();
  const { refreshUser } = useAuth();
  const [bioHeight, setBioHeight] = useState(120);
  const [bio, setBio] = useState(professional?.bio ?? '');
  const [years, setYears] = useState(professional?.yearsExperience?.toString() ?? '');
  const [fields, setFields] = useState(() => personalDraft(name, profile));
  const [initialPeriod] = useState(() => splitPeriod(profile?.trainingExperienceMonths));
  const [period, setPeriod] = useState(initialPeriod);
  const changedPeriod = period.years !== initialPeriod.years || period.months !== initialPeriod.months;
  const duration = totalMonths(period.years, period.months);
  const draft = changedPeriod ? { ...fields, months: duration?.toString() ?? '' } : fields;
  const [avatarMenu, setAvatarMenu] = useState(false);
  const nameInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [avatarDraft, setAvatarDraft] = useState<AvatarDraft>({ kind: 'unchanged' });
  const [pickingAvatar, setPickingAvatar] = useState(false);
  const [baselineName, setBaselineName] = useState(name);
  const [baselineProfile, setBaselineProfile] = useState(profile);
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
    if (section === 'coach' && professional && years && !/^\d{1,2}$/.test(years)) {
      setError('Kiểm tra lại số năm huấn luyện.');
      return;
    }
    const invalidProfile = section === 'profile' && (
      (changedPeriod ? periodError(period.years, period.months) : null) ?? validatePersonalDraft(draft)
    );
    if (invalidProfile) {
      setError(invalidProfile);
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(null);
    attemptedSave.current = true;

    let op = operationRef.current;
    if (!op) {
      const profileIntent = section === 'profile'
        ? createPersonalSaveIntent(draft, baselineName, baselineProfile)
        : { nameDone: true, studentDone: true };
      op = {
        profileIntent,
        avatarAction: avatarDraft,
        professionalDone: section !== 'coach' || !professional || (bio.trim() === (professional.bio ?? '') && years === (professional.yearsExperience?.toString() ?? '')),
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
      const allDone = op.profileIntent.nameDone && op.profileIntent.studentDone && op.avatarDone && op.professionalDone;
      const definitive = isDefinitiveProfileFailure(failure) && !allDone;
      if (definitive) {
        operationRef.current = null;
      }
      setUncertain(!definitive);
      if (definitive) {
        const msg = !op.professionalDone && op.avatarDone && op.profileIntent.studentDone ? 'Chưa lưu được thông tin huấn luyện. Hãy kiểm tra và thử lại.' : null;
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
            <Text accessibilityRole="header" style={styles.modalTitle}>{section === 'coach' ? 'Hồ sơ huấn luyện' : 'Chỉnh sửa hồ sơ'}</Text>
            <Pressable
              accessibilityRole="button"
              testID="personal-cancel"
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
            {section === 'profile' ? <>
              <Reveal y={-5} duration={220} style={styles.editAvatarRow}>
                <ProfileGradient />
                <Pressable testID="personal-avatar-menu" accessibilityRole="button" accessibilityLabel="Ảnh đại diện"
                  accessibilityState={{ expanded: avatarMenu }} disabled={disabled || pickingAvatar}
                  onPress={() => setAvatarMenu(value => !value)}>
                  <View style={styles.editAvatarCircle}>
                    {previewUri ? (
                      <Image source={{ uri: previewUri }} style={styles.avatarImage} resizeMode="cover" accessibilityLabel="Xem trước ảnh đại diện" />
                    ) : <>
                      <ProfileGradient avatar />
                      <Text style={styles.initials}>{personalInitials(draft.name)}</Text>
                    </>}
                  </View>
                  <View style={styles.camera}><AppIcon name="camera" size={16} color={palette.primary} /></View>
                </Pressable>
                <View style={{ flex: 1 }}>
                  <Pressable accessibilityRole="button" accessibilityLabel="Sửa họ và tên" hitSlop={6}
                    style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
                    disabled={disabled} onPress={() => nameInput.current?.focus()}>
                    <Text style={styles.avatarCaption}>Họ và tên</Text>
                    <EditPencilIcon color={palette.primary} size={15} />
                  </Pressable>
                  <TextInput ref={nameInput} testID="personal-name" accessibilityLabel="Họ và tên"
                    style={styles.editName} value={draft.name} maxLength={160} editable={!disabled}
                    onChangeText={value => setFields(previous => ({ ...previous, name: value }))} />
                </View>
              </Reveal>
              {avatarMenu && <Reveal y={-4} duration={160}>
                <View style={styles.editAvatarButtons}>
                  <Pressable testID="personal-avatar-pick" accessibilityRole="button" disabled={disabled || pickingAvatar}
                    onPress={() => { setAvatarMenu(false); void pickAvatar(); }} style={styles.avatarPickButton}>
                    <Text style={styles.avatarPickText}>Thay ảnh đại diện</Text>
                  </Pressable>
                  {canRemoveAvatar && <Pressable testID="personal-avatar-remove" accessibilityRole="button"
                    disabled={disabled || pickingAvatar} onPress={() => { removeAvatarDraft(); setAvatarMenu(false); }}
                    style={styles.avatarRemoveButton}>
                    <Text style={styles.avatarRemoveText}>Xóa ảnh</Text>
                  </Pressable>}
                </View>
                <Text style={styles.avatarCaption}>JPG, PNG, WebP · Tối đa 2 MB</Text>
              </Reveal>}

              {profile ? <>
              <View style={styles.birthRow}>
                <AppIcon name="calendar" color={palette.primary} size={18} />
                <Text style={styles.birthLabel}>Ngày sinh</Text>
                <View style={{ flex: 1, minWidth: 176 }}>
                  <DateInputField isDark={appearanceDark} testID="personal-dob" accessibilityLabel="Ngày sinh"
                    value={draft.dob} onChange={value => setFields(previous => ({ ...previous, dob: value }))}
                    allowClear disabled={disabled} maxDate={getTodayDateOnly()} />
                </View>
              </View>
              <Text style={styles.fieldLabel}>Giới tính</Text>
              <View style={styles.genderChoices}>
                {genderOptions.map(option => (
                  <Pressable
                    key={option.value}
                    accessibilityRole="radio"
                    aria-checked={draft.gender === option.value}
                    accessibilityLabel={`Giới tính: ${option.label}`}
                    accessibilityState={{ selected: draft.gender === option.value, disabled }}
                    disabled={disabled}
                    onPress={() => setFields(previous => ({ ...previous, gender: option.value }))}
                    style={[
                      styles.genderChoice,
                      { flex: option.value === 'PREFER_NOT_TO_SAY' ? 2.4 : 1 },
                      draft.gender === option.value && styles.activeGender,
                    ]}
                  >
                    <Text style={[styles.genderChoiceText, draft.gender === option.value && { color: palette.primary, fontWeight: '600' }]}>
                      {option.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.trainingHeading}>
                <AppIcon name="workout" color={palette.primary} size={18} />
                <Text style={styles.birthLabel}>Trình độ tập luyện</Text>
              </View>
              <View style={styles.levels}>
                {(['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const).map((level, index) => {
                  const selected = draft.level === level;
                  const [backgroundColor, color] = [
                    ['#DAF7EB', '#128166'], ['#E6EFFF', '#396CD9'], ['#FFEEDB', '#CB5A1B'],
                  ][index];
                  return (
                    <Pressable key={level} testID={'personal-level-' + level} accessibilityRole="radio"
                      aria-checked={selected} accessibilityLabel={experienceLabels[level]}
                      accessibilityState={{ selected, disabled }} disabled={disabled}
                      onPress={() => {
                        if (level !== 'BEGINNER' && duration === 0) setPeriod(splitPeriod(null));
                        setFields(previous => ({ ...previous, level }));
                      }}
                      style={({pressed}) => [styles.level, selected && styles.activeLevel, pressed && styles.pressed]}>
                      <View style={[styles.levelIcon, { backgroundColor }]}><WelcomeIcon name={level} color={color} /></View>
                      <Text style={[styles.levelText, selected && { color: palette.primary }]}>{experienceLabels[level]}</Text>
                      {selected && <Reveal y={3} duration={160} style={styles.tick}>
                        <AppIcon name="check" size={12} color="#FFFFFF" />
                      </Reveal>}
                    </Pressable>
                  );
                })}
              </View>
              <TrainingPeriodFields editing years={period.years} trainingExperienceMonths={period.months}
                isSubmitting={disabled} changePeriod={(nextYears, nextMonths) => {
                  setPeriod({ years: nextYears, months: nextMonths });
                  if (totalMonths(nextYears, nextMonths) === 0) {
                    setFields(previous => ({ ...previous, level: 'BEGINNER' }));
                  }
                  setError(null);
                }} />
              </> : null}
            </> : null}
            {professional && section === 'coach' ? <>
              <Text style={styles.fieldLabel}>Kinh nghiệm huấn luyện (năm)</Text>
              <TextInput accessibilityLabel="Số năm huấn luyện" keyboardType="number-pad" value={years} editable={!disabled} style={styles.input} onChangeText={setYears} />
              <Text style={styles.fieldLabel}>Giới thiệu nghề nghiệp</Text>
              <TextInput accessibilityLabel="Giới thiệu nghề nghiệp" multiline scrollEnabled={false} textAlignVertical="top"
                value={bio} editable={!disabled} style={[styles.input, styles.bioInput, { height: bioHeight }]}
                onContentSizeChange={({ nativeEvent }) => setBioHeight(Math.max(120, Math.ceil(nativeEvent.contentSize.height) + (Platform.OS === 'web' ? 2 : 0)))} onChangeText={setBio} />
            </> : null}
          </ScrollView>
            {error ? (
              <View style={styles.errorBanner}>
                <Text testID="personal-save-error" accessibilityRole="alert" style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <View style={styles.modalActions}>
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
        </View>
      </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

export const StudentPersonalScreen = React.memo(StudentPersonalScreenContent);
function StudentPersonalScreenContent({ contentBottomInset = 0 }: { contentBottomInset?: number }) {
  const { user, refreshUser } = useAuth();
  const router = useRouter();
  const tabShell = useTabCommands();
  const [editing, setEditing] = useState<'profile' | 'coach' | null>(null);
  const [showBio, setShowBio] = useState(false);
  const [longBio, setLongBio] = useState(false);
  const [preview, setPreview] = useState(false);
  const [rulerScrollLocked, setRulerScrollLocked] = useState(false);
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [avatarTick, setAvatarTick] = useState(0);
  const avatarUriRef = useRef<string | null>(null);

  const hasTrainerProfile = Boolean(user?.capabilities?.hasTrainerProfile);
  const permission = Boolean(user?.capabilities?.canCoach);
  const switchLock = useRef(false);
  const [switchBusy, setSwitchBusy] = useState(false);
  const [switchError, setSwitchError] = useState(false);
  const stillHere = useDiaryScope('accepting:' + user?.id);
  const application = useQuery({
    queryKey: ['professional-summary', user?.id], enabled: permission && hasTrainerProfile, retry: false, gcTime: 0,
    queryFn: async () => {
      const { specialties, certificateTitle } = await trainerApplicationApi.getCurrentApplication();
      return { specialties, certificateTitle };
    },
  });
  const needsPersonalProfile = hasTrainerProfile && !user?.capabilities?.hasStudentProfile;
  const editProfile = () => {
    setEditing('profile');
  };
  const canCrossActivateTrainer = Boolean(user?.capabilities?.hasStudentProfile) && !hasTrainerProfile;

  const profile = useQuery({
    queryKey: ['personal-profile', user?.id],
    queryFn: () => studentProfileApi.getMyStudentProfile(),
    enabled: !!user?.id && !needsPersonalProfile,
    retry: shouldRetryQuery,
  });
  const trainerProfileQuery = useQuery({
    queryKey: ['personal-trainer-profile', user?.id],
    queryFn: () => trainerProfileApi.getMyTrainerProfile(),
    enabled: !!user?.id && hasTrainerProfile,
    retry: shouldRetryQuery,
  });

  const refetchProfile = profile.refetch;
  const refetchTrainer = trainerProfileQuery.refetch;

  useFocusEffect(
    useCallback(() => {
      if (!needsPersonalProfile) {
        void refetchProfile();
      }
      if (hasTrainerProfile) {
        void refetchTrainer();
      }
      setAvatarTick(t => t + 1);
    }, [needsPersonalProfile, refetchProfile, refetchTrainer, hasTrainerProfile]),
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
  const resolvedBottomInset = tabShell?.hostedInTabs ? STUDENT_BOTTOM_NAV_CLEARANCE : contentBottomInset;

  const personal = profile.isError || needsPersonalProfile ? undefined : profile.data;
  const birthday = personal?.dateOfBirth;
  const today = getTodayDateOnly(user?.timezone);
  const age = birthday && birthday <= today
    ? Number(today.slice(0, 4)) - Number(birthday.slice(0, 4)) - Number(today.slice(5) < birthday.slice(5))
    : null;
  const months = personal?.trainingExperienceMonths;
  const experience = months == null ? null : [
    months >= 12 && Math.floor(months / 12) + ' năm',
    (months % 12 !== 0 || months === 0) && Number((months % 12).toFixed(2)).toLocaleString('vi-VN') + ' tháng',
  ].filter(Boolean).join(' ');
  const bio = trainerProfileQuery.data?.bio;
  const trainer = trainerProfileQuery.data;
  const canCoach = hasTrainerProfile && !trainerProfileQuery.isError && activeCoach(permission, trainer);

  const motion = useMotion();
  const [approval] = useState(() => new Animated.Value(1));
  const baseline = useRef({ id: user?.id, eligible: user?.capabilities?.canCoach === false });
  useEffect(() => {
    if (baseline.current.id !== user?.id) baseline.current = { id: user?.id, eligible: false };
    if (user?.capabilities?.canCoach === false) baseline.current.eligible = true;
    if (!canCoach || !baseline.current.eligible) return;
    baseline.current.eligible = false;
    if (!motion) return;
    approval.setValue(0);
    const run = Animated.timing(approval, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web', isInteraction: false });
    run.start();
    return () => { run.stop(); approval.setValue(1); };
  }, [approval, canCoach, motion, user?.id, user?.capabilities?.canCoach]);

  const demographics = [
    personal?.gender && personal.gender !== 'PREFER_NOT_TO_SAY' && genderLabels[personal.gender],
    age != null && age + ' tuổi',
  ].filter(Boolean).join(' · ');
  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <ScrollView
        testID="student-personal-screen"
        scrollEnabled={!rulerScrollLocked}
        contentContainerStyle={[styles.content, { paddingBottom: resolvedBottomInset + spacing.xl }]}
      >
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>Cá nhân</Text>
          <AppearanceControls onOpenSettings={() => router.push('/settings')} />
        </View>
        <Reveal y={-8} duration={230} style={styles.heroCard}>

          <ProfileGradient />

          <View style={styles.identity}>
          <Pressable accessibilityRole="button" accessibilityLabel={avatarUri ? 'Xem ảnh đại diện' : 'Chỉnh sửa ảnh đại diện'}
            disabled={!avatarUri && !needsPersonalProfile && (!profile.data || profile.isError)}
            onPress={avatarUri ? () => setPreview(true) : editProfile}
            style={({pressed}) => [styles.avatar, canCoach && {borderWidth: 0}, pressed && styles.pressed]}>
            {avatarUri ? (
              <Image source={{ uri: avatarUri }} style={styles.avatarImage} resizeMode="cover" accessibilityLabel={canCoach ? "Ảnh đại diện huấn luyện viên" : "Ảnh đại diện học viên"} />
            ) : (
              <>
                <ProfileGradient avatar />
                <Text style={styles.initials}>{personalInitials(name)}</Text>
              </>
            )}
            {canCoach ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, {transform: [{rotate: approval.interpolate({inputRange:[0,1],outputRange:["-360deg","0deg"]})}]}]}><CoachRing size={76} /></Animated.View> : null}
          </Pressable>

          <View style={{ flex: 1 }}>
            <ChangeCue value={name ?? ''} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={[styles.name, { flexShrink: 1 }]}>{name || 'Chưa cập nhật tên'}</Text>
              {canCoach && <Animated.View accessible accessibilityLabel="Đã xác minh" style={{opacity: approval.interpolate({inputRange: [0, 0.8, 1],outputRange: [0, 0, 1]})}}><AppIcon name="check" color="#265DCF" size={18} /></Animated.View>}
            </ChangeCue>
            <View style={styles.roleRow}>
              <Text style={styles.roleLabel}>{canCoach ? 'Huấn luyện viên' : 'Học viên'}</Text>
              {demographics ? <Text style={styles.meta}>{demographics}</Text> : null}
            </View>
          </View>
          <Pressable testID="personal-edit" accessibilityRole="button" accessibilityLabel="Chỉnh sửa hồ sơ"
            disabled={!needsPersonalProfile && (!profile.data || profile.isError)} onPress={editProfile}
            hitSlop={5} style={({pressed}) => [styles.pencil, styles.heroPencil, pressed && styles.pressed]}>
            <EditPencilIcon color={palette.primary} size={19} />
          </Pressable>
          </View>
          {birthday || experience ? <View style={styles.facts}>
            {birthday ? <View style={styles.fact}><AppIcon name="calendar" color={palette.primary} size={16} />
              <Text style={styles.meta}>{birthday.split('-').reverse().join('/')}</Text></View> : null}
            {experience ? <View style={styles.fact}><AppIcon name="workout" color={palette.primary} size={17} />
              <Text style={styles.meta}>Tập {experience}</Text></View> : null}
          </View> : null}
          {(canCrossActivateTrainer || hasTrainerProfile) && (
            <CoachProfileEntry key={user?.id + ':' + hasTrainerProfile + ':' + canCoach}
              hasProfile={hasTrainerProfile} active={canCoach} profile={trainer}
              error={trainerProfileQuery.isError} retry={() => void refetchTrainer()}>
              {canCoach && trainer && <>
                {application.isError && <Pressable accessibilityRole="button" style={styles.menuRow} onPress={() => void application.refetch()}>
                  <Text style={styles.errorText}>Chưa tải được chuyên môn. Thử lại</Text>
                </Pressable>}
                {!!application.data?.specialties && <View style={styles.coachFact}><AppIcon name="workout" color={palette.primary} size={18} />
                  <Text style={styles.coachLabel}>{application.data.specialties}</Text></View>}
                {trainer.yearsExperience != null && <View style={styles.coachFact}><AppIcon name="calendar" color={palette.primary} size={18} />
                  <Text style={styles.coachLabel}>{trainer.yearsExperience} năm huấn luyện</Text></View>}
                {!!application.data?.certificateTitle && <View style={styles.coachFact}><AppIcon name="coachAward" color={palette.primary} size={18} />
                  <Text style={styles.coachLabel}>{application.data.certificateTitle}</Text></View>}
                {bio ? <View>
                  <Text onTextLayout={event => { if (event.nativeEvent.lines.length > 2) setLongBio(true); }} numberOfLines={showBio ? undefined : 2} style={styles.coachBody}>{bio}</Text>
                  {(longBio || bio.length > 55 || bio.split(/\r?\n/).length > 2) && <Pressable onPress={() => setShowBio(v => !v)} hitSlop={6}>
                    <Text style={styles.editButtonText}>{showBio ? 'Thu gọn' : 'Xem thêm'}</Text>
                  </Pressable>}
                </View> : null}
                <View style={[styles.menuRow, styles.divider]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.coachLabel}>Nhận học viên mới</Text>
                    {switchBusy && <ActivityIndicator color={palette.primary} />}
                  </View>
                  <Switch thumbColor={colors.neutral[0]} ios_backgroundColor={palette.border}
                    {...(Platform.OS === 'web' ? { activeThumbColor: colors.neutral[0], activeTrackColor: palette.primary } : {})}
                    style={{ opacity: switchBusy || !trainer.coachingEligibility?.eligible ? 0.45 : 1 }}
                    trackColor={{true: palette.primary, false: colors.neutral[600]}} accessibilityLabel="Nhận học viên mới" disabled={switchBusy || !trainer.coachingEligibility?.eligible}
                    value={trainer.acceptingStudents} onValueChange={async acceptingStudents => {
                      if (switchLock.current || !stillHere() || !canCoach) return;
                      switchLock.current = true;
                      setSwitchBusy(true); setSwitchError(false);
                      try {
                        await trainerProfileApi.updateMyTrainerProfile({ acceptingStudents });
                        if (stillHere()) await refetchTrainer({ throwOnError: true });
                      } catch { if (stillHere()) setSwitchError(true); }
                      finally { switchLock.current = false; if (stillHere()) setSwitchBusy(false); }
                    }} />
                </View>
                {switchError ? <Text accessibilityRole="alert" style={styles.errorText}>Chưa cập nhật được. Vui lòng thử lại.</Text> : null}
                <Pressable testID="personal-edit-coach" accessibilityRole="button" accessibilityLabel="Sửa hồ sơ huấn luyện"
                  style={({pressed}) => [styles.editCoach, pressed && styles.pressed]} onPress={() => setEditing('coach')}>
                  <AppIcon name="edit" color={palette.primary} size={17} />
                  <Text style={styles.editButtonText}>Chỉnh sửa hồ sơ HLV</Text>
                </Pressable>
              </>}
            </CoachProfileEntry>
          )}
        </Reveal>
        <ExperienceCard />
        {preview && avatarUri ? <Modal visible transparent animationType="fade" onRequestClose={() => setPreview(false)}>
          <Pressable accessibilityRole="button" accessibilityLabel="Đóng ảnh đại diện" style={styles.backdrop} onPress={() => setPreview(false)}>
            <Image source={{uri: avatarUri}} resizeMode="contain" style={styles.avatarImage} />
          </Pressable>
        </Modal> : null}
        {needsPersonalProfile ? (
          <Pressable accessibilityRole="button" testID="complete-personal-profile" onPress={() => router.push('/(onboarding)/student')} style={[styles.profileCard, styles.profileHeading]}>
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
        ) : null}

        {!needsPersonalProfile && <BodyMap onGestureLockChange={setRulerScrollLocked} />}
      </ScrollView>

      {editing && (editing !== 'profile' || needsPersonalProfile || profile.data) && user ? (
        <PersonalEditor
          section={editing}
          professional={canCoach ? trainerProfileQuery.data : undefined}
          name={name}
          profile={needsPersonalProfile ? undefined : profile.data}
          currentAvatarUri={avatarUri}
          hasExistingAvatar={Boolean(avatarMediaId)}
          actorId={user.id}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            if (editing === 'coach') await refetchTrainer({ throwOnError: true });
            else {
              if (!needsPersonalProfile) await profile.refetch({ throwOnError: true });
              setAvatarTick(t => t + 1);
            }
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
    marginBottom: 8,
  },
  title: {
    ...typography.h1,
    fontSize: 29,
    lineHeight: 35,
    letterSpacing: -1,
    color: palette.textPrimary,
    flexShrink: 1,
  },
  identity: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingHorizontal: 15, paddingTop: 18, paddingBottom: 15 },
  heroPencil: { width: 36, height: 36, backgroundColor: '#FFFFFFCC' },
  pressed: { opacity: 0.65, transform: [{scale: 0.94}] },
  pencil: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', alignSelf: 'flex-start', backgroundColor: '#F4F0FF' },
  facts: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16, rowGap: 4,
    marginTop: -10,
    paddingHorizontal: 15, paddingVertical: 13,
  },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  meta: { ...typography.bodySmall, fontSize: 12.5, color: '#4D4267' },
  coachFact: {flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 22},
  editCoach: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: palette.brandSoft, minHeight: 44, borderRadius: 14},
  editButtonText: {
    ...typography.label,
    fontSize: 13,
    fontWeight: '600',
    color: palette.primary,
  },
  heroCard: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E3DAFA',
    overflow: 'hidden',
    marginBottom: 10,
    backgroundColor: '#EAE2FF',
  },
  avatar: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 3,
    borderColor: colors.neutral[0],
    backgroundColor: '#DCD0F7',
    alignItems: 'center',
    justifyContent: 'center',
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
    fontSize: 24,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  name: { ...typography.h2, fontSize: 22, lineHeight: 28, fontWeight: '700', color: '#211844', letterSpacing: -0.85 },
  roleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7, marginTop: 6 },
  roleLabel: {
    ...typography.bodySmall, fontSize: 12, color: '#5831BA', fontWeight: '600',
    paddingHorizontal: 9, paddingVertical: 3, backgroundColor: '#FFFFFFB8', borderRadius: 14, overflow: 'hidden',
  },
  menuRow: { flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: 10, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderColor: palette.border },
  rowText: { ...typography.label, fontSize: 15, flex: 1, color: palette.textPrimary },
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
  coachHeading: { ...typography.label, fontSize: 18, fontWeight: '700', color: palette.textPrimary },
  coachLabel: { flexShrink: 1, ...typography.label, fontSize: 14, fontWeight: '500', color: palette.textPrimary },
  coachBody: { ...typography.bodySmall, fontSize: 14, lineHeight: 21, fontWeight: '400', textAlign: 'left', color: palette.textSecondary },
  profileCard: {
    backgroundColor: colors.neutral[0],
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 20,
    padding: 16,
    marginBottom: 14,
  },
  profileHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 12,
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
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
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
  form: { paddingHorizontal: 16, paddingBottom: 6 },
  editAvatarRow: {
    flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 20,
    overflow: 'hidden', backgroundColor: '#EAE2FF', marginBottom: 8,
  },
  editAvatarCircle: {
    width: 66, height: 66, borderRadius: 33, borderWidth: 3, borderColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  camera: {
    position: 'absolute', right: -2, bottom: 0, backgroundColor: '#FFFFFF', borderRadius: 14,
    width: 27, height: 27, alignItems: 'center', justifyContent: 'center',
  },
  editName: { ...typography.h2, color: '#211844', fontSize: 20, padding: 0, minHeight: 34 },
  birthRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', paddingTop: 6 },
  birthLabel: { ...typography.label, color: palette.textPrimary, fontSize: 14, fontWeight: '600' },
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
  genderChoices: { flexDirection: 'row', backgroundColor: '#F6F5FB', padding: 4, borderRadius: 14 },
  genderChoice: { minHeight: 39, alignItems: 'center', justifyContent: 'center', borderRadius: 11 },
  activeGender: { backgroundColor: '#FFFFFF', elevation: 2, boxShadow: '0 2px 7px #27166E18' },
  genderChoiceText: { ...typography.bodySmall, fontSize: 13, color: palette.textSecondary, textAlign: 'center' },
  trainingHeading: {
    flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16, marginBottom: 10,
    paddingTop: 15, borderTopWidth: 1, borderColor: palette.border,
  },
  levels: { flexDirection: 'row', gap: 7 },
  level: {
    flex: 1, alignItems: 'center', gap: 7, paddingVertical: 11, paddingHorizontal: 2,
    borderRadius: 17, borderWidth: 1, borderColor: palette.border,
  },
  activeLevel: { backgroundColor: palette.brandSoft, borderColor: palette.primary },
  levelIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  levelText: { ...typography.label, fontSize: 13, textAlign: 'center', color: palette.textPrimary },
  tick: {
    position: 'absolute', right: 5, top: 5, width: 16, height: 16, borderRadius: 8,
    backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center',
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
    paddingHorizontal: 18,
    paddingVertical: 14,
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

function ProfileGradient({ avatar = false }: { avatar?: boolean }) {
  const id = 'mist' + React.useId().replace(/[^a-z0-9]/gi, '');
  const { dark } = useAppearance();
  const stops = avatar ? ['#9A76FF', '#6D45DB', '#5437B7'] : ['#D4C5FF', '#F6E8FF', '#C1CFFF'];
  const colors = dark && !avatar ? stops.map(c => nightColor(c, 'gradient')) : stops;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" viewBox="0 0 350 154" preserveAspectRatio="none">
        <Defs>
          <SvgLinearGradient id={id} x1="0%" y1="0%" x2="100%" y2={avatar ? '100%' : '25%'}>
            <Stop offset="0" stopColor={colors[0]} />
            <Stop offset="0.5" stopColor={colors[1]} />
            <Stop offset="1" stopColor={colors[2]} />
          </SvgLinearGradient>
        </Defs>
        <Rect width="350" height="154" fill={`url(#${id})`} />
      </Svg>
      {!avatar && <Svg style={{position: 'absolute', top: 0, right: 0}} width="100%" height={154} viewBox="0 0 350 154" preserveAspectRatio="xMaxYMin meet">
          <Path d="M180 -15 Q233 94 365 78 M212 -14 Q253 82 365 61" stroke="#FFFFFF" strokeOpacity={0.55} fill="none" />
          <Path d="M269 15q1 6 6 6q-5 0-6 6q-1-6-6-6q5 0 6-6 M308 79q1 8 8 8q-7 0-8 8q-1-8-8-8q7 0 8-8" fill="#FFFFFF" />
      </Svg>}
    </View>
  );
}
