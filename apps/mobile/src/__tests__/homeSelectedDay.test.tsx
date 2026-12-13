import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { HomeMetricDetail } from '@/features/daily-diary/components/HomeMetricCards';

it.each(['weight', 'energy'] as const)('uses the selected day for %s including gaps', kind => {
  const days = ['2026-12-07','2026-12-12','2026-12-13'];
  const props = { isPending:false,isError:false,refetch:jest.fn() };
  const weight = {...props, data:{latestValue:89.9,latestObservedDate:days[1],latestUnitSymbol:"kg",deltaValue:null,points:days.map((dateKey,i)=>({dateKey,value:[76.7,89.9,null][i]}))}};
  const energy = {...props, data:{todayIntakeKcal:null,todayIntakePartial:false,todayIntakeState:'NOT_LOGGED' as const,todayExerciseKcal:null,days:days.map((dateKey,i)=>({dateKey,intakeKcal:[1900,2000,null][i],intakePartial:i===0,exerciseKcal:null,intakeCompleteness:(['PARTIAL','COMPLETE','NOT_LOGGED'] as const)[i]}))}};
  let tree!: renderer.ReactTestRenderer;
  act(()=>{tree=renderer.create(<HomeMetricDetail kind={kind} weight={weight} energy={energy} />);});
  const value = () => tree.root.findByProps({testID:'selected-metric-value'}).props.children;
  expect(value()).toBe('Chưa ghi nhận');
  act(()=>tree.root.findByProps({accessibilityLabel:'07/12'}).props.onPress());
  expect(value()).toBe(kind==='weight'?'76,7 kg':'1.900 kcal+');
  act(()=>tree.root.findByProps({accessibilityLabel:'12/12'}).props.onPress());
  expect(value()).toBe(kind==='weight'?'89,9 kg':'2.000 kcal');
  act(()=>tree.unmount());
});
