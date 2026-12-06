import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { AppButton } from '@/design-system/components/AppButton';
import { colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { getAuthSessionBinding } from '@/services/apiClient';
import { createCommandKey } from '@/services/coachingApi';
import { monthlyPlannerApi, type PlannerDays } from '@/services/monthlyPlannerApi';
import { useAuth } from '@/features/auth/AuthContext';
import { ApiError } from '@/types/auth';
import { hasPlannerContent, plannerTemplateDaysError } from '../monthlyPlanner';
import { normalizeTemplateDay } from '../plannerDraft';
import { monthlyPlannerErrorMessage } from '../monthlyPlannerErrors';
import { useDiaryScope } from '../useDiaryScope';
import { GymStarSheet } from './GymStarSheet';
import { PlannerField } from './PlannerDayEditor';
import { ReadOnlyScheduleCalendar } from './ReadOnlyScheduleCalendar';

type ViewRef = React.RefObject<React.ComponentRef<typeof View> | null>;
type CalendarProps = React.ComponentProps<typeof ReadOnlyScheduleCalendar>;
type Flight = { x: number; y: number; width: number; height: number; dx: number; dy: number; calendar: CalendarProps };
type SaveIntent = { id: string; body: Parameters<typeof monthlyPlannerApi.saveTemplate>[1] };

function measure(ref: ViewRef): Promise<{ x: number; y: number; width: number; height: number } | null> {
  return new Promise(resolve => {
    if (!ref.current?.measureInWindow) { resolve(null); return; }
    const timer = setTimeout(() => resolve(null), 350);
    ref.current.measureInWindow((x, y, width, height) => { clearTimeout(timer); resolve(width > 0 && height > 0 ? { x, y, width, height } : null); });
  });
}

export function SavePlannerTemplateButton({ days, month, disabled, dimmed = false, calendar, calendarRef, libraryRef, containerRef, onFlightChange }: {
  days: PlannerDays; month: string; disabled: boolean; calendar: CalendarProps;
  calendarRef: ViewRef; libraryRef: ViewRef; containerRef: ViewRef; onFlightChange: (active: boolean) => void;
  dimmed?: boolean;
}) {
  const { user, activeCapability } = useAuth();
  const binding = getAuthSessionBinding();
  const live = useDiaryScope(`${user?.id}:${activeCapability}:quick-template:${month}`);
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [flight, setFlight] = useState<Flight | null>(null);
  const [progress] = useState(() => new Animated.Value(0));
  const snapshot = useRef<{ days: PlannerDays; calendar: CalendarProps } | null>(null);
  const intent = useRef<SaveIntent | null>(null);
  const lock = useRef(false);
  useEffect(() => () => { progress.stopAnimation(); onFlightChange(false); }, [progress, onFlightChange]);

  const animateSaved = async (savedCalendar: CalendarProps) => {
    const reduced = await AccessibilityInfo.isReduceMotionEnabled().catch(() => true);
    if (!live() || reduced) return;
    const [origin, target, container] = await Promise.all([measure(calendarRef), measure(libraryRef), measure(containerRef)]);
    if (!live() || !origin || !target || !container) return;
    progress.setValue(0);
    setFlight({ x: origin.x - container.x, y: origin.y - container.y, width: origin.width, height: origin.height,
      dx: target.x + target.width / 2 - origin.x - origin.width / 2,
      dy: target.y + target.height / 2 - origin.y - origin.height / 2, calendar: savedCalendar });
    onFlightChange(true);
    Animated.timing(progress, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start(() => {
      if (!live()) return;
      setFlight(null); onFlightChange(false);
    });
  };
  const save = async () => {
    if (lock.current || !live() || activeCapability !== 'STUDENT' || !snapshot.current) return;
    if (!intent.current) {
      const error = plannerTemplateDaysError(snapshot.current.days);
      if (!name.trim() || error) { setMessage(error ?? 'Nhập tên giáo án.'); return; }
      intent.current = { id: createCommandKey(), body: { name: name.trim(), days: snapshot.current.days, expectedVersion: 0, commandKey: createCommandKey() } };
    }
    const operation = intent.current;
    const savedCalendar = snapshot.current.calendar;
    lock.current = true; setBusy(true); setMessage(null);
    try {
      await monthlyPlannerApi.saveTemplate(operation.id, operation.body);
      if (!live()) return;
      intent.current = null; setPending(false); setOpen(false); setMessage('Đã lưu vào Kho giáo án.');
      void client.invalidateQueries({ queryKey: ['monthly-planner-templates', user?.id, binding.authEpoch, binding.capabilityEpoch] });
      await animateSaved(savedCalendar).catch(() => {});
    } catch (error) {
      if (!live()) return;
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) { intent.current = null; setPending(false); }
      else setPending(true);
      setMessage(error instanceof ApiError ? monthlyPlannerErrorMessage(error) : 'Chưa xác định đã lưu. Bấm Thử lại để kiểm tra cùng thao tác.');
    } finally { lock.current = false; if (live()) setBusy(false); }
  };
  const canSave = Object.entries(days).some(([day, value]) => Number(day) <= 30 && hasPlannerContent(value));
  return <>
    <AppButton label="Lưu vào kho" icon="knowledge" variant="secondary" style={dimmed ? styles.dimmed : undefined} disabled={disabled || busy || Boolean(flight) || !canSave}
      onPress={() => {
        if (!live() || disabled || lock.current) return;
        snapshot.current = { days: Object.fromEntries(Object.entries(days).filter(([day, value]) => Number(day) <= 30 && hasPlannerContent(value))
          .map(([day, value]) => [day, normalizeTemplateDay(JSON.parse(JSON.stringify(value)), createCommandKey)])),
          calendar: { ...calendar, drag: undefined, buckets: JSON.parse(JSON.stringify(calendar.buckets)) } };
        intent.current = null; setPending(false); setName(''); setMessage(null); setOpen(true);
      }} />
    {!open && message ? <Text accessibilityLiveRegion="polite" style={[styles.note, dimmed && styles.dimmed]}>{message}</Text> : null}
    {open ? <GymStarSheet title="Lưu vào kho" onClose={() => { if (!lock.current && !pending) setOpen(false); }}>
      <PlannerField label="Tên giáo án" value={name} placeholder="Nhập tên giáo án" onChange={setName} editable={!busy && !pending} />
      {message ? <Text accessibilityRole="alert" style={styles.note}>{message}</Text> : null}
      <AppButton label={pending ? 'Thử lại' : 'Xác nhận lưu'} loading={busy} onPress={() => void save()} />
    </GymStarSheet> : null}
    {flight ? <Animated.View testID="quick-template-flight" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.flight, { left: flight.x, top: flight.y, width: flight.width, height: flight.height,
        opacity: progress.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] }),
        transform: [
          { translateX: progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0, flight.dx] }) },
          { translateY: progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0, flight.dy] }) },
          { scale: progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [1, 0.6, 0.06] }) },
        ] }]}>
      <ReadOnlyScheduleCalendar {...flight.calendar} onSelect={() => {}} onMonth={() => {}} onRetry={() => {}} />
    </Animated.View> : null}
  </>;
}
const styles = StyleSheet.create({
  dimmed: { opacity: 0.15 },
  note: { ...typography.bodySmall, color: colors.neutral[700] },
  flight: { position: 'absolute', zIndex: 100, elevation: 30, backgroundColor: colors.neutral[0], padding: 12, borderRadius: 20,
    borderWidth: 1, borderColor: colors.neutral[200], shadowColor: colors.brand[700], shadowOpacity: 0.2, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
});
