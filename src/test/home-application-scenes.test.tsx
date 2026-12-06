import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ApplicationScenes from '@/components/home/ApplicationScenes';

vi.mock('@/lib/scene-theme', () => ({
  getSceneTheme: (slug: string) => ({ heroImage: `/synthetic-scenes/${slug}.png` }),
}));

function mockMatchMedia({ wide = false, reduced = false } = {}) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? reduced : wide,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
    onchange: null,
  }));
}

function visibleImages(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLImageElement>('#home-scene-cards img'));
}

describe('homepage application scenes', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([
    { wide: false, slots: 3 },
    { wide: true, slots: 4 },
  ])('eagerly loads visible and adjacent images with $slots visible cards', ({ wide, slots }) => {
    mockMatchMedia({ wide });
    const { container } = render(<ApplicationScenes />);
    const images = visibleImages(container);
    expect(images).toHaveLength(slots);
    images.forEach((image) => {
      expect(image).toHaveAttribute('loading', 'eager');
      expect(image).toHaveAttribute('sizes', '(min-width: 1024px) 360px, (min-width: 740px) 50vw, 100vw');
      expect(image).toHaveAttribute('data-nimg', 'fill');
      expect(image.closest('a')).toHaveClass('bg-slate-800', 'dark:bg-slate-900');
    });

    const preloadContainer = container.querySelector<HTMLElement>('div[aria-hidden="true"].pointer-events-none');
    expect(preloadContainer).not.toBeNull();
    expect(preloadContainer).toHaveClass('absolute', '-z-10', 'h-px', 'w-px', 'overflow-hidden', 'opacity-0');
    expect(preloadContainer).not.toHaveAttribute('hidden');
    expect(preloadContainer?.style.display).not.toBe('none');
    const preloads = Array.from(preloadContainer!.querySelectorAll('img'));
    expect(preloads).toHaveLength(3);
    preloads.forEach((image) => {
      expect(image).toHaveAttribute('alt', '');
      expect(image).toHaveAttribute('loading', 'eager');
      expect(image).toHaveAttribute('sizes', '(min-width: 1024px) 360px, (min-width: 740px) 50vw, 100vw');
      expect(image).toHaveAttribute('data-nimg', 'fill');
    });
    const initiallyPreloaded = preloads.map((image) => image.getAttribute('src'));

    fireEvent.click(screen.getByRole('button', { name: '下一个场景' }));
    expect(visibleImages(container)[slots - 1]).toHaveAttribute('src', initiallyPreloaded[0]);
    fireEvent.click(screen.getByRole('button', { name: '下一个场景' }));
    expect(visibleImages(container)[slots - 1]).toHaveAttribute('src', initiallyPreloaded[1]);
    for (let i = 0; i < 3; i += 1) fireEvent.click(screen.getByRole('button', { name: '上一个场景' }));
    expect(visibleImages(container)[0]).toHaveAttribute('src', initiallyPreloaded[2]);
  });

  it('stops automatic movement for reduced motion while keeping manual controls', () => {
    vi.useFakeTimers();
    mockMatchMedia({ reduced: true });
    const { container } = render(<ApplicationScenes />);
    const firstImage = visibleImages(container)[0].getAttribute('src');
    expect(screen.queryByRole('button', { name: /自动切换场景/ })).toBeNull();
    expect(visibleImages(container)[0].closest('a')).toHaveClass('motion-safe:transition-shadow');
    expect(visibleImages(container)[0]).toHaveClass('motion-safe:transition-transform');

    act(() => { vi.advanceTimersByTime(10_000); });
    expect(visibleImages(container)[0]).toHaveAttribute('src', firstImage);
    fireEvent.click(screen.getByRole('button', { name: '下一个场景' }));
    const movedImage = visibleImages(container)[0].getAttribute('src');
    expect(movedImage).not.toBe(firstImage);
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(visibleImages(container)[0]).toHaveAttribute('src', movedImage);
  });

  it('keeps automatic movement and the pause control available without reduced motion', () => {
    vi.useFakeTimers();
    mockMatchMedia();
    const { container } = render(<ApplicationScenes />);
    const firstImage = visibleImages(container)[0].getAttribute('src');
    act(() => { vi.advanceTimersByTime(4200); });
    const movedImage = visibleImages(container)[0].getAttribute('src');
    expect(movedImage).not.toBe(firstImage);
    fireEvent.click(screen.getByRole('button', { name: '暂停自动切换场景' }));
    expect(screen.getByRole('button', { name: '继续自动切换场景' })).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(8400); });
    expect(visibleImages(container)[0]).toHaveAttribute('src', movedImage);
  });
});
