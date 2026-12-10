import React from 'react';
import renderer, { act } from 'react-test-renderer';
import translations from '@/features/exercise/exerciseVietnamese.json';
import { exerciseDetailVietnamese, exerciseLabelVietnamese } from '@/features/exercise/exerciseLocalization';
import { ExerciseSourceInfo } from '@/features/exercise/components/ExerciseSourceInfo';
import type { ExerciseDetail } from '@/types/exercise';
const base = (code: string, description: string, instructions: string) => ({
  id: 'id', code, name: 'Bench press', description, instructions, category: null, movementPattern: null,
  variations: [], tags: [], guidance: [], mediaAvailable: true,
}) as unknown as ExerciseDetail;
it('covers all 42 curated and 40 existing legacy entries with exact source matches', () => {
  expect(Object.keys(translations)).toHaveLength(82);
  expect(Object.keys(translations).filter(k => k.startsWith('curated-'))).toHaveLength(42);
  for (const [code, entry] of Object.entries(translations)) {
    const result = exerciseDetailVietnamese(base(code, entry.source.description, entry.source.instructions));
    expect(result.description).toBe(entry.vi.description);
    expect(result.instructions).toBe(entry.vi.instructions);
    expect(result.name).toBe('Bench press');
    expect(result.description).toMatch(/[à-ỹ]/i);
  }
});
it('preserves Admin/custom edits, null and absent instructions instead of inventing technique', () => {
  const row = base('curated-tamadu-73', 'Custom English description', 'Admin instructions');
  expect(exerciseDetailVietnamese(row).description).toBe(row.description);
  expect(exerciseDetailVietnamese(row).instructions).toBe(row.instructions);
  expect(exerciseDetailVietnamese({ ...row, instructions: null }).instructions).toBeNull();
  expect(translations['curated-gymstar-incline-treadmill-walking'].vi.instructions).toBe('');
  expect(exerciseLabelVietnamese('Dumbbell')).toBe('Tạ đơn');
  expect(exerciseLabelVietnamese('Soleus (calf)')).toBe('Cơ dép (bắp chân)');
});
it.each(['curated-tamadu-73', 'curated-tamadu-1689', 'curated-tamadu-1185'])('keeps per-source credit behind a deliberate information action: %s', code => {
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<ExerciseSourceInfo code={code} />); });
  expect(JSON.stringify(tree.toJSON())).not.toContain('CC BY');
  act(() => tree.root.findByProps({ accessibilityLabel: 'Thông tin bài tập' }).props.onPress());
  const content = JSON.stringify(tree.toJSON());
  expect(content).toContain('Nguồn và giấy phép');
  expect(content).toContain(code.endsWith('1185') ? 'CC0' : code.endsWith('1689') ? 'Nitin Raturi' : 'CC BY-SA');
  act(() => tree.unmount());
});
