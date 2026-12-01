import React, { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { useStudentTabShell } from '@/features/daily-diary/StudentTabShellContext';
import { AppButton } from '@/design-system/components/AppButton';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';

export function StudentLogoutAction({ isDark = false }: { isDark?: boolean }) {
  const { user, logout } = useAuth();
  const tabShell = useStudentTabShell();
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const logoutLock = useRef(false);
  const isLive = useDiaryScope(user?.id ?? 'anonymous');

  useEffect(() => {
    if (!tabShell) return;
    if (confirmVisible) tabShell.acquireSwipeLock('logout-modal');
    else tabShell.releaseSwipeLock('logout-modal');
    return () => tabShell.releaseSwipeLock('logout-modal');
  }, [tabShell, confirmVisible]);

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
        setConfirmVisible(false);
      }
    }
  };

  return (
    <>
      <AppButton
        isDark={isDark}
        testID="logout-button"
        label="Đăng xuất"
        icon="logout"
        variant="danger"
        loading={isLoggingOut}
        onPress={() => setConfirmVisible(true)}
      />

      <Modal
        visible={confirmVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isLoggingOut) setConfirmVisible(false);
        }}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đóng xác nhận đăng xuất"
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!isLoggingOut) setConfirmVisible(false);
            }}
          />
          <View accessibilityViewIsModal testID="logout-confirm-dialog" style={styles.modalCard}>
            <Text accessibilityRole="header" style={styles.modalTitle}>
              Bạn muốn đăng xuất?
            </Text>
            <Text style={styles.modalBody}>
              Bạn sẽ thoát khỏi phiên hiện tại và trở về màn hình đăng nhập. Hồ sơ và nhật ký trên máy chủ vẫn được giữ lại.
            </Text>
            <View style={styles.modalActions}>
              <View style={styles.modalActionItem}>
                <AppButton
                  isDark={isDark}
                  testID="logout-cancel-button"
                  label="Hủy"
                  variant="secondary"
                  disabled={isLoggingOut}
                  onPress={() => setConfirmVisible(false)}
                />
              </View>
              <View style={styles.modalActionItem}>
                <AppButton
                  isDark={isDark}
                  testID="logout-confirm-button"
                  label="Đồng ý"
                  variant="danger"
                  loading={isLoggingOut}
                  onPress={() => {
                    void handleConfirmLogout();
                  }}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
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
  modalTitle: { ...typography.h3, color: palette.textPrimary },
  modalBody: { ...typography.bodySmall, color: palette.textSecondary },
  modalActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  modalActionItem: { flex: 1 },
});
