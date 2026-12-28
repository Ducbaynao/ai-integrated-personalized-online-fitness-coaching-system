import {
  buildTemplateTimeline,
  emptyPlannerDay,
  emptyTemplatePlannerDay,
  findDuplicateTimeConflict,
  formatTemplateExerciseMeta,
  normalizeTemplateDay,
  plannerDraftKey,
  plannerEditSignature,
  rebasePlannerPreview,
  validatePlannerDay,
  validateTemplateDayDetails,
} from '@/features/daily-diary/plannerDraft';
import {
  conversationRelationship,
} from '@/features/chat/chatParticipants';
import { isTemplateAppliedToCurrentMonth } from '@/features/daily-diary/monthlyPlanner';
import { ChatConversation } from '@/services/chatApi';
import { CoachingRelationship } from '@/types/coaching';

it('isolates draft identity across actor, capability, session and recipient changes', () => {
  const key = plannerDraftKey('actor', 'TRAINER', 1, 2, 'student', '2026-12-01');
  expect(new Set([key, plannerDraftKey('other', 'TRAINER', 1, 2, 'student', '2026-12-01'), plannerDraftKey('actor', 'STUDENT', 1, 2, 'student', '2026-12-01'), plannerDraftKey('actor', 'TRAINER', 2, 2, 'student', '2026-12-01'), plannerDraftKey('actor', 'TRAINER', 1, 3, 'student', '2026-12-01'), plannerDraftKey('actor', 'TRAINER', 1, 2, 'other', '2026-12-01')]).size).toBe(6);
});
it('rebases only a deep snapshot, preserving gaps across month/year boundaries', () => {
  const source = { '2026-12-30': { ...emptyPlannerDay(), title: 'A' }, '2027-01-02': { ...emptyPlannerDay(), title: 'B' } };
  const result = rebasePlannerPreview(source, '2028-02-27');
  expect(Object.keys(result)).toEqual(['2028-02-27', '2028-03-01']);
  result['2028-02-27'].meals[0].food = 'Thay đổi bản xem thử';
  expect(source['2026-12-30'].meals[0].food).toBe('');
  expect(() => rebasePlannerPreview(source, '2026-02-30')).toThrow();
});
it('keeps unknown load and kcal blank while rejecting invalid prescriptions and times', () => {
  const day = { ...emptyPlannerDay(), title: 'A', exercises: [{ id: 'catalog-exercise', name: 'Bài tập', sets: '3', count: '8', kind: 'reps' as const, load: '' }] };
  expect(validatePlannerDay(day)).toBeNull();
  expect(validatePlannerDay({ ...day, workoutTime: '24:01' })).not.toBeNull();
  expect(validatePlannerDay({ ...day, exercises: [{ ...day.exercises[0], sets: '1.5' }] })).not.toBeNull();
});
it('resolves a chat name only through the exact authorized participants, never another student or actor', () => {
  const row = { studentId: 'student', trainerId: 'trainer' } as ChatConversation;
  const relation = { studentId: 'student', trainerId: 'trainer', counterparty: { userId: 'student', displayName: 'An' } } as CoachingRelationship;
  expect(conversationRelationship(row, [relation], 'trainer', 'TRAINER')).toBe(relation);
  expect(conversationRelationship(row, [relation], 'other', 'TRAINER')).toBeUndefined();
  expect(conversationRelationship({ ...row, studentId: 'different' }, [relation], 'trainer', 'TRAINER')).toBeUndefined();
  expect(conversationRelationship(row, [{ ...relation, counterparty: { userId: 'wrong', displayName: 'An' } }], 'trainer', 'TRAINER')).toBeUndefined();
});

it('creates empty template days with no meals, preserves legacy workoutTime without copying to exercises, and validates custom/catalog sources', () => {
  const fresh = emptyTemplatePlannerDay();
  expect(fresh).toEqual({ title: '', workoutTime: '', exercises: [], meals: [] });

  const legacy = normalizeTemplateDay({
    title: 'Ngày cũ',
    workoutTime: '06:45',
    exercises: [{ id: '11111111-1111-1111-1111-111111111111', name: 'Squat', sets: '3', kind: 'reps', count: '10', load: '' }],
    meals: [
      { name: 'Bữa sáng', food: 'Phở', time: '07:30', kcal: '450' },
      { name: 'Bữa trưa', food: '', time: '', kcal: '' },
      { name: 'Bữa tối', food: '', time: '', kcal: '' },
    ],
  });
  expect(legacy.workoutTime).toBe('06:45');
  expect(legacy.exercises[0].time).toBe('');
  expect(legacy.exercises[0].source).toBe('CATALOG');
  expect(legacy.meals).toHaveLength(1);

  const invalid = validateTemplateDayDetails({
    title: '',
    workoutTime: '',
    exercises: [
      { id: 'fake-id', name: 'Nhảy dây', sets: '3', kind: 'reps', count: '10', load: '', time: '', source: 'CUSTOM' },
      { id: '', name: 'Chạy bộ', sets: '1', kind: 'seconds', count: '30', load: '', time: '25:00', source: 'CUSTOM' },
    ],
    meals: [{ name: '', food: 'Cơm', time: '', kcal: '' }],
  });
  expect(invalid.exercises[0]).toBeTruthy();
  expect(invalid.exercises[1]).toBeTruthy();
  expect(invalid.meals[0]).toBeTruthy();

  const valid = validateTemplateDayDetails({
    title: '',
    workoutTime: '',
    exercises: [
      { id: '', name: 'Nhảy dây', sets: '3', kind: 'seconds', count: '45', load: '', time: '17:15', source: 'CUSTOM' },
    ],
    meals: [{ name: 'Bữa phụ', food: 'Chuối', time: '15:30', kcal: '' }],
  });
  expect(valid.firstMessage).toBeNull();
});

it('sorts timeline ascending by HH:mm, preserves order on same time, places untimed items last, and moves items when time changes', () => {
  const day = {
    title: '',
    workoutTime: '',
    exercises: [
      { itemId: 'ex-late', order: 0, id: '', name: 'Chạy bộ', sets: '1', kind: 'seconds' as const, count: '600', load: '', time: '17:30', source: 'CUSTOM' as const },
      { itemId: 'ex-untimed', order: 2, id: '', name: 'Giãn cơ', sets: '2', kind: 'seconds' as const, count: '30', load: '', time: '', source: 'CUSTOM' as const },
      { itemId: 'ex-same', order: 3, id: '', name: 'Plank', sets: '3', kind: 'seconds' as const, count: '45', load: '', time: '08:00', source: 'CUSTOM' as const },
    ],
    meals: [
      { itemId: 'meal-same', order: 1, name: 'Bữa sáng', food: 'Phở', time: '08:00', kcal: '' },
      { itemId: 'meal-untimed', order: 4, name: 'Bữa phụ', food: 'Táo', time: '', kcal: '' },
    ],
  };

  expect(buildTemplateTimeline(day).map(e => e.itemId)).toEqual([
    'meal-same',
    'ex-same',
    'ex-late',
    'ex-untimed',
    'meal-untimed',
  ]);

  // Changing time of ex-late from 17:30 -> 06:30 moves it to the top while preserving content & order
  const updated = {
    ...day,
    exercises: day.exercises.map(ex => (ex.itemId === 'ex-late' ? { ...ex, time: '06:30' } : ex)),
  };
  expect(buildTemplateTimeline(updated).map(e => e.itemId)).toEqual([
    'ex-late',
    'meal-same',
    'ex-same',
    'ex-untimed',
    'meal-untimed',
  ]);
});

it('allows optional exercise specs while requiring valid non-duplicate HH:mm times on every template item', () => {
  const minimalDay = {
    title: '',
    workoutTime: '',
    exercises: [
      { itemId: 'ex-1', order: 0, id: '', name: 'Plank', sets: '', kind: 'seconds' as const, count: '', load: '', time: '06:30', source: 'CUSTOM' as const },
      { itemId: 'ex-2', order: 1, id: '', name: 'Squat nhẹ', sets: '3', kind: 'reps' as const, count: '', load: '', time: '07:00', source: 'CUSTOM' as const },
    ],
    meals: [
      { itemId: 'm-1', order: 2, name: 'Bữa phụ', food: 'Táo', time: '10:00', kcal: '' },
      { itemId: 'm-2', order: 3, name: 'Bữa tối', food: 'Cháo', time: '19:30', kcal: '' },
    ],
  };

  expect(validateTemplateDayDetails(minimalDay).firstMessage).toBeNull();
  expect(formatTemplateExerciseMeta(minimalDay.exercises[0])).toBe('Chưa nhập thông số');
  expect(formatTemplateExerciseMeta(minimalDay.exercises[1])).toBe('3 hiệp');

  // Missing times on template items fail confirm validation without touching drafted fields
  const missingTime = validateTemplateDayDetails({
    ...minimalDay,
    exercises: [{ ...minimalDay.exercises[0], time: '' }, minimalDay.exercises[1]],
    meals: [{ ...minimalDay.meals[0], time: '' }, minimalDay.meals[1]],
  });
  expect(missingTime.items['ex-1']).toBe('Chọn giờ cho bài tập.');
  expect(missingTime.items['m-1']).toBe('Chọn giờ cho bữa ăn.');

  // Invalid optional numeric inputs still fail
  expect(validateTemplateDayDetails({
    ...minimalDay,
    exercises: [{ ...minimalDay.exercises[0], sets: '0' }],
  }).items['ex-1']).toBeTruthy();
  expect(validateTemplateDayDetails({
    ...minimalDay,
    exercises: [{ ...minimalDay.exercises[0], load: '-10' }],
  }).items['ex-1']).toBeTruthy();

  // Duplicate time between exercise and meal fails, ignoring self
  expect(findDuplicateTimeConflict(minimalDay, '19:30')).toContain('Bữa tối');
  expect(findDuplicateTimeConflict(minimalDay, '19:30', 'm-2')).toBeNull();
  expect(findDuplicateTimeConflict(minimalDay, '')).toBeNull();

  const dupExMeal = {
    ...minimalDay,
    exercises: [{ ...minimalDay.exercises[0], time: '19:30' }, minimalDay.exercises[1]],
  };
  const dupErrors = validateTemplateDayDetails(dupExMeal);
  expect(dupErrors.items['ex-1']).toContain('19:30');
  expect(dupErrors.items['m-2']).toContain('19:30');
  expect(validatePlannerDay({ ...dupExMeal, title: 'Ngày A' })).toContain('19:30');
});

it('identifies active applied template by sourceTemplateId and canonical 1-30 month content', () => {
  const day1 = {
    title: '',
    workoutTime: '',
    exercises: [{ itemId: 'id-1', order: 0, id: '', name: 'Plank', sets: '3', kind: 'seconds' as const, count: '45', load: '', time: '07:00', source: 'CUSTOM' as const }],
    meals: [{ itemId: 'm-1', order: 1, name: 'Bữa sáng', food: 'Phở', time: '08:00', kcal: '400' }],
  };
  const tplA = { id: 'tpl-a', name: 'Mẫu A', version: 2, days: { '1': day1, '29': day1, '30': day1 } };
  const tplB = { id: 'tpl-b', name: 'Mẫu B trùng nội dung', version: 1, days: { '1': day1, '29': day1, '30': day1 } };

  const decMonth = {
    month: '2026-12',
    version: 3,
    replacesMonth: true,
    sourceTemplateId: 'tpl-a',
    days: {
      '1': {
        ...day1,
        exercises: [{ ...day1.exercises[0], itemId: 'other-ex-id', order: 9 }],
        meals: [{ ...day1.meals[0], itemId: 'other-meal-id', order: 5 }, { name: 'Bữa trưa', food: '', time: '', kcal: '' }],
      },
      '29': day1,
      '30': day1,
      '31': { ...day1, title: 'Ngày 31 riêng' },
    },
  };

  // Matches tpl-a despite different itemId/order/empty meal slots/day 31; NEVER marks identical tpl-b
  expect(isTemplateAppliedToCurrentMonth(tplA, decMonth)).toBe(true);
  expect(isTemplateAppliedToCurrentMonth(tplB, decMonth)).toBe(false);

  // Re-saving tplA without meaningful changes (new version/name/itemId/order) keeps active status
  expect(isTemplateAppliedToCurrentMonth({ ...tplA, version: 5, name: 'Đổi tên không đổi lịch' }, decMonth)).toBe(true);

  // Changing template OR month day 1-30 breaks match
  expect(isTemplateAppliedToCurrentMonth({ ...tplA, days: { ...tplA.days, '1': { ...day1, meals: [] } } }, decMonth)).toBe(false);
  expect(isTemplateAppliedToCurrentMonth(tplA, { ...decMonth, days: { ...decMonth.days, '1': { ...day1, meals: [] } } })).toBe(false);
  expect(isTemplateAppliedToCurrentMonth(tplA, { ...decMonth, sourceTemplateId: null })).toBe(false);

  // February compares only 1..28 (non-leap) or 1..29 (leap), skipping absent days 29/30
  const feb2026 = {
    month: '2026-02',
    version: 1,
    replacesMonth: true,
    sourceTemplateId: 'tpl-a',
    days: { '1': day1 },
  };
  expect(isTemplateAppliedToCurrentMonth(tplA, feb2026)).toBe(true);
  const jan2027 = { month: '2027-01', version: 0, replacesMonth: false, sourceTemplateId: null, days: {} };
  expect(isTemplateAppliedToCurrentMonth(tplA, jan2027)).toBe(false);
});

it('compares effective prescriptions, ordered duplicates, meals and nutrition',()=>{
  const exercise={id:'a',name:'A',time:'08:00',kind:'reps' as const,count:'8',sets:'3',load:'10',itemId:'first'};
  const second={...exercise,itemId:'second',time:'09:00',sets:'5'};
  const meal={time:'12:00',name:'Lunch',food:'Soup',kcal:'220',itemId:'lunch'};
  const day={title:'Test',workoutTime:'',exercises:[exercise,second],meals:[meal]};
  const base=plannerEditSignature(day);
  expect(plannerEditSignature({...day,exercises:[{loadUnit:'kg',...exercise,itemId:'regenerated'},second],
    meals:[{...meal,itemId:'generated'}]})).toBe(base);
  const nutritionDay={meals:[],totals:{calories:220}} as never;
  for(const updated of [
    {...day,exercises:[second,exercise]},
    {...day,exercises:[exercise,{...second,time:'10:00'}]},
    {...day,exercises:[exercise,{...second,sets:'3'}]},
    {...day,exercises:[exercise,{...second,catalogVariationId:'other'}]},
    {...day,meals:[{...meal,food:'Rice'}]},
    {...day,nutritionDay},
  ])expect(plannerEditSignature(updated)).not.toBe(base);
});
