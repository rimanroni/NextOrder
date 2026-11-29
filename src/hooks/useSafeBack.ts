import { useCallback } from 'react';
import { useCanGoBack, useRouter, type Href } from 'expo-router';

/** Back navigation that still works when a screen is opened directly (deep link / refresh). */
export function useSafeBack(fallback: Href = '/(tabs)') {
  const router = useRouter();
  const canGoBack = useCanGoBack();

  return useCallback(() => {
    if (canGoBack) router.back();
    else router.replace(fallback);
  }, [canGoBack, router, fallback]);
}
