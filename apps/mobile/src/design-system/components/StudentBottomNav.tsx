import React, { useContext } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { AppIcon, type AppIconName } from './AppIcon';
import { colors } from '../tokens/colors';
import { radius } from '../tokens/radius';
import { layout, spacing } from '../tokens/spacing';

export type StudentTabKey = 'home' | 'library' | 'chatbot' | 'coach' | 'profile';

export const STUDENT_BOTTOM_NAV_CLEARANCE = 112;

type StudentBottomNavItem = {
  key: StudentTabKey;
  label: string;
  route: string;
  icon: AppIconName;
  testID: string;
};

export const STUDENT_NAV_ITEMS: readonly StudentBottomNavItem[] = [
  { key: 'home', label: 'Trang chủ', route: '/(app)', icon: 'home', testID: 'student-tab-home' },
  { key: 'library', label: 'Thư viện bài tập', route: '/(app)/exercises', icon: 'workout', testID: 'student-tab-library' },
  { key: 'chatbot', label: 'Chatbot', route: '/(app)/chatbot', icon: 'chatbot', testID: 'student-tab-chatbot' },
  { key: 'coach', label: 'Huấn luyện viên', route: '/(app)/coach', icon: 'coaching', testID: 'student-tab-coach' },
  { key: 'profile', label: 'Cá nhân', route: '/(app)/profile', icon: 'profile', testID: 'student-tab-profile' },
];

export type StudentBottomNavProps = {
  activeTab: StudentTabKey;
  variant?: 'light' | 'dark' | 'qr';
};

export function StudentBottomNav({ activeTab, variant = 'light' }: StudentBottomNavProps) {
  const router = useRouter();
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const { status, user, activeCapability } = useAuth();

  if (
    status !== 'AUTHENTICATED' ||
    activeCapability !== 'STUDENT' ||
    !user?.capabilities?.hasStudentProfile
  ) {
    return null;
  }

  const isDarkNav = variant === 'dark';
  const isQrNav = variant === 'qr';
  const barBackground = isDarkNav ? '#080808' : isQrNav ? '#263536' : '#FFFFFF';
  const barBorder = isDarkNav ? '#232323' : isQrNav ? '#526060' : colors.neutral[200];
  const inactiveIcon = isDarkNav ? '#888888' : isQrNav ? '#C4CECE' : '#8D889D';
  const activeIcon = isQrNav ? colors.neutral[0] : colors.brand[600];
  const activeSurface = isDarkNav ? '#202020' : isQrNav ? '#FFFFFF20' : colors.brand[50];
  const chatbotBg = isDarkNav ? '#315EFB' : colors.brand[500];
  const chatbotBorder = isDarkNav ? '#000000' : isQrNav ? '#304040' : colors.neutral[50];

  const handleNavigate = (item: StudentBottomNavItem) => {
    if (item.key === activeTab && item.key !== 'library' && item.key !== 'coach') {
      return;
    }
    router.replace(item.route as never);
  };

  return (
    <View
      testID="student-bottom-nav"
      accessibilityRole="tablist"
      accessibilityLabel="Điều hướng chính"
      style={[
        styles.wrapper,
        {
          paddingBottom: Math.max(spacing.md, insets.bottom),
        },
      ]}
    >
      <View
        style={[
          styles.bar,
          {
            backgroundColor: barBackground,
            borderColor: barBorder,
            maxWidth: layout.mobileContentMaxWidth,
          },
        ]}
      >
        {STUDENT_NAV_ITEMS.map((item) => {
          const isActive = item.key === activeTab;
          const isChatbot = item.key === 'chatbot';
          const webTooltipProps = Platform.OS === 'web' ? ({ title: item.label } as Record<string, string>) : {};

          return (
            <Pressable
              key={item.key}
              testID={item.testID}
              accessibilityRole="tab"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: isActive }}
              onPress={() => handleNavigate(item)}
              {...webTooltipProps}
              style={({ pressed }) => [
                styles.slot,
                isChatbot ? styles.chatbotButton : styles.regularButton,
                isChatbot
                  ? {
                      backgroundColor: chatbotBg,
                      borderColor: chatbotBorder,
                      opacity: pressed ? 0.9 : 1,
                    }
                  : {
                      backgroundColor: isActive || pressed ? activeSurface : 'transparent',
                    },
              ]}
            >
              <AppIcon
                name={item.icon}
                size={isChatbot ? 30 : 24}
                color={isChatbot ? colors.neutral[0] : isActive ? activeIcon : inactiveIcon}
              />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.xs,
    pointerEvents: 'box-none',
  },
  bar: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    borderWidth: 1,
    borderRadius: radius.xl,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    shadowColor: '#302542',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 8,
  },
  slot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  regularButton: {
    width: 48,
    height: 48,
    borderRadius: radius.lg,
  },
  chatbotButton: {
    width: 62,
    height: 62,
    borderRadius: 22,
    borderWidth: 4,
    marginTop: -26,
    shadowColor: '#7055DB',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 14,
    elevation: 10,
  },
});
