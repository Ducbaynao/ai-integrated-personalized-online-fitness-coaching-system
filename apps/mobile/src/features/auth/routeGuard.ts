import { CurrentUserResponse } from '@/types/auth';

export type ActiveCapability = 'STUDENT' | 'TRAINER';

export type AppDestinationRoute =
  | '/(app)'
  | '/(onboarding)/select'
  | '/(onboarding)/student'
  | '/(onboarding)/trainer';

/** Choose the workspace from server approval/eligibility, never a saved device choice. */
export function resolveInitialCapability(user: CurrentUserResponse | null): ActiveCapability | null {
  if (user?.capabilities?.hasTrainerProfile && user.capabilities.canCoach) return 'TRAINER';
  if (user?.capabilities?.hasStudentProfile) return 'STUDENT';
  return null;
}

/**
 * Pure resolver determining the active capability based on user's profile states
 * and optionally a preferred or persisted capability choice.
 *
 * Scenarios:
 * 1. No profile: returns null
 * 2. Student-only: always returns 'STUDENT'
 * 3. Trainer-only: always returns 'TRAINER'
 * 4. Dual-role: returns preferred if valid ('STUDENT' or 'TRAINER'), otherwise defaults to 'STUDENT'
 */
export function resolveActiveCapability(
  user: CurrentUserResponse | null,
  preferred?: string | null
): ActiveCapability | null {
  if (!user) return null;

  const hasStudent = Boolean(user.capabilities?.hasStudentProfile);
  const hasTrainer = Boolean(user.capabilities?.hasTrainerProfile);

  if (!hasStudent && !hasTrainer) {
    return null;
  }

  if (hasStudent && !hasTrainer) {
    return 'STUDENT';
  }

  if (!hasStudent && hasTrainer) {
    return 'TRAINER';
  }

  // Dual-role
  if (preferred === 'TRAINER') {
    return 'TRAINER';
  }
  return 'STUDENT';
}

/**
 * Resolves the appropriate destination route for an authenticated user.
 * - If user has neither Student nor Trainer profile -> redirect to purpose selection (/(onboarding)/select)
 * - A trainer awaiting approval needs a Student Profile to use the Student workspace.
 * - A Student or eligible Trainer can enter the main app.
 */
export function getAuthenticatedHomeRoute(user: CurrentUserResponse | null): AppDestinationRoute {
  if (user && !resolveInitialCapability(user) && user.capabilities?.hasTrainerProfile) {
    return '/(onboarding)/student';
  }
  if (user && !user.capabilities?.hasStudentProfile && !user.capabilities?.hasTrainerProfile) {
    return '/(onboarding)/select';
  }
  return '/(app)';
}

/**
 * Returns true if the user has active access to the main application
 * (has a Student Profile or an eligible Trainer Profile).
 */
export function canAccessMainApp(user: CurrentUserResponse | null): boolean {
  return resolveInitialCapability(user) !== null;
}

/**
 * Returns true if the user has no profiles and requires initial onboarding purpose selection.
 */
export function requiresOnboarding(user: CurrentUserResponse | null): boolean {
  if (!user) return false;
  return !user.capabilities?.hasStudentProfile && !user.capabilities?.hasTrainerProfile;
}

/**
 * Deep link guard: check if user can access student profile screen.
 */
export function canAccessStudentProfile(user: CurrentUserResponse | null): boolean {
  return Boolean(user?.capabilities?.hasStudentProfile);
}

/**
 * Deep link guard: check if user can access student fitness goals management.
 */
export function canAccessFitnessGoals(user: CurrentUserResponse | null): boolean {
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
  return !user.capabilities?.hasTrainerProfile;
}

/**
 * Guard: check if user can access purpose selection (only if they have neither profile).
 */
export function canAccessPurposeSelection(user: CurrentUserResponse | null): boolean {
  if (!user) return false;
  return !user.capabilities?.hasStudentProfile && !user.capabilities?.hasTrainerProfile;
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
