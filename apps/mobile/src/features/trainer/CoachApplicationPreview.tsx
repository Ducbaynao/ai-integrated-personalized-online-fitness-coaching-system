import { ChangeCue } from '@/design-system/ChangeCue';
import { useAppearance } from '@/design-system/appearance';
import { SafeAreaView, ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from '@/design-system/surfaces';
import { ApprovalNotice } from './ApprovalNotice';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { Keyboard, Platform, StyleSheet, useWindowDimensions } from 'react-native';

import Svg, { Defs, LinearGradient as SvgLinearGradient, Stop, Rect, Path } from 'react-native-svg';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { studentProfileApi } from '@/services/studentProfileApi';
import { trainerProfileApi } from '@/services/trainerProfileApi';
import { trainerApplicationApi } from '@/services/trainerApplicationApi';
import { ApiError } from '@/types/auth';
import { Gender } from '@/types/student';
import {
  TrainerApplicationResponse,
  TrainerProfileResponse,
} from '@/types/trainer';
import { DatePickerModal } from '@/components/ui/DatePickerModal';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { DraftDiscardSheet, useDraftDiscard } from '@/features/shared/useDraftDiscard';
import {
  formatVietnameseDateDisplay,
  getTodayDateOnly,
} from '@/features/shared/dateInputUtils';
import { formatInstantVietnam } from '@/localization/instantDisplay';
import { apiErrorMessage, genderLabels } from '@/localization/displayLabels';
import {
  buildInitialDraft,
  buildSubmitPayload,
  COACH_APP_MAX_FILE_BYTES,
  formatDocumentSize,
  COACH_APP_GENDERS,
  CoachApplicationFieldName,
  CoachApplicationFormDraft,
  CoachApplicationStep,
  computeApplicationAge,
  findFirstInvalidStep,
  generateSubmissionKey,
  validateCoachApplicationDraft,
  validateCoachApplicationStep,
} from './coachApplicationUtils';
import * as DocumentPicker from 'expo-document-picker';
import type { TrainerDocumentUploadResponse } from '@/types/trainer';

const COACH_PURPLE = '#7055DB';
const COACH_INK = '#252038';
const COACH_MUTED = '#8A7B9E';
const COACH_HINT = '#A18CB5';
const COACH_CARD_BORDER = '#E9E1F2';
const COACH_INPUT_BG = '#FCFAFF';
const COACH_INPUT_BORDER = '#E8E0EF';
const COACH_DISABLED_TEXT = '#806C91';
const COACH_ERROR_BG = '#FFF1F4';
const COACH_ERROR_TEXT = '#B8496A';
const COACH_ERROR_BORDER = '#F2C6D2';

function mapBackendFieldErrors(
  err: ApiError,
): Partial<Record<CoachApplicationFieldName, string>> {
  const mapped: Partial<Record<CoachApplicationFieldName, string>> = {};
  const list = err.errorResponse?.fieldErrors;
  if (!Array.isArray(list)) return mapped;
  for (const item of list) {
    if (!item?.field) continue;
    if (
      item.field === 'fullName' ||
      item.field === 'dateOfBirth' ||
      item.field === 'gender' ||
      item.field === 'contactEmail' ||
      item.field === 'contactPhone' ||
      item.field === 'yearsExperience' ||
      item.field === 'specialties' ||
      item.field === 'bio' ||
      item.field === 'achievements'
    ) {
      mapped[item.field] = 'Vui lòng kiểm tra lại thông tin này.';
    } else if (item.field === 'documentMediaIds' || item.field === 'file') {
      mapped.certificates = 'Vui lòng kiểm tra lại chứng chỉ chuyên môn.';
    }
  }
  return mapped;
}

function ArrowIcon({ direction, color, size = 20 }: { direction: 'left' | 'right'; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {direction === 'left' ? (
        <Path
          d="M15 18l-6-6 6-6"
          stroke={color}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <Path
          d="M9 6l6 6-6 6"
          stroke={color}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </Svg>
  );
}

export function CoachApplicationPreview() {
  const { dark: appearanceDark } = useAppearance();
  const { user, refreshUser } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { width: windowWidth } = useWindowDimensions();
  const isCompactWidth = windowWidth < 350;

  const hasTrainerProfile = Boolean(user?.capabilities?.hasTrainerProfile);
  const canCoach = Boolean(user?.capabilities?.canCoach);
  const today = getTodayDateOnly(user?.timezone);

  const studentProfileQuery = useQuery({
    queryKey: ['coach-app-student-profile', user?.id],
    enabled: Boolean(user?.id),
    queryFn: () => studentProfileApi.getMyStudentProfile(),
  });

  const trainerProfileQuery = useQuery<TrainerProfileResponse | null>({
    queryKey: ['coach-app-trainer-profile', user?.id],
    enabled: Boolean(user?.id && hasTrainerProfile),
    queryFn: async () => {
      try {
        return await trainerProfileApi.getMyTrainerProfile();
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }
    },
  });

  const trainerVerificationStatus = trainerProfileQuery.data?.verificationStatus;
  const shouldFetchCurrentApp =
    hasTrainerProfile &&
    (trainerVerificationStatus === 'PENDING' ||
      trainerVerificationStatus === 'REJECTED' ||
      trainerVerificationStatus === 'VERIFIED' ||
      trainerVerificationStatus === 'SUSPENDED');

  const currentAppQuery = useQuery<TrainerApplicationResponse | null>({
    queryKey: ['coach-app-current', user?.id, trainerVerificationStatus ?? 'none'],
    enabled: Boolean(user?.id && shouldFetchCurrentApp),
    queryFn: async () => {
      try {
        return await trainerApplicationApi.getCurrentApplication();
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }
    },
  });

  const resolvedStatus =
    currentAppQuery.data?.status ??
    trainerProfileQuery.data?.verificationStatus ??
    'NOT_SUBMITTED';

  const isPending = resolvedStatus === 'PENDING';
  const isRejected = resolvedStatus === 'REJECTED';
  const isVerified = resolvedStatus === 'VERIFIED';
  const isSuspended = resolvedStatus === 'SUSPENDED';
  const isEditable = resolvedStatus === 'NOT_SUBMITTED' || resolvedStatus === 'REJECTED';

  const initialBaseline = useMemo(
    () =>
      buildInitialDraft({
        application: currentAppQuery.data,
        displayName: user?.displayName,
        email: user?.email,
        dateOfBirth: studentProfileQuery.data?.dateOfBirth,
        gender: studentProfileQuery.data?.gender,
      }),
    [
      currentAppQuery.data,
      user?.displayName,
      user?.email,
      studentProfileQuery.data?.dateOfBirth,
      studentProfileQuery.data?.gender,
    ],
  );

  const savedCertificates = useMemo(() => (currentAppQuery.data?.documents ?? [])
    .filter(doc => doc.documentType === 'VERIFICATION_DOCUMENT'), [currentAppQuery.data?.documents]);

  const [step, setStep] = useState<CoachApplicationStep>(1);
  const [draft, setDraft] = useState<CoachApplicationFormDraft | null>(null);
  const [attachments, setAttachments] = useState<TrainerDocumentUploadResponse[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadLock = useRef(false);
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [genderSheetOpen, setGenderSheetOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<CoachApplicationFieldName, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitStepText, setSubmitStepText] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const submittingRef = useRef(false);
  const isMountedRef = useRef(true);
  const stepLockUntilRef = useRef(0);
  const trainerProfileEnsuredRef = useRef(hasTrainerProfile);
  const submissionKeyRef = useRef<string>(generateSubmissionKey());
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const fieldPositionsRef = useRef<Partial<Record<CoachApplicationFieldName, number>>>({});
  const inputRefs = useRef<Partial<Record<CoachApplicationFieldName, React.ComponentRef<typeof TextInput> | null>>>({});

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (hasTrainerProfile) {
      trainerProfileEnsuredRef.current = true;
    }
  }, [hasTrainerProfile]);

  const dataReady =
    !studentProfileQuery.isPending &&
    (!hasTrainerProfile || (!trainerProfileQuery.isPending && (!shouldFetchCurrentApp || !currentAppQuery.isPending)));

  const activeDraft = draft ?? initialBaseline;
  const certificates = attachments ?? savedCertificates;
  const certificateIds = certificates.map(doc => doc.id);

  const isFormDirty = useMemo(() => {
    if (!isEditable) return false;
    const fieldChanged =
      draft !== null &&
      (Object.keys(initialBaseline) as (keyof CoachApplicationFormDraft)[]).some(
        k => draft[k] !== initialBaseline[k],
      );
    return fieldChanged || attachments !== null || uploading;
  }, [isEditable, draft, initialBaseline, attachments, uploading]);

  const resetUnsavedDraft = useCallback(() => {
    setDraft(initialBaseline);
    setAttachments(null);
    setFieldErrors({});
    setFormError(null);
    submissionKeyRef.current = generateSubmissionKey();
  }, [initialBaseline]);

  const discardGuard = useDraftDiscard(
    isFormDirty,
    resetUnsavedDraft,
    'coach-application-draft',
    isSubmitting,
  );

  const navigateBack = () => {
    discardGuard.request(() => {
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/profile' as never);
      }
    });
  };

  const scrollToTop = () => {
    Keyboard.dismiss();
    scrollRef.current?.scrollTo?.({ y: 0, animated: false });
  };

  const focusFirstErrorField = (
    errors: Partial<Record<CoachApplicationFieldName, string>>,
  ) => {
    const firstField = (Object.keys(errors) as CoachApplicationFieldName[])[0];
    if (!firstField) return;
    const targetY = fieldPositionsRef.current[firstField];
    if (typeof targetY === 'number') {
      scrollRef.current?.scrollTo?.({ y: Math.max(0, targetY - 16), animated: true });
    }
    const input = inputRefs.current[firstField];
    if (input && typeof input.focus === 'function') {
      setTimeout(() => {
        if (isMountedRef.current) input.focus();
      }, 60);
    }
  };

  const handleFieldLayout = useCallback((field: CoachApplicationFieldName, y: number) => {
    fieldPositionsRef.current[field] = y;
  }, []);

  const acquireStepLock = useCallback(() => {
    const now = Date.now();
    if (now < stepLockUntilRef.current) return false;
    stepLockUntilRef.current = now + 180;
    return true;
  }, []);

  const handleNextStep = () => {
    if (isSubmitting || step >= 3 || !acquireStepLock()) return;

    if (isEditable) {
      const validation = validateCoachApplicationStep(
        step,
        activeDraft,
        today,
        certificateIds,
      );
      if (validation.summaryError) {
        setFieldErrors(prev => ({ ...prev, ...validation.fieldErrors }));
        setFormError(validation.summaryError);
        focusFirstErrorField(validation.fieldErrors);
        return;
      }
    }

    setFormError(null);
    const nextStep = (step + 1) as CoachApplicationStep;
    setStep(nextStep);
    scrollToTop();

  };

  const handlePrevStep = () => {
    if (isSubmitting || step <= 1 || !acquireStepLock()) return;
    setFormError(null);
    const prevStep = (step - 1) as CoachApplicationStep;
    setStep(prevStep);
    scrollToTop();
  };

  const updateField = <K extends keyof CoachApplicationFormDraft>(
    key: K,
    value: CoachApplicationFormDraft[K],
  ) => {
    if (!isEditable || isSubmitting) return;
    submissionKeyRef.current = generateSubmissionKey();
    setDraft(prev => ({ ...(prev ?? initialBaseline), [key]: value }));
    setFormError(null);
    setFieldErrors(prev => {
      const next = { ...prev };
      delete next[key as CoachApplicationFieldName];
      return next;
    });
  };

  const ensureTrainerProfileCreated = async (
    startBinding: ReturnType<typeof getAuthSessionBinding>,
    shouldContinue: () => boolean,
  ) => {
    if (trainerProfileEnsuredRef.current || hasTrainerProfile) {
      trainerProfileEnsuredRef.current = true;
      return;
    }
    try {
      await trainerProfileApi.createTrainerProfile(
        { acceptingStudents: false },
        { sessionBinding: startBinding, shouldContinue },
      );
    } catch (profileErr) {
      if (
        !(
          profileErr instanceof ApiError &&
          profileErr.status === 409 &&
          profileErr.errorResponse?.errorCode === 'TRAINER_PROFILE_ALREADY_EXISTS'
        )
      ) {
        throw profileErr;
      }
    }
    trainerProfileEnsuredRef.current = true;
  };

  const changeCertificates = (docs: TrainerDocumentUploadResponse[]) => {
    submissionKeyRef.current = generateSubmissionKey();
    setAttachments(docs);
    setFormError(null);
    setFieldErrors(prev => ({ ...prev, certificates: undefined }));
  };

  const addCertificate = async () => {
    if (!isEditable || submittingRef.current || uploadLock.current || certificates.length >= 5) return;
    uploadLock.current = true;
    setUploading(true);
    setFormError(null);
    const binding = getAuthSessionBinding();
    const live = () => {
      const now = getAuthSessionBinding();
      return isMountedRef.current && now.authEpoch === binding.authEpoch && now.capabilityEpoch === binding.capabilityEpoch;
    };
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/jpeg', 'image/png', 'application/pdf'], copyToCacheDirectory: true,
      });
      if (result.canceled || !live()) return;
      const asset = result.assets[0];
      const mime = /\.pdf$/i.test(asset.name) ? 'application/pdf'
        : /\.png$/i.test(asset.name) ? 'image/png' : /\.jpe?g$/i.test(asset.name) ? 'image/jpeg' : null;
      if (!mime || (asset.size != null && (asset.size <= 0 || asset.size > COACH_APP_MAX_FILE_BYTES))) {
        setFormError('Chọn tệp PDF, JPG hoặc PNG không rỗng, tối đa 10 MB.');
        return;
      }
      await ensureTrainerProfileCreated(binding, live);
      if (!live()) return;
      const doc = await trainerApplicationApi.uploadDocument(asset.uri, asset.name, mime, asset.file,
        { sessionBinding: binding, shouldContinue: live });
      if (!live()) return;
      if (!doc.id || doc.scanStatus !== 'CLEAN') {
        setFormError('Chứng chỉ chưa vượt qua kiểm tra tệp. Vui lòng chọn lại.');
        return;
      }
      changeCertificates([...certificates, doc]);
    } catch (error) {
      if (live()) setFormError(error instanceof ApiError && error.status === 503
        ? 'Dịch vụ lưu hoặc quét chứng chỉ đang gián đoạn. Vui lòng thử lại sau.'
        : apiErrorMessage(error, 'Không thể tải chứng chỉ. Vui lòng thử lại.'));
    } finally {
      uploadLock.current = false;
      if (isMountedRef.current) setUploading(false);
    }
  };

  const submitDisabled = isSubmitting || uploading || !isEditable || !certificates.length;

  const handleOpenConfirm = () => {
    if (!isEditable || isSubmitting) return;
    const validation = validateCoachApplicationDraft(
      activeDraft,
      today,
      certificateIds,
    );
    setFieldErrors(validation.fieldErrors);
    setFormError(validation.summaryError);
    if (validation.summaryError) {
      const invalidStep = findFirstInvalidStep(validation.fieldErrors);
      if (invalidStep && invalidStep !== step) {
        Keyboard.dismiss();
        setStep(invalidStep);
      }
      setTimeout(() => {
        if (isMountedRef.current) focusFirstErrorField(validation.fieldErrors);
      }, 40);
      return;
    }
    Keyboard.dismiss();
    setConfirmOpen(true);
  };

  const handleConfirmSubmit = async () => {
    if (submittingRef.current || !isEditable) return;

    const validation = validateCoachApplicationDraft(
      activeDraft,
      today,
      certificateIds,
    );
    if (validation.summaryError) {
      setFieldErrors(validation.fieldErrors);
      setFormError(validation.summaryError);
      setConfirmOpen(false);
      const invalidStep = findFirstInvalidStep(validation.fieldErrors);
      if (invalidStep) setStep(invalidStep);
      return;
    }

    const startUserId = user?.id;
    const startBinding = getAuthSessionBinding();
    const isStillValid = () => {
      if (!isMountedRef.current) return false;
      const currentBinding = getAuthSessionBinding();
      return (
        currentBinding.authEpoch === startBinding.authEpoch &&
        currentBinding.capabilityEpoch === startBinding.capabilityEpoch
      );
    };

    submittingRef.current = true;
    setIsSubmitting(true);
    setFormError(null);
    setSubmitStepText('Đang gửi hồ sơ xét duyệt…');

    try {
      await ensureTrainerProfileCreated(startBinding, isStillValid);
      if (!isStillValid()) return;

      const payload = buildSubmitPayload(activeDraft, certificateIds, submissionKeyRef.current);
      const submittedApp = await trainerApplicationApi.submitApplication(payload, {
        sessionBinding: startBinding,
        shouldContinue: isStillValid,
      });

      if (!isStillValid()) return;

      await refreshUser('STUDENT');
      if (!isMountedRef.current) return;

      const savedDraft = buildInitialDraft({
        application: submittedApp,
        displayName: user?.displayName,
        email: user?.email,
        dateOfBirth: studentProfileQuery.data?.dateOfBirth,
        gender: studentProfileQuery.data?.gender,
      });

      setDraft(savedDraft);
      setAttachments((submittedApp.documents ?? []).filter(doc => doc.documentType === 'VERIFICATION_DOCUMENT'));
      setConfirmOpen(false);
      setFieldErrors({});
      setFormError(null);
      setStep(1);
      scrollToTop();

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['coach-app-trainer-profile', startUserId] }),
        queryClient.invalidateQueries({ queryKey: ['coach-app-current', startUserId] }),
        queryClient.invalidateQueries({ queryKey: ['personal-trainer-profile', startUserId] }),
      ]);
    } catch (err) {
      if (!isMountedRef.current || !isStillValid()) return;
      setConfirmOpen(false);
      if (err instanceof ApiError) {
        if (err.status === 409 && err.errorResponse?.errorCode === 'TRAINER_APPLICATION_ALREADY_ACTIVE') {
          await refreshUser('STUDENT');
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['coach-app-trainer-profile', startUserId] }),
            queryClient.invalidateQueries({ queryKey: ['coach-app-current', startUserId] }),
          ]);
          return;
        }
        const mapped = mapBackendFieldErrors(err);
        if (Object.keys(mapped).length > 0) {
          setFieldErrors(prev => ({ ...prev, ...mapped }));
          const invalidStep = findFirstInvalidStep(mapped);
          if (invalidStep) setStep(invalidStep);
        }
        setFormError(apiErrorMessage(err));
      } else if (err instanceof Error) {
        setFormError('Không gửi được hồ sơ. Vui lòng kiểm tra thông tin và thử lại.');
      } else {
        setFormError('Không gửi được hồ sơ. Vui lòng thử lại.');
      }
    } finally {
      submittingRef.current = false;
      if (isMountedRef.current) {
        setIsSubmitting(false);
        setSubmitStepText(null);
      }
    }
  };

  const handleRefreshStatus = async () => {
    if (isRefreshing || isSubmitting) return;
    setIsRefreshing(true);
    try {
      await refreshUser('STUDENT');
      await Promise.all([
        trainerProfileQuery.refetch(),
        currentAppQuery.refetch(),
        queryClient.invalidateQueries({ queryKey: ['personal-trainer-profile', user?.id] }),
      ]);
    } finally {
      if (isMountedRef.current) {
        setIsRefreshing(false);
      }
    }
  };

  const computedAge = computeApplicationAge(activeDraft.dateOfBirth, today);
  const ageLabel = computedAge === null ? '' : `${computedAge} tuổi`;
  const submittedAtDisplay = currentAppQuery.data?.submittedAt
    ? formatInstantVietnam(currentAppQuery.data.submittedAt)
    : null;

  const initialLoadError =
    studentProfileQuery.isError ||
    trainerProfileQuery.isError ||
    currentAppQuery.isError;

  const renderFieldError = (field: CoachApplicationFieldName) =>
    fieldErrors[field] ? (
      <Text accessibilityRole="alert" style={styles.fieldErrorText}>{fieldErrors[field]}</Text>
    ) : null;

  const prevAccessibilityLabel =
    step === 2
      ? 'Quay lại Thông tin cá nhân'
      : 'Quay lại Kinh nghiệm và chuyên môn';
  const nextAccessibilityLabel =
    step === 1
      ? 'Tiếp tục đến Kinh nghiệm và chuyên môn'
      : 'Tiếp tục đến bước tải chứng chỉ';

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.root}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          ref={scrollRef}
          testID="coach-application-screen"
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
        >
          {/* Purple gradient header backdrop matching #coach-application-page:before */}
          <View pointerEvents="none" style={styles.backdropWrap}>
            <Svg width="100%" height={260}>
              <Defs>
                <SvgLinearGradient id="coachAppHeaderGrad" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor="#7055DB" stopOpacity={0.23} />
                  <Stop offset="0.5" stopColor="#D8CAF5" stopOpacity={0.30} />
                  <Stop offset="1" stopColor="#FAF9FD" stopOpacity={0} />
                </SvgLinearGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height={260} fill="url(#coachAppHeaderGrad)" />
            </Svg>
          </View>

          <View style={styles.topBar}>
            <Pressable
              testID="coach-app-back"
              accessibilityRole="button"
              accessibilityLabel="Về Cá nhân"
              onPress={navigateBack}
              hitSlop={6}
              style={({ pressed }) => [styles.backIconButton, pressed && { opacity: 0.7 }]}
            >
              <ArrowIcon direction="left" color={COACH_PURPLE} size={22} />
            </Pressable>
          </View>

          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.pageTitle}>
              Hồ sơ HLV
            </Text>

            {dataReady && !initialLoadError ? (
              <View testID="coach-app-step-indicator" style={styles.stepIndicatorWrap}>
                <View style={styles.stepIndicatorRow}>
                  <View style={styles.stepPill}>
                    <Text style={styles.stepPillText}>{step}/3</Text>
                  </View>
                </View>
                <View style={styles.stepTrack}>
                  {([1, 2, 3] as CoachApplicationStep[]).map(s => (
                    <View
                      key={s}
                      style={[
                        styles.stepTrackSegment,
                        s <= step && styles.stepTrackSegmentActive,
                      ]}
                    />
                  ))}
                </View>
              </View>
            ) : null}
          </View>

          {!dataReady ? (
            <View style={styles.loadingCard}>
              <ActivityIndicator color={COACH_PURPLE} />
              <Text style={styles.loadingText}>Đang tải thông tin hồ sơ…</Text>
            </View>
          ) : initialLoadError ? (
            <View style={styles.errorBanner} accessibilityRole="alert">
              <Text style={styles.errorBannerTitle}>Không tải được dữ liệu hồ sơ</Text>
              <Text style={styles.errorBannerText}>
                Kiểm tra kết nối mạng và thử tải lại.
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Thử lại"
                onPress={() => {
                  void studentProfileQuery.refetch();
                  if (hasTrainerProfile) void trainerProfileQuery.refetch();
                  if (shouldFetchCurrentApp) void currentAppQuery.refetch();
                }}
                style={styles.retryButton}
              >
                <Text style={styles.retryButtonText}>Thử lại</Text>
              </Pressable>
            </View>
          ) : (
            <>
              {isPending && (
                <View testID="coach-app-status-pending" style={styles.statusPendingBox} accessibilityRole="summary">
                  <Text style={styles.statusClockIcon}>◷</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.statusTitle}>Chờ xét duyệt</Text>
                    <Text style={styles.statusBody}>
                      {submittedAtDisplay
                        ? `Đã gửi ${submittedAtDisplay}. `
                        : ''}
                      Đã gửi hồ sơ đăng ký huấn luyện viên.
                    </Text>
                    <Pressable
                      testID="coach-app-refresh"
                      accessibilityRole="button"
                      accessibilityLabel="Làm mới trạng thái"
                      disabled={isRefreshing}
                      onPress={handleRefreshStatus}
                      style={[styles.inlineRefreshBtn, isRefreshing && { opacity: 0.6 }]}
                    >
                      <Text style={styles.inlineRefreshText}>
                        {isRefreshing ? 'Đang làm mới…' : 'Làm mới trạng thái'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              )}

              {isRejected && (
                <View testID="coach-app-status-rejected" style={styles.statusRejectedBox} accessibilityRole="alert">
                  <Text style={styles.statusRejectedTitle}>Hồ sơ chưa được duyệt</Text>
                  <Text style={styles.statusRejectedBody}>
                    {currentAppQuery.data?.rejectionReason
                      ? `Lý do: ${currentAppQuery.data.rejectionReason}. `
                      : ''}
                    Hãy cập nhật thông tin hoặc minh chứng và gửi lại ở bước 3/3.
                  </Text>
                </View>
              )}

              {isVerified && (
                <View testID="coach-app-status-verified" style={styles.statusVerifiedBox}>
                  <Text style={styles.statusVerifiedTitle}>Hồ sơ HLV đã được phê duyệt</Text>
                  <Text style={styles.statusVerifiedBody}>
                    {canCoach
                      ? 'Tài khoản của bạn đã sẵn sàng sử dụng tính năng huấn luyện viên.'
                      : 'Hồ sơ đã được xác minh. Mở trang hồ sơ HLV để cấu hình nhận học viên.'}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Mở trang hồ sơ huấn luyện viên"
                    onPress={() => router.push('/trainer-profile' as never)}
                    style={styles.verifiedNavButton}
                  >
                    <Text style={styles.verifiedNavButtonText}>Mở trang hồ sơ HLV</Text>
                  </Pressable>
                </View>
              )}

              {isSuspended && (
                <View testID="coach-app-status-suspended" style={styles.statusRejectedBox}>
                  <Text style={styles.statusRejectedTitle}>Quyền HLV đang tạm ngưng</Text>
                  <Text style={styles.statusRejectedBody}>
                    Liên hệ quản trị viên nền tảng để được hỗ trợ kiểm tra trạng thái.
                  </Text>
                </View>
              )}

              {/* Trang 1/3 — Thông tin cá nhân */}
              {step === 1 ? (
                <View testID="coach-app-step-1" style={[styles.card, isCompactWidth && styles.cardCompact]}>
                  <View style={styles.cardHeader}>
                    <Text style={styles.cardTitle}>Thông tin cá nhân</Text>
                  </View>

                  <View style={styles.fieldGroup} onLayout={e => handleFieldLayout('fullName', e.nativeEvent.layout.y)}>
                    <Text style={styles.label}>Họ và tên</Text>
                    <TextInput
                      ref={el => {
                        inputRefs.current.fullName = el;
                      }}
                      testID="coach-app-name"
                      accessibilityLabel="Họ và tên"
                      editable={isEditable && !isSubmitting}
                      value={activeDraft.fullName}
                      onChangeText={val => updateField('fullName', val)}
                      maxLength={80}
                      placeholder="Ví dụ: Nguyễn Ngọc Anh"
                      placeholderTextColor={COACH_HINT}
                      style={[
                        styles.input,
                        !isEditable && styles.inputDisabled,
                        fieldErrors.fullName && styles.inputError,
                      ]}
                    />
                    {renderFieldError('fullName')}
                  </View>

                  <View
                    style={[styles.gridRow, isCompactWidth && styles.gridCol]}
                    onLayout={e => handleFieldLayout('dateOfBirth', e.nativeEvent.layout.y)}
                  >
                    <View style={styles.gridItem}>
                      <Text style={styles.label}>Ngày sinh</Text>
                      <Pressable
                        testID="coach-app-birth"
                        accessibilityRole="button"
                        accessibilityLabel="Ngày sinh"
                        disabled={!isEditable || isSubmitting}
                        onPress={() => setDateModalOpen(true)}
                        style={[
                          styles.input,
                          styles.pickerButton,
                          !isEditable && styles.inputDisabled,
                          fieldErrors.dateOfBirth && styles.inputError,
                        ]}
                      >
                        <Text
                          style={[
                            styles.pickerText,
                            !activeDraft.dateOfBirth && styles.pickerPlaceholder,
                            !isEditable && styles.inputDisabledText,
                          ]}
                          numberOfLines={1}
                        >
                          {activeDraft.dateOfBirth
                            ? formatVietnameseDateDisplay(activeDraft.dateOfBirth)
                            : 'Chọn ngày sinh'}
                        </Text>
                        <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
                          <Rect x={3} y={5} width={18} height={16} rx={3} stroke={COACH_INK} strokeWidth={1.8} />
                          <Path d="M8 3v4M16 3v4M3 10h18" stroke={COACH_INK} strokeWidth={1.8} strokeLinecap="round" />
                        </Svg>
                      </Pressable>
                      {renderFieldError('dateOfBirth')}
                    </View>

                    <View style={styles.gridItem} onLayout={e => handleFieldLayout('gender', e.nativeEvent.layout.y)}>
                      <Text style={styles.label}>Giới tính</Text>
                      <Pressable
                        testID="coach-app-gender"
                        accessibilityRole="button"
                        accessibilityLabel="Giới tính"
                        disabled={!isEditable || isSubmitting}
                        onPress={() => setGenderSheetOpen(true)}
                        style={[
                          styles.input,
                          styles.pickerButton,
                          !isEditable && styles.inputDisabled,
                          fieldErrors.gender && styles.inputError,
                        ]}
                      >
                        <Text
                          style={[
                            styles.pickerText,
                            (!activeDraft.gender ||
                              (isEditable && !COACH_APP_GENDERS.includes(activeDraft.gender as Gender))) &&
                              styles.pickerPlaceholder,
                            !isEditable && styles.inputDisabledText,
                          ]}
                          numberOfLines={1}
                        >
                          {!activeDraft.gender
                            ? 'Chọn giới tính'
                            : isEditable && !COACH_APP_GENDERS.includes(activeDraft.gender as Gender)
                            ? 'Chọn lại giới tính'
                            : genderLabels[activeDraft.gender as Gender] ?? activeDraft.gender}
                        </Text>
                        <Text style={styles.chevron}>⌄</Text>
                      </Pressable>
                      {renderFieldError('gender')}
                    </View>
                  </View>

                  {ageLabel ? (
                    <Text testID="coach-app-age" style={styles.hintText}>
                      {ageLabel}
                    </Text>
                  ) : null}

                  <View style={styles.fieldGroup} onLayout={e => handleFieldLayout('contactEmail', e.nativeEvent.layout.y)}>
                    <Text style={styles.label}>Email liên hệ</Text>
                    <TextInput
                      ref={el => {
                        inputRefs.current.contactEmail = el;
                      }}
                      testID="coach-app-email"
                      accessibilityLabel="Email liên hệ"
                      editable={isEditable && !isSubmitting}
                      value={activeDraft.contactEmail}
                      onChangeText={val => updateField('contactEmail', val)}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      maxLength={160}
                      placeholder="ban@example.com"
                      placeholderTextColor={COACH_HINT}
                      style={[
                        styles.input,
                        !isEditable && styles.inputDisabled,
                        fieldErrors.contactEmail && styles.inputError,
                      ]}
                    />
                    {renderFieldError('contactEmail')}
                  </View>

                  <View style={styles.fieldGroup} onLayout={e => handleFieldLayout('contactPhone', e.nativeEvent.layout.y)}>
                    <Text style={styles.label}>Số điện thoại</Text>
                    <TextInput
                      ref={el => {
                        inputRefs.current.contactPhone = el;
                      }}
                      testID="coach-app-phone"
                      accessibilityLabel="Số điện thoại"
                      editable={isEditable && !isSubmitting}
                      value={activeDraft.contactPhone}
                      onChangeText={val => updateField('contactPhone', val)}
                      keyboardType="phone-pad"
                      maxLength={25}
                      placeholder="Số điện thoại liên hệ"
                      placeholderTextColor={COACH_HINT}
                      style={[
                        styles.input,
                        !isEditable && styles.inputDisabled,
                        fieldErrors.contactPhone && styles.inputError,
                      ]}
                    />
                    {renderFieldError('contactPhone')}
                  </View>
                </View>
              ) : null}

              {/* Trang 2/3 — Kinh nghiệm & chuyên môn */}
              {step === 2 ? (
                <View testID="coach-app-step-2" style={[styles.card, isCompactWidth && styles.cardCompact]}>
                  <View style={styles.cardHeader}>
                    <Text style={styles.cardTitle}>Kinh nghiệm & chuyên môn</Text>
                  </View>

                  <View style={styles.fieldGroup} onLayout={e => handleFieldLayout('yearsExperience', e.nativeEvent.layout.y)}>
                    <Text style={styles.label}>Kinh nghiệm làm PT</Text>
                    <View
                      style={[
                        styles.unitInputBox,
                        !isEditable && styles.inputDisabled,
                        fieldErrors.yearsExperience && styles.inputError,
                      ]}
                    >
                      <TextInput
                        ref={el => {
                          inputRefs.current.yearsExperience = el;
                        }}
                        testID="coach-app-experience"
                        accessibilityLabel="Kinh nghiệm làm PT"
                        editable={isEditable && !isSubmitting}
                        value={activeDraft.yearsExperience}
                        onChangeText={val => updateField('yearsExperience', val)}
                        keyboardType="decimal-pad"
                        maxLength={5}
                        placeholder="Ví dụ: 3"
                        placeholderTextColor={COACH_HINT}
                        style={[styles.unitInputInner, !isEditable && styles.inputDisabledText]}
                      />
                      <Text style={styles.unitSuffix}>năm</Text>
                    </View>
                    {renderFieldError('yearsExperience')}
                  </View>

                  <View style={styles.fieldGroup} onLayout={e => handleFieldLayout('specialties', e.nativeEvent.layout.y)}>
                    <Text style={styles.label}>Chuyên môn</Text>
                    <TextInput
                      ref={el => {
                        inputRefs.current.specialties = el;
                      }}
                      testID="coach-app-specialties"
                      accessibilityLabel="Chuyên môn"
                      editable={isEditable && !isSubmitting}
                      value={activeDraft.specialties}
                      onChangeText={val => updateField('specialties', val)}
                      maxLength={300}
                      placeholder="Ví dụ: tăng cơ, giảm mỡ, sức mạnh"
                      placeholderTextColor={COACH_HINT}
                      style={[
                        styles.input,
                        !isEditable && styles.inputDisabled,
                        fieldErrors.specialties && styles.inputError,
                      ]}
                    />
                    {renderFieldError('specialties')}
                  </View>

                  <View style={styles.fieldGroup} onLayout={e => handleFieldLayout('bio', e.nativeEvent.layout.y)}>
                    <Text style={styles.label}>Giới thiệu bản thân</Text>
                    <TextInput
                      ref={el => {
                        inputRefs.current.bio = el;
                      }}
                      testID="coach-app-bio"
                      accessibilityLabel="Giới thiệu bản thân"
                      editable={isEditable && !isSubmitting}
                      value={activeDraft.bio}
                      onChangeText={val => updateField('bio', val)}
                      maxLength={2000}
                      multiline
                      numberOfLines={4}
                      placeholder="Kinh nghiệm hướng dẫn, phương pháp và đối tượng học viên của bạn…"
                      placeholderTextColor={COACH_HINT}
                      style={[
                        styles.input,
                        styles.textArea,
                        !isEditable && styles.inputDisabled,
                        fieldErrors.bio && styles.inputError,
                      ]}
                    />
                    {renderFieldError('bio')}
                  </View>

                  <View style={styles.fieldGroup} onLayout={e => handleFieldLayout('achievements', e.nativeEvent.layout.y)}>
                    <Text style={styles.label}>Thành tích</Text>
                    <TextInput
                      ref={el => {
                        inputRefs.current.achievements = el;
                      }}
                      testID="coach-app-achievements"
                      accessibilityLabel="Thành tích"
                      editable={isEditable && !isSubmitting}
                      value={activeDraft.achievements}
                      onChangeText={val => updateField('achievements', val)}
                      maxLength={2000}
                      multiline
                      numberOfLines={4}
                      placeholder="Giải thưởng, thành tích cá nhân hoặc kết quả huấn luyện…"
                      placeholderTextColor={COACH_HINT}
                      style={[
                        styles.input,
                        styles.textArea,
                        !isEditable && styles.inputDisabled,
                        fieldErrors.achievements && styles.inputError,
                      ]}
                    />
                    {renderFieldError('achievements')}
                  </View>
                </View>
              ) : null}

              {/* Trang 3/3 — Chứng chỉ chuyên môn */}
              {step === 3 ? (
                <View testID="coach-app-step-3" style={[styles.card, isCompactWidth && styles.cardCompact]}>
                  <View style={styles.cardHeader}>
                    <Text style={styles.cardTitle}>Chứng chỉ chuyên môn</Text>
                  </View>

                  <Text style={styles.confirmCopy}>Bắt buộc ít nhất 1 chứng chỉ. Chọn tối đa 5 tệp PDF, JPG hoặc PNG, mỗi tệp tối đa 10 MB.</Text>
                  {isEditable && <Text style={styles.confirmCopy}>Bạn vẫn tập như bình thường khi chờ duyệt. Khi trở thành HLV, bạn sẽ tự tập và giữ toàn bộ lịch sử tập luyện.</Text>}
                  {certificates.map(doc => (
                    <ChangeCue key={doc.id} enter={!!attachments} value={doc.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      {attachments?.some(file => file.id === doc.id) && <Text style={{color: COACH_PURPLE}}>✓</Text>}
                      <Text style={{ flex: 1, color: COACH_INK }} numberOfLines={2}>
                        {doc.originalFilename} · {formatDocumentSize(doc.sizeBytes)}
                      </Text>
                      {isEditable && <Pressable accessibilityRole="button" accessibilityLabel={`Gỡ ${doc.originalFilename}`}
                        disabled={uploading || isSubmitting} style={{ paddingVertical: 14 }}
                        onPress={() => changeCertificates(certificates.filter(item => item.id !== doc.id))}>
                        <Text style={{ color: '#B42338' }}>Gỡ</Text>
                      </Pressable>}
                    </ChangeCue>
                  ))}
                  {isEditable && certificates.length < 5 && (
                    <Pressable testID="coach-add-certificate" accessibilityRole="button" disabled={uploading || isSubmitting}
                      onPress={addCertificate} style={{ padding: 15, backgroundColor: '#F1EDFF', borderRadius: 14 }}>
                      {uploading && <ActivityIndicator color={COACH_PURPLE} />}
                      <Text style={{ color: '#5134AD', textAlign: 'center', fontWeight: '700' }}>
                        {uploading ? 'Đang tải chứng chỉ…' : '+ Thêm chứng chỉ'}
                      </Text>
                    </Pressable>
                  )}
                </View>
              ) : null}

              {formError && (step === 3 || !Object.values(fieldErrors).includes(formError)) ? (
                <View testID="coach-app-error" style={styles.errorBox} accessibilityRole="alert">
                  <Text style={styles.errorText}>{formError}</Text>
                </View>
              ) : null}
            </>
          )}
        </ScrollView>

        {dataReady && !initialLoadError ? (
          <View testID="coach-app-footer" style={styles.footerBar}>
            <View style={styles.footerInner}>
              {step > 1 ? (
                <Pressable
                  testID="coach-app-prev"
                  accessibilityRole="button"
                  accessibilityLabel={prevAccessibilityLabel}
                  disabled={isSubmitting}
                  onPress={handlePrevStep}
                  style={({ pressed }) => [
                    styles.navArrowBtn,
                    pressed && { opacity: 0.75 },
                    isSubmitting && { opacity: 0.5 },
                  ]}
                >
                  <ArrowIcon direction="left" color={COACH_PURPLE} size={22} />
                </Pressable>
              ) : (
                <View style={styles.navSpacer} />
              )}

              {step < 3 ? (
                <Pressable
                  testID="coach-app-next"
                  accessibilityRole="button"
                  accessibilityLabel={nextAccessibilityLabel}
                  disabled={isSubmitting}
                  onPress={handleNextStep}
                  style={({ pressed }) => [
                    styles.navArrowBtn,
                    styles.navArrowBtnPrimary,
                    pressed && { opacity: 0.85 },
                    isSubmitting && { opacity: 0.5 },
                  ]}
                >
                  <ArrowIcon direction="right" color="#FFFFFF" size={22} />
                </Pressable>
              ) : isEditable ? (
                <Pressable
                  testID="coach-app-submit"
                  accessibilityRole="button"
                  accessibilityLabel={isRejected ? 'Gửi lại hồ sơ' : 'Gửi hồ sơ'}
                  disabled={submitDisabled}
                  accessibilityState={{ disabled: submitDisabled, busy: isSubmitting }}
                  onPress={handleOpenConfirm}
                  style={({ pressed }) => [
                    styles.submitButton,
                    pressed && { opacity: 0.9 },
                    submitDisabled && { opacity: 0.45 },
                  ]}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.submitButtonText}>
                      {isRejected ? 'Gửi lại hồ sơ' : 'Gửi hồ sơ'}
                    </Text>
                  )}
                </Pressable>
              ) : (
                <View style={styles.navSpacer} />
              )}
            </View>
          </View>
        ) : null}
      </KeyboardAvoidingView>

      <DatePickerModal
        visible={dateModalOpen}
        isDark={appearanceDark}
        title="Chọn ngày sinh"
        value={activeDraft.dateOfBirth}
        maxDate={today}
        minDate="1900-01-01"
        yearRange={{ min: 1920, max: Number(today.slice(0, 4)) }}
        onCancel={() => setDateModalOpen(false)}
        onConfirm={nextDate => {
          updateField('dateOfBirth', nextDate);
          setDateModalOpen(false);
        }}
      />

      {genderSheetOpen ? (
        <GymStarSheet title="Chọn giới tính" onClose={() => setGenderSheetOpen(false)}>
          <View style={styles.genderSheetList}>
            {COACH_APP_GENDERS.map(option => {
              const selected = activeDraft.gender === option;
              return (
                <Pressable
                  key={option}
                  testID={`coach-app-gender-option-${option}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    updateField('gender', option);
                    setGenderSheetOpen(false);
                  }}
                  style={[styles.genderOption, selected && styles.genderOptionSelected]}
                >
                  <Text style={[styles.genderOptionText, selected && styles.genderOptionTextSelected]}>
                    {genderLabels[option]}
                  </Text>
                  {selected ? <Text style={styles.genderCheck}>✓</Text> : null}
                </Pressable>
              );
            })}
          </View>
        </GymStarSheet>
      ) : null}

      <Modal
        visible={confirmOpen}
        transparent
        animationType="none"
        onRequestClose={() => {
          if (!isSubmitting) setConfirmOpen(false);
        }}
      >
        <View style={styles.confirmBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            disabled={isSubmitting}
            onPress={() => {
              if (!isSubmitting) setConfirmOpen(false);
            }}
          />
          <View testID="coach-app-confirm-modal" accessibilityViewIsModal style={styles.confirmCard}>
            <ScrollView style={{ flexShrink: 1, alignSelf: 'stretch' }}>
              <Text style={styles.confirmTitle}>Gửi hồ sơ đăng ký HLV?</Text>
              {confirmOpen && <ApprovalNotice />}
            </ScrollView>
            {submitStepText ? (
              <Text style={styles.confirmProgressText}>{submitStepText}</Text>
            ) : null}
            <View style={styles.confirmActions}>
              <Pressable
                testID="coach-app-confirm-cancel"
                accessibilityRole="button"
                disabled={isSubmitting}
                onPress={() => setConfirmOpen(false)}
                style={[styles.confirmCancelBtn, isSubmitting && { opacity: 0.5 }]}
              >
                <Text style={styles.confirmCancelText}>Hủy</Text>
              </Pressable>
              <Pressable
                testID="coach-app-confirm-submit"
                accessibilityRole="button"
                disabled={isSubmitting}
                onPress={handleConfirmSubmit}
                style={[styles.confirmSubmitBtn, isSubmitting && { opacity: 0.7 }]}
              >
                {isSubmitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.confirmSubmitText}>Gửi hồ sơ</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>


      <DraftDiscardSheet guard={discardGuard} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FAF9FD',
  },
  scrollContent: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 24,
  },
  backdropWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 260,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  backIconButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -10,
  },
  header: {
    marginBottom: 18,
  },
  pageTitle: {
    color: COACH_INK,
    fontSize: 26,
    fontWeight: '800',
    lineHeight: 32,
    letterSpacing: -0.6,
  },
  stepIndicatorWrap: {
    marginTop: 12,
    gap: 8,
  },
  stepIndicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepPill: {
    backgroundColor: '#F0E9FC',
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  stepPillText: {
    color: COACH_PURPLE,
    fontSize: 12,
    fontWeight: '700',
  },
  stepNameText: {
    color: COACH_MUTED,
    fontSize: 13,
    fontWeight: '600',
  },
  stepTrack: {
    flexDirection: 'row',
    gap: 6,
  },
  stepTrackSegment: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E9E1F2',
  },
  stepTrackSegmentActive: {
    backgroundColor: COACH_PURPLE,
  },
  loadingCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COACH_CARD_BORDER,
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    color: COACH_MUTED,
    fontSize: 13,
  },
  errorBanner: {
    backgroundColor: COACH_ERROR_BG,
    borderWidth: 1,
    borderColor: COACH_ERROR_BORDER,
    borderRadius: 16,
    padding: 18,
    gap: 8,
  },
  errorBannerTitle: {
    color: COACH_ERROR_TEXT,
    fontSize: 14,
    fontWeight: '700',
  },
  errorBannerText: {
    color: COACH_ERROR_TEXT,
    fontSize: 13,
    lineHeight: 19,
  },
  retryButton: {
    alignSelf: 'flex-start',
    marginTop: 4,
    backgroundColor: COACH_PURPLE,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  statusPendingBox: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#F0E9FC',
    borderWidth: 1,
    borderColor: '#E1D4F4',
    padding: 16,
    borderRadius: 15,
    marginBottom: 16,
  },
  statusClockIcon: {
    fontSize: 26,
    color: '#8060A4',
    lineHeight: 30,
  },
  statusTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#8060A4',
  },
  statusBody: {
    fontSize: 12,
    lineHeight: 19,
    color: '#8060A4',
    marginTop: 4,
  },
  inlineRefreshBtn: {
    alignSelf: 'flex-start',
    marginTop: 10,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DFD2F2',
  },
  inlineRefreshText: {
    fontSize: 12,
    fontWeight: '600',
    color: COACH_PURPLE,
  },
  statusRejectedBox: {
    backgroundColor: COACH_ERROR_BG,
    borderWidth: 1,
    borderColor: COACH_ERROR_BORDER,
    padding: 16,
    borderRadius: 15,
    marginBottom: 16,
    gap: 5,
  },
  statusRejectedTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COACH_ERROR_TEXT,
  },
  statusRejectedBody: {
    fontSize: 12,
    lineHeight: 19,
    color: COACH_ERROR_TEXT,
  },
  statusVerifiedBox: {
    backgroundColor: '#ECFDF3',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    padding: 16,
    borderRadius: 15,
    marginBottom: 16,
    gap: 6,
  },
  statusVerifiedTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#166534',
  },
  statusVerifiedBody: {
    fontSize: 12,
    lineHeight: 19,
    color: '#166534',
  },
  verifiedNavButton: {
    alignSelf: 'flex-start',
    marginTop: 4,
    backgroundColor: '#15803D',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  verifiedNavButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COACH_CARD_BORDER,
    borderRadius: 20,
    padding: 20,
    marginBottom: 12,
  },
  cardCompact: {
    padding: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },
  cardStepBadge: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: '#F2ECFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardStepText: {
    color: '#9779BE',
    fontSize: 11,
    fontWeight: '600',
  },
  cardTitle: {
    color: COACH_INK,
    fontSize: 16,
    fontWeight: '700',
  },
  fieldGroup: {
    marginTop: 15,
  },
  label: {
    color: COACH_MUTED,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
  },
  input: {
    marginTop: 7,
    backgroundColor: COACH_INPUT_BG,
    borderWidth: 1,
    borderColor: COACH_INPUT_BORDER,
    borderRadius: 11,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COACH_INK,
  },
  inputDisabled: {
    backgroundColor: '#F8F6FC',
  },
  inputDisabledText: {
    color: COACH_DISABLED_TEXT,
  },
  inputError: {
    borderColor: COACH_ERROR_TEXT,
  },
  fieldErrorText: {
    color: COACH_ERROR_TEXT,
    fontSize: 11,
    marginTop: 4,
  },
  textArea: {
    minHeight: 100,
    textAlignVertical: 'top',
  },
  gridRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 15,
  },
  gridCol: {
    flexDirection: 'column',
  },
  gridItem: {
    flex: 1,
    minWidth: 0,
  },
  pickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  pickerText: {
    flex: 1,
    fontSize: 14,
    color: COACH_INK,
  },
  pickerPlaceholder: {
    color: COACH_HINT,
  },
  chevron: {
    color: COACH_MUTED,
    fontSize: 16,
    marginTop: -4,
  },
  hintText: {
    fontSize: 11,
    lineHeight: 18,
    color: COACH_HINT,
    marginTop: 10,
  },
  unitInputBox: {
    marginTop: 7,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COACH_INPUT_BG,
    borderWidth: 1,
    borderColor: COACH_INPUT_BORDER,
    borderRadius: 11,
    minHeight: 44,
    paddingRight: 13,
  },
  unitInputInner: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COACH_INK,
  },
  unitSuffix: {
    fontSize: 12,
    color: COACH_HINT,
    fontWeight: '500',
  },
  uploadBox: {
    marginTop: 15,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#CDB8E6',
    borderRadius: 14,
    backgroundColor: '#F8F3FD',
    paddingVertical: 22,
    paddingHorizontal: 12,
    alignItems: 'center',
    gap: 6,
  },
  uploadPlus: {
    fontSize: 24,
    color: '#9172B5',
    lineHeight: 26,
  },
  uploadTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#806096',
  },
  uploadSub: {
    fontSize: 10,
    color: '#A38BB5',
    textAlign: 'center',
  },
  fileList: {
    marginTop: 8,
  },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EEE8F4',
  },
  fileName: {
    fontSize: 12,
    fontWeight: '600',
    color: '#876B9B',
  },
  fileMeta: {
    fontSize: 10,
    color: '#AE9BBD',
    marginTop: 3,
  },
  fileRemoveBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F5F0FA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileRemoveText: {
    color: '#A38BB5',
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 18,
  },
  errorBox: {
    padding: 12,
    backgroundColor: COACH_ERROR_BG,
    borderRadius: 12,
    marginBottom: 8,
  },
  errorText: {
    color: COACH_ERROR_TEXT,
    fontSize: 12,
    lineHeight: 18,
  },
  footerBar: {
    backgroundColor: 'transparent',
    paddingHorizontal: 22,
    paddingTop: 8,
    paddingBottom: 14,
  },
  footerInner: {
    width: '100%',
    maxWidth: 416,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  navSpacer: {
    width: 48,
    height: 48,
  },
  navArrowBtn: {
    width: 48,
    height: 48,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#DFD2F2',
    backgroundColor: '#F2ECFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navArrowBtnPrimary: {
    backgroundColor: COACH_PURPLE,
    borderColor: COACH_PURPLE,
    shadowColor: COACH_PURPLE,
    shadowOpacity: 0.22,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  submitButton: {
    flex: 1,
    maxWidth: 240,
    backgroundColor: COACH_PURPLE,
    borderRadius: 15,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  submitButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  genderSheetList: {
    gap: 8,
  },
  genderOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COACH_INPUT_BORDER,
    backgroundColor: COACH_INPUT_BG,
  },
  genderOptionSelected: {
    borderColor: COACH_PURPLE,
    backgroundColor: '#F2ECFC',
  },
  genderOptionText: {
    fontSize: 14,
    color: COACH_INK,
    fontWeight: '500',
  },
  genderOptionTextSelected: {
    color: COACH_PURPLE,
    fontWeight: '700',
  },
  genderCheck: {
    color: COACH_PURPLE,
    fontSize: 16,
    fontWeight: '700',
  },
  confirmBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(37, 32, 56, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  confirmCard: {
    maxHeight: '95%',
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    shadowColor: '#252038',
    shadowOpacity: 0.16,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  confirmTitle: {
    color: COACH_INK,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  confirmCopy: {
    color: '#7F6B90',
    fontSize: 14,
    lineHeight: 22,
    textAlign: 'center',
    marginTop: 10,
  },
  confirmProgressText: {
    color: COACH_PURPLE,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 10,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
    width: '100%',
  },
  confirmCancelBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COACH_CARD_BORDER,
    backgroundColor: '#FAF8FD',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmCancelText: {
    color: COACH_INK,
    fontSize: 14,
    fontWeight: '600',
  },
  confirmSubmitBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: COACH_PURPLE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmSubmitText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
