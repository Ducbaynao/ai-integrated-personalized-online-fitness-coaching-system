import { getAuthSessionBinding } from '@/services/apiClient';
import { useQuery } from '@tanstack/react-query';
import { measurementApi } from '@/services/measurementApi';
import { nutritionApi } from '@/features/nutrition/nutritionApi';
import { buildWeightSevenDaySummary } from '@/features/daily-diary/dailyDiaryCalendar';
import { useSevenDayEnergy, useSevenDayWeight, useDiaryMonthNutrition } from '@/features/daily-diary/dailyDiaryQueries';
import type { Measurement } from '@/types/measurement';

jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: jest.fn(() => ({ authEpoch: 1, capabilityEpoch: 1 })) }));
jest.mock('@tanstack/react-query', () => ({ useQuery: jest.fn(), useQueryClient: jest.fn(), useMutation: jest.fn() }));
jest.mock('@/services/measurementApi', () => ({ measurementApi: { getMeasurements: jest.fn() } }));
jest.mock('@/features/nutrition/nutritionApi', () => ({ nutritionApi: { day: jest.fn() } }));
const obs = (id: string, date: string, value: number | null, unitCode = 'KG', status = 'VALID') => ({
  id, measuredAt: date + 'T06:00:00Z', metricCode: 'WEIGHT', numericValue: value,
  unitCode, validationStatus: status, unitSymbol: unitCode,
} as Measurement);
beforeEach(() => {
  jest.clearAllMocks();
  (getAuthSessionBinding as jest.Mock).mockReturnValue({ authEpoch: 1, capabilityEpoch: 1 });
});
it('normalizes known mass units, excludes invalid/null/unknown units and never invents missing days', () => {
  const summary = buildWeightSevenDaySummary(['2026-11-28', '2026-11-29'], [
    obs('1', '2026-11-28', 70000, 'G'), obs('2', '2026-11-29', 154.3235835, 'LB'),
    obs('3', '2026-11-29', null), obs('4', '2026-11-29', 200, 'UNKNOWN'),
    obs('5', '2026-11-29', 90, 'KG', 'SUSPECT'),
  ], 'Asia/Ho_Chi_Minh');
  expect(summary.points[0].value).toBe(70);
  expect(summary.points[1].value).toBeCloseTo(70);
  expect(summary.latestUnitSymbol).toBe('kg');
  const single = buildWeightSevenDaySummary(['2026-11-28', '2026-11-29'], [obs('1', '2026-11-28', 70)], 'UTC');
  expect(single.points[1].value).toBeNull();
  expect(single.deltaValue).toBeNull();
});
it('loads beyond the first page and uses the actual controller date/timezone contract', async () => {
  (measurementApi.getMeasurements as jest.Mock)
    .mockResolvedValueOnce({ content: [obs('suspect', '2026-11-29', 999, 'KG', 'SUSPECT')], hasMore: true })
    .mockResolvedValueOnce({ content: [obs('valid', '2026-11-28', 70)], hasMore: false });
  useSevenDayWeight('s1', '2026-11-29', 'Asia/Ho_Chi_Minh', true);
  const result = await (useQuery as jest.Mock).mock.calls[0][0].queryFn();
  expect(result.latestValue).toBe(70);
  expect(measurementApi.getMeasurements).toHaveBeenCalledTimes(2);
  expect(measurementApi.getMeasurements).toHaveBeenLastCalledWith(expect.objectContaining({
    fromDate: '0001-01-01', toDate: '2026-11-29', timezone: 'Asia/Ho_Chi_Minh', page: 1, size: 100,
  }));
});
it('keeps last measured date older than the chart and does not create a trend from it', () => {
  const result = buildWeightSevenDaySummary(['2026-11-28', '2026-11-29'], [obs('old', '2024-01-01', 70)], 'UTC');
  expect(result.latestObservedDate).toBe('2024-01-01');
  expect(result.points.every((p) => p.value === null)).toBe(true);
  expect(result.deltaValue).toBeNull();
});
it('separates not logged, partial unknown and explicit complete zero without summing fixtures', async () => {
  (nutritionApi.day as jest.Mock).mockImplementation(async (date: string) => ({
    date, completeness: date.endsWith('29') ? 'COMPLETE' : date.endsWith('28') ? 'PARTIAL' : 'NOT_LOGGED',
    nutrients: [{ code: 'B07_ENERGY_KCAL', total: date.endsWith('29') ? 0 : null,
      knownSubtotal: date.endsWith('28') ? 125 : null }],
  }));
  useSevenDayEnergy('s1', '2026-11-29', 'UTC', true);
  const result = await (useQuery as jest.Mock).mock.calls[0][0].queryFn();
  expect(result.days[0].intakeKcal).toBeNull();
  expect(result.days[5]).toMatchObject({ intakeKcal: 125, intakePartial: true });
  expect(result.todayIntakeKcal).toBe(0);
  expect(result.todayIntakePartial).toBe(false);
  expect(result.days.every((p: { exerciseKcal: null }) => p.exerciseKcal === null)).toBe(true);
});

it('marks food-only history outside the seven-day chart across the whole calendar month', async () => {
  (nutritionApi.day as jest.Mock).mockImplementation(async (date: string) => ({
    completeness: date === '2026-11-01' ? 'PARTIAL' : 'NOT_LOGGED',
  }));
  useDiaryMonthNutrition('s1', 2026, 10, 'UTC', true);
  expect(await (useQuery as jest.Mock).mock.calls[0][0].queryFn()).toEqual(['2026-11-01']);
  expect(nutritionApi.day).toHaveBeenCalledTimes(30);
});
it('does not dispatch remaining calendar reads after the actor session changes', async () => {
  (nutritionApi.day as jest.Mock).mockImplementation(async () => {
    (getAuthSessionBinding as jest.Mock).mockReturnValue({ authEpoch: 2, capabilityEpoch: 2 });
    return { completeness: 'NOT_LOGGED' };
  });
  useDiaryMonthNutrition('s1', 2026, 10, 'UTC', true);
  await expect((useQuery as jest.Mock).mock.calls[0][0].queryFn()).rejects.toThrow('Diary session changed');
  expect(nutritionApi.day).toHaveBeenCalledTimes(1);
  expect((nutritionApi.day as jest.Mock).mock.calls[0][2].shouldContinue()).toBe(false);
});

it('orders same-day weights by instant and creation time, excluding future and replaced readings',()=>{
  const row = (time:string,value:number,createdAt:string=time)=>({...obs(String(value),'2026-12-12',value),measuredAt:time,createdAt});
  const result = buildWeightSevenDaySummary(['2026-12-12','2026-12-13'],[
    row('2026-12-12T09:25:00Z',72,'2026-12-12T09:26:00Z'),
    row('2026-12-12T09:25:00Z',71),
    row('2026-12-12T16:00:00+07:00',70),
    {...row('2026-12-12T10:00:00Z',95),supersededById:'new'},
    row('2026-12-13T17:00:00Z',99),
  ],'Asia/Ho_Chi_Minh');
  expect(result.latestValue).toBe(72);
  expect(result.points.map(p=>p.value)).toEqual([72,null]);
});

it('breaks ties by descending id regardless of page order and resolves midnight in account time',()=>{
  const a={...obs('a','2026-12-14',70),measuredAt:'2026-12-14T17:01:00Z',createdAt:'2026-12-14T17:02:00Z'};
  const b={...a,id:'b',unitCode:'G',numericValue:69400};
  for(const rows of [[a,b],[b,a]]){
    const days=['2026-12-14','2026-12-15'];
    expect(buildWeightSevenDaySummary(days,rows,'UTC').points.map(p=>p.value)).toEqual([69.4,null]);
    expect(buildWeightSevenDaySummary(days,rows,'Asia/Ho_Chi_Minh').points.map(p=>p.value)).toEqual([null,69.4]);
  }
});

describe('precise daily measurement ordering',()=>{

const day="2026-12-15", zone="Asia/Ho_Chi_Minh";
const first={id:"z",metricCode:"WEIGHT",validationStatus:"VALID",unitCode:"KG",numericValue:70,measuredAt:"2026-12-15T01:00:00.000001Z",createdAt:"2026-12-15T01:01:00.000001Z"};
const last={...first,id:"a",numericValue:71};
it('matches the backend when there is a full millisecond of separation',()=>{
 const rows=[{...last,measuredAt:"2026-12-15T01:00:00.001001Z"},first] as unknown as Parameters<typeof buildWeightSevenDaySummary>[1];
 expect(buildWeightSevenDaySummary([day],rows,zone).points[0].value).toBe(71);
});
it('takes the latest of two measurements sharing one millisecond',()=>{
 const rows=[{...last,measuredAt:"2026-12-15T01:00:00.000002Z"},first] as unknown as Parameters<typeof buildWeightSevenDaySummary>[1];
 expect(buildWeightSevenDaySummary([day],rows,zone).points[0].value).toBe(71);
});
it('uses the precise createdAt order before id, even for equal measuredAt',()=>{
 const rows=[{...last,createdAt:"2026-12-15T01:01:00.000002Z"},first] as unknown as Parameters<typeof buildWeightSevenDaySummary>[1];
 expect(buildWeightSevenDaySummary([day],rows,zone).points[0].value).toBe(71);
});

});
