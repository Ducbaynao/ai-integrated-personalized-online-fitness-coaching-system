import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const app = resolve(__dirname, '../app/(app)');
const layout = readFileSync(resolve(app, '_layout.tsx'), 'utf8');

it.each([
  'diary', 'nutrition/index', 'nutrition/food-analysis', 'nutrition/strategy', 'ai-knowledge/index', 'ai-knowledge/conversation', 'attention/index',
  'appointments/index', 'appointments/new', 'progress-summary/index',
  ...['program', 'nutrition', 'nutrition-strategy', 'goal', 'attention', 'ai-knowledge',
    'progress-summary', 'workout-history/index', 'planned-workout-series/new', 'change-proposals/index']
    .map(name => 'coaching/[relationshipId]/' + name),
])('retired route %s is absent from the router and stack', route => {
  expect(existsSync(resolve(app, route + '.tsx'))).toBe(false);
  expect(layout).not.toContain('name="' + route + '"');
});

it.each(['workouts/history', 'chat/index',
  'coaching/[relationshipId]/progress', 'coaching/[relationshipId]/schedule-proposals/new'])
('keeps supported route %s', route => {
  expect(existsSync(resolve(app, route + '.tsx'))).toBe(true);
});
