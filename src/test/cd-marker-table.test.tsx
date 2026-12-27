import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import CDMarkerTable from '@/components/support/CDMarkerTable';
import {
  buildCDPageRanges,
  buildSliderLandmarks,
  getSliderProgress,
  resolvePageFromAxisRatio,
} from '@/components/support/cd-marker-pagination-utils';
import { CD_MARKERS } from '@/data/cd-markers';

describe('cd-marker-pagination-utils', () => {
  it('builds dynamic proportional page ranges and formats single-item pages without duplicate dash', () => {
    const fullRanges = buildCDPageRanges(CD_MARKERS, 30);
    expect(fullRanges).toHaveLength(15);
    expect(fullRanges[0].label).toBe('CD1a – CD18');
    expect(fullRanges[0].count).toBe(30);
    expect(fullRanges[0].startIndex).toBe(0);
    expect(fullRanges[0].endIndex).toBe(30);
    expect(fullRanges[0].startRatio).toBe(0);
    expect(fullRanges[0].spanRatio).toBeCloseTo(30 / CD_MARKERS.length, 6);
    expect(fullRanges[9].label).toBe('CD200 – CD230');
    expect(fullRanges[14].label).toBe('CD353 – CD371');
    expect(fullRanges[14].count).toBe(CD_MARKERS.length - 420);
    expect(fullRanges[14].endRatio).toBe(1);
    expect(fullRanges[14].spanRatio).toBeCloseTo((CD_MARKERS.length - 420) / CD_MARKERS.length, 6);

    const singleLast = buildCDPageRanges([{ id: 'CD1' }, { id: 'CD2' }, { id: 'CD3' }], 2);
    expect(singleLast).toEqual([
      {
        page: 1,
        startIndex: 0,
        endIndex: 2,
        count: 2,
        startId: 'CD1',
        endId: 'CD2',
        label: 'CD1 – CD2',
        startRatio: 0,
        endRatio: 2 / 3,
        spanRatio: 2 / 3,
        centerRatio: 1 / 3,
      },
      {
        page: 2,
        startIndex: 2,
        endIndex: 3,
        count: 1,
        startId: 'CD3',
        endId: 'CD3',
        label: 'CD3',
        startRatio: 2 / 3,
        endRatio: 1,
        spanRatio: 1 / 3,
        centerRatio: (2 / 3 + 1) / 2,
      },
    ]);

    expect(buildCDPageRanges([], 30)).toEqual([]);
    expect(buildCDPageRanges([{ id: 'CD1' }], 0)).toEqual([]);
  });

  it('resolves axis ratios to matching proportional pages', () => {
    const fullRanges = buildCDPageRanges(CD_MARKERS, 30);
    expect(resolvePageFromAxisRatio(-0.1, fullRanges)).toBe(1);
    expect(resolvePageFromAxisRatio(0, fullRanges)).toBe(1);
    expect(resolvePageFromAxisRatio(30 / CD_MARKERS.length, fullRanges)).toBe(2);
    expect(resolvePageFromAxisRatio(0.99, fullRanges)).toBe(15);
    expect(resolvePageFromAxisRatio(1, fullRanges)).toBe(15);
    expect(resolvePageFromAxisRatio(1.2, fullRanges)).toBe(15);
    expect(resolvePageFromAxisRatio(0.5, [])).toBe(1);

    const uneven = buildCDPageRanges(
      Array.from({ length: 80 }, (_, idx) => ({ id: `CD${idx + 1}` })),
      30,
    );
    expect(resolvePageFromAxisRatio(0.37, uneven)).toBe(1);
    expect(resolvePageFromAxisRatio(0.38, uneven)).toBe(2);
    expect(resolvePageFromAxisRatio(0.74, uneven)).toBe(2);
    expect(resolvePageFromAxisRatio(0.76, uneven)).toBe(3);
  });

  it('builds landmarks for desktop and 3 anchors for mobile, handling 1/2/3 page edge cases', () => {
    const fullRanges = buildCDPageRanges(CD_MARKERS, 30);
    const fullLandmarks = buildSliderLandmarks(fullRanges, 5);
    expect(fullLandmarks).toHaveLength(5);
    expect(fullLandmarks[0]).toEqual({ page: 1, label: 'CD1a', showOnMobile: true });
    expect(fullLandmarks[4]).toEqual({ page: 15, label: 'CD371', showOnMobile: true });
    expect(fullLandmarks.filter((item) => item.showOnMobile)).toHaveLength(3);

    expect(buildSliderLandmarks(fullRanges.slice(0, 1), 5)).toEqual([]);

    const twoPages = buildSliderLandmarks(fullRanges.slice(0, 2), 5);
    expect(twoPages).toHaveLength(2);
    expect(twoPages[0].showOnMobile).toBe(true);
    expect(twoPages[1].showOnMobile).toBe(true);

    const threePages = buildSliderLandmarks(fullRanges.slice(0, 3), 5);
    expect(threePages).toHaveLength(3);
    expect(threePages.every((item) => item.showOnMobile)).toBe(true);

    expect(getSliderProgress(1, 1)).toBe(0);
    expect(getSliderProgress(1, 15)).toBe(0);
    expect(getSliderProgress(8, 15)).toBe(0.5);
    expect(getSliderProgress(15, 15)).toBe(1);
    expect(getSliderProgress(99, 15)).toBe(1);
  });
});

describe('CDMarkerTable pagination', () => {
  it('renders only 30 markers per page and navigates pages cleanly', () => {
    render(<CDMarkerTable searchQuery="" />);

    expect(CD_MARKERS.length).toBeGreaterThan(30);
    expect(screen.getByText(new RegExp(`第 1–30 条，共 ${CD_MARKERS.length} 条`))).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(30);

    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    expect(screen.getByText(new RegExp(`第 31–${Math.min(60, CD_MARKERS.length)} 条`))).toBeInTheDocument();
  });

  it('filters by search query and resets safely to page 1 when cleared', () => {
    const { rerender } = render(<CDMarkerTable searchQuery="" />);
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    expect(screen.getByText(/第 31–/)).toBeInTheDocument();

    rerender(<CDMarkerTable searchQuery="CD4" />);
    expect(screen.getByText(/第 1–/)).toBeInTheDocument();
    expect(screen.getAllByText('CD4').length).toBeGreaterThan(0);

    rerender(<CDMarkerTable searchQuery="" />);
    expect(screen.getByText(new RegExp(`第 1–30 条，共 ${CD_MARKERS.length} 条`))).toBeInTheDocument();
  });

  it('scrubs the range slider directly to page 10 and updates aria-valuetext', () => {
    render(<CDMarkerTable searchQuery="" />);

    const topNav = screen.getByRole('navigation', { name: 'CD 分子快速定位' });
    const slider = within(topNav).getByRole('slider', { name: '快速定位 CD 分子区间' });
    fireEvent.change(slider, { target: { value: '10' } });

    expect(within(topNav).getByTestId('cd-range-readout')).toHaveTextContent('CD200 – CD230');
    expect(within(topNav).getByText('10 / 15')).toBeInTheDocument();
    expect(slider).toHaveAttribute('aria-valuetext', 'CD200 – CD230（第 10 / 15 页）');
    expect(screen.getAllByText('CD200').length).toBeGreaterThan(0);
  });

  it('previews range during pointer drag and commits only on pointerup', () => {
    render(<CDMarkerTable searchQuery="" />);

    const topNav = screen.getByRole('navigation', { name: 'CD 分子快速定位' });
    const slider = within(topNav).getByRole('slider', { name: '快速定位 CD 分子区间' });

    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: '15' } });

    expect(within(topNav).getByTestId('cd-range-readout')).toHaveTextContent('CD353 – CD371');
    expect(screen.getAllByText('CD1a').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('CD353')).toHaveLength(0);

    fireEvent.pointerUp(window);

    expect(screen.getAllByText('CD353').length).toBeGreaterThan(0);
    expect(screen.getByText(/第 421–438 条/)).toBeInTheDocument();
  });

  it('jumps directly to target range when clicking a landmark button', () => {
    render(<CDMarkerTable searchQuery="" />);

    const bottomNav = screen.getByRole('navigation', { name: 'CD 分子分页' });
    fireEvent.click(
      within(bottomNav).getByRole('button', { name: '跳转到 CD371 所在区间（第 15 页）' }),
    );

    expect(within(bottomNav).getByText('15 / 15')).toBeInTheDocument();
    expect(screen.getAllByText('CD371').length).toBeGreaterThan(0);
  });

  it('recomputes slider ranges for cell-type filters and hides sliders when only 1 page remains', () => {
    render(<CDMarkerTable searchQuery="" />);

    fireEvent.click(screen.getByRole('button', { name: 'Platelets' }));
    const sliders = screen.getAllByRole('slider', { name: '快速定位 CD 分子区间' });
    expect(sliders).toHaveLength(2);
    expect(sliders[0]).toHaveAttribute('max', '3');

    fireEvent.click(screen.getByRole('button', { name: 'Epithelial Cells' }));
    expect(screen.queryByRole('navigation', { name: 'CD 分子快速定位' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'CD 分子分页' })).not.toBeInTheDocument();
  });

  it('renders a proportional-width oval capsule along the axis and sticky table headers below the site header', () => {
    render(<CDMarkerTable searchQuery="" />);

    const topNav = screen.getByRole('navigation', { name: 'CD 分子快速定位' });
    const capsule = within(topNav).getByTestId('cd-range-capsule');
    expect(capsule.className).toContain('rounded-full');
    expect(capsule.className).toContain('h-[24px]');
    expect(capsule.getAttribute('data-span-pct')).toBe('6.8493');
    expect(capsule.getAttribute('data-start-pct')).toBe('0.0000');

    // Page 15 contains 18 items out of 438 -> proportional 4.1096% span.
    const slider = within(topNav).getByRole('slider', { name: '快速定位 CD 分子区间' });
    fireEvent.change(slider, { target: { value: '15' } });
    expect(capsule.getAttribute('data-span-pct')).toBe('4.1096');

    // Platelets filter contains 80 items across 3 pages -> 37.5% on Page 1, 25% on Page 3.
    fireEvent.click(screen.getByRole('button', { name: 'Platelets' }));
    expect(capsule.getAttribute('data-span-pct')).toBe('37.5000');
    fireEvent.change(within(topNav).getByRole('slider', { name: '快速定位 CD 分子区间' }), {
      target: { value: '3' },
    });
    expect(capsule.getAttribute('data-span-pct')).toBe('25.0000');

    const columnHeaders = screen.getAllByRole('columnheader');
    expect(columnHeaders).toHaveLength(13);
    for (const header of columnHeaders) {
      expect(header.className).toContain('sticky');
      expect(header.className).toContain('lg:top-[var(--site-header-visible-height,6.25rem)]');
    }
  });
});
