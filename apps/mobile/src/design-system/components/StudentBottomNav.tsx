import { InvitationContext } from '@/features/chat/connectionData';
import React, { useContext } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import {
  STUDENT_TAB_ROUTES,
  useStudentTabShell,
  type StudentTabKey,
} from '@/features/daily-diary/StudentTabShellContext';
import { AppIcon, type AppIconName } from './AppIcon';
import { colors } from '../tokens/colors';
import { radius } from '../tokens/radius';
import { layout, spacing } from '../tokens/spacing';

export type { StudentTabKey };

export const STUDENT_BOTTOM_NAV_CLEARANCE = 112;

type StudentBottomNavItem = {
  key: StudentTabKey;
  label: string;
  route: string;
  icon: AppIconName;
  testID: string;
};

export const STUDENT_NAV_ITEMS: readonly StudentBottomNavItem[] = [
  { key: 'home', label: 'Trang chủ', route: STUDENT_TAB_ROUTES.home, icon: 'home', testID: 'student-tab-home' },
  { key: 'personalize', label: 'Cá nhân hóa lịch tập và bữa ăn', route: STUDENT_TAB_ROUTES.personalize, icon: 'calendarAdd', testID: 'student-tab-personalize' },
  { key: 'chatbot', label: 'ChatGiHiHi', route: STUDENT_TAB_ROUTES.chatbot, icon: 'chatbot', testID: 'student-tab-chatbot' },
  { key: 'messages', label: 'Tin nhắn', route: STUDENT_TAB_ROUTES.messages, icon: 'chat', testID: 'student-tab-messages' },
  { key: 'profile', label: 'Cá nhân', route: STUDENT_TAB_ROUTES.profile, icon: 'profile', testID: 'student-tab-profile' },
];

export type StudentBottomNavProps = {
  activeTab: StudentTabKey;
  variant?: 'light';
  allowActiveTabPress?: boolean;
};

export function StudentBottomNav({ activeTab, allowActiveTabPress = false }: StudentBottomNavProps) {
  const router = useRouter();
  const {pending} = useContext(InvitationContext);
  const tabShell = useStudentTabShell();
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const { status, user, activeCapability } = useAuth();

  if (
    status !== 'AUTHENTICATED' ||
    !(activeCapability === 'STUDENT' ? user?.capabilities?.hasStudentProfile
      : activeCapability === 'TRAINER' && user?.capabilities?.hasTrainerProfile)
  ) {
    return null;
  }

  // Đợt 7A UI19-002: Unified Light Mode across all 5 Student tabs & nav.
  const barBackground = colors.neutral[0];
  const barBorder = colors.neutral[200];
  const inactiveIcon = '#8D889D';
  const activeIcon = colors.brand[600];
  const activeSurface = colors.brand[50];
  const chatbotBg = colors.brand[500];
  const chatbotBorder = colors.neutral[50];

  const handleNavigate = (item: StudentBottomNavItem) => {
    if (tabShell?.hostedInTabs) {
      // Let TabRouter resolve queued taps, including the currently rendered tab.
      // A render-time same-tab guard can drop the final tap in a rapid sequence.
      tabShell.navigateToTab(item.key);
      return;
    }
    if (item.key === activeTab && !allowActiveTabPress) return;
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
            maxWidth: layout.prototypeContentMaxWidth,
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
              accessibilityLabel={pending && item.key==='messages'?'Tin nhắn, có lời mời':item.label}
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
                size={isChatbot ? 24 : 22}
                color={isChatbot ? colors.neutral[0] : isActive ? activeIcon : inactiveIcon}
              />
              <Text numberOfLines={1} maxFontSizeMultiplier={1.25} style={{fontSize:10,fontWeight:'600',color:isChatbot?'white':isActive?activeIcon:inactiveIcon}}>
                {({home:'Trang chủ',personalize:'Lịch',chatbot:'Trợ lý',messages:'Tin nhắn',profile:'Cá nhân'})[item.key]}
              </Text>
              {pending && item.key==='messages' && <View testID="pending-invitation-dot"
                style={{position:'absolute',top:5,right:'22%',width:11,height:11,borderRadius:6,backgroundColor:'#BE2455',borderColor:'white',borderWidth:1}}/>}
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
    paddingTop: spacing.xs,
    backgroundColor: colors.neutral[0],
    borderTopWidth: 1,
    borderColor: colors.neutral[200],
    pointerEvents: 'box-none',
  },
  bar: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: spacing.sm,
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
    flex: 1,
    height: 48,
    borderRadius: radius.lg,
  },
  chatbotButton: {
    width: 62,
    height: 62,
    borderRadius: 22,
    borderWidth: 4,
    marginTop: -16,
    shadowColor: '#7055DB',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 14,
    elevation: 10,
  },
});
