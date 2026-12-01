import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';

export type StudentTabKey = 'home' | 'personalize' | 'chatbot' | 'messages' | 'profile';

export const STUDENT_TAB_ORDER: readonly StudentTabKey[] = [
  'home',
  'personalize',
  'chatbot',
  'messages',
  'profile',
] as const;

export const STUDENT_TAB_ROUTES: Record<StudentTabKey, string> = {
  home: '/(app)/(tabs)',
  personalize: '/(app)/(tabs)/personalize',
  chatbot: '/(app)/(tabs)/chatbot',
  messages: '/(app)/(tabs)/messages',
  profile: '/(app)/(tabs)/profile',
};

export function getStudentTabIndex(tab: StudentTabKey): number {
  return STUDENT_TAB_ORDER.indexOf(tab);
}

export function getStudentTabByRouteName(routeName: string): StudentTabKey {
  switch (routeName) {
    case 'personalize':
    case 'personalize/index':
      return 'personalize';
    case 'chatbot':
      return 'chatbot';
    case 'messages':
      return 'messages';
    case 'profile':
      return 'profile';
    case 'index':
    default:
      return 'home';
  }
}

export type StudentTabShellContextValue = {
  hostedInTabs: boolean;
  activeTab: StudentTabKey;
  navigateToTab: (tab: StudentTabKey) => void;
  swipeLocked: boolean;
  acquireSwipeLock: (key: string) => void;
  releaseSwipeLock: (key: string) => void;
};

const StudentTabShellContext = createContext<StudentTabShellContextValue | null>(null);

export function StudentTabShellProvider({
  activeTab,
  navigateToTab,
  externalLock = false,
  children,
}: {
  activeTab: StudentTabKey;
  navigateToTab: (tab: StudentTabKey) => void;
  externalLock?: boolean;
  children: React.ReactNode;
}) {
  const locksRef = useRef<Set<string>>(new Set());
  const [lockCount, setLockCount] = useState(0);

  const acquireSwipeLock = useCallback((key: string) => {
    if (!locksRef.current.has(key)) {
      locksRef.current.add(key);
      setLockCount(locksRef.current.size);
    }
  }, []);

  const releaseSwipeLock = useCallback((key: string) => {
    if (locksRef.current.delete(key)) {
      setLockCount(locksRef.current.size);
    }
  }, []);

  const value = useMemo<StudentTabShellContextValue>(
    () => ({
      hostedInTabs: true,
      activeTab,
      navigateToTab,
      swipeLocked: externalLock || lockCount > 0,
      acquireSwipeLock,
      releaseSwipeLock,
    }),
    [activeTab, navigateToTab, externalLock, lockCount, acquireSwipeLock, releaseSwipeLock]
  );

  return <StudentTabShellContext.Provider value={value}>{children}</StudentTabShellContext.Provider>;
}

export function useStudentTabShell(): StudentTabShellContextValue | null {
  return useContext(StudentTabShellContext);
}
