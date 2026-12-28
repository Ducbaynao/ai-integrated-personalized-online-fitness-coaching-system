import { CurrentUserResponse } from '@/types/auth';

export type ActiveCapability = 'STUDENT' | 'TRAINER';

export type AppDestinationRoute =
  | '/(app)'
  | '/(onboarding)/student';

/** Choose the workspace from server approval/eligibility, never a saved device choice. */
export function resolveInitialCapability(user: CurrentUserResponse | null): ActiveCapability | null {
  if (!user?.capabilities?.hasStudentProfile) return null;
  if (user.capabilities.hasTrainerProfile && user.capabilities.canCoach) return 'TRAINER';
  return 'STUDENT';
}

export function resolveActiveCapability(
  user: CurrentUserResponse | null,
  preferred?: string | null
): ActiveCapability | null {
  const initial = resolveInitialCapability(user);
  if (initial !== 'TRAINER') return initial;
  return preferred === 'TRAINER' ? 'TRAINER' : 'STUDENT';
}

export function getAuthenticatedHomeRoute(user: CurrentUserResponse | null): AppDestinationRoute {
  return user && !user.capabilities?.hasStudentProfile ? '/(onboarding)/student' : '/(app)';
}

export function canAccessMainApp(user: CurrentUserResponse | null): boolean {
  return resolveInitialCapability(user) !== null;
}

/**
 * Returns true if the user needs a personal profile.
 */
export function requiresOnboarding(user: CurrentUserResponse | null): boolean {
  if (!user) return false;
  return !user.capabilities?.hasStudentProfile;
}

/**
 * Deep link guard: check if user can access student profile screen.
 */
export function canAccessStudentProfile(user: CurrentUserResponse | null): boolean {
  return Boolean(user?.capabilities?.hasStudentProfile);
}

export function canAccessWorkoutPlans(user: CurrentUserResponse | null): boolean {
  return Boolean(user?.capabilities?.hasStudentProfile);
}

export function canAccessCoaching(user: CurrentUserResponse | null): boolean {
  return Boolean(user?.capabilities?.hasStudentProfile || user?.capabilities?.hasTrainerProfile);
}

export function canAccessAiKnowledge(user: CurrentUserResponse | null): boolean {
  if (!user || user.status !== 'ACTIVE') return false;
  const hasRole = Boolean(
    user.roles?.includes('STUDENT') || user.roles?.includes('TRAINER')
  );
  const hasProfile = Boolean(
    user.capabilities?.hasStudentProfile || user.capabilities?.hasTrainerProfile
  );
  return hasRole && hasProfile;
}

export function canAccessProgressSummary(user: CurrentUserResponse | null): boolean {
  if (!user || user.status !== 'ACTIVE') return false;
  const hasRole = Boolean(
    user.roles?.includes('STUDENT') || user.roles?.includes('TRAINER')
  );
  const hasProfile = Boolean(
    user.capabilities?.hasStudentProfile || user.capabilities?.hasTrainerProfile
  );
  return hasRole && hasProfile;
}

/**
 * Deep link guard: check if user can access trainer profile screen.
 */
export function canAccessTrainerProfile(user: CurrentUserResponse | null): boolean {
  return Boolean(user?.capabilities?.hasTrainerProfile);
}

/**
 * Guard: check if user can access student onboarding (only if they don't already have a student profile).
 */
export function canAccessStudentOnboarding(user: CurrentUserResponse | null): boolean {
  if (!user) return false;
  return !user.capabilities?.hasStudentProfile;
}

/**
 * Guard: check if user can access trainer onboarding (only if they don't already have a trainer profile).
 */
export function canAccessTrainerOnboarding(user: CurrentUserResponse | null): boolean {
  if (!user) return false;
  return !!user.capabilities?.hasStudentProfile && !user.capabilities?.hasTrainerProfile;
}

// The legacy route redirects to the single onboarding flow.
export function canAccessPurposeSelection(_user: CurrentUserResponse | null): boolean {
  return false;
}

/**
 * Backward compatibility: returns true if the user does not have a student profile.
 */
export function requiresStudentOnboarding(user: CurrentUserResponse | null): boolean {
  if (!user) return false;
  return !user.capabilities?.hasStudentProfile;
}

/**
 * Backward compatibility: returns true if the user does not have a trainer profile.
 */
export function requiresTrainerOnboarding(user: CurrentUserResponse | null): boolean {
  if (!user) return false;
  return !user.capabilities?.hasTrainerProfile;
}
