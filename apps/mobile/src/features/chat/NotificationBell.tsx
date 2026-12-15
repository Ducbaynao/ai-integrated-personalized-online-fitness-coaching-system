import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
    gcTime: 0, refetchInterval: 30_000, retry: false,
  });
  return <BellButton count={count.isError ? undefined : count.data} />;
}

export function NotificationBell() {
  const shell = useStudentTabShell();
  const { user, activeCapability, sessionCapability } = useAuth();
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));
  const role = sessionCapability ?? activeCapability;
  return focused && (!shell || shell.activeTab === 'home') && user?.id && role
    ? <LiveBell actor={user.id} role={role} /> : <BellButton />;
}

function BellButton({ count }: { count?: number }) {
  const router = useRouter();
  return <Pressable accessibilityRole="button" testID="home-notifications" style={styles.bell}
      accessibilityLabel={count == null ? 'Thông báo' : `Thông báo, ${count} chưa đọc`}
      onPress={() => router.push('/notifications' as never)}>
    <AppIcon name="bell" size={23} color={colors.neutral[0]} />
    {count != null && count > 0 && <View style={styles.counter}>
      <Text style={styles.count}>{count > 99 ? '99+' : count}</Text>
    </View>}
  </Pressable>;
}

const styles = StyleSheet.create({
  bell: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: colors.dashboard.bellSurface },
  counter: { position: 'absolute', top: -2, right: -2, borderRadius: 14, paddingHorizontal: 4, minWidth: 22, minHeight: 22,
    backgroundColor: colors.dashboard.unread, borderColor: colors.brand[500], borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  count: { color: colors.neutral[0], fontSize: 11, fontWeight: '700' },
});
