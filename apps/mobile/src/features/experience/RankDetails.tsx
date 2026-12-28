import { SafeAreaView, ActivityIndicator, Pressable, ScrollView, Text, View } from '@/design-system/surfaces';
import React, { useEffect } from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { StyleSheet } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';

import { useQuery } from '@tanstack/react-query';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as c, colors } from '@/design-system/tokens/colors';
import { typography as type } from '@/design-system/tokens/typography';
import { Reveal, useChatMotion } from '@/features/chat/MotionSurface';
import { useTabCommands } from '@/features/daily-diary/StudentTabShellContext';
import type { Experience, experienceApi } from '@/services/experienceApi';
import { RankBadge } from './RankBadge';

export function RankDetails({ api, summary, onClose }: {
  api: ReturnType<typeof experienceApi>;
  summary: Experience;
  onClose: () => void;
}) {
  const { acquireSwipeLock, releaseSwipeLock } = useTabCommands() ?? {};
  useEffect(() => {
    acquireSwipeLock?.('rank-details');
    return () => releaseSwipeLock?.('rank-details');
  }, [acquireSwipeLock, releaseSwipeLock]);
  const ranks = useQuery({
    queryKey: [...api.key, 'ranks'],
    queryFn: ({ signal }) => api.ranks(signal),
    staleTime: 300_000,
  });
  const { currentRank, totalExp, pendingExp, expPerDay } = summary;
  const dark = useColorScheme() === 'dark';
  const s = dark ? darkSheet : lightSheet;
  const motion = useChatMotion();
  const touch = React.useRef<number | undefined>(undefined);

  return (
    <Modal visible transparent onRequestClose={onClose} animationType={motion ? 'fade' : 'none'}>
      <SafeAreaView style={s.overlay}>
        <Pressable accessibilityRole="button" accessibilityLabel="Đóng cửa sổ" onPress={onClose} style={StyleSheet.absoluteFill} />
        <Reveal y={60} duration={240} style={s.sheet} accessibilityViewIsModal aria-modal role="dialog" accessibilityLabel="Hạng GymStar">
          <View onTouchStart={e => { touch.current = e.nativeEvent.pageY; }}
            onTouchEnd={e => {
              if (touch.current != null && e.nativeEvent.pageY - touch.current > 62) onClose();
              touch.current = undefined;
            }}>
            <View style={s.handle} />
            <View style={s.header}>
              <Text accessibilityRole="header" style={s.heading}>Hạng GymStar</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Đóng Hạng GymStar" onPress={onClose} style={s.close}>
                <AppIcon name="close" size={20} color={s.name.color} />
              </Pressable>
            </View>
          </View>
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={s.body}>
            <View style={s.totals}>
              <Text style={s.title}>{totalExp / expPerDay} ngày tập · {totalExp} EXP tích lũy</Text>
              <Text style={s.pending}>{pendingExp ? `Chờ +${pendingExp} EXP khi chốt ngày` : 'Không có EXP đang chờ'}</Text>
            </View>
            {ranks.isPending ? <ActivityIndicator color={s.highlight.color} accessibilityLabel="Đang tải các hạng" />
              : ranks.isError || !ranks.data?.length ? (
                <Pressable accessibilityRole="button" onPress={() => void ranks.refetch()} style={s.retry}>
                  <Text style={s.title}>Chưa tải được các hạng. Thử lại</Text>
                </Pressable>
              ) : (
                <View>
                  {ranks.data.map(rank => {
                    const current = currentRank.code === rank.code;
                    const locked = rank.minExp > totalExp;
                    const state = current ? 'Hạng hiện tại' : locked ? 'Chưa mở khóa' : 'Đã đạt';
                    return (
                      <View key={rank.code} accessible accessibilityLabel={`${rank.name}, ${state}, ${rank.minExp} EXP`}
                        style={[s.rank, current && s.current]}>
                        <View style={locked && s.locked}><RankBadge width={58} code={rank.code} /></View>
                        <View style={s.label}>
                          <Text style={[s.name, current && s.highlight]}>{rank.name}</Text>
                          <Text style={[s.caption, current && s.highlight]}>{locked ? `${rank.minExp / expPerDay} ngày tập` : state}</Text>
                        </View>
                        <AppIcon name={locked ? 'plannerLock' : 'check'} size={16}
                          color={locked ? s.caption.color : s.highlight.color} />
                        <Text style={[s.name, current && s.highlight]}>{rank.minExp} EXP</Text>
                      </View>
                    );
                  })}
                </View>
              )}
            <Text style={s.description}>
              Xác nhận đã tập trước 0 giờ để nhận {expPerDay} EXP khi sang ngày mới. Tập nhiều buổi trong ngày vẫn chỉ được tính một lần. Nghỉ tập không mất điểm.
            </Text>
          </ScrollView>
        </Reveal>
      </SafeAreaView>
    </Modal>
  );
}

// The shared planner sheet currently has a fixed white surface, header and controls.
const sheetStyles = (dark: boolean) => {
  const text = dark ? '#f8f6ff' : c.textPrimary;
  const muted = dark ? '#c4bfd7' : colors.neutral[700];
  const accent = dark ? '#b8a7ff' : c.primaryPressed;
  const soft = dark ? '#352956' : c.brandSoft;
  const line = dark ? '#3a364f' : c.border;
  return StyleSheet.create({
    overlay: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', backgroundColor: '#19113288' },
    sheet: { backgroundColor: dark ? '#262334' : c.surface, maxHeight: '95%', maxWidth: 420, width: '100%',
      borderTopLeftRadius: 26, borderTopRightRadius: 26, overflow: 'hidden' },
    handle: { height: 4, width: 42, backgroundColor: dark ? '#76688b' : c.borderStrong, borderRadius: 4, alignSelf: 'center', marginTop: 9 },
    header: { flexDirection: 'row', alignItems: 'center', paddingLeft: 18, paddingRight: 8, paddingVertical: 5 },
    heading: { ...type.h3, fontWeight: '700', color: text, flex: 1 },
    close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: soft, borderRadius: 22 },
    body: { padding: 14, gap: 14 },
    totals: { backgroundColor: soft, padding: 15, gap: 4, borderRadius: 16 },
    title: { ...type.body, fontWeight: '700', color: accent },
    pending: { ...type.bodySmall, color: text },
    rank: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 10,
      minHeight: 68, borderBottomColor: line, borderBottomWidth: 1 },
    current: { borderRadius: 16, borderColor: accent, borderBottomColor: accent, borderWidth: 1, backgroundColor: soft },
    locked: { opacity: 0.72 },
    name: { ...type.label, color: text, fontVariant: ['tabular-nums'], flexShrink: 1 },
    label: { flex: 1, minWidth: 85, gap: 2 },
    caption: { ...type.caption, color: muted },
    highlight: { color: accent },
    description: { ...type.bodySmall, color: muted, paddingHorizontal: 6, paddingBottom: 10 },
    retry: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  });
};
const darkSheet = sheetStyles(true);
const lightSheet = sheetStyles(false);
