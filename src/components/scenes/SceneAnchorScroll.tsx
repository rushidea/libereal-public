'use client';

import { useEffect } from 'react';

function findHashTarget(hash: string): HTMLElement | null {
  if (!hash || hash === '#') return null;
  const rawId = hash.slice(1);
  let id = rawId;
  try {
    id = decodeURIComponent(rawId);
  } catch {
    id = rawId;
  }
  return document.getElementById(id);
}

/** Scroll to hash target on direct URL load (e.g. /scenes/elisa#difficulty). */
export default function SceneAnchorScroll() {
  useEffect(() => {
    document.documentElement.classList.add('scroll-smooth');

    let userInteracted = false;
    let rafId = 0;
    const timerIds: number[] = [];

    const clearCalibration = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      while (timerIds.length > 0) {
        const timerId = timerIds.pop();
        if (timerId !== undefined) window.clearTimeout(timerId);
      }
    };

    const stopOnUserInteraction = () => {
      userInteracted = true;
      clearCalibration();
    };

    const alignToHashInstant = (hash: string) => {
      if (userInteracted) return;
      const target = findHashTarget(hash);
      if (target) {
        target.scrollIntoView({ behavior: 'instant', block: 'start' });
      }
    };

    const scrollToHashSmooth = () => {
      const target = findHashTarget(window.location.hash);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };

    const initialHash = window.location.hash;
    const interactionEvents: Array<keyof WindowEventMap> = [
      'wheel',
      'touchstart',
      'pointerdown',
      'keydown',
    ];

    if (initialHash) {
      for (const eventName of interactionEvents) {
        window.addEventListener(eventName, stopOnUserInteraction, {
          passive: true,
          once: true,
        });
      }

      alignToHashInstant(initialHash);
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        alignToHashInstant(initialHash);
      });

      for (const delayMs of [150, 450, 900]) {
        const timerId = window.setTimeout(() => {
          alignToHashInstant(initialHash);
        }, delayMs);
        timerIds.push(timerId);
      }

      const cutoffTimerId = window.setTimeout(() => {
        clearCalibration();
        for (const eventName of interactionEvents) {
          window.removeEventListener(eventName, stopOnUserInteraction);
        }
      }, 1200);
      timerIds.push(cutoffTimerId);
    }

    const handleHashChange = () => {
      stopOnUserInteraction();
      scrollToHashSmooth();
    };

    window.addEventListener('hashchange', handleHashChange);

    return () => {
      clearCalibration();
      for (const eventName of interactionEvents) {
        window.removeEventListener(eventName, stopOnUserInteraction);
      }
      document.documentElement.classList.remove('scroll-smooth');
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, []);

  return null;
}
