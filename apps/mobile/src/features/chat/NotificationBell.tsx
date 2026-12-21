import React, { useCallback, useState } from 'react';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { useChatMotion } from './MotionSurface';
import { connectionLabel, scheduleNotice } from './chatBannerState';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { chatApi } from '@/services/chatApi';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors } from '@/design-system/tokens/colors';
import { useChatUpdates } from './useChatUpdates';
import { useStudentTabShell } from '@/features/daily-diary/StudentTabShellContext';

export function notificationKey(actor: string, role: string) {
  const { authEpoch, capabilityEpoch } = getAuthSessionBinding();
  return ['chat', actor, role, 'notifications', authEpoch, capabilityEpoch] as const;
}

function LiveBell({ actor, role }: { actor: string; role: string }) {
  useChatUpdates(actor, role);
  const count = useQuery({
    queryKey: [...notificationKey(actor, role), 'count'],
    queryFn: async ({ signal }) => {
      let page = await chatApi.notifications(0, true);
      if (page.unreadCount != null) return page.unreadCount;
      // Older servers ignore unreadOnly. Do not treat a single page as the total.
      const ids = new Set<string>();
      for (;;) {
        for (const item of page.items) if (!item.readAt) ids.add(item.id);
        if (!page.hasMore) return ids.size;
        if (signal.aborted) throw new Error('Đã đóng trang chủ.');
        const nextPage = page.page + 1;
        page = await chatApi.notifications(nextPage, true);
        if (page.page !== nextPage) throw new Error('Không thể xác định trang thông báo.');
      }
    },
    gcTime: 0,
    refetchInterval: 30_000,
    retry: false,
  });
  return <BellButton actor={actor} role={role} count={count.isError ? undefined : count.data} />;
}

export function NotificationBell() {
  const shell = useStudentTabShell();
  const { user, activeCapability, sessionCapability } = useAuth();
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const role = sessionCapability ?? activeCapability;
  return focused && (!shell || shell.activeTab === 'home') && user?.id && role ? (
    <LiveBell actor={user.id} role={role} />
  ) : (
    <BellButton />
  );
}

const seenCounts = new Map<string, number>();
function BellButton({ count, actor, role }: { count?: number; actor?: string; role?: string }) {
  const router = useRouter();
  const motion = useChatMotion();
  const [open, setOpen] = useState(false);
  const [swing] = useState(() => new Animated.Value(0));
  const id = actor + ':' + role;
  React.useEffect(() => {
    if (count == null || !actor) return;
    const before = seenCounts.get(id) ?? 0;
    seenCounts.set(id, count);
    if (!motion || count <= before) return;
    swing.setValue(0);
    const anim = Animated.timing(swing, { toValue: 1, duration: 580, useNativeDriver: Platform.OS !== 'web' });
    anim.start();
    return () => {
      anim.stop();
      swing.setValue(0);
    };
  }, [actor, id, count, swing, motion]);
  const preview = useQuery({
    queryKey: [...notificationKey(actor ?? '', role ?? ''), 'preview'],
    queryFn: () => chatApi.notifications(0, false),
    gcTime: 0,
    retry: false,
    enabled: !!actor && open,
    refetchInterval: open ? 15000 : false,
  });
  const show = (url: string) => {
    setOpen(false);
    router.push(url as never);
  };
  const rotate = swing.interpolate({
    inputRange: [0, 0.16, 0.36, 0.55, 0.76, 1],
    outputRange: ['0deg', '16deg', '-13deg', '8deg', '-5deg', '0deg'],
  });
  return (
    <>
      <Pressable
        accessibilityRole="button"
        testID="home-notifications"
        style={styles.bell}
        accessibilityLabel={count == null ? 'Thông báo' : 'Thông báo, ' + count + ' chưa đọc'}
        onPress={() => (actor ? setOpen(true) : show('/notifications'))}
      >
        <Animated.View style={{ transform: [{ translateY: -8 }, { rotate }, { translateY: 8 }] }}>
          <AppIcon name="bell" size={23} color="white" />
        </Animated.View>
        {!!count && (
          <Animated.View
            style={[
              styles.counter,
              {
                transform: [{ scale: swing.interpolate({ inputRange: [0, 0.25, 1], outputRange: [1, 1.2, 1] }) }],
              },
            ]}
          >
            <Text style={styles.count}>{count > 99 ? '99+' : count}</Text>
          </Animated.View>
        )}
      </Pressable>
      {open && (
        <GymStarSheet
          bottom
          swipeDown
          title="Thông báo"
          onClose={() => setOpen(false)}
          headerAction={
            <Pressable
              accessibilityLabel="Tùy chọn thông báo"
              accessibilityRole="button"
              style={styles.gear}
              onPress={() => show('/notifications/push')}
            >
              <AppIcon name="settings" color={colors.brand[600]} />
            </Pressable>
          }
        >
          {preview.isError ? (
            <Pressable style={styles.item} onPress={() => void preview.refetch()}>
              <Text>Chưa tải được · Thử lại</Text>
            </Pressable>
          ) : preview.isPending ? (
            <Text>Đang tải…</Text>
          ) : !preview.data?.items.length ? (
            <Text style={styles.body}>Bạn chưa có thông báo.</Text>
          ) : (
            preview.data.items.slice(0, 3).map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                style={styles.item}
                onPress={() => show('/notifications?notice=' + encodeURIComponent(item.id))}
              >
                <AppIcon
                  name={item.eventType === 'CHAT_MESSAGE' ? 'chat' : 'calendar'}
                  color={colors.brand[600]}
                />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: '#211D41', fontWeight: item.readAt ? '500' : '700' }}>
                    {scheduleNotice(item) ? 'Đề xuất lịch tập' : connectionLabel(item)}
                  </Text>
                  <Text style={styles.body} numberOfLines={2}>
                    {item.body}
                  </Text>
                </View>
                {!item.readAt && (
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.brand[500] }} />
                )}
              </Pressable>
            ))
          )}
          <Pressable
            testID="see-all-notifications"
            accessibilityRole="button"
            style={styles.all}
            onPress={() => show('/notifications')}
          >
            <Text style={{ color: colors.brand[700], fontWeight: '700' }}>Xem tất cả thông báo →</Text>
          </Pressable>
        </GymStarSheet>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  gear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderColor: '#EEECF6',
  },
  body: { fontSize: 14, lineHeight: 20, color: '#66627F' },
  all: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F0EDFF',
    borderRadius: 14,
    marginTop: 12,
  },
  bell: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: colors.dashboard.bellSurface,
  },
  counter: {
    position: 'absolute',
    top: -2,
    right: -2,
    borderRadius: 14,
    paddingHorizontal: 4,
    minWidth: 22,
    minHeight: 22,
    backgroundColor: colors.dashboard.unread,
    borderColor: colors.brand[500],
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  count: { color: colors.neutral[0], fontSize: 11, fontWeight: '700' },
});
