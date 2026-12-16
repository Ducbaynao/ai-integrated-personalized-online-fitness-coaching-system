import { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react';

type Trip = { scope: string; thread: string; live: () => boolean; expires: number; checked: boolean; id: symbol };
type Finish = (cancelled: boolean) => void;
type Begin = (thread: string, live: () => boolean) => Finish;
export const PickerContext = createContext<Begin>(() => () => {});
export const GalleryReturn = createContext(false);
export const useChatPhotoPickerActivity = () => useContext(PickerContext);

// Display lease only. The API client and all write paths still see privateGate.
export function useGalleryReturn(scope: string, gate?: string | null) {
  const [trip, setTrip] = useState<Trip>();
  const begin = useCallback<Begin>((thread, live) => {
    const id = Symbol(thread);
    const expires = Date.now() + 60_000;
    setTrip({ scope, thread, live: () => live() && Date.now() < expires, id, expires, checked: false });
    return cancelled => setTrip(current => {
      if (current?.id !== id) return current;
      if (cancelled) return undefined;
      // The OS can deliver the result before the foreground callback.
      const until = Math.min(current.expires, Date.now() + 4000);
      return { ...current, live: () => current.live() && Date.now() < until, expires: until };
    });
  }, [scope]);
  const valid = !!trip && trip.scope === scope && trip.live();
  if (trip && (!valid || (gate && gate !== 'checking') || (!gate && trip.checked))) {
    setTrip(undefined);
  } else if (trip && gate === 'checking' && !trip.checked) {
    setTrip({ ...trip, checked:true });
  }
  useLayoutEffect(() => {
    if (!trip) return;
    const timer = setTimeout(() => setTrip(current => current?.id === trip.id ? undefined : current),
      Math.max(0,trip.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [trip]);
  return { begin, visible: valid && gate === 'checking' };
}
