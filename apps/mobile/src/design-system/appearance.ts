import { createContext, useContext } from 'react';

export type Mode = 'light' | 'dark' | 'system';
export type Origin = { x: number; y: number };
export const AppearanceContext = createContext<{
  mode: Mode;
  dark: boolean;
  error: boolean;
  choose: (mode: Mode, origin?: Origin) => void;
}>({ mode:'light', dark:false, error:false, choose: () => {} });

export function useAppearance() {
  return useContext(AppearanceContext);
}

export function useColorScheme(): 'light' | 'dark' {
  return useAppearance().dark ? 'dark' : 'light';
}
