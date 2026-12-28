import { motionEnabled, useMotion } from '@/design-system/feedback';
import { Text, View, AnimatedView } from '@/design-system/surfaces';
import {PlannerButton,s as ui} from './PlannerUi';
import {plannerColors as c} from './plannerColors';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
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
import {plannerLibraryApi} from '@/services/plannerLibraryApi';
import {checkFailed, duplicateName, TemplateNameWarning, type NameConflict} from './TemplateNameWarning';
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

export function SavePlannerTemplateButton({ days, month, disabled, updated, feedback, onSaved, dimmed = false, calendar, calendarRef, libraryRef, containerRef, onFlightChange }: {
  updated?: boolean; feedback?:string; onSaved?:()=>void;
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
  const [warning, warn] = useState<NameConflict | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [flight, setFlight] = useState<Flight | null>(null);
  const [progress] = useState(() => new Animated.Value(0));
  const motion = useMotion();
  useEffect(() => { if (!motion) progress.stopAnimation(); }, [motion, progress]);
  const snapshot = useRef<{ days: PlannerDays; calendar: CalendarProps } | null>(null);
  const intent = useRef<SaveIntent | null>(null);
  const lock = useRef(false);
  useEffect(() => () => { progress.stopAnimation(); onFlightChange(false); }, [progress, onFlightChange]);

  useEffect(()=>{
    if(open || !message) return;
    const timer=setTimeout(()=>setMessage(null),2600);
    return ()=>clearTimeout(timer);
  },[message,open]);
  const animateSaved = async (savedCalendar: CalendarProps) => {
    if (!live() || !motionEnabled()) return;
    const [origin, target, container] = await Promise.all([measure(calendarRef), measure(libraryRef), measure(containerRef)]);
    if (!live() || !motionEnabled() || !origin || !target || !container) return;
    progress.setValue(0);
    setFlight({ x: origin.x - container.x, y: origin.y - container.y, width: origin.width, height: origin.height,
      dx: target.x + target.width / 2 - origin.x - origin.width / 2,
      dy: target.y + target.height / 2 - origin.y - origin.height / 2, calendar: savedCalendar });
    onFlightChange(true);
    Animated.timing(progress, { toValue: 1, duration: 620, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start(() => {
      if (!live()) return;
      setFlight(null); onFlightChange(false);
    });
  };
  const save = async (keepName = false) => {
    if (lock.current || !live() || activeCapability !== 'STUDENT' || !snapshot.current) return;
    if (!intent.current) {
      const error = plannerTemplateDaysError(snapshot.current.days);
      if (!name.trim() || error) { setMessage(error ?? 'Nhập tên giáo án.'); return; }
      if (!keepName) {
        lock.current = true; setBusy(true); setMessage(null);
        try {
          const library = await plannerLibraryApi.list(binding, true);
          if (!live()) return;
          const conflict = duplicateName(library, name);
          if (conflict) { warn(conflict); return; }
        } catch {
          if (live()) setMessage(checkFailed);
          return;
        } finally { lock.current = false; if (live()) setBusy(false); }
      }
      intent.current = { id: createCommandKey(), body: { name: name.trim(), days: snapshot.current.days, expectedVersion: 0, commandKey: createCommandKey() } };
    }
    const operation = intent.current;
    const savedCalendar = snapshot.current.calendar;
    lock.current = true; setBusy(true); setMessage(null);
    try {
      await monthlyPlannerApi.saveTemplate(operation.id, operation.body);
      if (!live()) return;
      intent.current = null; setPending(false); setOpen(false); setMessage('Đã lưu vào Kho giáo án.'); onSaved?.();
      void client.invalidateQueries({ queryKey: ['monthly-planner-templates', user?.id, binding.authEpoch, binding.capabilityEpoch] });
      await animateSaved(savedCalendar).catch(() => {});
    } catch (error) {
      if (!live()) return;
      if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408) { intent.current = null; setPending(false); }
      else setPending(true);
      setMessage(error instanceof ApiError ? monthlyPlannerErrorMessage(error) : 'Chưa xác định đã lưu. Bấm Thử lại để kiểm tra cùng thao tác.');
    } finally { lock.current = false; if (live()) setBusy(false); }
  };
  const end=Math.min(30,new Date(calendar.year,calendar.monthIndex+1,0).getDate());
  const rangeLabel='Lưu 1–'+end+'/'+month.slice(-2);
  const excluded=!!days[31] && hasPlannerContent(days[31]);
  const canSave = Object.entries(days).some(([day, value]) => Number(day) >= 1 && Number(day) <= end && hasPlannerContent(value));
  return <>
    <View style={[ui.foot,dimmed && styles.dimmed]}>
      <View style={ui.grow} accessibilityLiveRegion="polite">
        <Text style={[ui.status,(updated || (!!message && !open)) && {color:c.success}]}>
          {updated?'Đã cập nhật lịch':message && !open?'Đã lưu vào kho':'Lịch cá nhân'}
        </Text>
        <Text style={ui.secondary}>{feedback || (excluded?'Ngày 31 có nội dung ngoài phạm vi lưu':rangeLabel)}</Text>
      </View>
      <PlannerButton label="Lưu vào kho" icon="bookmark" soft={!updated} disabled={disabled || busy || Boolean(flight) || !canSave}
      onPress={() => {
        if (!live() || disabled || lock.current) return;
        snapshot.current = { days: Object.fromEntries(Object.entries(days).filter(([day, value]) => Number(day) >= 1 && Number(day) <= end && hasPlannerContent(value))
          .map(([day, value]) => [day, normalizeTemplateDay(JSON.parse(JSON.stringify(value)), createCommandKey)])),
          calendar: { ...calendar, drag: undefined, buckets: JSON.parse(JSON.stringify(calendar.buckets)) } };
        intent.current = null; setPending(false); setName(''); setMessage(null); setOpen(true);
      }} />
    </View>
    {open && warning ? <TemplateNameWarning conflict={warning} editing={false} cancel={()=>warn(null)}
      rename={value=>{warn(null);setName(value);}} keep={()=>{warn(null);void save(true);}}/>
    : open ? <GymStarSheet bottom title="Lưu vào kho" onClose={() => { if (!lock.current && !pending) {setMessage(null);setOpen(false);} }}>
      <Text style={styles.note}>{rangeLabel} từ lịch đã lưu. Bỏ qua bản nháp.{excluded?' Ngày 31 có nội dung và sẽ không được lưu.':''}</Text>
      <PlannerField label="Tên giáo án" value={name} placeholder="Nhập tên giáo án" onChange={setName} editable={!busy && !pending} />
      {message ? <Text accessibilityRole="alert" style={styles.note}>{message}</Text> : null}
      <AppButton label={pending ? 'Thử lại' : 'Xác nhận lưu'} loading={busy} onPress={() => void save()} />
    </GymStarSheet> : null}
    {flight ? <AnimatedView testID="quick-template-flight" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.flight, { left: flight.x, top: flight.y, width: flight.width, height: flight.height,
        opacity: progress.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] }),
        transform: [
          { translateX: progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0, flight.dx] }) },
          { translateY: progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0, flight.dy] }) },
          { scale: progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [1, 0.6, 0.06] }) },
        ] }]}>
      <ReadOnlyScheduleCalendar {...flight.calendar} onSelect={() => {}} onMonth={() => {}} onRetry={() => {}} />
    </AnimatedView> : null}
  </>;
}
const styles = StyleSheet.create({
  dimmed: { opacity: 0.15 },
  note: { ...typography.bodySmall, color: colors.neutral[700] },
  flight: { position: 'absolute', zIndex: 100, elevation: 30, backgroundColor: colors.neutral[0], padding: 12, borderRadius: 20,
    borderWidth: 1, borderColor: colors.neutral[200], shadowColor: colors.brand[700], shadowOpacity: 0.2, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
});
