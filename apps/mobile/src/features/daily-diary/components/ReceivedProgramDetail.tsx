import { useAppearance } from '@/design-system/appearance';
import { ActivityIndicator, Pressable, Text, View } from '@/design-system/surfaces';
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import type { PlannerTemplate } from '@/services/monthlyPlannerApi';
import type { AcceptancePreview } from '@/types/workoutScheduleProposal';
import { addDaysIso, daysInMonth, formatDisplayDateVi, formatIsoDateParts, isoWeekdayMonZero, parseIsoDateParts } from '../../chatbot/planRangeDateUtils';
import { getTodayInTimezone, resolveDiaryTimezone } from '../dailyDiaryCalendar';
import { hasPlannerContent, resolveTemplateSelectionState } from '../monthlyPlanner';
import { GymStarSheet } from './GymStarSheet';
import type { PlannerLibraryController } from './PlannerLibrary';

const weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function StartCalendar({ today, value, disabled, onChange }: {
  today: string; value: string; disabled: boolean; onChange: (date: string) => void;
}) {
  const [month, setMonth] = useState(value.slice(0, 7));
  const first = month + '-01';
  const { year, month: number } = parseIsoDateParts(first)!;
  const count = daysInMonth(year, number);
  const offset = isoWeekdayMonZero(year, number, 1);
  const nav = (next: boolean) => {
    const blocked = disabled || (next ? month >= '2100-12' : month <= today.slice(0, 7));
    return <Pressable accessibilityRole="button" accessibilityLabel={next ? 'Tháng sau' : 'Tháng trước'}
      testID={next ? 'apply-next-month' : 'apply-prev-month'} disabled={blocked} accessibilityState={{ disabled: blocked }}
      style={[s.icon, blocked && s.dim]} onPress={() => setMonth(addDaysIso(first, next ? count : -1)!.slice(0, 7))}>
      <View style={!next && { transform: [{ rotate: '180deg' }] }}>
        <AppIcon name="chevron" size={20} color={palette.primaryPressed} />
      </View>
    </Pressable>;
  };
  return <View testID="planner-apply-start-date">
    <Text style={s.note}>{value.startsWith(month) ? 'Ngày bắt đầu' : 'Ngày bắt đầu · ' + formatDisplayDateVi(value)}</Text>
    <View style={s.row}>
      {nav(false)}
      <Text accessibilityLiveRegion="polite" style={[s.title, s.center, s.flex]}>{'Tháng ' + number + ', ' + year}</Text>
      {nav(true)}
    </View>
    <View style={s.grid}>
      {weekdays.map(label => <Text key={label} style={[s.column, s.center, s.weekday, s.note]}>{label}</Text>)}
      {Array.from({ length: offset }, (_, i) => <View key={i} style={s.column} />)}
      {Array.from({ length: count }, (_, i) => {
        const date = formatIsoDateParts(year, number, i + 1);
        const selected = value === date;
        const blocked = disabled || date < today;
        return <Pressable key={date} testID={'apply-date-' + date} accessibilityRole="button"
          accessibilityLabel={(date === today ? 'Hôm nay, ' : '') + formatDisplayDateVi(date)}
          accessibilityState={{ selected, disabled: blocked }} disabled={blocked}
          onPress={() => onChange(date)} style={[s.column, s.cell, date < today && s.dim]}>
          <View style={[s.day, date === today && s.today, selected && s.active]}>
            <Text style={[s.title, selected && s.white]}>{i + 1}</Text>
          </View>
        </Pressable>;
      })}
    </View>
  </View>;
}

function Replacement({ impact, controller }: { impact: AcceptancePreview; controller: PlannerLibraryController }) {
  const [expanded, toggle] = useState(false);
  const { saveCopy, setSaveCopy, frozen } = controller;
  return <View style={s.notice}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => toggle(!expanded)}
      testID="program-replacements" style={[s.row, s.touch]}>
      <Text style={[s.flex, s.title, s.amber]}>{'Ghi đè lịch tập và bữa ăn · ' + impact.replacedDays + ' ngày'}</Text>
      <Text style={s.accent}>{expanded ? 'Thu gọn' : 'Xem'}</Text>
    </Pressable>
    {expanded && impact.days.filter(day => day.current.length).map(day =>
      <View key={day.date} style={s.old}>
        <Text style={s.title}>{formatDisplayDateVi(day.date) + (day.incoming.length || day.retained?.length ? '' : ' · Chuyển thành ngày nghỉ')}</Text>
        {day.current.map((item, i) => <Text key={i} style={s.note}>{[item.start, item.name].filter(Boolean).join(' · ')}</Text>)}
      </View>)}
    <Pressable testID="program-copy" accessibilityRole="checkbox" accessibilityState={{ checked: saveCopy }}
      style={[s.row, s.touch]} disabled={frozen} onPress={() => setSaveCopy(value => !value)}>
      <View style={[s.box, saveCopy && s.active]}>{saveCopy && <AppIcon name="tick" size={16} color={palette.textOnPrimary} />}</View>
      <Text style={[s.note, s.flex]}>Lưu lịch trong khoảng mới vào kho</Text>
    </Pressable>
    {!saveCopy ? <Text style={s.error}>Lịch bị thay sẽ không có bản sao.</Text> :
      !impact.canSaveCopy && <Text accessibilityRole="alert" style={s.error}>Thiếu dữ liệu sao lưu. Bỏ chọn nếu vẫn muốn thay lịch.</Text>}
  </View>;
}

export function ProgramApplySheet({ controller, template, received }: {
  controller: PlannerLibraryController; template: PlannerTemplate; received: boolean;
}) {
  const { dark } = useAppearance();
  const { applyStartDate, applyPreview, applyPreviewError, applySignature, startValid,
    busy, frozen, pending, message, activeSelectionQuery, cancelApply, useSuggestedTimes, keepRemaining } = controller;
  const impact = applyPreview?.impact;
  const selection = activeSelectionQuery.data;
  const applied = resolveTemplateSelectionState(template, selection).isSelected && selection?.appliedStartDate === applyStartDate;
  const error = !startValid ? 'Chọn ngày bắt đầu khác.' : controller.getApplyBlockedReason(template) || applyPreviewError;
  const blocked = !!error || !applyPreview || (received
    ? !impact?.previewToken || !!impact.blocker || applyPreview.needsTimes ||
      (impact.replacedDays > 0 && controller.saveCopy && !impact.canSaveCopy)
    : applyPreview.needsTimes && !useSuggestedTimes);
  const today = getTodayInTimezone(resolveDiaryTimezone(controller.applyZone));
  const canKeep = !received && template.startDate && template.startDate < today &&
    Object.entries(template.days).some(([date, day]) => date >= today && hasPlannerContent(day));
  const [options, showOptions] = useState(false);
  const chooseDate = (date: string, remaining = false) => {
    controller.setMessage(null);
    controller.setUseSuggestedTimes(false);
    controller.setKeepRemaining(remaining);
    controller.setApplyStartDate(date);
  };
  const retiring = selection?.active && !applied && (!selection.appliedEndExclusive || selection.appliedEndExclusive > applyStartDate);
  return <GymStarSheet bottom swipeDown title="Áp dụng giáo án" onClose={cancelApply}
    footer={<View style={s.actions}>
      {pending && !busy ? <AppButton label="Thử lại" onPress={controller.retryPending} /> :
        <AppButton testID="planner-confirm-apply-btn" loading={busy} isDark={dark}
          label={busy ? 'Đang áp dụng…' : applied ? 'Áp dụng lại' : 'Áp dụng'}
          disabled={frozen || blocked} onPress={controller.confirmApply} />}
    </View>}>
    <View testID="planner-apply-confirm-sheet" style={{ gap: 8 }}>
      <StartCalendar key={applyStartDate} today={today} value={applyStartDate} disabled={frozen} onChange={chooseDate} />
      {canKeep && <>
        <Pressable accessibilityRole="button" style={s.touch} disabled={frozen} accessibilityState={{ expanded: options }}
          onPress={() => showOptions(!options)}>
          <Text style={s.accent}>{keepRemaining ? 'Giữ lịch còn lại ▾' : 'Tùy chọn lịch ▾'}</Text>
        </Pressable>
        {options && <AppButton variant="secondary" disabled={frozen}
          label={keepRemaining ? 'Dời toàn bộ lịch' : 'Giữ lịch còn lại'}
          onPress={() => {
            chooseDate(!keepRemaining && applyStartDate >= template.endExclusive! ? today : applyStartDate, !keepRemaining);
            showOptions(false);
          }} />}
      </>}
    {!!message && <Text testID="planner-apply-error" accessibilityRole="alert" style={s.error}>{message}</Text>}
    {error ? <>
      <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      {(applyPreviewError || activeSelectionQuery.isError) && <AppButton label="Thử lại kiểm tra lịch" variant="secondary"
        disabled={frozen} onPress={() => {
          if (activeSelectionQuery.isError) void activeSelectionQuery.refetch();
          controller.setApplyAttempt(value => value + 1);
        }} />}
    </> : !applyPreview ? <ActivityIndicator accessibilityLabel="Đang kiểm tra lịch" /> :
      impact?.blocker ? <Text accessibilityRole="alert" style={s.error}>
        {'Trùng buổi cần giữ · ' + formatDisplayDateVi(impact.blocker.date) + ' ' + impact.blocker.time}
      </Text> : impact && impact.replacedDays > 0 ?
        <Replacement key={applySignature} impact={impact} controller={controller} /> :
        !received && applyPreview.conflicts.length > 0 ?
          <Text style={s.amber}>{'Thay lịch hiện có trong ' + applyPreview.conflicts.length + ' ngày.'}</Text> :
        retiring ? <Text testID="program-retire-notice" style={s.amber}>Phần còn lại của giáo án cũ sẽ bị gỡ.</Text> : null}
    {!received && applyPreview?.needsTimes && <Pressable testID="planner-use-suggestions" accessibilityRole="checkbox"
      accessibilityState={{ checked: useSuggestedTimes }} disabled={frozen} style={[s.row, s.touch]}
      onPress={() => controller.setUseSuggestedTimes(!useSuggestedTimes)}>
      <View style={[s.box, useSuggestedTimes && s.active]}>{useSuggestedTimes && <AppIcon name="tick" size={16} color={palette.textOnPrimary} />}</View>
      <Text style={s.title}>Dùng giờ gợi ý</Text>
    </Pressable>}
    </View>
  </GymStarSheet>;
}

const s = StyleSheet.create({
  actions: { padding: 16, borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.border },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  center: { textAlign: 'center' },
  touch: { minHeight: 44, justifyContent: 'center' },
  title: { ...typography.body, fontWeight: '600', color: palette.textPrimary },
  note: { ...typography.bodySmall, color: colors.neutral[700] },
  accent: { ...typography.label, color: palette.primaryPressed },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  column: { width: '14.2857%' },
  weekday: { paddingVertical: 6 },
  dim: { opacity: 0.35 },
  cell: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  day: { minWidth: 36, minHeight: 36, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  today: { borderWidth: 1, borderColor: colors.brand[300] },
  active: { backgroundColor: palette.primary, borderColor: palette.primary, borderStyle: 'solid' },
  white: { color: palette.textOnPrimary },
  icon: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  notice: { backgroundColor: colors.dashboard.energySoft, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 14 },
  amber: { color: colors.dashboard.energyText, fontSize: 14 },
  old: { paddingVertical: 6, borderBottomWidth: 1, borderColor: colors.dashboard.energyBorder },
  box: { width: 21, height: 21, alignItems: 'center', justifyContent: 'center', borderWidth: 1,
    borderRadius: 6, borderColor: palette.primary, backgroundColor: palette.surface },
  error: { ...typography.bodySmall, color: colors.danger[700], paddingVertical: 6 },
});
