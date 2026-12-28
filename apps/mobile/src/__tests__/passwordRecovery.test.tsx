import React from 'react';
import renderer from 'react-test-renderer';
import { SignInScreen } from '@/features/auth/SignInScreen';
import { VerifyEmailScreen } from '@/features/auth/VerifyEmailScreen';
import { ApiError } from '@/types/auth';

const mockReplace = jest.fn();
const mockLogin = jest.fn();
const mockResend = jest.fn();
const mockRequest = jest.fn();
const mockVerify = jest.fn();
const mockReset = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
  useLocalSearchParams: () => ({}),
}));
jest.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({ login: mockLogin, resendVerification: mockResend }),
}));
jest.mock('@/services/apiClient', () => ({
  authApi: {
    requestPasswordReset: (...args: string[]) => mockRequest(...args),
    verifyResetCode: (...args: string[]) => mockVerify(...args),
    resetPassword: (...args: string[]) => mockReset(...args),
  },
}));

const email = 'pending@example.com';
let tree: renderer.ReactTestRenderer;
const field = (testID: string) => tree.root.findByProps({ testID }).props;
const enter = (id: string, value: string) => renderer.act(() => { field(id).onChangeText(value); });
const press = (id: string) => renderer.act(async () => { await field(id).onPress(); });

afterEach(() => {
  renderer.act(() => tree.unmount());
  jest.clearAllMocks();
});

it.each(['INVALID_CREDENTIALS', 'ACCOUNT_UNAVAILABLE', 'EMAIL_VERIFICATION_REQUIRED'])(
  'only resumes activation on a pending account with correct credentials (%s)', async errorCode => {
    mockLogin.mockRejectedValueOnce(new ApiError(403, 'denied', {
      errorCode, message: 'denied', timestamp: '', requestId: '', fieldErrors: [],
    }));
    renderer.act(() => { tree = renderer.create(<SignInScreen />); });
    enter('email-input', email);
    enter('password-input', 'TestPassword1');
    await press('submit-sign-in');
    if (errorCode === 'EMAIL_VERIFICATION_REQUIRED') {
      expect(mockResend).toHaveBeenCalledWith(email);
      expect(mockReplace).toHaveBeenCalledWith({
        pathname: '/(auth)/verify-email', params: { registeredEmail: email, resume: '1' },
      });
    } else {
      expect(mockResend).not.toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
    }
  }
);

it('checks matching passwords and submits a leading-zero reset OTP once', async () => {
  renderer.act(() => { tree = renderer.create(<VerifyEmailScreen resetPassword />); });
  enter('resend-email', email);
  await press('request-reset');
  expect(mockRequest).toHaveBeenCalledWith(email);
  expect(field('resend-code').disabled).toBe(true);
  expect(tree.root.findAllByProps({ testID: 'new-password' })).toHaveLength(0);
  mockVerify.mockRejectedValueOnce(new ApiError(400, 'invalid')).mockResolvedValueOnce('one-time-grant');
  enter('token-input', '000000');
  await press('submit-verify');
  expect(tree.root.findAllByProps({ testID: 'new-password' })).toHaveLength(0);
  enter('token-input', '012 345');
  await press('submit-verify');
  expect(mockVerify).toHaveBeenLastCalledWith(email, '012345');
  expect(tree.root.findAllByProps({ testID: 'token-input' })).toHaveLength(0);
  enter('new-password', 'NewPassword123!');
  enter('repeat-password', 'different');
  await press('submit-password');
  expect(mockReset).not.toHaveBeenCalled();
  enter('repeat-password', 'NewPassword123!');
  await press('submit-password');
  expect(mockReset).toHaveBeenCalledWith(email, 'one-time-grant', 'NewPassword123!');
  expect(mockReset).toHaveBeenCalledTimes(1);
  await press('go-to-sign-in-button');
  expect(mockReplace).toHaveBeenCalledWith('/(auth)/sign-in');
});

it('removes the password form when the verification expires', async () => {
  jest.useFakeTimers();
  try {
    mockVerify.mockResolvedValueOnce('short-lived-grant');
    renderer.act(() => { tree = renderer.create(<VerifyEmailScreen resetPassword />); });
    enter('resend-email', email);
    await press('request-reset');
    enter('token-input', '234567');
    await press('submit-verify');
    expect(field('new-password').secureTextEntry).toBe(true);
    renderer.act(() => { jest.advanceTimersByTime(300_000); });
    expect(tree.root.findAllByProps({ testID: 'new-password' })).toHaveLength(0);
    expect(field('request-reset').disabled).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});
