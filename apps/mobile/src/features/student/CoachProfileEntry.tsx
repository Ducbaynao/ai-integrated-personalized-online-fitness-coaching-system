import { ChangeCue } from '@/design-system/ChangeCue';
import React, { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAppearance } from '@/design-system/appearance';
import { AppIcon, type AppIconName } from '@/design-system/components/AppIcon';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { useChatMotion } from '@/features/chat/MotionSurface';
import type { TrainerProfileResponse } from '@/types/trainer';

export function activeCoach(permission: boolean, profile?: TrainerProfileResponse) {
  return permission && profile?.verificationStatus === 'VERIFIED' &&
    profile.activityStatus === 'ACTIVE' && profile.coachingEligibility?.eligible === true;
}

type Entry = {
  title: string;
  hint?: string;
  icon: AppIconName;
  tone: 'blue' | 'gold' | 'red' | 'gray';
  action: 'expand' | 'application' | 'status' | 'retry' | 'waiting';
};
type Props = React.PropsWithChildren<{
  hasProfile: boolean;
  profile?: TrainerProfileResponse;
  active: boolean;
  error: boolean;
  retry: () => void;
}>;

function entry({ hasProfile, profile, active, error }: Props): Entry {
  const title = 'Hồ sơ đăng ký HLV';
  if (!hasProfile) return { title: 'Trở thành HLV', icon: 'coachAward', tone: 'gold', action: 'expand' };
  if (error) return { title: 'Chưa tải được hồ sơ HLV', hint: 'Chạm để thử lại', icon: 'refresh', tone: 'red', action: 'retry' };
  if (!profile) return { title: 'Đang tải hồ sơ HLV…', icon: 'history', tone: 'gray', action: 'waiting' };
  if (profile.verificationStatus === 'SUSPENDED' || profile.activityStatus === 'SUSPENDED') {
    return { title: 'Hồ sơ huấn luyện', hint: 'Tạm ngưng · Xem chi tiết', icon: 'pause', tone: 'red', action: 'status' };
  }
  switch (profile.verificationStatus) {
    case 'NOT_SUBMITTED':
      return { title, hint: 'Tiếp tục hoàn thiện hồ sơ', icon: 'edit', tone: 'blue', action: 'application' };
    case 'PENDING':
      return { title, hint: 'Chờ xét duyệt', icon: 'history', tone: 'gold', action: 'application' };
    case 'REJECTED':
      return { title, hint: 'Bị từ chối · Xem lý do và bổ sung', icon: 'attention', tone: 'red', action: 'application' };
    case 'VERIFIED':
      if (active) return { title: 'Hồ sơ huấn luyện', icon: 'summary', tone: 'blue', action: 'expand',
        hint: profile.acceptingStudents ? 'Đang nhận học viên mới' : 'Tạm ngừng nhận học viên mới' };
      return { title: 'Hồ sơ huấn luyện', hint: profile.activityStatus === 'INACTIVE'
        ? 'Chưa hoạt động · Xem chi tiết' : 'Chưa thể huấn luyện · Xem chi tiết',
        icon: 'info', tone: 'gray', action: 'status' };
    default:
      return { title, hint: 'Xem trạng thái hồ sơ', icon: 'info', tone: 'gray', action: 'status' };
  }
}

export function CoachProfileEntry(props: Props) {
  const router = useRouter();
  const { dark } = useAppearance();
  const c = getSemanticColors(dark);
  const motion = useChatMotion();
  const [expanded, setExpanded] = useState(false);
  const [closing, setClosing] = useState(false);
  const [height, setHeight] = useState(0);
  const [progress] = useState(() => new Animated.Value(0));
  const { title, hint, icon, tone, action } = entry(props);
  const expandable = action === 'expand';
  const open = expandable && expanded;
  const accent = dark ? '#BDAAFF' : c.primaryPressed;
  const [ink, background] = {
    gold: dark ? ['#FFDA81', '#554134'] : ['#925006', '#FFF0CA'],
    blue: dark ? ['#9FCFFF', '#283C64'] : ['#205AC3', '#E2EDFF'],
    gray: [c.textSecondary, c.surfaceSubtle],
    red: [dark ? c.dangerText : c.dangerPressed, c.dangerSurface],
  }[tone];
  const hintColor = props.active && props.profile?.acceptingStudents
    ? (dark ? c.successText : '#067358') : props.active || tone === 'gray'
      ? (dark ? c.textSecondary : '#605C74') : ink;

  useEffect(() => {
    const toValue = open ? 1 : 0;
    if (!motion) { progress.setValue(toValue); return; }
    const animation = Animated.timing(progress, { toValue, duration: 270, useNativeDriver: false });
    animation.start(({ finished }) => { if (finished && !open) setClosing(false); });
    return () => animation.stop();
  }, [open, motion, progress]);

  function press() {
    if (expandable) {
      setClosing(open && motion);
      setExpanded(!open);
    }
    else if (action === 'retry') props.retry();
    else if (action === 'status') router.push('/trainer-profile');
    else if (action === 'application') router.push('/coach-application');
  }
  return (
    <View style={[s.card, { backgroundColor: dark ? '#201F39' : '#FCFBFF',
      borderColor: dark ? '#494161' : '#FFFFFF', borderRadius: open || hint ? 18 : 26 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={hint ? title + '. ' + hint : title}
        accessibilityState={expandable ? { expanded: open } : { disabled: action === 'waiting' }}
        disabled={action === 'waiting'} testID={!props.hasProfile ? 'personal-activate-trainer' :
          props.active ? 'personal-coach-toggle' : 'personal-trainer-application'}
        style={({ pressed }) => [s.row, pressed && { backgroundColor: c.brandSoft }]} onPress={press}>
        <View style={[s.icon, { backgroundColor: background }]}><AppIcon name={icon} color={ink} size={21} /></View>
        <ChangeCue kind="fade" value={hint ?? title} style={{ flex: 1 }}>
          <Text style={[s.title, { color: c.textPrimary }]}>{title}</Text>
          {hint && <Text accessibilityLiveRegion="polite" style={[s.hint, { color: hintColor }]}>{props.active ? '●  ' : ''}{hint}</Text>}
        </ChangeCue>
        {action !== 'waiting' && <Animated.View style={{ transform: [{ rotate: expandable ?
          progress.interpolate({ inputRange: [0, 1], outputRange: ['90deg', '270deg'] }) : '0deg' }] }}>
          <AppIcon name="chevron" size={21} color={accent} />
        </Animated.View>}
      </Pressable>
      {expandable && (open || (motion && closing)) && <Animated.View accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
        aria-hidden={!open} pointerEvents={open ? 'auto' : 'none'}
        style={{ overflow: 'hidden', height: motion ? Animated.multiply(progress, height) : undefined, opacity: motion ? progress : 1 }}>
        <View onLayout={e => setHeight(e.nativeEvent.layout.height)}
          style={[s.details, { borderColor: c.border }]}>
          {props.active ? props.children : <>
            {benefits.map(([symbol, text]) => <View key={symbol} style={s.benefit}>
              <AppIcon name={symbol} color={accent} size={18} />
              <Text style={{ color: c.textPrimary, fontSize: 14, flex: 1 }}>{text}</Text>
            </View>)}
            <Pressable accessibilityRole="button" testID="personal-register-coach" disabled={!open}
              style={({ pressed }) => [s.apply, { backgroundColor: pressed ? c.primaryPressed : c.primary }]}
              onPress={() => router.push('/coach-application')}>
              <Text style={[s.title, { color: c.textOnPrimary }]}>Đăng ký ngay</Text>
              <AppIcon name="arrow" color={c.textOnPrimary} size={19} />
            </Pressable>
          </>}
        </View>
      </Animated.View>}
    </View>
  );
}
const benefits = [
  ['shield', 'Tạo hồ sơ huấn luyện viên'],
  ['coaching', 'Quản lý học viên'],
  ['summary', 'Thiết kế giáo án riêng'],
] as const;

const s = StyleSheet.create({
  card: { marginHorizontal: 12, marginBottom: 12, borderWidth: 1, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', padding: 9, gap: 10, minHeight: 52 },
  icon: { width: 35, height: 35, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '700' },
  hint: { fontSize: 12, lineHeight: 18, fontWeight: '500', marginTop: 2 },
  details: { flexShrink: 0, marginHorizontal: 12, paddingVertical: 12, gap: 9, borderTopWidth: 1 },
  benefit: { flexDirection: 'row', gap: 10, alignItems: 'center', paddingHorizontal: 4, minHeight: 22 },
  apply: { minHeight: 45, borderRadius: 14, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 9, marginTop: 4 },
});
