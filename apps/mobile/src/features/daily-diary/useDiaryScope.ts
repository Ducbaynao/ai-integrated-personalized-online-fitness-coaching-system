import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { getAuthSessionBinding } from '@/services/apiClient';

/** A retained callback owns exactly one committed actor/day/timezone and auth session. */
export function useDiaryScope(key: string, enabled = true) {
  const binding = getAuthSessionBinding();
  const scope = key + ':' + binding.authEpoch + ':' + binding.capabilityEpoch;
  const identity = useMemo(() => ({ scope, enabled }), [scope, enabled]);
  const live = useRef<typeof identity | null>(null);
  useLayoutEffect(() => {
    live.current = identity;
    return () => { if (live.current === identity) live.current = null; };
  }, [identity]);
  return useCallback(() => {
    const now = getAuthSessionBinding();
    return identity.enabled && live.current === identity
      && now.authEpoch === binding.authEpoch && now.capabilityEpoch === binding.capabilityEpoch;
  }, [identity, binding.authEpoch, binding.capabilityEpoch]);
}
