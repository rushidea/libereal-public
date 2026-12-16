import fs from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_LIGHT_TRANSITION_MS,
  ThemeProvider,
  useTheme,
} from '@/components/ThemeProvider';
import { uiSurfaces } from '@/lib/ui-surfaces';

type MatchMediaController = {
  setSystemDark: (next: boolean) => void;
};

function setupMatchMedia(options: { systemDark?: boolean; reducedMotion?: boolean } = {}): MatchMediaController {
  let systemDark = options.systemDark ?? false;
  const reducedMotion = options.reducedMotion ?? false;
  const darkListeners = new Set<(event: MediaQueryListEvent) => void>();

  vi.stubGlobal('matchMedia', (query: string) => {
    const isDarkQuery = query.includes('prefers-color-scheme: dark');
    const isReducedQuery = query.includes('prefers-reduced-motion');
    return {
      get matches() {
        if (isDarkQuery) return systemDark;
        if (isReducedQuery) return reducedMotion;
        return false;
      },
      media: query,
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
        if (isDarkQuery) darkListeners.add(listener);
      },
      removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
        if (isDarkQuery) darkListeners.delete(listener);
      },
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
      onchange: null,
    };
  });

  return {
    setSystemDark(next: boolean) {
      systemDark = next;
      const event = { matches: next, media: '(prefers-color-scheme: dark)' } as MediaQueryListEvent;
      darkListeners.forEach((listener) => listener(event));
    },
  };
}

function ThemeHarness() {
  const { theme, mounted, toggleTheme, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme-state">{`${theme}:${mounted}`}</span>
      <button type="button" onClick={toggleTheme}>toggle</button>
      <button type="button" onClick={() => setTheme('light')}>set-light</button>
      <button type="button" onClick={() => setTheme('dark')}>set-dark</button>
      <button type="button" onClick={() => setTheme('system')}>set-system</button>
    </div>
  );
}

describe('ThemeProvider day/night light transition', () => {
  beforeEach(() => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
      clear: () => stored.clear(),
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.documentElement.className = '';
    delete document.documentElement.dataset.themeTransition;
  });

  it('applies initial theme classes without triggering a transition', () => {
    vi.useFakeTimers();
    setupMatchMedia({ systemDark: true });

    render(
      <ThemeProvider>
        <ThemeHarness />
      </ThemeProvider>,
    );

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.classList.contains('light')).toBe(false);
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
  });

  it('sets to-dark on light->dark toggle and clears after transition window', () => {
    vi.useFakeTimers();
    setupMatchMedia();
    localStorage.setItem('theme', 'light');

    render(
      <ThemeProvider>
        <ThemeHarness />
      </ThemeProvider>,
    );

    expect(document.documentElement.classList.contains('light')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'toggle' }));

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.themeTransition).toBe('to-dark');

    act(() => {
      vi.advanceTimersByTime(THEME_LIGHT_TRANSITION_MS - 1);
    });
    expect(document.documentElement.dataset.themeTransition).toBe('to-dark');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
  });

  it('sets to-light on dark->light switch and clears after transition window', () => {
    vi.useFakeTimers();
    setupMatchMedia();
    localStorage.setItem('theme', 'dark');

    render(
      <ThemeProvider>
        <ThemeHarness />
      </ThemeProvider>,
    );

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'set-light' }));

    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(document.documentElement.dataset.themeTransition).toBe('to-light');

    act(() => {
      vi.advanceTimersByTime(THEME_LIGHT_TRANSITION_MS);
    });
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
  });

  it('does not trigger a transition when dark->system keeps dark appearance', () => {
    vi.useFakeTimers();
    setupMatchMedia({ systemDark: true });
    localStorage.setItem('theme', 'dark');

    render(
      <ThemeProvider>
        <ThemeHarness />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'toggle' }));
    expect(screen.getByTestId('theme-state').textContent).toBe('system:true');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
  });

  it('restarts the transition timer and flips direction on rapid toggles', () => {
    vi.useFakeTimers();
    setupMatchMedia();
    localStorage.setItem('theme', 'light');

    render(
      <ThemeProvider>
        <ThemeHarness />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'set-dark' }));
    expect(document.documentElement.dataset.themeTransition).toBe('to-dark');

    act(() => {
      vi.advanceTimersByTime(THEME_LIGHT_TRANSITION_MS - 150);
    });

    fireEvent.click(screen.getByRole('button', { name: 'set-light' }));
    expect(document.documentElement.dataset.themeTransition).toBe('to-light');

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(document.documentElement.dataset.themeTransition).toBe('to-light');

    act(() => {
      vi.advanceTimersByTime(THEME_LIGHT_TRANSITION_MS - 200);
    });
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
  });

  it('skips data-theme-transition when prefers-reduced-motion is enabled', () => {
    vi.useFakeTimers();
    setupMatchMedia({ reducedMotion: true });
    localStorage.setItem('theme', 'light');

    render(
      <ThemeProvider>
        <ThemeHarness />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'toggle' }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
  });

  it('triggers light transition when OS color scheme changes in system mode', () => {
    vi.useFakeTimers();
    const controller = setupMatchMedia({ systemDark: false });
    localStorage.setItem('theme', 'system');

    render(
      <ThemeProvider>
        <ThemeHarness />
      </ThemeProvider>,
    );

    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();

    act(() => {
      controller.setSystemDark(true);
    });
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.themeTransition).toBe('to-dark');

    act(() => {
      vi.advanceTimersByTime(THEME_LIGHT_TRANSITION_MS);
    });
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
  });
});

describe('optical lighting surface contract and CSS tokens', () => {
  it('exposes optical light and dual-poster classes on uiSurfaces', () => {
    expect(uiSurfaces.lightHero).toBe('libereal-light-hero');
    expect(uiSurfaces.lightCard).toBe('libereal-light-card');
    expect(uiSurfaces.lightMedia).toBe('libereal-light-media');
    expect(uiSurfaces.lightMediaHero).toBe('libereal-light-media-hero');
    expect(uiSurfaces.lightDualDay).toBe('libereal-light-dual-day');
    expect(uiSurfaces.lightDualNight).toBe('libereal-light-dual-night');
  });

  it('defines day/night optical and dual-poster tokens and reduced-motion guards in CSS', () => {
    const tokensCss = fs.readFileSync(path.resolve(process.cwd(), 'src/app/libereal-tokens.css'), 'utf8');
    const globalsCss = fs.readFileSync(path.resolve(process.cwd(), 'src/app/globals.css'), 'utf8');

    expect(tokensCss).toContain('--light-transition-duration:');
    expect(tokensCss).toContain('--light-media-filter:');
    expect(tokensCss).toContain('--light-media-hero-filter:');
    expect(tokensCss).toContain('--light-media-hover-filter:');
    expect(tokensCss).toContain('--light-dual-day-opacity:');
    expect(tokensCss).toContain('--light-dual-day-filter:');
    expect(tokensCss).toContain('--light-dual-night-opacity:');
    expect(tokensCss).toContain('--light-dual-night-filter:');
    expect(globalsCss).toContain('.libereal-light-media');
    expect(globalsCss).toContain('.libereal-light-media-hero');
    expect(globalsCss).toContain('.libereal-light-dual-day');
    expect(globalsCss).toContain('.libereal-light-dual-night');
    expect(globalsCss).toContain('html[data-theme-transition]');
    expect(globalsCss).toContain('@media (prefers-reduced-motion: reduce)');
  });
});
