import { ActivityIndicator, Pressable, Text, View } from '@/design-system/surfaces';
import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { StyleSheet } from 'react-native';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { useTabCommands } from '@/features/daily-diary/StudentTabShellContext';
import { colors, getSemanticColors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { LogoutDoorIcon } from './SocialContactIcons';

export function StudentLogoutAction({ isDark = false }: { isDark?: boolean }) {
  const paletteForMode = getSemanticColors(isDark);
  const danger = isDark ? paletteForMode.dangerText : paletteForMode.dangerPressed;
  const { user, logout } = useAuth();
  const tabShell = useTabCommands();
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
      <Pressable
        testID="logout-button"
        accessibilityRole="button"
        accessibilityLabel="Đăng xuất"
        accessibilityState={{ disabled: isLoggingOut, busy: isLoggingOut }}
        disabled={isLoggingOut}
        onPress={() => setConfirmVisible(true)}
        style={({ pressed }) => [styles.logoutButton, { backgroundColor: paletteForMode.dangerSurface }, pressed && { opacity: 0.75 }]}
      >
        {isLoggingOut ? (
          <ActivityIndicator color={danger} size="small" />
        ) : (
          <LogoutDoorIcon color={danger} size={20} />
        )}
        <Text style={[styles.logoutLabel, { color: danger }]}>Đăng xuất</Text>
      </Pressable>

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
            <View style={[styles.dialogSymbol, { backgroundColor: paletteForMode.dangerSurface }]} accessible={false} aria-hidden>
              <LogoutDoorIcon color={danger} size={25} />
            </View>
            <Text accessibilityRole="header" style={styles.modalTitle}>
              Bạn muốn đăng xuất?
            </Text>
            <Text style={styles.modalBody}>
              Bạn sẽ trở về màn hình đăng nhập. Hồ sơ và lịch sử tập luyện vẫn được giữ lại.
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                testID="logout-cancel-button"
                accessibilityRole="button"
                accessibilityLabel="Hủy"
                disabled={isLoggingOut}
                onPress={() => setConfirmVisible(false)}
                style={({ pressed }) => [styles.cancelAction, pressed && { backgroundColor: '#FAF9FD' }]}
              >
                <Text style={styles.cancelLabel}>Hủy</Text>
              </Pressable>
              <Pressable
                testID="logout-confirm-button"
                accessibilityRole="button"
                accessibilityLabel="Xác nhận đăng xuất"
                accessibilityState={{ disabled: isLoggingOut, busy: isLoggingOut }}
                disabled={isLoggingOut}
                onPress={() => {
                  void handleConfirmLogout();
                }}
                style={({ pressed }) => [styles.confirmAction, pressed && { opacity: 0.9 }]}
              >
                {isLoggingOut ? (
                  <ActivityIndicator color={colors.neutral[0]} size="small" />
                ) : (
                  <Text style={styles.confirmLabel}>Đăng xuất</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    width: '100%',
    minHeight: 50,
    marginTop: 2,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
  },
  logoutLabel: {
    ...typography.label,
    fontSize: 15,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(37, 32, 56, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.neutral[0],
    borderRadius: 23,
    paddingVertical: 27,
    paddingHorizontal: 23,
  },
  dialogSymbol: {
    width: 48,
    height: 48,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 15,
  },
  modalTitle: {
    ...typography.h2,
    fontSize: 21,
    lineHeight: 28,
    color: palette.textPrimary,
  },
  modalBody: {
    ...typography.bodySmall,
    fontSize: 14,
    lineHeight: 24,
    color: palette.textSecondary,
    marginTop: 11,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 24,
  },
  cancelAction: {
    flex: 1,
    minHeight: 46,
    borderWidth: 1,
    borderColor: '#E6E1ED',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 8,
    backgroundColor: colors.neutral[0],
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelLabel: {
    ...typography.label,
    fontSize: 14,
    fontWeight: '600',
    color: palette.textPrimary,
  },
  confirmAction: {
    flex: 1,
    minHeight: 46,
    borderWidth: 1,
    borderColor: colors.danger[700],
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 8,
    backgroundColor: colors.danger[700],
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmLabel: {
    ...typography.label,
    fontSize: 14,
    fontWeight: '600',
    color: colors.neutral[0],
  },
});
