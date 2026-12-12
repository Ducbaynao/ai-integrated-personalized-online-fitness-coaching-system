import { monthlyPlannerApi } from '@/services/monthlyPlannerApi';
import { request } from '@/services/apiClient';

jest.mock('@/services/apiClient', () => ({ request: jest.fn(), getAuthSessionBinding: () => ({ authEpoch: 4, capabilityEpoch: 2 }) }));
const body = { expectedVersion: 0, templateVersion: 1, month: '2027-01', timezone: 'Asia/Ho_Chi_Minh', commandKey: 'same-intent' };
beforeEach(() => jest.clearAllMocks());

it('uses an explicit range command so older servers cannot silently ignore a chosen start date', () => {
  const chosen = { ...body, startDate: '2027-01-15', replaceConfirmed: true };
  monthlyPlannerApi.apply('plan', chosen);
  expect(request).toHaveBeenCalledWith('/planner/templates/plan/apply-range', expect.objectContaining({ method: 'POST', body: chosen, expectedAuthEpoch: 4, expectedCapabilityEpoch: 2 }));
});
it('keeps the existing workout apply endpoint for clients using legacy semantics', () => {
  monthlyPlannerApi.apply('plan', body);
  expect(request).toHaveBeenCalledWith('/planner/templates/plan/apply', expect.objectContaining({ method: 'POST', body }));
});
it('routes nutrition references by their real saved domain identity', () => {
  monthlyPlannerApi.applyNutrition('nutrition', { ...body, startDate: '2027-01-15', replaceConfirmed: true });
  expect(request).toHaveBeenCalledWith('/planner/nutrition/nutrition/apply', expect.objectContaining({ method: 'POST' }));
});
