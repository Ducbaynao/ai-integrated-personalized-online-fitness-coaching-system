import { createContext, type ReactNode } from 'react';

// A native modal is a separate window. Keep a single queue at the authenticated layout.
export const ModalChat = createContext<{
  setPath: (value: string) => void;
  banner: (close: () => void) => ReactNode;
}>({setPath: () => {}, banner: () => null});

export const PeriodBannerThread = createContext<(thread?: string) => void>(() => {});
