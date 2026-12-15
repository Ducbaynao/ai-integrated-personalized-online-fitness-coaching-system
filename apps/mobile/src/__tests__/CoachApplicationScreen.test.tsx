import React from 'react';
import { AppState, AppStateStatus, Text } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useCameraPermissions } from 'expo-camera';
import { useAuth } from '@/features/auth/AuthContext';
import { trainerProfileApi } from '@/services/trainerProfileApi';
import { trainerApplicationApi } from '@/services/trainerApplicationApi';
import { CoachApplicationPreview } from '@/features/trainer/CoachApplicationPreview';
import { ApiError } from '@/types/auth';
import {
  buildSubmitPayload,
  classifyIdentityError,
  COACH_APP_MAX_FILE_BYTES,
  COACH_APP_STEPS,
  computeApplicationAge,
  findFirstInvalidStep,
  inferIdentityImageMime,
  parseYearsExperience,
  validateCoachApplicationDraft,
  validateCoachApplicationStep,
  validateIdentityImageCandidate,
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

const mockTakePictureAsync = jest.fn();
jest.mock('expo-camera', () => {
  const React = jest.requireActual('react');
  const MockCameraView = React.forwardRef((props: Record<string, unknown>, ref: React.Ref<unknown>) => {
    React.useImperativeHandle(ref, () => ({
      takePictureAsync: mockTakePictureAsync,
    }));
    return React.createElement('CameraView', props);
  });
  MockCameraView.displayName = 'MockCameraView';
  return {
    CameraView: MockCameraView,
    useCameraPermissions: jest.fn(),
  };
});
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

describe('coachApplicationUtils (Step 3 Identity Verification)', () => {
  it('validates step 3 identity images, classifies errors honestly, and builds 3-media payload', () => {
    expect(COACH_APP_STEPS[3].title).toBe('Xác minh danh tính');
    expect(computeApplicationAge('1998-06-15', '2026-12-06')).toBe(28);
    expect(parseYearsExperience('3,5')).toBe(3.5);

    expect(inferIdentityImageMime('cert.pdf', 'application/pdf')).toBeNull();
    expect(inferIdentityImageMime('front.png', 'image/png')).toBe('image/png');
    expect(
      validateIdentityImageCandidate({ name: 'doc.pdf', mimeType: 'application/pdf', sizeBytes: 1000 }),
    ).toContain('JPG hoặc PNG');
    expect(
      validateIdentityImageCandidate({ name: 'tiny.jpg', mimeType: 'image/jpeg', sizeBytes: 1000, width: 100, height: 100 }),
    ).toContain('200×200');
    expect(
      validateIdentityImageCandidate({ name: 'huge.jpg', mimeType: 'image/jpeg', sizeBytes: COACH_APP_MAX_FILE_BYTES + 1 }),
    ).toContain('10 MB');

    expect(classifyIdentityError(new Error('Camera failed'), 'capture').kind).toBe('CAPTURE_FAILED');
    const netErr = classifyIdentityError(new ApiError(0, 'Network timeout'), 'upload');
    expect(netErr.kind).toBe('NETWORK_UPLOAD');
    expect(netErr.headline).not.toContain('không hợp lệ');

    const svcErr = classifyIdentityError(
      new ApiError(503, 'Scanner down', {
        errorCode: 'SCANNER_UNAVAILABLE',
        message: 'Scanner down',
        timestamp: '2026-12-06T00:00:00Z',
        requestId: 'req-1',
        fieldErrors: [],
      }),
      'upload',
    );
    expect(svcErr.kind).toBe('SERVICE_UNAVAILABLE');

    const dimErr = classifyIdentityError(
      new ApiError(400, 'Too small', {
        errorCode: 'VALIDATION_FAILED',
        message: 'Too small',
        timestamp: '2026-12-06T00:00:00Z',
        requestId: 'req-2',
        fieldErrors: [{ field: 'file', code: 'IMAGE_TOO_SMALL', message: 'Too small' }],
      }),
      'upload',
    );
    expect(dimErr.kind).toBe('QUALITY_INVALID');
    expect(dimErr.detail).toContain('200×200');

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

    const missingFace = validateCoachApplicationStep(3, baseDraft, '2026-12-06', {
      front: { mediaId: 'f1' },
      back: { mediaId: 'b1' },
      face: {},
    });
    expect(missingFace.fieldErrors.faceCapture).toContain('khuôn mặt');
    expect(findFirstInvalidStep(missingFace.fieldErrors)).toBe(3);

    const dupMedia = validateCoachApplicationDraft(baseDraft, '2026-12-06', {
      front: { mediaId: 'same-id' },
      back: { mediaId: 'b1' },
      face: { mediaId: 'same-id' },
    });
    expect(dupMedia.fieldErrors.faceCapture).toContain('riêng biệt');

    const payload = buildSubmitPayload(
      baseDraft,
      {
        front: { mediaId: 'front-uuid' },
        back: { mediaId: 'back-uuid' },
        face: { mediaId: 'face-uuid' },
      },
      'sub-key-1',
      'coll-sess-1',
    );
    expect(payload).toEqual({
      fullName: 'Nguyễn Ngọc Anh',
      dateOfBirth: '1998-06-15',
      gender: 'FEMALE',
      contactEmail: 'ngocanh@example.com',
      contactPhone: '+84 901 234 567',
      yearsExperience: 2.5,
      specialties: 'Tăng cơ',
      bio: null,
      achievements: null,
      idCardFrontMediaId: 'front-uuid',
      idCardBackMediaId: 'back-uuid',
      faceCaptureMediaId: 'face-uuid',
      submissionKey: 'sub-key-1',
      collectionSessionId: 'coll-sess-1',
    });
  });
});

describe('CoachApplicationPreview (Guided Step 3 eKYC Flow)', () => {
  const mockBack = jest.fn();
  const mockPush = jest.fn();
  const mockReplace = jest.fn();
  const mockRefreshUser = jest.fn();
  const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
  const mockRefetch = jest.fn().mockResolvedValue({});
  const mockRequestCamPerm = jest.fn();

  let dateNowSpy: jest.SpyInstance<number, []>;
  let nowTick = 10_000;
  let appStateListener: ((state: AppStateStatus) => void) | null = null;
  let appStateSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    nowTick = 10_000;
    appStateListener = null;
    dateNowSpy = jest.spyOn(Date, 'now').mockImplementation(() => {
      nowTick += 500;
      return nowTick;
    });
    appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      appStateListener = handler;
      return { remove: jest.fn() };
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
    (useCameraPermissions as jest.Mock).mockReturnValue([
      { granted: true, canAskAgain: true },
      mockRequestCamPerm,
    ]);
    mockRequestCamPerm.mockResolvedValue({ granted: true, canAskAgain: true });
    mockRefreshUser.mockResolvedValue(undefined);
  });

  afterEach(() => {
    dateNowSpy.mockRestore();
    appStateSpy.mockRestore();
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

  it('walks Step 2 -> Guide -> ID Front -> ID Back -> Face -> Failure retry -> Success -> Summary & Submit', async () => {
    setupStudentQueries();

    mockTakePictureAsync
      .mockResolvedValueOnce({ uri: 'file:///cam/front.jpg', width: 800, height: 500 })
      .mockResolvedValueOnce({ uri: 'file:///cam/back.jpg', width: 800, height: 500 })
      .mockResolvedValueOnce({ uri: 'file:///cam/face-net-fail.jpg', width: 720, height: 960 })
      .mockResolvedValueOnce({ uri: 'file:///cam/face-ok.jpg', width: 720, height: 960 });

    (trainerProfileApi.createTrainerProfile as jest.Mock).mockResolvedValueOnce({
      userId: 'student-1',
      verificationStatus: 'NOT_SUBMITTED',
    });

    (trainerApplicationApi.uploadDocument as jest.Mock)
      .mockResolvedValueOnce({ id: 'front-id-1', originalFilename: 'id-card-front.jpg', contentType: 'image/jpeg', sizeBytes: 5000, scanStatus: 'CLEAN', documentType: 'ID_CARD_FRONT', createdAt: '2026-12-06T00:00:00Z' })
      .mockResolvedValueOnce({ id: 'back-id-1', originalFilename: 'id-card-back.jpg', contentType: 'image/jpeg', sizeBytes: 5100, scanStatus: 'CLEAN', documentType: 'ID_CARD_BACK', createdAt: '2026-12-06T00:00:01Z' })
      .mockRejectedValueOnce(new ApiError(0, 'Network failure'))
      .mockResolvedValueOnce({ id: 'face-id-1', originalFilename: 'face-capture.jpg', contentType: 'image/jpeg', sizeBytes: 4200, scanStatus: 'CLEAN', documentType: 'FACE_CAPTURE', createdAt: '2026-12-06T00:00:02Z' });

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
        { id: 'front-id-1', originalFilename: 'id-card-front.jpg', contentType: 'image/jpeg', sizeBytes: 5000, scanStatus: 'CLEAN', documentType: 'ID_CARD_FRONT', createdAt: '2026-12-06T00:00:00Z' },
        { id: 'back-id-1', originalFilename: 'id-card-back.jpg', contentType: 'image/jpeg', sizeBytes: 5100, scanStatus: 'CLEAN', documentType: 'ID_CARD_BACK', createdAt: '2026-12-06T00:00:01Z' },
        { id: 'face-id-1', originalFilename: 'face-capture.jpg', contentType: 'image/jpeg', sizeBytes: 4200, scanStatus: 'CLEAN', documentType: 'FACE_CAPTURE', createdAt: '2026-12-06T00:00:02Z' },
      ],
      updatedAt: '2026-12-06T00:01:00Z',
    });

    const tree = mount();
    const root = tree.root;

    // Step 1 -> Step 2 -> Next opens Guided Identity Verification at GUIDE stage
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

    expect(root.findByProps({ testID: 'coach-id-flow-modal' })).toBeTruthy();
    expect(root.findByProps({ testID: 'coach-id-guide-title' })).toBeTruthy();

    // Tap "Đã hiểu" -> opens ID Front (rear camera with portrait guide)
    await act(async () => {
      await root.findByProps({ testID: 'coach-id-guide-understand' }).props.onPress();
    });
    expect(root.findByProps({ testID: 'coach-id-stage-front' })).toBeTruthy();
    expect(root.findByProps({ testID: 'coach-id-portrait-guide' })).toBeTruthy();

    // Capture front -> review -> "Sử dụng ảnh"
    await act(async () => {
      await root.findByProps({ testID: 'coach-id-front-shutter' }).props.onPress();
    });
    await act(async () => {
      await root.findByProps({ testID: 'coach-id-front-use' }).props.onPress();
    });

    // Advances to ID Back WITHOUT portrait guide
    expect(root.findByProps({ testID: 'coach-id-stage-back' })).toBeTruthy();
    expect(root.findAllByProps({ testID: 'coach-id-portrait-guide' })).toHaveLength(0);

    // Capture back -> review -> "Sử dụng ảnh"
    await act(async () => {
      await root.findByProps({ testID: 'coach-id-back-shutter' }).props.onPress();
    });
    await act(async () => {
      await root.findByProps({ testID: 'coach-id-back-use' }).props.onPress();
    });

    // Advances to Face Capture (front camera oval)
    expect(root.findByProps({ testID: 'coach-id-stage-face' })).toBeTruthy();
    const camViews = root.findAllByType('CameraView' as never);
    expect(camViews.some(v => v.props.facing === 'front')).toBe(true);

    // Backgrounding releases CameraView immediately, foregrounding mounts it again
    act(() => appStateListener?.('background'));
    expect(root.findAllByType('CameraView' as never)).toHaveLength(0);
    act(() => appStateListener?.('active'));
    expect(root.findAllByType('CameraView' as never)).toHaveLength(1);

    // First face capture hits Network failure -> lands on RESULT_FAILURE preserving front/back
    await act(async () => {
      await root.findByProps({ testID: 'coach-id-face-shutter' }).props.onPress();
    });
    expect(root.findByProps({ testID: 'coach-id-stage-failure' })).toBeTruthy();
    const bannerTexts = root.findByProps({ testID: 'coach-id-failure-banner' }).findAllByType(Text).map(t => t.props.children);
    expect(bannerTexts.join(' ')).toContain('Lỗi mạng');
    expect(bannerTexts.join(' ')).not.toContain('không hợp lệ');
    expect(root.findByProps({ testID: 'coach-id-attempt-count' }).props.children.join('')).toBe('Số lần thử trong phiên: 1');

    // Press "Thử lại" -> returns straight to FACE_CAPTURE, second shot succeeds -> RESULT_SUCCESS
    act(() => root.findByProps({ testID: 'coach-id-failure-retry' }).props.onPress());
    expect(root.findByProps({ testID: 'coach-id-stage-face' })).toBeTruthy();

    await act(async () => {
      await root.findByProps({ testID: 'coach-id-face-shutter' }).props.onPress();
    });
    expect(root.findByProps({ testID: 'coach-id-stage-success' })).toBeTruthy();
    expect(root.findByProps({ testID: 'coach-id-success-title' }).props.children).toBe('Chụp ảnh thành công');

    // Press "Tiếp tục" -> closes modal to Step 3 Summary (no gallery buttons anywhere), then explicit Submit
    act(() => root.findByProps({ testID: 'coach-id-success-continue' }).props.onPress());
    expect(root.findAllByProps({ testID: 'coach-app-id-front-gallery' })).toHaveLength(0);
    expect(root.findAllByProps({ testID: 'coach-app-id-back-gallery' })).toHaveLength(0);

    act(() => root.findByProps({ testID: 'coach-app-submit' }).props.onPress());
    expect(root.findByProps({ testID: 'coach-app-confirm-modal' })).toBeTruthy();

    await act(async () => {
      await root.findByProps({ testID: 'coach-app-confirm-submit' }).props.onPress();
    });

    expect(trainerApplicationApi.submitApplication).toHaveBeenCalledWith(
      expect.objectContaining({
        gender: 'PREFER_NOT_TO_SAY',
        idCardFrontMediaId: 'front-id-1',
        idCardBackMediaId: 'back-id-1',
        faceCaptureMediaId: 'face-id-1',
        collectionSessionId: expect.any(String),
      }),
      expect.any(Object),
    );
    expect(mockRefreshUser).toHaveBeenCalledWith('STUDENT');
  });

  it('requests camera permission only on "Đã hiểu", blocks submit when tapping "Để sau", and shows denial notice cleanly', async () => {
    (useCameraPermissions as jest.Mock).mockReturnValue([
      { granted: false, canAskAgain: true },
      mockRequestCamPerm,
    ]);
    mockRequestCamPerm.mockResolvedValue({ granted: false, canAskAgain: true });
    setupStudentQueries();

    const tree = mount();
    const root = tree.root;

    act(() => root.findByProps({ testID: 'coach-app-phone' }).props.onChangeText('0901234567'));
    act(() => root.findByProps({ testID: 'coach-app-next' }).props.onPress());
    act(() => root.findByProps({ testID: 'coach-app-experience' }).props.onChangeText('2'));
    act(() => root.findByProps({ testID: 'coach-app-next' }).props.onPress());

    // Permission is NOT requested just by entering GUIDE
    expect(mockRequestCamPerm).not.toHaveBeenCalled();

    // Tapping "Đã hiểu" asks permission -> denied -> stays on GUIDE with inline error
    await act(async () => {
      await root.findByProps({ testID: 'coach-id-guide-understand' }).props.onPress();
    });
    expect(mockRequestCamPerm).toHaveBeenCalledTimes(1);
    expect(root.findByProps({ testID: 'coach-id-guide-perm-error' })).toBeTruthy();
    expect(root.findAllByProps({ testID: 'coach-id-stage-front' })).toHaveLength(0);

    // Tapping "Để sau" returns to Step 3 summary keeping draft, and Submit stays blocked without images
    act(() => root.findByProps({ testID: 'coach-id-flow-later' }).props.onPress());
    expect(root.findByProps({ testID: 'coach-app-step-3' })).toBeTruthy();
    expect(root.findByProps({ testID: 'coach-app-submit' }).props.disabled).toBe(true);
    act(() => root.findByProps({ testID: 'coach-app-submit' }).props.onPress());
    expect(root.findByProps({ testID: 'coach-app-error' })).toBeTruthy();
    expect(trainerApplicationApi.submitApplication).not.toHaveBeenCalled();
  });

  it('renders PENDING 3 identity documents in read-only mode across steps 1/3..3/3 without opening guided capture', () => {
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
            { id: 'f1', originalFilename: 'front.jpg', contentType: 'image/jpeg', sizeBytes: 3000, scanStatus: 'CLEAN', documentType: 'ID_CARD_FRONT', createdAt: '2026-12-06T08:00:00Z' },
            { id: 'b1', originalFilename: 'back.jpg', contentType: 'image/jpeg', sizeBytes: 3000, scanStatus: 'CLEAN', documentType: 'ID_CARD_BACK', createdAt: '2026-12-06T08:00:00Z' },
            { id: 'c1', originalFilename: 'face.jpg', contentType: 'image/jpeg', sizeBytes: 3000, scanStatus: 'CLEAN', documentType: 'FACE_CAPTURE', createdAt: '2026-12-06T08:00:00Z' },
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
    const texts = root.findAllByType(Text).map(n => n.props.children);
    expect(texts).toContain('Mặt trước căn cước');
    expect(texts).toContain('Mặt sau căn cước');
    expect(texts).toContain('Ảnh khuôn mặt');
  });
});
