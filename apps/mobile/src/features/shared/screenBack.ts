import type { Href, useRouter } from 'expo-router';

/** Back keeps the actual stack/tab; a cold deep link has a usable parent entry. */
export function screenBack(router: ReturnType<typeof useRouter>, fallback: Href) {
  if (router.canGoBack?.()) router.back();
  else router.replace(fallback);
}
