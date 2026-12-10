import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/features/auth/AuthContext';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { CoachIdentity, coachPresentation } from '@/features/coaching/components/CoachPresentation';
import { CoachIconButton } from '@/features/coaching/components/CoachRouteHeader';
import { MessengerBackground } from '@/features/chat/MessengerUi';
import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import { coachingQueryKeys } from '@/features/coaching/coachingQueries';
import { trainerProfileApi } from '@/services/trainerProfileApi';
import { queryClient } from '@/services/queryClient';
import { TrainerProfileResponse } from '@/types/trainer';
import { colors } from '@/design-system/tokens/colors';
import { spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';

export function TrainerHomeScreen() {
  const router = useRouter();
  const { user, logout, refreshUser } = useAuth();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [trainerProfileState, setTrainerProfileState] = useState<{
    actorKey: string;
    profile: TrainerProfileResponse;
  } | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const isMountedRef = useRef(true);
  const canCoachValue = Boolean(user?.capabilities?.canCoach);
  const actorKey = user?.id ?? '';
  const trainerProfile =
    trainerProfileState?.actorKey === actorKey ? trainerProfileState.profile : null;
  const refreshUserRef = useRef(refreshUser);
  const canCoachRef = useRef(canCoachValue);
  const actorKeyRef = useRef(actorKey);
  const requestGenRef = useRef(0);
  const activeRefreshGenRef = useRef(0);

  useEffect(() => {
    refreshUserRef.current = refreshUser;
    canCoachRef.current = canCoachValue;
  }, [refreshUser, canCoachValue]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestGenRef.current += 1;
    };
  }, []);

  const loadTrainerStatus = useCallback(async ({ showRefreshing, forceRefreshAuth }: { showRefreshing: boolean; forceRefreshAuth: boolean }) => {
    const requestGen = ++requestGenRef.current;
    const startedActorKey = actorKeyRef.current;
    const isCurrentRequest = () =>
      isMountedRef.current &&
      requestGen === requestGenRef.current &&
      startedActorKey === actorKeyRef.current;

    if (showRefreshing) {
      activeRefreshGenRef.current = requestGen;
    }

    try {
      const profile = await trainerProfileApi.getMyTrainerProfile();
      if (!isCurrentRequest()) return;
      setTrainerProfileState({ actorKey: startedActorKey, profile });

      const needsCapabilitySync =
        forceRefreshAuth ||
        Boolean(profile.coachingEligibility?.eligible) !== canCoachRef.current ||
        profile.verificationStatus === 'VERIFIED';

      if (needsCapabilitySync) {
        try {
          await refreshUserRef.current?.();
        } catch {
          // Non-fatal: keep profile state if /users/me transiently fails.
        }
        if (!isCurrentRequest()) return;
        await queryClient.invalidateQueries({ queryKey: coachingQueryKeys.all });
      }
    } catch {
      if (!isCurrentRequest()) return;
      if (forceRefreshAuth) {
        try {
          await refreshUserRef.current?.();
        } catch {
          // Ignore transient refresh failures.
        }
      }
    } finally {
      if (showRefreshing && isMountedRef.current && requestGen === activeRefreshGenRef.current) {
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    actorKeyRef.current = actorKey;
    void loadTrainerStatus({ showRefreshing: false, forceRefreshAuth: false });
  }, [actorKey, loadTrainerStatus]);

  const handleRefresh = useCallback(async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    await loadTrainerStatus({ showRefreshing: true, forceRefreshAuth: true });
  }, [isRefreshing, loadTrainerStatus]);

  const handleLogout = async () => {
    if (isLoggingOut) {
      return;
    }

    setIsLoggingOut(true);
    try {
      await logout();
    } finally {
      setIsLoggingOut(false);
    }
  };

  const canCrossActivateStudent =
    Boolean(user?.capabilities?.hasTrainerProfile) &&
    !user?.capabilities?.hasStudentProfile;

  const canCoach = Boolean(user?.capabilities?.canCoach);
  const verificationStatus = trainerProfile?.verificationStatus ?? (canCoach ? 'VERIFIED' : 'NOT_SUBMITTED');

  const authorityTitle = canCoach
    ? 'Quyền huấn luyện: Đã được cấp'
    : verificationStatus === 'PENDING'
      ? 'Quyền huấn luyện: Đang chờ Admin xét duyệt'
      : verificationStatus === 'REJECTED'
        ? 'Quyền huấn luyện: Hồ sơ bị từ chối'
        : verificationStatus === 'SUSPENDED'
          ? 'Quyền huấn luyện: Đang bị tạm ngưng'
          : 'Quyền huấn luyện: Chưa nộp hồ sơ xác minh';

  const authorityDescription = canCoach
    ? trainerProfile && !trainerProfile.acceptingStudents
      ? 'Hồ sơ đã được xác minh, nhưng bạn đang tắt nhận học viên nên học viên chưa tìm thấy bạn theo tên. Hãy bật chế độ nhận học viên trong hồ sơ.'
      : 'Bạn đã được xác minh và có thể nhận, huấn luyện học viên theo quyền hiện tại.'
    : verificationStatus === 'PENDING'
      ? 'Hồ sơ xác minh đã được gửi tới quản trị viên. Sau khi được phê duyệt và bật nhận học viên, học viên mới có thể tìm thấy bạn theo tên.'
      : verificationStatus === 'REJECTED'
        ? 'Hồ sơ xác minh trước đó bị từ chối. Hãy mở Hồ sơ xác minh để xem lý do, chỉnh sửa và gửi lại cho Admin.'
        : verificationStatus === 'SUSPENDED'
          ? 'Hồ sơ xác minh hoặc trạng thái hoạt động hiện bị tạm ngưng theo chính sách nền tảng.'
          : 'Tạo hồ sơ hoặc định danh công khai (public slug) chưa tự động cấp quyền huấn luyện hay đưa bạn vào danh bạ học viên. Hãy nộp hồ sơ xác minh để Admin xét duyệt.';

  const verificationCtaLabel = canCoach
    ? trainerProfile && !trainerProfile.acceptingStudents
      ? 'Bật nhận học viên trong hồ sơ'
      : null
    : verificationStatus === 'PENDING'
      ? 'Xem trạng thái hồ sơ xác minh'
      : verificationStatus === 'REJECTED'
        ? 'Xem lý do & gửi lại hồ sơ xác minh'
        : verificationStatus === 'SUSPENDED'
          ? 'Xem chi tiết hồ sơ xác minh'
          : 'Nộp hồ sơ xác minh';

  return <SafeAreaView edges={['top']} style={coachPresentation.screen}>
    <MessengerBackground />
    <ScrollView testID="trainer-home-screen" contentContainerStyle={[coachPresentation.content, { paddingTop: spacing.xl, paddingBottom: spacing.xxl + STUDENT_BOTTOM_NAV_CLEARANCE }]}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />}>
      <Text accessibilityRole="header" style={[typography.h2, { color: colors.neutral[0] }]}>GymStar</Text>
      <CoachIdentity name={user?.displayName || user?.email || 'Huấn luyện viên'} status="Huấn luyện viên" coach />
      <AppCard testID="trainer-authority-banner" accessibilityRole="alert">
        <View style={coachPresentation.sectionHead}>
          <Text style={[coachPresentation.sectionTitle, { flex: 1 }]}>{authorityTitle}</Text>
          <CoachIconButton testID="trainer-refresh-status-button" label="Làm mới trạng thái xác minh" icon="refresh"
            disabled={isRefreshing} busy={isRefreshing} onPress={handleRefresh} />
        </View>
        {!canCoach || trainerProfile?.acceptingStudents === false ? <Text style={coachPresentation.caption}>{authorityDescription}</Text> : null}
        {verificationCtaLabel ? <AppButton testID="trainer-submit-verification-cta" label={verificationCtaLabel}
          accessibilityLabel={verificationCtaLabel} icon="shield" onPress={() => router.push('/(app)/trainer-profile')} /> : null}
      </AppCard>
      <View style={coachPresentation.grid}>
        <NavigationAction tile testID="trainer-view-coaching-button" title="Học viên" icon="coaching" accessibilityLabel="Quản lý quan hệ huấn luyện" onPress={() => router.push('/coaching' as never)} />
        <NavigationAction tile title="Lịch hẹn" icon="calendar" accessibilityLabel="Lịch hẹn huấn luyện" onPress={() => router.push('/appointments' as never)} />
        <NavigationAction tile testID="trainer-view-exercise-library-button" title="Bài tập" icon="exercise" accessibilityLabel="Mở thư viện bài tập" onPress={() => router.push('/exercises' as never)} />
        <NavigationAction tile testID="trainer-view-ai-knowledge-button" title="Kiến thức · AI" icon="knowledge" accessibilityLabel="Tra cứu kiến thức thể hình AI" onPress={() => router.push('/ai-knowledge' as never)} />
      </View>
      <NavigationAction testID="trainer-view-profile-button" title="Hồ sơ & xác minh" icon="profile" accessibilityLabel="Xem hoặc chỉnh sửa hồ sơ huấn luyện viên" onPress={() => router.push('/(app)/trainer-profile')} />
      {canCrossActivateStudent ? <AppCard testID="trainer-cross-activate-card" title="Tự tập luyện" icon="goal">
        <AppButton testID="trainer-cross-activate-student-button" label="Thêm hồ sơ học viên" icon="plus" variant="ghost" accessibilityLabel="Kích hoạt hồ sơ học viên" onPress={() => router.push('/(onboarding)/student')} />
      </AppCard> : null}
      <AppButton testID="trainer-logout-button" label="Đăng xuất" accessibilityLabel="Đăng xuất" icon="logout" variant="ghost" disabled={isLoggingOut} loading={isLoggingOut} onPress={handleLogout} />
    </ScrollView>
  </SafeAreaView>;
}
