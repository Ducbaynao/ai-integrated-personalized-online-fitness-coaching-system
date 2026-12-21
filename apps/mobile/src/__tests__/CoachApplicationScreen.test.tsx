import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { trainerProfileApi } from '@/services/trainerProfileApi';
import { trainerApplicationApi } from '@/services/trainerApplicationApi';
import { CoachApplicationPreview } from '@/features/trainer/CoachApplicationPreview';
import { ApiError } from '@/types/auth';
import {
  buildSubmitPayload,
  validateCoachApplicationDraft,
  validateCoachApplicationStep,
} from '@/features/trainer/coachApplicationUtils';

jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@tanstack/react-query', () => ({ useQuery: jest.fn(), useQueryClient: jest.fn() }));
jest.mock('expo-router', () => ({
  useRouter: jest.fn(),
  usePreventRemove: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    SafeAreaView: ({ children, ...props }: { children?: React.ReactNode }) =>
      React.createElement(View, props, children),
    SafeAreaProvider: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(View, null, children),
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});
jest.mock('@/services/studentProfileApi', () => ({
  studentProfileApi: { getMyStudentProfile: jest.fn() },
}));
jest.mock('@/services/trainerProfileApi', () => ({
  trainerProfileApi: { createTrainerProfile: jest.fn(), getMyTrainerProfile: jest.fn() },
}));
jest.mock('@/services/trainerApplicationApi', () => ({
  trainerApplicationApi: {
    uploadDocument: jest.fn(),
    submitApplication: jest.fn(),
    getCurrentApplication: jest.fn(),
    loadOwnDocumentPreviewUri: jest.fn().mockResolvedValue(null),
  },
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///cert.pdf', name: 'cert.pdf', size: 1024 }] }),
}));
const cert = { id: 'cert1', originalFilename: 'cert.pdf', contentType: 'application/pdf', sizeBytes: 1024, scanStatus: 'CLEAN', documentType: 'VERIFICATION_DOCUMENT' };
jest.mock('@/features/shared/useDraftDiscard', () => ({
  useDraftDiscard: jest.fn(() => ({
    open: false,
    cancel: jest.fn(),
    confirm: jest.fn(),
    release: (fn: () => void) => fn(),
    request: (fn: () => void) => fn(),
    busy: false,
  })),
  DraftDiscardSheet: () => null,
}));
jest.mock('@/components/ui/DatePickerModal', () => ({
  DatePickerModal: () => null,
}));
jest.mock('@/features/shared/dateInputUtils', () => {
  const actual = jest.requireActual('@/features/shared/dateInputUtils');
  return {
    ...actual,
    getTodayDateOnly: () => '2026-12-06',
  };
});

describe('Professional certificates', () => {
  it('requires distinct uploads and submits only certificate ids', () => {
    const baseDraft = {
      fullName: 'Nguyễn Ngọc Anh',
      dateOfBirth: '1998-06-15',
      gender: 'FEMALE' as const,
      contactEmail: 'ngocanh@example.com',
      contactPhone: '+84 901 234 567',
      yearsExperience: '2,5',
      specialties: 'Tăng cơ',
      bio: '',
      achievements: '',
    };

    expect(validateCoachApplicationStep(3, baseDraft, '2026-12-06', []).fieldErrors.certificates).toBeTruthy();
    expect(validateCoachApplicationDraft(baseDraft, '2026-12-06', ['a','a']).fieldErrors.certificates).toBeTruthy();
    const payload = buildSubmitPayload(baseDraft, ['cert1'], 'key');
    expect(payload.documentMediaIds).toEqual(['cert1']);
    expect(payload).not.toHaveProperty('faceCaptureMediaId');
  });
});
describe('CoachApplicationPreview', () => {
  const mockBack = jest.fn();
  const mockPush = jest.fn();
  const mockReplace = jest.fn();
  const mockRefreshUser = jest.fn();
  const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
  const mockRefetch = jest.fn().mockResolvedValue({});

  let dateNowSpy: jest.SpyInstance<number, []>;
  let nowTick = 10_000;

  beforeEach(() => {
    jest.clearAllMocks();
    nowTick = 10_000;
    dateNowSpy = jest.spyOn(Date, 'now').mockImplementation(() => {
      nowTick += 500;
      return nowTick;
    });
    (useRouter as jest.Mock).mockReturnValue({
      back: mockBack,
      push: mockPush,
      replace: mockReplace,
      canGoBack: () => true,
    });
    (useQueryClient as jest.Mock).mockReturnValue({
      invalidateQueries: mockInvalidateQueries,
    });
    mockRefreshUser.mockResolvedValue(undefined);
  });

  afterEach(() => {
    dateNowSpy.mockRestore();
  });

  const setupStudentQueries = () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'student-1',
        displayName: 'Ngọc Anh',
        email: 'ngocanh@example.com',
        timezone: 'Asia/Ho_Chi_Minh',
        capabilities: { hasStudentProfile: true, hasTrainerProfile: false, canCoach: false },
      },
      refreshUser: mockRefreshUser,
    });

    (useQuery as jest.Mock).mockImplementation(({ queryKey }) => {
      if (queryKey[0] === 'coach-app-student-profile') {
        return {
          isPending: false,
          isError: false,
          data: { dateOfBirth: '1999-03-10', gender: 'FEMALE' },
          refetch: mockRefetch,
        };
      }
      return { isPending: false, isError: false, data: null, refetch: mockRefetch };
    });
  };

  const mount = () => {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<CoachApplicationPreview />);
    });
    return renderer;
  };

  it('requires a certificate, supports retry and removal before sending', async () => {
    setupStudentQueries();
    (trainerProfileApi.createTrainerProfile as jest.Mock).mockResolvedValueOnce({
      userId: 'student-1',
      verificationStatus: 'NOT_SUBMITTED',
    });

    (trainerApplicationApi.uploadDocument as jest.Mock)
      .mockRejectedValueOnce(new ApiError(503, 'Storage unavailable'))
      .mockResolvedValue(cert);

    (trainerApplicationApi.submitApplication as jest.Mock).mockResolvedValueOnce({
      id: 'app-uuid-1',
      trainerId: 'student-1',
      status: 'PENDING',
      submittedAt: '2026-12-06T00:01:00Z',
      reviewedAt: null,
      rejectionReason: null,
      fullName: 'Ngọc Anh',
      dateOfBirth: '1999-03-10',
      gender: 'FEMALE',
      contactEmail: 'ngocanh@example.com',
      contactPhone: '0901234567',
      yearsExperience: 2,
      documents: [
        cert,
      ],
      updatedAt: '2026-12-06T00:01:00Z',
    });

    const tree = mount();
    const root = tree.root;

    act(() => root.findByProps({ testID: 'coach-app-gender' }).props.onPress());
    const choices = root.findAll(node => node.props.testID?.startsWith('coach-app-gender-option-'));
    expect([...new Set(choices.map(choice => choice.props.testID))]).toEqual([
      'coach-app-gender-option-MALE', 'coach-app-gender-option-FEMALE', 'coach-app-gender-option-PREFER_NOT_TO_SAY',
    ]);
    act(() => root.findByProps({ testID: 'coach-app-gender-option-PREFER_NOT_TO_SAY' }).props.onPress());
    act(() => root.findByProps({ testID: 'coach-app-phone' }).props.onChangeText('0901234567'));
    act(() => root.findByProps({ testID: 'coach-app-next' }).props.onPress());
    act(() => root.findByProps({ testID: 'coach-app-experience' }).props.onChangeText('2'));
    act(() => root.findByProps({ testID: 'coach-app-next' }).props.onPress());

    const add = async () => { await act(async () => { await root.findByProps({ testID: 'coach-add-certificate' }).props.onPress(); }); };
    const disabled = () => root.findByProps({ testID: 'coach-app-submit' }).props.disabled;
    expect(disabled()).toBe(true);
    await add();
    expect(disabled()).toBe(true);
    await add();
    expect(disabled()).toBe(false);
    act(() => root.findByProps({ accessibilityLabel: 'Gỡ cert.pdf' }).props.onPress());
    expect(disabled()).toBe(true);
    await add();
    act(() => root.findByProps({ testID: 'coach-app-submit' }).props.onPress());
    expect(root.findByProps({ testID: 'coach-app-confirm-modal' })).toBeTruthy();

    await act(async () => {
      await root.findByProps({ testID: 'coach-app-confirm-submit' }).props.onPress();
    });

    expect(trainerApplicationApi.submitApplication).toHaveBeenCalledWith(
      expect.objectContaining({
        gender: 'PREFER_NOT_TO_SAY',
        documentMediaIds: ['cert1'],
      }),
      expect.any(Object),
    );
    expect(mockRefreshUser).toHaveBeenCalledWith('STUDENT');
  });

  it('renders pending certificates read only', () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'student-2',
        displayName: 'Ngọc Anh',
        email: 'ngocanh@example.com',
        timezone: 'Asia/Ho_Chi_Minh',
        capabilities: { hasStudentProfile: true, hasTrainerProfile: true, canCoach: false },
      },
      refreshUser: mockRefreshUser,
    });

    (useQuery as jest.Mock).mockImplementation(({ queryKey }) => {
      if (queryKey[0] === 'coach-app-student-profile') {
        return { isPending: false, isError: false, data: { dateOfBirth: '1998-06-15', gender: 'FEMALE' }, refetch: mockRefetch };
      }
      if (queryKey[0] === 'coach-app-trainer-profile') {
        return { isPending: false, isError: false, data: { userId: 'student-2', verificationStatus: 'PENDING', activityStatus: 'ACTIVE' }, refetch: mockRefetch };
      }
      return {
        isPending: false,
        isError: false,
        data: {
          id: 'app-2',
          trainerId: 'student-2',
          status: 'PENDING',
          submittedAt: '2026-12-06T08:00:00Z',
          fullName: 'Ngọc Anh Snapshot',
          yearsExperience: 4,
          documents: [
            cert,
          ],
          updatedAt: '2026-12-06T08:00:00Z',
        },
        refetch: mockRefetch,
      };
    });

    const tree = mount();
    const root = tree.root;

    act(() => root.findByProps({ testID: 'coach-app-next' }).props.onPress());
    act(() => root.findByProps({ testID: 'coach-app-next' }).props.onPress());
    expect(root.findByProps({ testID: 'coach-app-step-3' })).toBeTruthy();
    expect(root.findAllByProps({ testID: 'coach-id-flow-modal' })).toHaveLength(0);
    expect(root.findAllByProps({ testID: 'coach-app-id-front-camera' })).toHaveLength(0);
    expect(root.findAllByProps({ testID: 'coach-app-face-open' })).toHaveLength(0);
    expect(root.findAllByProps({ testID: 'coach-app-submit' })).toHaveLength(0);
    expect(root.findAllByProps({ testID: 'coach-add-certificate' })).toHaveLength(0);
  });
});
