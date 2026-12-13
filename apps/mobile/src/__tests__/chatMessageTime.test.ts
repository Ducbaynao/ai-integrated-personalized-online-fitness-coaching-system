import { messageSeparator, messageTime, MESSAGE_GROUP_GAP_MS } from '@/features/chat/chatMessageTime';
import { sanitizeChatDiagnostic } from '@/features/chat/chatDiagnostics';

it('uses the app timezone and exact server instants, not local wall-clock strings', () => {
  expect(messageTime('2026-12-10T17:01:00Z')).toMatchObject({ day: '2026-12-11', clock: '00:01' });
  expect(messageTime('2026-12-10T17:01:00Z', 'UTC')).toMatchObject({ day: '2026-12-10', clock: '17:01' });
  for (const value of [null, '', '2026-12-10T17:01:00', 'garbage']) expect(messageTime(value)).toBeNull();
});
it('separates midnight in Vietnam even within two minutes', () => {
  expect(messageSeparator('2026-12-10T16:59:00Z', '2026-12-10T17:01:00Z')).toMatchObject({ kind: 'day' });
});
it('uses the initial two-hour threshold only within one display day', () => {
  expect(MESSAGE_GROUP_GAP_MS).toBe(7200000);
  expect(messageSeparator('2026-12-10T01:00:00Z', '2026-12-10T02:59:59Z')).toBeNull();
  expect(messageSeparator('2026-12-10T01:00:00Z', '2026-12-10T03:00:00Z')).toEqual({kind:'time',label:'10:00'});
  expect(messageSeparator('2026-12-10T01:00:00Z', '2026-12-10T01:00:00Z')).toBeNull();
});
it('recomputes the former first-row separator when an older page supplies its predecessor', () => {
  const current = '2026-12-10T03:00:00Z';
  expect(messageSeparator(undefined, current)).toMatchObject({kind:'day'});
  expect(messageSeparator('2026-12-10T02:59:00Z', current)).toBeNull();
  expect(messageSeparator('2026-12-10T01:00:00Z', current)).toMatchObject({kind:'time'});
  expect(messageSeparator('2026-12-09T16:59:00Z', current)).toMatchObject({kind:'day'});
});
it('diagnostics allow counts/flags only, never user payloads or identifiers', () => {
  expect(sanitizeChatDiagnostic({rows:3,fetching:true,scrollY:NaN, body:'secret',token:'secret',id:'secret'} as never)).toEqual({rows:3,fetching:true});
});
