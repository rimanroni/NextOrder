import { useEffect, useMemo, useRef } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';

export type Href = string | { pathname: string; params?: Record<string, string | number | undefined> };

/** Keep the existing screens' route names while giving the web app clean URLs. */
export function normalizeHref(href: Href): string {
  let path = typeof href === 'string' ? href : href.pathname;
  if (path === '/(tabs)' || path === '/(tabs)/') path = '/dashboard';
  else path = path.replace(/^\/\(tabs\)\//, '/');
  if (typeof href !== 'string' && href.params) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(href.params)) {
      if (value === undefined) continue;
      const token = `[${key}]`;
      if (path.includes(token)) path = path.replace(token, encodeURIComponent(String(value)));
      else query.set(key, String(value));
    }
    if (query.size) path += `${path.includes('?') ? '&' : '?'}${query}`;
  }
  return path;
}

export function useRouter() {
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  return useMemo(() => ({
    push: (href: Href) => navigateRef.current(normalizeHref(href)),
    replace: (href: Href) => navigateRef.current(normalizeHref(href), { replace: true }),
    back: () => navigateRef.current(-1),
    canGoBack: () => Number(window.history.state?.idx ?? 0) > 0,
  }), []);
}

export function usePathname(): string {
  return useLocation().pathname;
}

export function useCanGoBack(): boolean {
  useLocation();
  return Number(window.history.state?.idx ?? 0) > 0;
}

export function useLocalSearchParams<T extends Record<string, unknown> = Record<string, string>>(): T {
  const params = useParams();
  const { search } = useLocation();
  return useMemo(() => ({ ...Object.fromEntries(new URLSearchParams(search)), ...params }) as T, [params, search]);
}

export function useFocusEffect(effect: () => void | (() => void)): void {
  const { key } = useLocation();
  useEffect(effect, [effect, key]);
}

export function Redirect({ href }: { href: Href }) {
  return <Navigate to={normalizeHref(href)} replace />;
}
