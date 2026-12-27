import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import ResearchLifeMosaic from '@/components/home/ResearchLifeMosaic';

vi.mock('@/components/home/ResearchLifeCarousel', () => ({
  RESEARCH_LIFE_AUTO_ROTATE_MS: 10_000,
  RESEARCH_LIFE_SLIDES: Array.from({ length: 8 }, (_, index) => ({
    title: `SYNTH-CAMPAIGN-${index + 1}`,
    description: '合成示例活动',
    ctaLabel: '查看示例',
    image: `/synth-campaign-${index + 1}.png`,
    alt: '',
    href: `/promotions/synth-campaign-${index + 1}`,
  })),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('rotates eight slides through seven unique positions and wraps around', () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const { container } = render(<ResearchLifeMosaic />);
  const next = screen.getByRole('button', { name: '下一张照片' });

  for (let index = 0; index < 8; index += 1) {
    const imageButtons = [...container.querySelectorAll<HTMLButtonElement>('button[style*="--slot-desktop-left"]')];
    expect(imageButtons).toHaveLength(7);
    for (const viewport of ['mobile', 'desktop']) {
      const slotPositions = imageButtons.map((button) =>
        `${button.style.getPropertyValue(`--slot-${viewport}-left`)}:${button.style.getPropertyValue(`--slot-${viewport}-top`)}`,
      );
      expect(new Set(slotPositions).size).toBe(7);
    }
    expect(screen.getByRole('button', { name: `SYNTH-CAMPAIGN-${index + 1}` })).toHaveAttribute('aria-current', 'true');
    fireEvent.click(next);
  }

  expect(screen.getByRole('button', { name: 'SYNTH-CAMPAIGN-1' })).toHaveAttribute('aria-current', 'true');
  fireEvent.click(screen.getByRole('button', { name: '切换到SYNTH-CAMPAIGN-8' }));
  expect(screen.getByRole('button', { name: 'SYNTH-CAMPAIGN-8' })).toHaveAttribute('aria-current', 'true');
});

it('keeps centering and responsive visibility utilities intact on hero cards and arrows', () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const { container } = render(<ResearchLifeMosaic />);

  const imageButtons = [...container.querySelectorAll<HTMLButtonElement>('button[style*="--slot-desktop-left"]')];
  expect(imageButtons).toHaveLength(7);
  for (const button of imageButtons) {
    expect(button.classList.contains('-translate-x-1/2')).toBe(true);
    expect(button.classList.contains('-translate-y-1/2')).toBe(true);
    expect(button.className).not.toContain('/2/2');
  }

  for (const label of ['上一张照片', '下一张照片']) {
    const arrow = screen.getByRole('button', { name: label });
    expect(arrow.classList.contains('hidden')).toBe(true);
    expect(arrow.classList.contains('sm:inline-flex')).toBe(true);
    expect(arrow.classList.contains('-translate-y-1/2')).toBe(true);
    expect(arrow.className).not.toContain('hidden/2');
  }
});
