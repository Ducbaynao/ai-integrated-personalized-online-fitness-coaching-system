import { Text, View } from '@/design-system/surfaces';
import { templateSubtitle } from '@/features/daily-diary/templatePeriod';
import React, { useState } from 'react';

import type { PlannerTemplate } from '@/services/monthlyPlannerApi';
import { ScheduleDayCell, scheduleCalendarStyles } from '@/features/daily-diary/components/ReadOnlyScheduleCalendar';
import { PlannerDaySummary } from '@/features/daily-diary/components/PlannerDaySummary';
import { emptyTemplatePlannerDay } from '@/features/daily-diary/plannerDraft';
import { hasPlannerContent } from '@/features/daily-diary/monthlyPlanner';
import { DatedRangeCalendar } from '@/features/daily-diary/components/DatedRangeCalendar';
import { enumerateIsoRange, formatDisplayDateVi } from '@/features/chatbot/planRangeDateUtils';
import { typography } from '@/design-system/tokens/typography';
import { lightSemanticColors as colors } from '@/design-system/tokens/colors';

/** The same legacy/dated calendars as the library; all content comes from the immutable snapshot. */
export function SharedTemplateCalendar({ template }: { template: PlannerTemplate }) {
  const [selected, setSelected] = useState<string | null>(null);
  const dated = template.templateKind === 'DATED_RANGE';
  const dates = dated && template.startDate && template.endExclusive ? enumerateIsoRange(template.startDate, template.endExclusive) : [];
  const day = selected && (!dated || dates.includes(selected)) ? selected : null;
  return <View testID="shared-template-calendar" style={{ gap: 12 }}>
    <Text accessibilityRole="header" style={{ ...typography.h3, color: colors.textPrimary }}>{template.name}</Text>
    {dated ? dates.length > 0 && template.startDate && template.endExclusive ? <>
      {templateSubtitle(template) ? <Text style={{ ...typography.bodySmall, color: colors.textSecondary }}>{templateSubtitle(template)}</Text> : null}
      <DatedRangeCalendar startDate={template.startDate} endExclusive={template.endExclusive} testIdPrefix="shared-template" readOnly showLegend={false}
        selectedDate={day} onSelectDate={setSelected} plannedByDate={Object.fromEntries(dates.map(date => [date, !!template.days[date] && hasPlannerContent(template.days[date])]))} />
    </> : <Text accessibilityRole="alert">Khoảng ngày trong bản chia sẻ chưa hợp lệ.</Text> : <View testID="shared-template-calendar-card" style={scheduleCalendarStyles.card}>
        <View style={scheduleCalendarStyles.grid}>
          {Array.from({ length: 30 }, (_, index) => index + 1).map(day => {
            const planned = !!template.days[String(day)] && hasPlannerContent(template.days[String(day)]);
            return <ScheduleDayCell key={day} dayNumber={day} testID={`shared-template-day-${day}`}
              accessibilityLabel={`Ngày ${day} của giáo án${planned ? ', có kế hoạch' : ', chưa có kế hoạch'}`}
              planned={planned} isSelected={selected === String(day)} onPress={() => setSelected(String(day))} />;
          })}
        </View>
      </View>}
    {day === null ? null : <View>
      <Text accessibilityRole="header" style={{ ...typography.h3, color: colors.textPrimary }}>{dated ? formatDisplayDateVi(day) : `Ngày ${day}`}</Text>
      <PlannerDaySummary day={template.days[day] ?? emptyTemplatePlannerDay()} />
    </View>}
  </View>;
}
