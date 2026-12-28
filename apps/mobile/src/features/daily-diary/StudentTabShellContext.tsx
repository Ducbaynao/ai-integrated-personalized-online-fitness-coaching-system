import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { View } from 'react-native';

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
  overlay?: React.ReactNode | null;
  setOverlay?: (node: React.ReactNode | null) => void;
  shellRef?: React.RefObject<React.ComponentRef<typeof View> | null>;
};

const StudentTabShellContext = createContext<StudentTabShellContextValue | null>(null);

// A swipe lock or an overlay should only wake the pager. Screens subscribe
// separately to commands and to their own visibility, never other tabs' focus.
type Commands = Omit<StudentTabShellContextValue, 'activeTab' | 'swipeLocked' | 'overlay'>;
const CommandsContext = createContext<Commands | null>(null);
const HomeVisible = createContext(true);
const PlannerVisible = createContext(true);
const ProfileVisible = createContext(true);
export function useTabCommands() { return useContext(CommandsContext); }
export function useHomeVisible() { return useContext(HomeVisible); }
export function usePlannerVisible() { return useContext(PlannerVisible); }
export function useProfileVisible() { return useContext(ProfileVisible); }

export function StudentTabShellProvider({
  activeTab,
  navigateToTab,
  externalLock = false,
  shellRef,
  children,
}: {
  activeTab: StudentTabKey;
  navigateToTab: (tab: StudentTabKey) => void;
  externalLock?: boolean;
  shellRef?: React.RefObject<React.ComponentRef<typeof View> | null>;
  children: React.ReactNode;
}) {
  const locksRef = useRef<Set<string>>(new Set());
  const [lockCount, setLockCount] = useState(0);
  const [overlay, setOverlay] = useState<React.ReactNode | null>(null);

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
      overlay,
      setOverlay,
      shellRef,
    }),
    [activeTab, navigateToTab, externalLock, lockCount, acquireSwipeLock, releaseSwipeLock, overlay, shellRef]
  );

  // Router handlers can change identity without changing the command API.
  const navigateRef = useRef(navigateToTab);
  React.useLayoutEffect(() => { navigateRef.current = navigateToTab; }, [navigateToTab]);
  const navigate = useCallback((tab: StudentTabKey) => navigateRef.current(tab), []);
  const commands = useMemo<Commands>(() => ({
    hostedInTabs: true, navigateToTab: navigate, acquireSwipeLock, releaseSwipeLock, setOverlay, shellRef,
  }), [navigate, acquireSwipeLock, releaseSwipeLock, shellRef]);

  return (
    <StudentTabShellContext.Provider value={value}>
      <CommandsContext.Provider value={commands}>
        <HomeVisible.Provider value={activeTab === 'home'}>
          <PlannerVisible.Provider value={activeTab === 'personalize'}>
            <ProfileVisible.Provider value={activeTab === 'profile'}>{children}</ProfileVisible.Provider>
          </PlannerVisible.Provider>
        </HomeVisible.Provider>
      </CommandsContext.Provider>
    </StudentTabShellContext.Provider>
  );
}

export function useStudentTabShell(): StudentTabShellContextValue | null {
  return useContext(StudentTabShellContext);
}
