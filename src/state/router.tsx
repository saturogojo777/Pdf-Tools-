import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { App } from '@capacitor/app';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { runBackInterceptors } from './backHandler';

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

/** What a single back press should do, given how deep the in-app stack is. */
export type BackAction = 'history' | 'home' | 'exit';

export function nextBackAction(stackDepth: number, path: string): BackAction {
  if (stackDepth > 1) return 'history';
  if (path !== '/') return 'home';
  return 'exit';
}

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

  // Kept in a ref so the native listener below is registered exactly once.
  const pathRef = useRef(route.path);
  pathRef.current = route.path;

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
    if (runBackInterceptors()) return;
    const action = nextBackAction(stack.current.length, pathRef.current);
    if (action === 'history') {
      window.history.back();
      return;
    }
    // Replace instead of pushing: assigning location.hash here would grow the
    // stack with '/' and make the next back press bounce straight back in.
    navigate('/', { replace: true });
  }, [navigate]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let listener: PluginListenerHandle | undefined;
    let cancelled = false;
    void App.addListener('backButton', () => {
      if (runBackInterceptors()) return;
      const action = nextBackAction(stack.current.length, pathRef.current);
      if (action === 'history') window.history.back();
      else if (action === 'home') navigate('/', { replace: true });
      else void App.exitApp();
    }).then((handle) => {
      if (cancelled) void handle.remove();
      else listener = handle;
    });
    return () => {
      cancelled = true;
      void listener?.remove();
    };
  }, [navigate]);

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
