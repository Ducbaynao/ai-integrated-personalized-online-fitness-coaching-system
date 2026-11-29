import React, { useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { CapabilitySwitcher } from '@/components/CapabilitySwitcher';
import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import { colors } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { useDiaryScope } from './useDiaryScope';

export function StudentProfileFooterHub({ logoutFirst = false, headerContent, isDark }: { logoutFirst?: boolean; headerContent?: React.ReactNode; isDark?: boolean } = {}) {
  const router = useRouter();
  const { user, logout } = useAuth();
  const [confirmLogoutVisible, setConfirmLogoutVisible] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const logoutLock = useRef(false);
  const isLive = useDiaryScope(user?.id ?? 'anonymous');

  const isDualRole =
    Boolean(user?.capabilities?.hasStudentProfile) &&
    Boolean(user?.capabilities?.hasTrainerProfile);
  const canCrossActivateTrainer =
    Boolean(user?.capabilities?.hasStudentProfile) &&
    !user?.capabilities?.hasTrainerProfile;

  const handleConfirmLogout = async () => {
    if (logoutLock.current || !isLive()) return;
    logoutLock.current = true;
    setIsLoggingOut(true);
    try {
      await logout();
    } finally {
      logoutLock.current = false;
      if (isLive()) {
        setIsLoggingOut(false);
        setConfirmLogoutVisible(false);
      }
    }
  };

  const logoutAction = <AppButton isDark={isDark}
    testID="logout-button"
    label="Đăng xuất"
    icon="logout"
    variant="danger"
    loading={isLoggingOut}
    onPress={() => setConfirmLogoutVisible(true)}
  />;

  return (
    <View testID="student-profile-hub" style={styles.container}>
      {logoutFirst ? logoutAction : null}
      {headerContent}
      {isDualRole ? <CapabilitySwitcher isDark={isDark} /> : null}

      <AppCard isDark={isDark} title="Tập luyện và kế hoạch" icon="workout">
        <NavigationAction isDark={isDark}
          testID="profile-nav-workout-plans"
          title="Kế hoạch tập luyện"
          description="Tạo, kích hoạt hoặc xem phiên bản kế hoạch."
          accessibilityLabel="Mở kế hoạch tập luyện"
          icon="workout"
          onPress={() => router.push('/workout-plans' as never)}
        />
        <NavigationAction isDark={isDark}
          testID="profile-nav-workout-schedule"
          title="Lịch tập dự kiến"
          description="Xem buổi dự kiến, bắt đầu hoặc đổi lịch."
          accessibilityLabel="Mở lịch tập dự kiến"
          icon="calendar"
          onPress={() => router.push('/workouts/schedule' as never)}
        />
        <NavigationAction isDark={isDark}
          testID="profile-nav-workout-current"
          title="Buổi tập đang thực hiện"
          accessibilityLabel="Mở buổi tập đang thực hiện"
          icon="play"
          onPress={() => router.push('/workouts/current' as never)}
        />
        <NavigationAction isDark={isDark}
          testID="profile-nav-workout-history"
          title="Lịch sử tập luyện"
          accessibilityLabel="Mở lịch sử tập luyện"
          icon="history"
          onPress={() => router.push('/workouts/history' as never)}
        />
      </AppCard>

      <AppCard isDark={isDark} title="Mục tiêu, số đo và dinh dưỡng" icon="goal">
        <NavigationAction isDark={isDark}
          testID="profile-nav-goals"
          title="Mục tiêu thể chất"
          accessibilityLabel="Quản lý mục tiêu thể chất"
          icon="goal"
          onPress={() => router.push('/goals' as never)}
        />
        <NavigationAction isDark={isDark}
          testID="profile-nav-nutrition"
          title="Nhật ký dinh dưỡng"
          accessibilityLabel="Mở nhật ký dinh dưỡng"
          icon="nutrition"
          onPress={() => router.push('/nutrition' as never)}
        />
        <NavigationAction isDark={isDark}
          testID="profile-nav-measurements"
          title="Số đo cơ thể"
          accessibilityLabel="Mở nhật ký số đo cơ thể"
          icon="measurement"
          onPress={() => router.push('/measurements' as never)}
        />
        <NavigationAction isDark={isDark}
          testID="profile-nav-progress"
          title="Bảng tiến độ & ảnh tiến độ"
          accessibilityLabel="Xem bảng điều khiển tiến độ và ảnh tiến độ"
          icon="progress"
          onPress={() => router.push('/progress' as never)}
        />
      </AppCard>

      <AppCard isDark={isDark} title="Thông báo, đánh giá và huấn luyện" icon="bell">
        <NavigationAction isDark={isDark}
          testID="profile-nav-coaching"
          title="Quan hệ huấn luyện"
          accessibilityLabel="Quản lý quan hệ huấn luyện"
          icon="coaching"
          onPress={() => router.push('/coaching' as never)}
        />
        <NavigationAction isDark={isDark}
          testID="profile-nav-attention"
          title="Đánh giá và tín hiệu chú ý"
          accessibilityLabel="Xem đánh giá và tín hiệu chú ý"
          icon="attention"
          onPress={() => router.push('/attention' as never)}
        />
        <NavigationAction isDark={isDark}
          testID="profile-nav-notifications"
          title="Thông báo"
          accessibilityLabel="Mở trung tâm thông báo"
          icon="bell"
          onPress={() => router.push('/notifications' as never)}
        />
        <NavigationAction isDark={isDark}
          testID="profile-nav-push"
          title="Cài đặt nhắc nhở"
          accessibilityLabel="Mở cài đặt nhắc nhở"
          icon="bell"
          onPress={() => router.push('/notifications/push' as never)}
        />
      </AppCard>

      {canCrossActivateTrainer ? (
        <AppCard isDark={isDark} testID="profile-cross-activate-trainer-card" title="Trở thành huấn luyện viên" icon="coaching">
          <Text style={styles.note}>
            Kích hoạt hồ sơ huấn luyện viên trên chính tài khoản này để chuẩn bị cho quy trình xác minh.
          </Text>
          <AppButton isDark={isDark}
            testID="profile-cross-activate-trainer-button"
            label="Tạo hồ sơ huấn luyện viên"
            icon="coaching"
            variant="secondary"
            onPress={() => router.push('/(onboarding)/trainer' as never)}
          />
        </AppCard>
      ) : null}

      {!logoutFirst ? logoutAction : null}

      <Modal
        visible={confirmLogoutVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isLoggingOut) setConfirmLogoutVisible(false);
        }}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đóng xác nhận đăng xuất"
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!isLoggingOut) setConfirmLogoutVisible(false);
            }}
          />
          <View testID="logout-confirm-dialog" style={styles.modalCard}>
            <Text accessibilityRole="header" style={styles.modalTitle}>
              Bạn muốn đăng xuất?
            </Text>
            <Text style={styles.modalBody}>
              Bạn sẽ thoát khỏi phiên hiện tại và trở về màn hình đăng nhập. Hồ sơ và nhật ký trên máy chủ vẫn được giữ lại.
            </Text>
            <View style={styles.modalActions}>
              <View style={styles.modalActionItem}>
                <AppButton isDark={isDark}
                  testID="logout-cancel-button"
                  label="Hủy"
                  variant="secondary"
                  disabled={isLoggingOut}
                  onPress={() => setConfirmLogoutVisible(false)}
                />
              </View>
              <View style={styles.modalActionItem}>
                <AppButton isDark={isDark}
                  testID="logout-confirm-button"
                  label="Đồng ý"
                  variant="danger"
                  loading={isLoggingOut}
                  onPress={handleConfirmLogout}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.lg, marginTop: spacing.sm },
  note: { ...typography.bodySmall, color: '#777488' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(37, 32, 56, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.neutral[0],
    borderRadius: radius.xl,
    padding: spacing.xl,
    gap: spacing.md,
  },
  modalTitle: { ...typography.h3, color: '#25223A' },
  modalBody: { ...typography.bodySmall, color: '#777488' },
  modalActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  modalActionItem: { flex: 1 },
});
