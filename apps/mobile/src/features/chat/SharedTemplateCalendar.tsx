import React, { useState } from 'react';
import { Text, View } from 'react-native';
import type { PlannerTemplate } from '@/services/monthlyPlannerApi';
import { ScheduleDayCell, scheduleCalendarStyles } from '@/features/daily-diary/components/ReadOnlyScheduleCalendar';
import { PlannerDaySummary } from '@/features/daily-diary/components/PlannerDaySummary';
import { emptyTemplatePlannerDay } from '@/features/daily-diary/plannerDraft';
import { hasPlannerContent } from '@/features/daily-diary/monthlyPlanner';
import { typography } from '@/design-system/tokens/typography';
import { lightSemanticColors as colors } from '@/design-system/tokens/colors';

/** Same 30-day cells as the library, with read-only details from the sent snapshot. */
export function SharedTemplateCalendar({ template }: { template: PlannerTemplate }) {
  const [selected, setSelected] = useState<number | null>(null);
  return <View testID="shared-template-calendar" style={{ gap: 12 }}>
    <Text accessibilityRole="header" style={{ ...typography.h3, color: colors.textPrimary }}>{template.name}</Text>
      <View testID="shared-template-calendar-card" style={scheduleCalendarStyles.card}>
        <View style={scheduleCalendarStyles.grid}>
          {Array.from({ length: 30 }, (_, index) => index + 1).map(day => {
            const planned = !!template.days[String(day)] && hasPlannerContent(template.days[String(day)]);
            return <ScheduleDayCell key={day} dayNumber={day} testID={`shared-template-day-${day}`}
              accessibilityLabel={`Ngày ${day} của giáo án${planned ? ', có kế hoạch' : ', chưa có kế hoạch'}`}
              planned={planned} isSelected={selected === day} onPress={() => setSelected(day)} />;
          })}
        </View>
      </View>
    {selected === null ? <Text style={{ ...typography.bodySmall, color: colors.textSecondary }}>Chọn ngày để xem bài tập và bữa ăn.</Text> : <View>
      <Text accessibilityRole="header" style={{ ...typography.h3, color: colors.textPrimary }}>Ngày {selected}</Text>
      <PlannerDaySummary day={template.days[String(selected)] ?? emptyTemplatePlannerDay()} />
    </View>}
  </View>;
}
