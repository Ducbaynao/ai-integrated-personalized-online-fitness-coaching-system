import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { DatePickerModal } from '@/components/ui/DatePickerModal';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import type { PlannerTemplate } from '@/services/monthlyPlannerApi';
import type { AcceptancePreview } from '@/types/workoutScheduleProposal';
import { enumerateIsoRange, formatDisplayDateVi } from '../../chatbot/planRangeDateUtils';
import { getTodayInTimezone, resolveDiaryTimezone } from '../dailyDiaryCalendar';
import { resolveTemplateSelectionState } from '../monthlyPlanner';
import { LibraryWorkoutRow } from './PlannerDaySummary';
import { plannerDisplayName } from '../plannerPresentation';
import { workoutGroups } from '../plannerSessions';
import { GymStarSheet } from './GymStarSheet';
import type { PlannerLibraryController } from './PlannerLibrary';

const pageSize = 5;
const weekdays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

function programDays(plan: PlannerTemplate) {
  let number = 0;
  return enumerateIsoRange(plan.startDate, plan.endExclusive).map(date => {
    const day = plan.days[date];
    const sessions = day ? workoutGroups(day).sort((a, b) => a.time.localeCompare(b.time))
      .map(group => ({ ...group, number: ++number })) : [];
    const label = sessions.length > 1 ? sessions.length + ' buổi' :
      sessions.length ? 'Buổi ' + sessions[0].number : 'Nghỉ';
    return { date, label, sessions };
  });
}

function ProgramDays({ plan }: { plan: PlannerTemplate }) {
  const days = useMemo(() => programDays(plan), [plan]);
  const [offset, select] = useState(() => Math.max(0, days.findIndex(day => day.sessions.length)));
  const page = Math.floor(offset / pageSize) * pageSize;
  const selected = days[offset];
  if (!selected) return null;
  return <>
    <View style={s.strip}>
      {days.slice(page, page + pageSize).map(({ date, label, sessions }, i) => {
        const active = selected.date === date;
        const text = active ? s.white : !sessions.length ? s.muted : s.violet;
        return <Pressable key={date} testID={'program-day-' + date} accessibilityRole="button"
          accessibilityLabel={formatDisplayDateVi(date) + ', ' + label} accessibilityState={{ selected: active }}
          onPress={() => select(page + i)} style={[s.day, !sessions.length && s.rest, active && s.active]}>
          <Text style={[typography.caption, text]}>{weekdays[new Date(date + 'T00:00:00Z').getUTCDay()]}</Text>
          <Text style={[typography.h2, text]}>{Number(date.slice(-2))}</Text>
          <Text style={[typography.caption, text]}>{label}</Text>
        </Pressable>;
      })}
    </View>
    {days.length > pageSize && <View style={s.row}>
      <Pressable accessibilityRole="button" accessibilityLabel="Các ngày trước" style={s.icon}
        disabled={!page} onPress={() => select(page - pageSize)}>
        <AppIcon name="back" color={page ? palette.primary : palette.borderStrong} />
      </Pressable>
      <Text style={[s.note, s.flex, s.center]}>{'Ngày ' + (page + 1) + '–' + Math.min(page + pageSize, days.length) + ' / ' + days.length}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Các ngày sau" style={s.icon}
        disabled={page + pageSize >= days.length} onPress={() => select(page + pageSize)}>
        <AppIcon name="arrow" color={page + pageSize < days.length ? palette.primary : palette.borderStrong} />
      </Pressable>
    </View>}
    {!selected.sessions.length && <Text style={[s.title, s.center, s.pad]}>{'Ngày nghỉ · ' + formatDisplayDateVi(selected.date)}</Text>}
    {selected.sessions.length > 0 && <View testID="program-day-timeline">
      {selected.sessions.map(({ key, time, session, number, exercises }, index) =>
        <LibraryWorkoutRow key={key} testID={'program-session-' + number}
          heading={'Buổi ' + number + ' · ' + formatDisplayDateVi(selected.date).slice(0, 5)}
          time={time} session={session} exercises={exercises} last={index === selected.sessions.length - 1} />)}
    </View>}
  </>;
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

export function ReceivedProgramApply({ controller, template }: {
  controller: PlannerLibraryController; template: PlannerTemplate;
}) {
  const { applyStartDate, shiftedApply, applyPreview, applyPreviewError, applySignature, startValid,
    busy, frozen, pending, message, activeSelectionQuery, setStartPickerOpen, cancelApply } = controller;
  const impact = applyPreview?.impact;
  const reason = controller.getApplyBlockedReason(template);
  const match = resolveTemplateSelectionState(template, activeSelectionQuery.data);
  const applied = match.isSelected && activeSelectionQuery.data?.appliedStartDate === applyStartDate;
  const blocked = !startValid || !!reason || !impact?.previewToken || !!impact.blocker || applyPreview?.needsTimes ||
    (impact.replacedDays > 0 && controller.saveCopy && !impact.canSaveCopy);
  const count = enumerateIsoRange(template.startDate, template.endExclusive).length;
  const error = !startValid ? 'Chọn ngày bắt đầu khác.' : reason || applyPreviewError;
  const chooseDate = () => setStartPickerOpen(true);
  return <GymStarSheet anchorTop title="Áp dụng giáo án" onClose={cancelApply}
    footer={<View style={s.actions}>
      <Pressable accessibilityRole="button" testID="program-cancel-apply" disabled={busy} style={s.cancel} onPress={cancelApply}>
        <Text style={s.accent}>Hủy</Text>
      </Pressable>
      <View style={s.flex}>
      {pending && !busy ? <AppButton label="Thử lại" onPress={controller.retryPending} /> :
          <AppButton testID="planner-confirm-apply-btn" loading={busy} variant="primary" icon="tick" isDark={false}
            style={{ paddingHorizontal: 8 }}
            label={busy ? 'Đang áp dụng…' : impact ? (applied ? 'Áp dụng lại ' : 'Áp dụng ') + impact.sessionCount + ' buổi' : 'Áp dụng'}
            disabled={frozen || blocked} onPress={controller.confirmApply} />}
      </View>
    </View>}>
    <View testID="received-program-detail" style={s.row}>
      <Text style={[s.flex, s.title]}>{plannerDisplayName(template)}</Text>
      <Text style={s.accent}>{match.isSelected ? ((activeSelectionQuery.data?.appliedStartDate ?? '') > getTodayInTimezone(resolveDiaryTimezone(controller.timezone)) ? 'Sắp áp dụng' : 'Đang dùng') : count + ' ngày'}</Text>
    </View>
    <Pressable testID="planner-apply-start-date" accessibilityRole="button" disabled={frozen}
      style={[s.row, s.date]} onPress={chooseDate}>
      <AppIcon name="calendar" size={20} color={palette.primaryPressed} />
      <Text style={[s.flex, s.note]}>Bắt đầu</Text>
      <Text testID="planner-apply-confirm-scope" style={s.accent}>{formatDisplayDateVi(applyStartDate)}</Text>
      <AppIcon name="chevron" color={palette.primaryPressed} size={18} />
    </Pressable>
    <DatePickerModal visible={controller.startPickerOpen} title="Ngày bắt đầu" value={applyStartDate}
      minDate={getTodayInTimezone(resolveDiaryTimezone(template.timezone ?? controller.timezone))} maxDate="2100-12-31"
      sessionKey={applySignature} onConfirm={date => {
        controller.setMessage(null);
        controller.setApplyStartDate(date);
        setStartPickerOpen(false);
      }} onCancel={() => setStartPickerOpen(false)} />
    {!!message && <Text testID="planner-apply-error" accessibilityRole="alert" style={s.error}>{message}</Text>}
    {error ? <>
      <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      {(applyPreviewError || activeSelectionQuery.isError) && <AppButton label="Thử lại kiểm tra lịch" variant="secondary"
        disabled={frozen} onPress={() => {
          if (activeSelectionQuery.isError) void activeSelectionQuery.refetch();
          controller.setApplyAttempt(value => value + 1);
        }} />}
    </> : !impact ? <ActivityIndicator accessibilityLabel="Đang kiểm tra lịch" /> :
      impact.blocker ? <Pressable accessibilityRole="button" disabled={frozen} onPress={chooseDate} style={s.notice}>
        <Text accessibilityRole="alert" style={s.error}>{'Trùng buổi cần giữ · ' + formatDisplayDateVi(impact.blocker.date) + ' ' + impact.blocker.time}</Text>
        <Text style={[s.accent, s.touch]}>Chọn ngày bắt đầu khác</Text>
      </Pressable> : impact.replacedDays > 0 ?
        <Replacement key={applySignature} impact={impact} controller={controller} /> : null}
    {activeSelectionQuery.data?.active && !applied && impact && !impact.blocker &&
      <Text testID="program-retire-notice" style={s.note}>Giữ nguyên lịch trước ngày bắt đầu. Từ ngày này, gỡ phần còn lại của giáo án cũ.</Text>}
    {shiftedApply && <ProgramDays plan={shiftedApply} />}
  </GymStarSheet>;
}

const s = StyleSheet.create({
  actions: { flexDirection: 'row', gap: 8, padding: 10, borderTopWidth: 1, borderColor: palette.border },
  cancel: { minWidth: 72, minHeight: 48, borderRadius: 12, backgroundColor: palette.brandSoft, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  center: { textAlign: 'center' },
  touch: { minHeight: 44, justifyContent: 'center' },
  pad: { paddingVertical: 20 },
  title: { ...typography.body, fontWeight: '600', color: palette.textPrimary },
  note: { ...typography.bodySmall, color: colors.neutral[700] },
  accent: { ...typography.label, color: palette.primaryPressed },
  date: { minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 12 },
  strip: { flexDirection: 'row', gap: 5 },
  day: { flex: 1, minWidth: 44, maxWidth: 84, alignItems: 'center', paddingVertical: 8, gap: 2, borderRadius: 14,
    backgroundColor: palette.brandSoft, borderWidth: 1, borderColor: palette.brandSoft },
  rest: { backgroundColor: palette.canvas, borderColor: palette.borderStrong, borderStyle: 'dashed' },
  active: { backgroundColor: palette.primary, borderColor: palette.primary, borderStyle: 'solid' },
  muted: { color: colors.neutral[700] },
  white: { color: palette.textOnPrimary },
  violet: { color: palette.primaryPressed },
  icon: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  notice: { backgroundColor: colors.dashboard.energySoft, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 14 },
  amber: { color: colors.dashboard.energyText, fontSize: 14 },
  old: { paddingVertical: 6, borderBottomWidth: 1, borderColor: colors.dashboard.energyBorder },
  box: { width: 21, height: 21, alignItems: 'center', justifyContent: 'center', borderWidth: 1,
    borderRadius: 6, borderColor: palette.primary, backgroundColor: palette.surface },
  error: { ...typography.bodySmall, color: colors.danger[700], paddingVertical: 6 },
});
