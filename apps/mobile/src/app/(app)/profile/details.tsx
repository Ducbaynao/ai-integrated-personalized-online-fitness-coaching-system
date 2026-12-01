import React from 'react';
import { Redirect } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { canAccessStudentProfile } from '@/features/auth/routeGuard';
import { StudentProfileScreen } from '@/features/student/StudentProfileScreen';

/** Retains the full legacy editor (gender, level, days/week and session duration). */
export default function ProfileDetailsRoute() {
  const { user, isLoading } = useAuth();
  if (isLoading) return null;
  if (!canAccessStudentProfile(user)) return <Redirect href="/(app)/(tabs)" />;
  return <StudentProfileScreen />;
}
