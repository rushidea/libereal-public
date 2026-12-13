import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HomeResourceServices from '@/components/home/HomeResourceServices';
import { protocolSummaries } from '@/data/protocols-summary';
import { scenes } from '@/data/scenes';

const expectedToolCount = new Set(
  scenes.flatMap((scene) => (scene.analysisSoftware ?? []).map((tool) => `${tool.label}-${tool.href}`)),
).size;
const expectedProtocolPages = Math.ceil(protocolSummaries.length / 4);
const expectedToolPages = Math.ceil(expectedToolCount / 4);

function mockMatchMedia({ reduced = false } = {}) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? reduced : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
    onchange: null,
  }));
}

describe('HomeResourceServices', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('renders the asymmetric bento layout with real counts and support quick links', () => {
    mockMatchMedia();
    const { container } = render(<HomeResourceServices />);

    expect(screen.getByRole('heading', { name: '资源与服务' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '实验方法' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '公共分析工具' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '技术支持' })).toBeInTheDocument();

    expect(screen.getByText(`${protocolSummaries.length} 篇指南`)).toBeInTheDocument();
    expect(screen.getByText(`${expectedToolCount} 个开源/免费工具`)).toBeInTheDocument();
    expect(screen.getByText('4 项站内在线工具')).toBeInTheDocument();

    expect(screen.getByRole('link', { name: /计算工具/ })).toHaveAttribute('href', '/support?tab=calculators');
    expect(screen.getByRole('link', { name: /荧光光谱/ })).toHaveAttribute('href', '/support?tab=spectra');
    expect(screen.getByRole('link', { name: /缓冲液配制/ })).toHaveAttribute('href', '/support?tab=buffers');
    expect(screen.getByRole('link', { name: /CD 分子（HLDA）查询/ })).toHaveAttribute('href', '/support?tab=cd-markers');

    const toolsCard = screen.getByRole('heading', { name: '公共分析工具' }).closest('[data-nosnippet]');
    expect(toolsCard).not.toBeNull();
    expect(container.querySelectorAll('[data-nosnippet]')).toHaveLength(1);
  });

  it('renders all 6 pixel-aligned day and night webp banners with dark crossfade classes', () => {
    mockMatchMedia();
    const { container } = render(<HomeResourceServices />);
    const images = Array.from(container.querySelectorAll('img'));
    const decodedSrcs = images.map((img) => decodeURIComponent(img.getAttribute('src') ?? ''));

    const expectedPairs = [
      {
        day: '/images/home/resource-methods-wide-day.webp',
        night: '/images/home/resource-methods-wide-night.webp',
      },
      {
        day: '/images/home/resource-tools-wide-day.webp',
        night: '/images/home/resource-tools-wide-night.webp',
      },
      {
        day: '/images/home/resource-support-wide-day.webp',
        night: '/images/home/resource-support-wide-night.webp',
      },
    ];

    expect(images).toHaveLength(6);
    for (const pair of expectedPairs) {
      const dayImg = images.find((_, idx) => decodedSrcs[idx].includes(pair.day));
      const nightImg = images.find((_, idx) => decodedSrcs[idx].includes(pair.night));
      expect(dayImg).toBeDefined();
      expect(nightImg).toBeDefined();
      expect(nightImg).toHaveAttribute('aria-hidden', 'true');
      expect(nightImg).toHaveClass('opacity-0', 'dark:opacity-100');
    }
  });

  it('paginates protocols and public tools manually without auto-advancing', () => {
    vi.useFakeTimers();
    mockMatchMedia();
    render(<HomeResourceServices />);

    expect(screen.getByText(`1 / ${expectedProtocolPages}`)).toBeInTheDocument();
    expect(screen.getByText(`1 / ${expectedToolPages}`)).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(screen.getByText(`1 / ${expectedProtocolPages}`)).toBeInTheDocument();
    expect(screen.getByText(`1 / ${expectedToolPages}`)).toBeInTheDocument();

    // Protocol manual pagination & wrap-around
    expect(screen.getByText(protocolSummaries[0].title)).toBeInTheDocument();
    expect(screen.queryByText(protocolSummaries[4].title)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '下一组实验方法' }));
    expect(screen.getByText(`2 / ${expectedProtocolPages}`)).toBeInTheDocument();
    expect(screen.queryByText(protocolSummaries[0].title)).not.toBeInTheDocument();
    expect(screen.getByText(protocolSummaries[4].title)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '上一组实验方法' }));
    expect(screen.getByText(`1 / ${expectedProtocolPages}`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '上一组实验方法' }));
    expect(screen.getByText(`${expectedProtocolPages} / ${expectedProtocolPages}`)).toBeInTheDocument();

    // Public tools manual pagination
    expect(screen.getByText('Antibodypedia')).toBeInTheDocument();
    expect(screen.queryByText('QuPath')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '下一组公共工具' }));
    expect(screen.getByText(`2 / ${expectedToolPages}`)).toBeInTheDocument();
    expect(screen.queryByText('Antibodypedia')).not.toBeInTheDocument();
    expect(screen.getByText('QuPath')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '上一组公共工具' }));
    expect(screen.getByText(`1 / ${expectedToolPages}`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '上一组公共工具' }));
    expect(screen.getByText(`${expectedToolPages} / ${expectedToolPages}`)).toBeInTheDocument();
  });
});
