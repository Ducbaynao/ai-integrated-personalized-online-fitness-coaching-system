import { chatReadIsUsable } from '@/features/chat/chatReadState';
import { ApiError } from '@/types/auth';
it.each([0, 408, 429, 500, 503])('retains a previously successful read on transient %i', status => {
  expect(chatReadIsUsable({ data: {}, isError: true, error: new ApiError(status, 'temporary') })).toBe(true);
  expect(chatReadIsUsable({ isError: true, error: new ApiError(status, 'temporary') })).toBe(false);
});
it.each([401, 403, 404, 409, 410])('conceals prior content on authority/source failure %i', status => {
  expect(chatReadIsUsable({ data: {}, isError: true, error: new ApiError(status, 'denied') })).toBe(false);
});
