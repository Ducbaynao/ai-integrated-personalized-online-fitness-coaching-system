import { coachingApi, normalizeCoachingId } from '@/services/coachingApi';
import { request } from '@/services/apiClient';

jest.mock('@/services/apiClient', () => ({ request: jest.fn() }));

describe('coachingApi', () => {
  beforeEach(() => { jest.clearAllMocks(); (request as jest.Mock).mockResolvedValue({}); });

  it('binds friend commands to the peer account and leaves ordinary QR requests unchanged', async () => {
    const scope = { authEpoch: 1, capabilityEpoch: 2, shouldContinue: () => true, fromFriend: true };
    await coachingApi.friendOptions('peer', 'TRAINER', scope);
    await coachingApi.inviteStudent('peer', 'invite', scope);
    await coachingApi.requestTrainer('peer', 'ask', scope);
    await coachingApi.requestTrainer('peer', 'qr');
    const calls = (request as jest.Mock).mock.calls;
    expect(calls[0][0]).toBe('/coaching/friends/peer?role=TRAINER');
    expect(calls[1][1].body).toEqual({counterpartyId:'peer', commandKey:'invite', fromFriend:true});
    expect(calls[2][1].body).toEqual({counterpartyId:'peer', commandKey:'ask', fromFriend:true});
    expect(calls[3][1].body).toEqual({counterpartyId:'peer', commandKey:'qr'});
  });

  it('encodes a literal student name alongside paging', async () => {
    await coachingApi.getRelationships(0, 20, undefined, '  An & 100%  ');
    expect(request).toHaveBeenCalledWith('/coaching/relationships/me?page=0&size=20&studentName=An%20%26%20100%25', { method: 'GET' });
  });

  it('reads context without mutation and binds explicit self-directed setup to the originating session', async () => {
    const shouldContinue = () => true;
    const scope = { authEpoch: 2, capabilityEpoch: 3, shouldContinue };
    const expectedScope = { expectedAuthEpoch: 2, expectedCapabilityEpoch: 3, shouldContinue };
    await coachingApi.getCurrentContext(scope);
    await coachingApi.getPeriods(0, 1, scope);
    await coachingApi.startSelfDirected('same-key', scope);
    await coachingApi.startSelfDirected('same-key', scope);
    expect(request).toHaveBeenNthCalledWith(1, '/coaching/relationships/me/current', { method: 'GET', ...expectedScope });
    expect(request).toHaveBeenNthCalledWith(2, '/coaching/periods/me?page=0&size=1', { method: 'GET', ...expectedScope });
    expect(request).toHaveBeenNthCalledWith(3, '/coaching/periods/self-directed', { method: 'POST', body: { commandKey: 'same-key' }, ...expectedScope });
    expect((request as jest.Mock).mock.calls[2]).toEqual((request as jest.Mock).mock.calls[3]);
  });

  it('uses privacy-safe discovery and self-scoped collection endpoints', async () => {
    await coachingApi.getTrainers('  An  ', 2, 20);
    await coachingApi.lookupStudent(' student@example.com ');
    await coachingApi.getRelationships(1, 20);
    expect(request).toHaveBeenNthCalledWith(1, '/coaching/trainers?query=An&page=2&size=20', { method: 'GET' });
    expect(request).toHaveBeenNthCalledWith(2, '/coaching/students/lookup?email=student%40example.com', { method: 'GET' });
    expect(request).toHaveBeenNthCalledWith(3, '/coaching/relationships/me?page=1&size=20', { method: 'GET' });
  });

  it('loads append-only relationship history through the documented paginated endpoint', async () => {
    await coachingApi.getRelationshipHistory('r-1', 2, 20);
    expect(request).toHaveBeenCalledWith('/coaching/relationships/r-1/history?page=2&size=20', { method: 'GET' });
  });

  it('sends versions and the caller-provided operation identity for lifecycle retries', async () => {
    await coachingApi.relationshipAction('r-1', 'end', 7, '  Hoàn tất chương trình  ', 'command-1');
    await coachingApi.resumeAction('r-1', 'resume-1', 'accept', 8, 2, 'command-2');
    expect(request).toHaveBeenNthCalledWith(1, '/coaching/relationships/r-1/end', {
      method: 'POST', body: { expectedVersion: 7, commandKey: 'command-1', reason: 'Hoàn tất chương trình' },
    });
    expect(request).toHaveBeenNthCalledWith(2, '/coaching/relationships/r-1/resume-requests/resume-1/accept', {
      method: 'POST', body: { expectedRelationshipVersion: 8, expectedRequestVersion: 2, commandKey: 'command-2' },
    });
  });

  it('serializes sharing levels and historical boundaries without changing them', async () => {
    await coachingApi.setSharing('r-1', {
      dataScope: 'WORKOUT_HISTORY', decision: 'ALLOW', accessLevel: 'CONTRIBUTE',
      expectedPermissionVersion: 4, historyFrom: '2026-01-01T00:00:00Z',
      historyUntil: '2026-06-01T00:00:00Z', validUntil: '2026-12-01T00:00:00Z',
    }, 'command-3');
    expect(request).toHaveBeenCalledWith('/coaching/relationships/r-1/sharing-permissions', {
      method: 'POST', body: {
        dataScope: 'WORKOUT_HISTORY', decision: 'ALLOW', accessLevel: 'CONTRIBUTE',
        expectedPermissionVersion: 4, historyFrom: '2026-01-01T00:00:00Z',
        historyUntil: '2026-06-01T00:00:00Z', validUntil: '2026-12-01T00:00:00Z', commandKey: 'command-3',
      },
    });
  });

  it('normalizes route UUIDs and rejects malformed values locally', () => {
    expect(normalizeCoachingId(' 10000000-0000-4000-8000-00000000000A ')).toBe('10000000-0000-4000-8000-00000000000a');
    expect(normalizeCoachingId('relationship-1')).toBeNull();
  });
});
