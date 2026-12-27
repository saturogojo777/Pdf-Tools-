import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

interface RouteState {
  path: string;
  query: URLSearchParams;
  hash: string;
}

interface RouterContextValue extends RouteState {
  navigate: (to: string, options?: { replace?: boolean }) => void;
  back: () => void;
  canGoBack: boolean;
}

const RouterContext = createContext<RouterContextValue | null>(null);

function parseHash(raw: string): RouteState {
  const value = raw.replace(/^#/, '') || '/';
  const [path = '/', search = ''] = value.split('?');
  return {
    path: path.startsWith('/') ? path : `/${path}`,
    query: new URLSearchParams(search),
    hash: value,
  };
}

export function RouterProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<RouteState>(() => parseHash(window.location.hash));
  const stack = useRef<string[]>([parseHash(window.location.hash).hash]);

  useEffect(() => {
    const onChange = () => {
      const next = parseHash(window.location.hash);
      const previous = stack.current;
      if (previous.length > 1 && previous[previous.length - 2] === next.hash) {
        stack.current = previous.slice(0, -1);
      } else if (previous[previous.length - 1] !== next.hash) {
        stack.current = [...previous, next.hash];
      }
      setRoute(next);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const navigate = useCallback((to: string, options: { replace?: boolean } = {}) => {
    const target = to.startsWith('/') ? to : `/${to}`;
    const nextHash = `#${target}`;
    if (options.replace) {
      window.history.replaceState(null, '', nextHash);
      stack.current = [...stack.current.slice(0, -1), target];
      setRoute(parseHash(nextHash));
      return;
    }
    if (window.location.hash === nextHash) return;
    window.location.hash = target;
  }, []);

  const back = useCallback(() => {
    if (stack.current.length > 1) {
      window.history.back();
      return;
    }
    window.location.hash = '/';
  }, []);

  const value = useMemo<RouterContextValue>(
    () => ({ ...route, navigate, back, canGoBack: stack.current.length > 1 || route.path !== '/' }),
    [route, navigate, back],
  );

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter(): RouterContextValue {
  const context = useContext(RouterContext);
  if (!context) throw new Error('useRouter must be used inside RouterProvider');
  return context;
}

export function routeHref(path: string): string {
  return `#${path.startsWith('/') ? path : `/${path}`}`;
}
