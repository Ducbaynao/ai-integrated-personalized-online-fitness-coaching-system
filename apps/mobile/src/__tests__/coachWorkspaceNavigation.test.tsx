import React from 'react';
import renderer from 'react-test-renderer';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CoachRouteHeader, coachPathHasHeader, coachRouteNavigation } from '@/features/coaching/components/CoachRouteHeader';

const mockRouter = { canGoBack: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

beforeEach(() => jest.clearAllMocks());

it('keeps shared tab and Student screens responsible for their own header and insets', () => {
  expect(coachPathHasHeader('/coaching', false)).toBe(true);
  expect(coachPathHasHeader('/coaching/relation/goal', true)).toBe(true);
  expect(coachPathHasHeader('/trainer-profile', true)).toBe(true);
  expect(coachPathHasHeader('/trainer-profile', false)).toBe(false);
  expect(coachPathHasHeader('/profile', true)).toBe(false);
  expect(coachPathHasHeader('/messages', true)).toBe(false);
  expect(coachPathHasHeader('/', true)).toBe(false);
});

it('provides real parent destinations for every registered coach workspace route', () => {
  const names: string[] = [];
  function collect(directory: string, prefix = '') {
    for (const item of readdirSync(directory, { withFileTypes: true })) {
      if (item.isDirectory()) collect(join(directory, item.name), prefix + item.name + '/');
      else if (item.name.endsWith('.tsx') && item.name !== '_layout.tsx') names.push(prefix + item.name.slice(0, -4));
    }
  }
  collect(join(__dirname, '../app/(app)'));
  const patterns = names.map(name => new RegExp('^/' + name.split('/').filter(segment => !segment.startsWith('('))
    .map(segment => segment.startsWith('[') ? '[^/]+' : segment).join('/').replace(/(^|\/)index$/, '') + '$'));
  const params = { relationshipId: 'relation', studentId: 'student', planId: 'plan' };
  for (const name of names) {
    const navigation = coachRouteNavigation(name, params, true);
    if (name.startsWith('coaching/')) expect(navigation).not.toBeNull();
    if (navigation) {
      const destination = navigation.fallback.split('?')[0].replace('/(app)/(tabs)', '/');
      expect({ name, hasParent: patterns.some(pattern => pattern.test(destination)) }).toEqual({ name, hasParent: true });
    }
  }
});

it('gives every coach subroute an escape route, including direct links without a history stack', () => {
  const targets = [
    ['coaching/index', {}, '/(app)/(tabs)'],
    ['coaching/[relationshipId]/index', { relationshipId: 'relation' }, '/coaching'],
    ['coaching/[relationshipId]/workout-history', { relationshipId: 'relation' }, '/coaching/relation'],
    ['coaching/[relationshipId]/sharing', { relationshipId: 'relation' }, '/coaching/relation'],
    ['coaching/[relationshipId]/schedule-proposals/new', { relationshipId: 'relation' }, '/coaching/relation/schedule-proposals'],
    ['coaching/[relationshipId]/planned-workout-series/[seriesId]', { relationshipId: 'relation' }, '/coaching/relation/planned-workout-series'],
    ['trainer-profile', {}, '/(app)/(tabs)'],
    ['coaching/[relationshipId]/workout-plans/new', { relationshipId: 'relation' }, '/coaching/relation/program'],
    ['students/[studentId]/workout-plans/[planId]/builder', { studentId: 'student', planId: 'plan', relationshipId: 'relation' }, '/students/student/workout-plans/plan?relationshipId=relation'],
  ] as const;
  for (const [name, params, fallback] of targets) {
    expect(coachRouteNavigation(name, params, true)?.fallback).toBe(fallback);
  }
  expect(coachRouteNavigation('(tabs)', {}, true)).toBeNull();
  expect(coachRouteNavigation('chat/[conversationId]', {}, true)).toBeNull();
  expect(coachRouteNavigation('appointments/index', {}, false)).toBeNull();
});

it('uses the existing stack for Back and a safe parent when opened directly', () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<CoachRouteHeader title="Học viên" fallback="/coaching" />); });
  mockRouter.canGoBack.mockReturnValue(false);
  renderer.act(() => tree.root.findByProps({ testID: 'coach-back' }).props.onPress());
  expect(mockRouter.replace).toHaveBeenCalledWith('/coaching');
  mockRouter.canGoBack.mockReturnValue(true);
  renderer.act(() => tree.root.findByProps({ testID: 'coach-back' }).props.onPress());
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  renderer.act(() => tree.root.findByProps({ testID: 'coach-home' }).props.onPress());
  expect(mockRouter.dismissTo).toHaveBeenCalledWith('/(app)/(tabs)');
  renderer.act(() => tree.unmount());
});
