import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { MotionConfig, useReducedMotion } from 'framer-motion';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

export type ThemeMode = 'dark' | 'light';
export type MotionMode = 'system' | 'reduced' | 'full';

interface PersistedSettings {
  theme: ThemeMode;
  motion: MotionMode;
}

interface ThemeContextValue {
  theme: ThemeMode;
  motion: MotionMode;
  reducedMotion: boolean;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setMotion: (motion: MotionMode) => void;
}

const STORAGE_KEY = 'pageforge.settings.v1';
const ThemeContext = createContext<ThemeContextValue | null>(null);

function readSettings(): PersistedSettings {
  const fallback: PersistedSettings = { theme: 'dark', motion: 'system' };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedSettings>;
    return {
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      motion: parsed.motion === 'reduced' || parsed.motion === 'full' ? parsed.motion : 'system',
    };
  } catch {
    return fallback;
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PersistedSettings>(readSettings);
  const systemReduced = useReducedMotion() ?? false;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = settings.theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', settings.theme === 'dark' ? '#0B0D12' : '#F6F7FB');
    // Native polish: system status bar icons follow the app palette.
    if (Capacitor.isNativePlatform()) {
      void StatusBar.setStyle({ style: settings.theme === 'dark' ? Style.Dark : Style.Light }).catch(() => {
        /* plugin unavailable (web/dev): the CSS theme still applies */
      });
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* private mode: theme just won't persist */
    }
  }, [settings]);

  const setTheme = useCallback((theme: ThemeMode) => {
    setSettings((current) => ({ ...current, theme }));
  }, []);

  const toggleTheme = useCallback(() => {
    setSettings((current) => ({ ...current, theme: current.theme === 'dark' ? 'light' : 'dark' }));
  }, []);

  const setMotion = useCallback((motion: MotionMode) => {
    setSettings((current) => ({ ...current, motion }));
  }, []);

  const reducedMotion = settings.motion === 'reduced' || (settings.motion === 'system' && systemReduced);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme: settings.theme, motion: settings.motion, reducedMotion, setTheme, toggleTheme, setMotion }),
    [settings.theme, settings.motion, reducedMotion, setTheme, toggleTheme, setMotion],
  );

  return (
    <ThemeContext.Provider value={value}>
      <MotionConfig reducedMotion={settings.motion === 'reduced' ? 'always' : settings.motion === 'full' ? 'never' : 'user'}>
        {children}
      </MotionConfig>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used inside ThemeProvider');
  return context;
}
