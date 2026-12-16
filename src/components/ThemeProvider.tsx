'use client';

import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';

type Theme = 'light' | 'dark' | 'system';

export const THEME_LIGHT_TRANSITION_MS = 3400;

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
  mounted: boolean;
}

const ThemeContext = createContext<ThemeContextType>({
  theme: 'system',
  toggleTheme: () => {},
  setTheme: () => {},
  mounted: false,
});

export function useTheme() {
  return useContext(ThemeContext);
}

function getSystemTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function resolveEffectiveIsDark(theme: Theme): boolean {
  const effectiveTheme = theme === 'system' ? getSystemTheme() : theme;
  return effectiveTheme === 'dark';
}

function applyDocumentThemeClasses(isDark: boolean) {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  document.body.style.removeProperty('background-color');
  html.classList.toggle('dark', isDark);
  html.classList.toggle('light', !isDark);
  // 同步 Safari 状态栏/地址栏区域颜色 = 页面背景色（视觉铺满全屏）
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', isDark ? '#243851' : '#ecfdf5');
}

const VALID_THEMES: Theme[] = ['light', 'dark', 'system'];

function resolveStoredTheme(stored: string | null): Theme {
  if (stored && VALID_THEMES.includes(stored as Theme)) {
    return stored as Theme;
  }
  return 'system';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>('system');
  const [mounted, setMounted] = useState(false);
  const effectiveIsDarkRef = useRef<boolean | null>(null);
  const transitionTimerRef = useRef<number | null>(null);

  const clearTransitionState = useCallback(() => {
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    if (typeof document !== 'undefined') {
      delete document.documentElement.dataset.themeTransition;
    }
  }, []);

  const syncBackground = useCallback((nextTheme: Theme, options?: { animate?: boolean }) => {
    if (typeof document === 'undefined') return;
    const html = document.documentElement;
    const isDark = resolveEffectiveIsDark(nextTheme);
    const previousIsDark = effectiveIsDarkRef.current;
    const shouldAnimate =
      Boolean(options?.animate) &&
      previousIsDark !== null &&
      previousIsDark !== isDark &&
      !prefersReducedMotion();

    if (shouldAnimate) {
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
      }
      html.dataset.themeTransition = isDark ? 'to-dark' : 'to-light';
      transitionTimerRef.current = window.setTimeout(() => {
        delete document.documentElement.dataset.themeTransition;
        transitionTimerRef.current = null;
      }, THEME_LIGHT_TRANSITION_MS);
    } else if (prefersReducedMotion()) {
      clearTransitionState();
    }

    effectiveIsDarkRef.current = isDark;
    applyDocumentThemeClasses(isDark);
  }, [clearTransitionState]);

  useEffect(() => {
    let initial: Theme = 'system';
    try {
      const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('theme') : null;
      initial = resolveStoredTheme(stored);
      if (!stored && typeof localStorage !== 'undefined') {
        localStorage.setItem('theme', 'system');
      }
    } catch {
      // localStorage may be unavailable or blocked
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setThemeState(initial);
    syncBackground(initial, { animate: false });
    setMounted(true);
  }, [syncBackground]);

  useEffect(() => {
    return () => {
      clearTransitionState();
    };
  }, [clearTransitionState]);

  useEffect(() => {
    if (theme !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => syncBackground('system', { animate: true });
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme, syncBackground]);

  const toggleTheme = useCallback(() => {
    try {
      const current = localStorage.getItem('theme') as Theme | null;
      const currentTheme = current ?? 'system';
      const nextTheme = currentTheme === 'light' ? 'dark' : currentTheme === 'dark' ? 'system' : 'light';
      setThemeState(nextTheme);
      localStorage.setItem('theme', nextTheme);
      syncBackground(nextTheme, { animate: true });
    } catch (e) {
      console.error('toggleTheme error:', e);
    }
  }, [syncBackground]);

  const setTheme = useCallback((newTheme: Theme) => {
    try {
      setThemeState(newTheme);
      localStorage.setItem('theme', newTheme);
      syncBackground(newTheme, { animate: true });
    } catch (e) {
      console.error('setTheme error:', e);
    }
  }, [syncBackground]);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme, mounted }}>
      {children}
    </ThemeContext.Provider>
  );
}
