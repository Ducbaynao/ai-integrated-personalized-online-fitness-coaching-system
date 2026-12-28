import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  authApi,
  blockPrivateRequests,
  invalidateAuthSession,
  invalidateCapabilitySession,
  registerSessionExpiredHandler,
} from '@/services/apiClient';
import { AppState } from 'react-native';
import { capabilityStorage, tokenStorage } from '@/services/storage';
import { clearQueryCache, queryClient } from '@/services/queryClient';
import { pushApi } from '@/services/pushApi';
import { clearPendingCoachingQrIntent } from '@/features/coaching/pendingQrIntent';
import {
  ApiError,
  CurrentUserResponse,
  LoginRequest,
  RegisterRequest,
  RegistrationResponse,
  TokenPairResponse,
} from '@/types/auth';
import { ActiveCapability, resolveActiveCapability, resolveInitialCapability } from './routeGuard';

export type AuthStatus =
  | 'INITIALIZING'
  | 'RESTORE_FAILED'
  | 'UNAUTHENTICATED'
  | 'AUTHENTICATED';

export interface AuthContextType {
  privateGate?: 'checking' | 'offline' | 'denied' | null;
  status: AuthStatus;
  user: CurrentUserResponse | null;
  activeCapability: ActiveCapability | null;
  /** Original role for social/coaching navigation inside a personal data scope. */
  sessionCapability?: ActiveCapability;
  isLoading: boolean;
  restoreError: string | null;
  sessionNotice: string | null;
  login: (data: LoginRequest) => Promise<TokenPairResponse>;
  register: (data: RegisterRequest) => Promise<RegistrationResponse>;
  resendVerification: (email: string) => Promise<void>;
  confirmEmail: (email: string, otp: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: (preferredCapability?: ActiveCapability | null) => Promise<CurrentUserResponse>;
  setActiveCapability: (capability: ActiveCapability) => Promise<void>;
  retrySessionRestore: () => Promise<void>;
}

async function safeSaveActiveCapability(
  capability: string,
  shouldApply?: () => boolean
): Promise<void> {
  try {
    await capabilityStorage.saveActiveCapability(capability, shouldApply ? { shouldApply } : undefined);
  } catch {
    // Non-fatal: persistence failure must not disrupt auth or UI capability
  }
}

async function safeClearActiveCapability(shouldApply?: () => boolean): Promise<void> {
  try {
    await capabilityStorage.clearActiveCapability(shouldApply ? { shouldApply } : undefined);
  } catch {
    // Best-effort cleanup
  }
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('INITIALIZING');
  const [user, setUser] = useState<CurrentUserResponse | null>(null);
  const [activeCapability, setActiveCapabilityState] = useState<ActiveCapability | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const userRef = useRef<CurrentUserResponse | null>(user);
  const statusRef = useRef<AuthStatus>(status);
  const activeCapabilityRef = useRef<ActiveCapability | null>(activeCapability);
  const sessionEpochRef = useRef(0);
  const capabilityEpochRef = useRef(0);
  useEffect(() => {
    userRef.current = user;
  }, [user]);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  useEffect(() => {
    activeCapabilityRef.current = activeCapability;
  }, [activeCapability]);

  const [privateGate, setGate] = useState<AuthContextType['privateGate']>(null);
  const foreground = useRef(!AppState.currentState || AppState.currentState === 'active');
  const check = useRef(0);
  const gate = useCallback((next: AuthContextType['privateGate']) => {
    const value = foreground.current ? next : 'checking';
    blockPrivateRequests?.(!!value);
    setGate(value);
  }, []);

  const handleSessionExpired = useCallback(() => {
    sessionEpochRef.current += 1;
    capabilityEpochRef.current += 1;
    const expiredEpoch = sessionEpochRef.current;
    invalidateAuthSession?.();
    clearQueryCache();
    clearPendingCoachingQrIntent();
    safeClearActiveCapability(() => sessionEpochRef.current === expiredEpoch).catch(() => {});
    userRef.current = null;
    activeCapabilityRef.current = null;
    statusRef.current = 'UNAUTHENTICATED';
    setUser(null);
    setActiveCapabilityState(null);
    setRestoreError(null);
    setSessionNotice('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    setStatus('UNAUTHENTICATED');
  }, []);

  useEffect(() => {
    registerSessionExpiredHandler(handleSessionExpired);
    return () => {
      registerSessionExpiredHandler(null);
    };
  }, [handleSessionExpired]);

  const restoreSession = useCallback(async (): Promise<void> => {
    sessionEpochRef.current += 1;
    capabilityEpochRef.current += 1;
    const startedSessionEpoch = sessionEpochRef.current;
    const startedCapabilityEpoch = capabilityEpochRef.current;
    const isCurrentRestore = () => sessionEpochRef.current === startedSessionEpoch;

    statusRef.current = 'INITIALIZING';
    setStatus('INITIALIZING');
    setRestoreError(null);

    let currentUser: CurrentUserResponse;
    try {
      const tokens = await tokenStorage.getTokens();
      if (!isCurrentRestore()) return;
      if (!tokens) {
        clearQueryCache();
        userRef.current = null;
        activeCapabilityRef.current = null;
        statusRef.current = 'UNAUTHENTICATED';
        setUser(null);
        setActiveCapabilityState(null);
        setStatus('UNAUTHENTICATED');
        return;
      }

      currentUser = await authApi.getCurrentUser();
      if (!isCurrentRestore()) return;
    } catch (error) {
      if (!isCurrentRestore()) return;
      const isTerminalAuthFailure =
        error instanceof ApiError && (error.status === 401 || error.status === 403);

      if (!isTerminalAuthFailure) {
        statusRef.current = 'RESTORE_FAILED';
        setRestoreError('Không thể kiểm tra phiên đăng nhập. Hãy kiểm tra mạng và thử lại.');
        setStatus('RESTORE_FAILED');
        return;
      }

      await tokenStorage.clearTokens({ shouldApply: isCurrentRestore }).catch(() => {});
      if (!isCurrentRestore()) return;
      clearQueryCache();
      await safeClearActiveCapability(isCurrentRestore);
      if (!isCurrentRestore()) return;
      userRef.current = null;
      activeCapabilityRef.current = null;
      statusRef.current = 'UNAUTHENTICATED';
      setUser(null);
      setActiveCapabilityState(null);
      setSessionNotice('Phiên đăng nhập không còn hiệu lực. Vui lòng đăng nhập lại.');
      setStatus('UNAUTHENTICATED');
      return;
    }

    // Capability persistence failure must never fail authentication or wipe valid tokens.
    if (!isCurrentRestore() || capabilityEpochRef.current !== startedCapabilityEpoch) return;
    const resolved = resolveInitialCapability(currentUser);

    if (
      currentUser.capabilities?.hasStudentProfile &&
      currentUser.capabilities?.hasTrainerProfile &&
      resolved
    ) {
      await safeSaveActiveCapability(
        resolved,
        () => isCurrentRestore() && capabilityEpochRef.current === startedCapabilityEpoch
      );
      if (!isCurrentRestore() || capabilityEpochRef.current !== startedCapabilityEpoch) return;
    }

    userRef.current = currentUser;
    activeCapabilityRef.current = resolved;
    statusRef.current = 'AUTHENTICATED';
    setUser(currentUser);
    setActiveCapabilityState(resolved);
    setRestoreError(null);
    gate(null);
    setStatus('AUTHENTICATED');
  }, [gate]);

  useEffect(() => {
    const initialRestore = Promise.resolve().then(restoreSession);
    initialRestore.catch(() => {
      statusRef.current = 'RESTORE_FAILED';
      setRestoreError('Không thể khôi phục phiên đăng nhập. Vui lòng thử lại.');
      setStatus('RESTORE_FAILED');
    });
  }, [restoreSession]);

  const login = useCallback(async (data: LoginRequest): Promise<TokenPairResponse> => {
    gate('checking');
    statusRef.current = 'UNAUTHENTICATED';
    invalidateAuthSession?.();
    sessionEpochRef.current += 1;
    capabilityEpochRef.current += 1;
    const startedSessionEpoch = sessionEpochRef.current;
    const startedCapabilityEpoch = capabilityEpochRef.current;

    const tokenPair = await authApi.login(data);
    if (sessionEpochRef.current !== startedSessionEpoch) {
      throw new ApiError(401, 'Phiên đăng nhập đã thay đổi.');
    }

    if (
      sessionEpochRef.current !== startedSessionEpoch ||
      capabilityEpochRef.current !== startedCapabilityEpoch
    ) {
      throw new ApiError(401, 'Phiên đăng nhập hoặc vai trò đã thay đổi.');
    }
    const resolved = resolveInitialCapability(tokenPair.user);

    if (
      tokenPair.user.capabilities?.hasStudentProfile &&
      tokenPair.user.capabilities?.hasTrainerProfile &&
      resolved
    ) {
      await safeSaveActiveCapability(
        resolved,
        () =>
          sessionEpochRef.current === startedSessionEpoch &&
          capabilityEpochRef.current === startedCapabilityEpoch
      );
      if (
        sessionEpochRef.current !== startedSessionEpoch ||
        capabilityEpochRef.current !== startedCapabilityEpoch
      ) {
        throw new ApiError(401, 'Phiên đăng nhập hoặc vai trò đã thay đổi.');
      }
    }

    clearQueryCache();
    userRef.current = tokenPair.user;
    activeCapabilityRef.current = resolved;
    statusRef.current = 'AUTHENTICATED';
    setSessionNotice(null);
    setRestoreError(null);
    gate(null);
    setUser(tokenPair.user);
    setActiveCapabilityState(resolved);
    setStatus('AUTHENTICATED');
    return tokenPair;
  }, [gate]);

  const register = useCallback(async (data: RegisterRequest): Promise<RegistrationResponse> => {
    return authApi.register(data);
  }, []);

  const confirmEmail = useCallback(async (email: string, otp: string): Promise<void> => {
    return authApi.confirmEmail({ email, otp });
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    gate('checking');
    statusRef.current = 'UNAUTHENTICATED';
    invalidateAuthSession?.();
    sessionEpochRef.current += 1;
    capabilityEpochRef.current += 1;
    const logoutEpoch = sessionEpochRef.current;

    try {
      try { await pushApi.unregister(); } catch { /* Offline logout still clears local credentials. */ }
      if (sessionEpochRef.current !== logoutEpoch) return;
      await authApi.logout();
    } finally {
      if (sessionEpochRef.current === logoutEpoch) {
        clearQueryCache();
        clearPendingCoachingQrIntent();
        await safeClearActiveCapability(() => sessionEpochRef.current === logoutEpoch);
        if (sessionEpochRef.current === logoutEpoch) {
          userRef.current = null;
          activeCapabilityRef.current = null;
          statusRef.current = 'UNAUTHENTICATED';
          setUser(null);
          setActiveCapabilityState(null);
          setRestoreError(null);
          setSessionNotice(null);
          setStatus('UNAUTHENTICATED');
        }
      }
    }
  }, [gate]);

  const refreshUser = useCallback(
    async (_preferredCapability?: ActiveCapability | null, checkingPermissions = false): Promise<CurrentUserResponse> => {
      const startedSessionEpoch = sessionEpochRef.current;
      const startedCapabilityEpoch = capabilityEpochRef.current;
      const attempt = ++check.current;
      const startedUserId = userRef.current?.id ?? null;
      const isStaleRefresh = () =>
        attempt !== check.current || !foreground.current ||
        sessionEpochRef.current !== startedSessionEpoch ||
        capabilityEpochRef.current !== startedCapabilityEpoch ||
        statusRef.current !== 'AUTHENTICATED';

      if (statusRef.current !== 'AUTHENTICATED') {
        throw new ApiError(401, 'Phiên đăng nhập chưa được xác thực.');
      }

      let currentUser: CurrentUserResponse;
      try {
        currentUser = await authApi.getCurrentUser();
      } catch (error) {
        if (!isStaleRefresh()) {
          const denied = error instanceof ApiError && [401, 403].includes(error.status);
          gate(denied ? 'denied' : 'offline');
        }
        throw error;
      }
      if (isStaleRefresh()) {
        throw new ApiError(401, 'Phiên đăng nhập hoặc vai trò đã thay đổi.');
      }

      // Only a current refresh may invalidate private data. A different actor must sign in.
      if (startedUserId !== currentUser.id) {
        gate('denied');
        clearQueryCache();
        throw new ApiError(403, 'Tài khoản đã thay đổi.');
      }

      // Only preserve a workspace preference while Trainer eligibility stays valid.
      const eligible = resolveInitialCapability(currentUser);
      const resolved = eligible === 'TRAINER' && resolveInitialCapability(userRef.current) === 'TRAINER'
        ? resolveActiveCapability(currentUser, _preferredCapability ?? activeCapabilityRef.current)
        : eligible;
      if (checkingPermissions && activeCapabilityRef.current === resolved &&
          userRef.current?.capabilities?.hasStudentProfile === currentUser.capabilities?.hasStudentProfile &&
          userRef.current?.capabilities?.hasTrainerProfile === currentUser.capabilities?.hasTrainerProfile &&
          userRef.current?.capabilities?.canCoach === currentUser.capabilities?.canCoach) return currentUser;

      if (
        currentUser.capabilities?.hasStudentProfile &&
        currentUser.capabilities?.hasTrainerProfile &&
        resolved
      ) {
        await safeSaveActiveCapability(resolved, () => !isStaleRefresh());
        if (isStaleRefresh()) {
          throw new ApiError(401, 'Phiên đăng nhập hoặc vai trò đã thay đổi.');
        }
      }

      if (activeCapabilityRef.current !== resolved ||
          userRef.current?.capabilities?.hasStudentProfile !== currentUser.capabilities?.hasStudentProfile ||
          userRef.current?.capabilities?.hasTrainerProfile !== currentUser.capabilities?.hasTrainerProfile ||
          userRef.current?.capabilities?.canCoach !== currentUser.capabilities?.canCoach) {
        capabilityEpochRef.current += 1;
        invalidateCapabilitySession?.();
        clearQueryCache();
      }
      gate(null);
      userRef.current = currentUser;
      activeCapabilityRef.current = resolved;
      setUser(currentUser);
      queryClient.removeQueries({ queryKey: ['coaching', 'qr'] });
      setActiveCapabilityState(resolved);
      return currentUser;
    },
    [gate]
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const active = state === 'active';
      if (active === foreground.current) return;
      foreground.current = active;
      check.current++;
      gate('checking');
      if (active && statusRef.current === 'AUTHENTICATED') {
        void refreshUser().catch(() => undefined);
      }
    });
    return () => subscription?.remove();
  }, [gate, refreshUser]);

  useEffect(() => {
    if (privateGate || status !== 'AUTHENTICATED' || !user?.capabilities?.hasTrainerProfile) return;
    let busy = false;
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      void refreshUser(undefined, true).catch(() => undefined).finally(() => { busy = false; });
    }, 60000);
    return () => clearInterval(timer);
  }, [privateGate, status, user?.id, user?.capabilities?.hasTrainerProfile, refreshUser]);

  const setActiveCapability = useCallback(
    async (capability: ActiveCapability): Promise<void> => {
      const startedSessionEpoch = sessionEpochRef.current;
      capabilityEpochRef.current += 1;
      invalidateCapabilitySession?.();
      const targetCapabilityEpoch = capabilityEpochRef.current;
      const currentUser = userRef.current;
      const resolved = resolveActiveCapability(currentUser, capability);

      if (
        currentUser?.capabilities?.hasStudentProfile &&
        currentUser?.capabilities?.hasTrainerProfile &&
        resolved
      ) {
        await safeSaveActiveCapability(
          resolved,
          () =>
            sessionEpochRef.current === startedSessionEpoch &&
            capabilityEpochRef.current === targetCapabilityEpoch &&
            statusRef.current === 'AUTHENTICATED'
        );
      }

      if (
        sessionEpochRef.current !== startedSessionEpoch ||
        capabilityEpochRef.current !== targetCapabilityEpoch ||
        statusRef.current !== 'AUTHENTICATED'
      ) {
        return;
      }

      queryClient.removeQueries({ queryKey: ['coaching', 'qr'] });
      activeCapabilityRef.current = resolved;
      setActiveCapabilityState(resolved);
    },
    []
  );

  return (
    <AuthContext.Provider
      value={{
        status,
        privateGate,
        user,
        activeCapability,
        isLoading: status === 'INITIALIZING',
        restoreError,
        sessionNotice,
        login,
        register,
        resendVerification: authApi.resendVerification,
        confirmEmail,
        logout,
        refreshUser,
        setActiveCapability,
        retrySessionRestore: restoreSession,
      }}>
      {children}
    </AuthContext.Provider>
  );
}

// Personal routes use the actor's own profile. Never persist a role switch or substitute a student ID.
export function PersonalScope({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  if (auth.activeCapability !== 'TRAINER' || !auth.user?.capabilities?.hasStudentProfile) return <>{children}</>;
  return <AuthContext.Provider value={{ ...auth, sessionCapability: auth.activeCapability, activeCapability: 'STUDENT' }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
