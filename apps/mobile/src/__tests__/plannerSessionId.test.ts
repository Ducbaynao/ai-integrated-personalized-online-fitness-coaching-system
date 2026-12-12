import { normalizeTemplateDay, readOnlyTimeline, workflowDayToPlannerDayDraft } from '../features/daily-diary/plannerDraft';

test('session membership survives draft mapping, template editing and calendar projection', () => {
  const exercises = ['Squat', 'Bench Press', 'Deadlift'].map((displayName, index) => ({
    displayName, time: ['18:00', '18:15', '18:30'][index], sessionId: 'session-a', itemId: String(index),
  }));
  const opened = normalizeTemplateDay(workflowDayToPlannerDayDraft({ exercises, isRestDay: false }));
  const edited = normalizeTemplateDay({
    ...opened,
    exercises: opened.exercises.map(row => ({ ...row, time: row.time?.replace('18:', '19:') ?? '' })),
  });
  const timeline = readOnlyTimeline(edited).flatMap(row => row.kind === 'exercise' ? [row.exercise] : []);
  expect(timeline.map(row => [row.name, row.sessionId, row.time])).toEqual([
    ['Squat', 'session-a', '19:00'], ['Bench Press', 'session-a', '19:15'], ['Deadlift', 'session-a', '19:30'],
  ]);
  expect(workflowDayToPlannerDayDraft({ exercises: [{ name: 'Legacy' }] }).exercises[0].sessionId).toBeUndefined();
});
