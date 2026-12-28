import { createContext, useContext, useLayoutEffect, type ReactNode } from 'react';

// A native modal is a separate window. Keep a single queue at the authenticated layout.
export const ModalChat = createContext<{
  setPath: (value: string) => void;
  banner: (close: () => void) => ReactNode;
}>({setPath: () => {}, banner: () => null});

export const PeriodBannerThread = createContext<(thread?: string) => void>(() => {});

// A planner sheet lives above the app stack. Move the same banner into that
// window so that neither a second timer nor a second unread event is needed.
export const ProposalOverlay = createContext<{
  setHosted: (active: boolean) => void;
  banner: (onOpen: () => void) => ReactNode;
  inDetail?: boolean;
}>({setHosted:()=>{}, banner:()=>null});

export function useProposalOverlay(onOpen?: () => void) {
  const {setHosted,banner} = useContext(ProposalOverlay);
  const active = !!onOpen;
  useLayoutEffect(()=>{
    if (!active) return;
    setHosted(true);
    return ()=>setHosted(false);
  }, [active,setHosted]);
  return onOpen ? banner(onOpen) : null;
}
