import type { Query } from '@tanstack/react-query';

// Only coalesce passive focus refreshes. Explicit invalidations and errors
// still retry immediately, as do permissions and relationship checks.
export function needsFocusRefresh(query: Query) {
  return query.state.status !== 'success' || query.isStaleByTime(10_000);
}
