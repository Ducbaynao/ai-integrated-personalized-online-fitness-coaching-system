import {
  createPersonalSaveIntent,
  executePersonalSave,
  hasSocialLinksChanged,
  isValidSocialUrl,
  personalDraft,
  personalInitials,
  personalProfileApi,
  validatePersonalDraft,
  validateSocialLinksDraft,
} from '@/features/student/personalProfileData';
import { StudentProfileResponse } from '@/types/student';
import { request } from '@/services/apiClient';

jest.mock('@/services/apiClient', () => ({ request: jest.fn() }));
const profile = { dateOfBirth: null, trainingExperienceMonths: null } as StudentProfileResponse;
describe('personal profile real PATCH and retry boundaries', () => {
  beforeEach(() => jest.clearAllMocks());
  it('uses Unicode name initials without punctuation from parenthesized names', () => {
    expect(personalInitials('Ngọc Anh')).toBe('NA');
    expect(personalInitials('Ngọc Anh (Preview)')).toBe('AP');
    expect(personalInitials('   ')).toBe('?');
  });
  it('keeps absent months unknown and preserves fractional months without converting to years', () => {
    expect(personalDraft('An', profile)).toEqual({ name: 'An', dob: '', months: '', gender: null });
    expect(personalDraft('An', { ...profile, trainingExperienceMonths: 18.25 }).months).toBe('18.25');
    expect(createPersonalSaveIntent({ name: 'An', dob: '', months: '0' }, 'An', profile).student).toEqual({ trainingExperienceMonths: 0 });
    expect(createPersonalSaveIntent({ name: 'An', dob: '', months: '' }, 'An', profile).student).toBeUndefined();
  });
  it('saves training level independently of long prior experience and rank', () => {
    const current = { ...profile, trainingExperienceMonths: 42, trainingExperienceLevel: 'INTERMEDIATE' as const };
    const draft = personalDraft('An', current);
    expect(draft.level).toBe('INTERMEDIATE');
    expect(createPersonalSaveIntent({ ...draft, level: 'ADVANCED' }, 'An', current).student)
      .toEqual({ trainingExperienceLevel: 'ADVANCED' });
  });
  it('patches only a changed gender and preserves explicit null without clearing other profile fields', () => {
    const current = { ...profile, dateOfBirth: '2000-02-29', trainingExperienceMonths: 18.25, gender: 'FEMALE' as const };
    const draft = personalDraft('An', current);
    expect(createPersonalSaveIntent(draft, 'An', current).student).toBeUndefined();
    expect(createPersonalSaveIntent({ ...draft, gender: 'NON_BINARY' }, 'An', current).student).toEqual({ gender: 'NON_BINARY' });
    expect(createPersonalSaveIntent({ ...draft, gender: null }, 'An', current).student).toEqual({ gender: null });
    expect(createPersonalSaveIntent({ ...draft, gender: undefined }, 'An', current).student).toBeUndefined();
    expect(createPersonalSaveIntent(personalDraft('An', profile), 'An', profile).student).toBeUndefined();
  });
  it('validates the real 160 character name, calendar and numeric(18,6) constraints', () => {
    for (const months of ['Infinity', '-1', '1e3', '1.1234567', '1000000000000']) expect(validatePersonalDraft({ name: 'An', dob: '', months })).toBeTruthy();
    expect(validatePersonalDraft({ name: 'A'.repeat(160), dob: '2000-02-29', months: '18.25' })).toBeNull();
    expect(validatePersonalDraft({ name: 'An', dob: '2001-02-29', months: '' })).toBeTruthy();
  });
  it('retries the unchanged uncertain second PATCH without replaying the successful name', async () => {
    const operation = createPersonalSaveIntent({ name: 'Bình', dob: '', months: '18.25' }, 'An', profile);
    (request as jest.Mock).mockResolvedValueOnce({ displayName: 'Bình' }).mockRejectedValueOnce(new Error('offline'));
    await expect(executePersonalSave(operation, () => true, jest.fn())).rejects.toThrow('offline');
    expect(operation.nameDone).toBe(true);
    (request as jest.Mock).mockResolvedValueOnce({ ...profile, trainingExperienceMonths: 18.25 });
    const updated = jest.fn();
    await executePersonalSave(operation, () => true, updated);
    expect((request as jest.Mock).mock.calls.map(call => call[0])).toEqual(['/users/me', '/student-profiles/me', '/student-profiles/me']);
    expect((request as jest.Mock).mock.calls[1][1].body).toBe((request as jest.Mock).mock.calls[2][1].body);
    expect(updated).toHaveBeenCalledWith(expect.objectContaining({ trainingExperienceMonths: 18.25 }));
  });
  it('does not dispatch student PATCH or apply a delayed name response after actor/epoch changes', async () => {
    let resolve!: (value: unknown) => void;
    (request as jest.Mock).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    let live = true;
    const operation = createPersonalSaveIntent({ name: 'Bình', dob: '', months: '10' }, 'An', profile);
    const update = jest.fn();
    const saving = executePersonalSave(operation, () => live, update);
    live = false; resolve({ displayName: 'Bình' }); await saving;
    expect(request).toHaveBeenCalledTimes(1); expect(update).not.toHaveBeenCalled(); expect(operation.nameDone).toBe(false);
  });
  it('binds authenticated name writes to the caller live guard, with no avatar/social/goal fields', async () => {
    const guard = () => true;
    await personalProfileApi.updateName('An', guard);
    expect(request).toHaveBeenCalledWith('/users/me', { method: 'PATCH', requiresAuth: true, body: { displayName: 'An' }, shouldContinue: guard });
  });
  it('validates https domain-scoped social URLs and detects social draft diffs', () => {
    expect(isValidSocialUrl('', 'zalo')).toBe(true);
    expect(isValidSocialUrl('https://zalo.me/0901234567', 'zalo')).toBe(true);
    expect(isValidSocialUrl('http://zalo.me/0901234567', 'zalo')).toBe(false);
    expect(isValidSocialUrl('https://evil.example/0901234567', 'zalo')).toBe(false);
    expect(isValidSocialUrl('https://user:pass@www.facebook.com/test', 'facebook')).toBe(false);
    expect(isValidSocialUrl('https://www.instagram.com/fit.user', 'instagram')).toBe(true);
    expect(
      validateSocialLinksDraft({
        zaloUrl: 'https://zalo.me/123',
        facebookUrl: 'https://fb.example.com/nope',
        instagramUrl: '',
      }),
    ).toContain('Facebook');
    expect(
      hasSocialLinksChanged(
        { zaloUrl: ' https://zalo.me/123 ', facebookUrl: '', instagramUrl: '' },
        { zaloUrl: 'https://zalo.me/123', facebookUrl: null, instagramUrl: null },
      ),
    ).toBe(false);
    expect(
      hasSocialLinksChanged(
        { zaloUrl: '', facebookUrl: 'https://www.facebook.com/a', instagramUrl: '' },
        { zaloUrl: null, facebookUrl: null, instagramUrl: null },
      ),
    ).toBe(true);
  });
});
