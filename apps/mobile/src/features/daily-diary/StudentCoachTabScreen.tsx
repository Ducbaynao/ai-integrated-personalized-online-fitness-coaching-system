import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { coachingApi } from '@/services/coachingApi';
import { coachingQueryKeys } from '@/features/coaching/coachingQueries';
import { coachingErrorMessage } from '@/features/coaching/coachingMessages';
import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import {
  STUDENT_BOTTOM_NAV_CLEARANCE,
  StudentBottomNav,
} from '@/design-system/components/StudentBottomNav';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';

export function StudentCoachTabScreen() {
  const router = useRouter();
  const { user, activeCapability } = useAuth();
  const allowed = activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);

  const currentQuery = useQuery({
    queryKey: [...coachingQueryKeys.all, 'current', user?.id ?? ''],
    queryFn: () => coachingApi.getCurrentContext(),
    enabled: allowed && Boolean(user?.id),
    staleTime: 10_000,
  });

  const outcome = currentQuery.data;
  const rel = outcome?.relationship ?? null;
  const isConnected = rel !== null && (rel.status === 'ACTIVE' || rel.status === 'PAUSED');

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <ScrollView
        testID="student-coach-tab-screen"
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={currentQuery.isRefetching}
            onRefresh={() => void currentQuery.refetch()}
          />
        }
      >
        <View style={[styles.content, { maxWidth: layout.mobileContentMaxWidth }]}>
          <View style={styles.header}>
            <Text style={styles.eyebrow}>ĐỒNG HÀNH TẬP LUYỆN</Text>
            <Text accessibilityRole="header" style={styles.title}>
              Huấn luyện viên
            </Text>
            <Text style={styles.subtitle}>
              {isConnected
                ? 'Theo dõi đề xuất lịch tập, lịch hẹn và trao đổi trực tiếp.'
                : 'Quét mã QR hoặc xem lời mời để kết nối với huấn luyện viên.'}
            </Text>
          </View>

          {currentQuery.isPending ? (
            <AppCard state="loading" title="Đang kiểm tra quan hệ huấn luyện" message="Vui lòng chờ trong giây lát." />
          ) : currentQuery.isError ? (
            <AppCard
              state="error"
              title="Không thể tải trạng thái huấn luyện"
              message={coachingErrorMessage(currentQuery.error)}
              onRetry={() => void currentQuery.refetch()}
            />
          ) : isConnected && rel ? (
            <>
              <AppCard testID="coach-tab-connected-card">
                <Text style={styles.roleLabel}>HUẤN LUYỆN VIÊN CỦA BẠN</Text>
                <Text accessibilityRole="header" style={styles.trainerName}>
                  {rel.counterparty.displayName}
                </Text>
                <Text style={styles.subtitle}>
                  Trạng thái: {rel.status === 'ACTIVE' ? 'Đang hoạt động' : 'Đang tạm dừng'}
                </Text>
                <View style={styles.actionsGap}>
                  <AppButton
                    testID="coach-tab-relationship-detail"
                    label="Xem hồ sơ quan hệ & quyền chia sẻ"
                    icon="coaching"
                    onPress={() => router.push(`/coaching/${rel.id}` as never)}
                  />
                  <AppButton
                    testID="coach-tab-direct-chat"
                    label="Nhắn tin trực tiếp với HLV"
                    icon="chat"
                    variant="secondary"
                    onPress={() => router.push('/chat' as never)}
                  />
                </View>
              </AppCard>

              <NavigationAction
                testID="coach-tab-schedule-proposals"
                title="Đề xuất lịch tập từ HLV"
                description="Xem và chấp nhận hoặc từ chối toàn bộ đề xuất lịch."
                accessibilityLabel="Xem đề xuất lịch tập từ huấn luyện viên"
                icon="calendar"
                onPress={() => router.push('/workout-schedule-proposals' as never)}
              />
              <NavigationAction
                testID="coach-tab-change-proposals"
                title="Đề xuất đổi hoặc hủy buổi tập"
                accessibilityLabel="Xem đề xuất đổi hoặc hủy buổi tập"
                icon="history"
                onPress={() => router.push('/workout-change-proposals' as never)}
              />
              <NavigationAction
                testID="coach-tab-appointments"
                title="Lịch hẹn với huấn luyện viên"
                accessibilityLabel="Xem lịch hẹn với huấn luyện viên"
                icon="calendar"
                onPress={() => router.push('/appointments' as never)}
              />
            </>
          ) : (
            <AppCard testID="coach-tab-unconnected-card" title="Chưa kết nối huấn luyện viên" icon="coaching">
              <Text style={styles.subtitle}>
                Bạn có thể quét mã QR của huấn luyện viên hoặc xem mã QR cá nhân để gửi lời mời huấn luyện.
              </Text>
              <AppButton
                testID="coach-tab-open-qr-scanner"
                label="Quét mã QR huấn luyện viên"
                icon="coaching"
                onPress={() =>
                  router.push({ pathname: '/coaching/qr', params: { targetRole: 'TRAINER' } } as never)
                }
              />
              <AppButton
                testID="coach-tab-open-my-qr"
                label="Mã QR học viên của tôi"
                variant="secondary"
                icon="profile"
                onPress={() => router.push('/coaching/my-qr' as never)}
              />
              <AppButton
                testID="coach-tab-open-coaching-hub"
                label="Xem lời mời & danh sách HLV"
                variant="ghost"
                icon="arrow"
                onPress={() => router.push('/coaching' as never)}
              />
            </AppCard>
          )}
        </View>
      </ScrollView>

      <StudentBottomNav activeTab="coach" variant="light" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FAF9FD' },
  scrollContent: { padding: layout.mobileScreenPadding, alignItems: 'center' },
  content: { width: '100%', gap: spacing.lg },
  header: { gap: 4, marginTop: spacing.xs },
  eyebrow: {
    fontFamily: fontFamily.bold,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 1.5,
    color: '#7055DB',
  },
  title: { ...typography.h1, color: '#25223A' },
  subtitle: { ...typography.bodySmall, color: '#777488' },
  roleLabel: { ...typography.caption, fontFamily: fontFamily.semiBold, color: '#7055DB' },
  trainerName: { ...typography.h2, color: '#25223A' },
  actionsGap: { gap: spacing.sm, marginTop: spacing.xs },
});
