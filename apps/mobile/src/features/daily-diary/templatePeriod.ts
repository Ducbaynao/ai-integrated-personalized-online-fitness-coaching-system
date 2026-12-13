import type { PlannerTemplate } from '@/services/monthlyPlannerApi';
import { formatDisplayDateVi, inclusiveEndFromExclusive, parseIsoDateParts } from '@/features/chatbot/planRangeDateUtils';

export function templatePeriod(template: PlannerTemplate) {
  if (template.templateKind !== 'DATED_RANGE') return '30 ngày';
  const { startDate, endExclusive } = template;
  const last = inclusiveEndFromExclusive(endExclusive);
  if (!startDate || !parseIsoDateParts(startDate) || !last || startDate > last) return '';
  return formatDisplayDateVi(startDate) + ' – ' + formatDisplayDateVi(last);
}

// Avoid duplicating an exact generated label, never interpret a free-form title as dates.
export function templateSubtitle(template: PlannerTemplate) {
  const period = templatePeriod(template);
  return template.name.includes(period) ? '' : period;
}
