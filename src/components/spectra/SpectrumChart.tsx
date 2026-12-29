'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import * as d3 from 'd3';
import { type DyeSpectrum } from '@/data/fluorescenceDyes';
import { checkDyeCompatibility, type FilterBand } from '@/data/instruments';
import { uiSurfaces } from '@/lib/ui-surfaces';

interface SpectrumChartProps {
  spectra: DyeSpectrum[];
  selectedDyes: string[];
  lasers?: { wavelength: number; name?: string; color?: string }[];
  filters?: FilterBand[];
  showExcitation?: boolean;
  showEmission?: boolean;
  showLasers?: boolean;
  showFilters?: boolean;
  onRestoreDefault?: () => void;
}

const DOMAIN_MIN = 300;
const DOMAIN_MAX = 850;

// Physically aligned wavelength color stops across 300–850 nm.
const SPECTRUM_STOPS: readonly { wavelength: number; color: string }[] = [
  { wavelength: 300, color: '#240046' },
  { wavelength: 380, color: '#5b21b6' },
  { wavelength: 420, color: '#4338ca' },
  { wavelength: 450, color: '#2563eb' },
  { wavelength: 495, color: '#06b6d4' },
  { wavelength: 530, color: '#22c55e' },
  { wavelength: 575, color: '#eab308' },
  { wavelength: 610, color: '#f97316' },
  { wavelength: 660, color: '#ef4444' },
  { wavelength: 740, color: '#991b1b' },
  { wavelength: 850, color: '#450a0a' },
];

const LASER_COLOR_MAP_LIGHT: Record<number, string> = {
  405: '#7C3AED',
  488: '#0284C7',
  561: '#4D7C0F',
  640: '#DC2626',
  785: '#9333EA',
};

const LASER_COLOR_MAP_DARK: Record<number, string> = {
  405: '#A78BFA',
  488: '#38BDF8',
  561: '#A3E635',
  640: '#F87171',
  785: '#C084FC',
};

function generateSpectrumPath(
  data: { wavelength: number; intensity: number }[],
  xScale: d3.ScaleLinear<number, number>,
  yScale: d3.ScaleLinear<number, number>
): string {
  if (data.length === 0) return '';
  const line = d3.line<{ wavelength: number; intensity: number }>()
    .x(d => xScale(d.wavelength))
    .y(d => yScale(d.intensity))
    .curve(d3.curveMonotoneX);
  return line(data) || '';
}

function generateAreaPath(
  data: { wavelength: number; intensity: number }[],
  xScale: d3.ScaleLinear<number, number>,
  yScale: d3.ScaleLinear<number, number>,
  baseline: number
): string {
  if (data.length === 0) return '';
  const area = d3.area<{ wavelength: number; intensity: number }>()
    .x(d => xScale(d.wavelength))
    .y0(baseline)
    .y1(d => yScale(d.intensity))
    .curve(d3.curveMonotoneX);
  return area(data) || '';
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getDisplayedFilters(spectra: DyeSpectrum[], filters: FilterBand[]): FilterBand[] {
  if (filters.length === 0) return [];
  if (spectra.length === 0) return filters.slice(0, 6);

  const matched = new Map<string, FilterBand>();
  const pseudoInstrument = { lasers: [], filters };
  for (const s of spectra) {
    const compat = checkDyeCompatibility(
      { laserLine: s.laserLine, emissionPeak: s.emissionPeak },
      pseudoInstrument
    );
    if (compat.matchingFilters[0]) {
      matched.set(compat.matchingFilters[0].name, compat.matchingFilters[0]);
    }
  }
  if (matched.size > 0) {
    return Array.from(matched.values()).sort((a, b) => a.center - b.center);
  }
  return filters.slice(0, 6);
}

export default function SpectrumChart({
  spectra,
  selectedDyes,
  lasers = [],
  filters = [],
  showExcitation = true,
  showEmission = true,
  showLasers = true,
  showFilters = true,
  onRestoreDefault,
}: SpectrumChartProps) {
  const [mounted, setMounted] = useState(false);
  const [isDark, setIsDark] = useState(false);
  // Mobile breakpoint：< 640px (Tailwind sm-) 时把 SVG 内的右侧 legend 移到 chart 下方
  const [isMobile, setIsMobile] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Mount-time init: client-only chart render + theme detection.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
    setIsDark(document.documentElement.classList.contains('dark'));
    setIsMobile(window.matchMedia('(max-width: 639px)').matches);
    (window as unknown as Record<string, unknown>).__spectrumSvg = svgRef;
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = (event: MediaQueryListEvent) => setIsMobile(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    (window as unknown as Record<string, unknown>).__spectrumSvg = svgRef;
  }, [spectra, selectedDyes]);

  const renderChart = useCallback(() => {
    if (!svgRef.current || !containerRef.current) return;
    if (selectedDyes.length === 0 || spectra.length === 0) return;

    (window as unknown as Record<string, unknown>).__spectrumSvg = svgRef;

    const svg = d3.select(svgRef.current);
    const container = containerRef.current;
    d3.select(container).selectAll('.spectrum-tooltip').remove();

    const width = Math.max(280, container.clientWidth || 800);
    const height = isMobile ? 320 : 368;

    const margin = { top: 44, right: isMobile ? 16 : 148, bottom: 72, left: 54 };
    const innerWidth = Math.max(120, width - margin.left - margin.right);
    const innerHeight = Math.max(120, height - margin.top - margin.bottom);

    svg.attr('width', width).attr('height', height);
    svg.selectAll('*').remove();

    const textColor = isDark ? '#cbd5e1' : '#4b5563';
    const subtleTextColor = isDark ? '#94a3b8' : '#6b7280';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.08)';
    const axisColor = isDark ? '#64748b' : '#94a3b8';

    const xScale = d3.scaleLinear().domain([DOMAIN_MIN, DOMAIN_MAX]).range([0, innerWidth]);
    const yScale = d3.scaleLinear().domain([0, 100]).range([innerHeight, 0]);

    const defs = svg.append('defs');
    const clipId = 'spectrumPlotClip';
    defs.append('clipPath')
      .attr('id', clipId)
      .append('rect')
      .attr('x', 0)
      .attr('y', 0)
      .attr('width', innerWidth)
      .attr('height', innerHeight);

    const gradient = defs.append('linearGradient')
      .attr('id', 'spectrumGradient')
      .attr('x1', '0%').attr('y1', '0%')
      .attr('x2', '100%').attr('y2', '0%');

    SPECTRUM_STOPS.forEach(({ wavelength, color }) => {
      const offset = ((wavelength - DOMAIN_MIN) / (DOMAIN_MAX - DOMAIN_MIN)) * 100;
      gradient.append('stop')
        .attr('offset', `${offset.toFixed(1)}%`)
        .attr('stop-color', color);
    });

    const g = svg.append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    // Horizontal grid lines
    g.append('g')
      .selectAll('line')
      .data(yScale.ticks(5))
      .enter()
      .append('line')
      .attr('x1', 0)
      .attr('x2', innerWidth)
      .attr('y1', d => yScale(d))
      .attr('y2', d => yScale(d))
      .attr('stroke', gridColor)
      .attr('stroke-dasharray', '3,3');

    // Filter passbands layer (behind curves)
    const activeFilters = showFilters ? getDisplayedFilters(spectra, filters) : [];
    if (activeFilters.length > 0) {
      const filterGroup = g.append('g').attr('class', 'spectrum-filters');
      let lastFilterLabelX = -Infinity;

      activeFilters.forEach((f) => {
        const clampedMin = Math.max(DOMAIN_MIN, f.min);
        const clampedMax = Math.min(DOMAIN_MAX, f.max);
        if (clampedMax <= clampedMin) return;

        const x1 = xScale(clampedMin);
        const x2 = xScale(clampedMax);
        const bandWidth = Math.max(2, x2 - x1);
        const centerX = (x1 + x2) / 2;

        filterGroup.append('rect')
          .attr('x', x1)
          .attr('y', 0)
          .attr('width', bandWidth)
          .attr('height', innerHeight)
          .attr('fill', f.color)
          .attr('fill-opacity', isDark ? 0.14 : 0.08);

        [x1, x2].forEach((edgeX) => {
          filterGroup.append('line')
            .attr('x1', edgeX)
            .attr('x2', edgeX)
            .attr('y1', 0)
            .attr('y2', innerHeight)
            .attr('stroke', f.color)
            .attr('stroke-width', 1)
            .attr('stroke-opacity', isDark ? 0.5 : 0.4)
            .attr('stroke-dasharray', '2,3');
        });

        const minSpacing = isMobile ? 52 : 66;
        if (centerX - lastFilterLabelX >= minSpacing) {
          filterGroup.append('text')
            .attr('x', centerX)
            .attr('y', -8)
            .attr('text-anchor', 'middle')
            .attr('font-size', isMobile ? '9px' : '10px')
            .attr('fill', textColor)
            .style('font-variant-numeric', 'tabular-nums')
            .text(isMobile ? `${f.center}/${f.bandwidth}` : `${f.name} ${f.center}/${f.bandwidth}`);
          lastFilterLabelX = centerX;
        }
      });
    }

    // Laser lines layer
    if (showLasers && lasers.length > 0) {
      const uniqueLasers = Array.from(
        new Map(
          lasers
            .filter(l => l.wavelength >= DOMAIN_MIN && l.wavelength <= DOMAIN_MAX)
            .map(l => [l.wavelength, l])
        ).values()
      ).sort((a, b) => a.wavelength - b.wavelength);

      const laserGroup = g.append('g').attr('class', 'spectrum-lasers');
      let lastLaserLabelX = -Infinity;

      const laserColorMap = isDark ? LASER_COLOR_MAP_DARK : LASER_COLOR_MAP_LIGHT;

      uniqueLasers.forEach((laser) => {
        const lx = xScale(laser.wavelength);
        const laserColor = laserColorMap[laser.wavelength] || laser.color || '#64748b';

        laserGroup.append('line')
          .attr('x1', lx)
          .attr('x2', lx)
          .attr('y1', -20)
          .attr('y2', innerHeight)
          .attr('stroke', laserColor)
          .attr('stroke-width', 1.25)
          .attr('stroke-dasharray', '3,3')
          .attr('opacity', 0.72);

        if (lx - lastLaserLabelX >= 38) {
          laserGroup.append('text')
            .attr('x', lx)
            .attr('y', -25)
            .attr('text-anchor', 'middle')
            .attr('font-size', '10px')
            .attr('fill', laserColor)
            .style('font-variant-numeric', 'tabular-nums')
            .text(`${laser.wavelength}nm`);
          lastLaserLabelX = lx;
        }
      });
    }

    // Clipped plot curves
    const curvesGroup = g.append('g').attr('clip-path', `url(#${clipId})`);
    const peakCandidates: { x: number; y: number; abbr: string; color: string; wavelength: number }[] = [];

    spectra.forEach((spectrum) => {
      const exPoints = spectrum.excitation.filter(p => p.wavelength >= DOMAIN_MIN && p.wavelength <= DOMAIN_MAX);
      const emPoints = spectrum.emission.filter(p => p.wavelength >= DOMAIN_MIN && p.wavelength <= DOMAIN_MAX);
      const color = spectrum.color;

      if (showExcitation && exPoints.length > 0) {
        curvesGroup.append('path')
          .attr('d', generateSpectrumPath(exPoints, xScale, yScale))
          .attr('fill', 'none')
          .attr('stroke', color)
          .attr('stroke-width', 1.5)
          .attr('stroke-linejoin', 'round')
          .attr('stroke-dasharray', '4,3')
          .attr('opacity', isDark ? 0.85 : 0.78);
      }

      if (showEmission && emPoints.length > 0) {
        curvesGroup.append('path')
          .attr('d', generateAreaPath(emPoints, xScale, yScale, innerHeight))
          .attr('fill', color)
          .attr('fill-opacity', isDark ? 0.24 : 0.18)
          .attr('stroke', 'none');

        curvesGroup.append('path')
          .attr('d', generateSpectrumPath(emPoints, xScale, yScale))
          .attr('fill', 'none')
          .attr('stroke', color)
          .attr('stroke-width', 2.2)
          .attr('stroke-linejoin', 'round');

        if (spectrum.emissionPeak >= DOMAIN_MIN && spectrum.emissionPeak <= DOMAIN_MAX) {
          peakCandidates.push({
            x: xScale(spectrum.emissionPeak),
            y: yScale(100),
            abbr: spectrum.abbr,
            color,
            wavelength: spectrum.emissionPeak,
          });
        }
      }
    });

    // Subtle crest dots and non-overlapping peak labels
    if (peakCandidates.length > 0) {
      const peakGroup = g.append('g').attr('class', 'spectrum-peaks');
      const placedLabels: { x: number; row: number }[] = [];

      peakCandidates
        .sort((a, b) => a.x - b.x)
        .forEach((peak) => {
          peakGroup.append('circle')
            .attr('cx', peak.x)
            .attr('cy', peak.y)
            .attr('r', 3)
            .attr('fill', peak.color)
            .attr('stroke', isDark ? '#2e445f' : '#ffffff')
            .attr('stroke-width', 1.5);

          let row = 0;
          while (
            row < 3 &&
            placedLabels.some(item => item.row === row && Math.abs(item.x - peak.x) < 48)
          ) {
            row += 1;
          }
          placedLabels.push({ x: peak.x, row });

          const clampedX = Math.max(22, Math.min(innerWidth - 22, peak.x));
          const labelY = peak.y + 18 + row * 13;

          peakGroup.append('text')
            .attr('x', clampedX)
            .attr('y', labelY)
            .attr('text-anchor', 'middle')
            .attr('font-size', '10px')
            .attr('font-weight', '500')
            .attr('fill', isDark ? '#f1f5f9' : '#1f2937')
            .attr('stroke', isDark ? 'rgba(46, 68, 95, 0.85)' : 'rgba(255, 255, 255, 0.9)')
            .attr('stroke-width', 3)
            .attr('paint-order', 'stroke')
            .text(peak.abbr);
        });
    }

    // X and Y axes
    const tickValues = isMobile
      ? [300, 400, 500, 600, 700, 800]
      : [300, 350, 400, 450, 500, 550, 600, 650, 700, 750, 800, 850];

    const xAxis = g.append('g')
      .attr('transform', `translate(0,${innerHeight})`)
      .call(d3.axisBottom(xScale).tickValues(tickValues).tickFormat(d => `${d}`));

    xAxis.selectAll('text')
      .attr('fill', textColor)
      .attr('font-size', '11px')
      .style('font-variant-numeric', 'tabular-nums');
    xAxis.selectAll('line').attr('stroke', axisColor);
    xAxis.select('.domain').attr('stroke', axisColor);

    const yAxis = g.append('g')
      .call(d3.axisLeft(yScale).ticks(5).tickFormat(d => `${d}%`));

    yAxis.selectAll('text')
      .attr('fill', textColor)
      .attr('font-size', '11px')
      .style('font-variant-numeric', 'tabular-nums');
    yAxis.selectAll('line').attr('stroke', axisColor);
    yAxis.select('.domain').attr('stroke', axisColor);

    g.append('text')
      .attr('transform', 'rotate(-90)')
      .attr('y', -42)
      .attr('x', -innerHeight / 2)
      .attr('text-anchor', 'middle')
      .attr('font-size', '11px')
      .attr('fill', subtleTextColor)
      .text('相对强度 (%)');

    // Visible spectrum bar below X-axis
    const spectrumBarHeight = 14;
    const spectrumBarY = innerHeight + 24;

    g.append('rect')
      .attr('x', 0)
      .attr('y', spectrumBarY)
      .attr('width', innerWidth)
      .attr('height', spectrumBarHeight)
      .attr('fill', 'url(#spectrumGradient)')
      .attr('rx', 3);

    g.append('rect')
      .attr('x', 0)
      .attr('y', spectrumBarY)
      .attr('width', innerWidth)
      .attr('height', spectrumBarHeight)
      .attr('fill', 'none')
      .attr('stroke', isDark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(15, 23, 42, 0.14)')
      .attr('stroke-width', 1)
      .attr('rx', 3);

    g.append('text')
      .attr('x', innerWidth / 2)
      .attr('y', spectrumBarY + spectrumBarHeight + 18)
      .attr('text-anchor', 'middle')
      .attr('font-size', '11px')
      .attr('fill', subtleTextColor)
      .text('波长 (nm)');

    // Desktop right-side legend
    if (!isMobile) {
      const legendX = innerWidth + 16;
      const legend = g.append('g')
        .attr('transform', `translate(${legendX}, 4)`);

      spectra.forEach((spectrum, i) => {
        const lg = legend.append('g')
          .attr('transform', `translate(0, ${i * 28})`);

        lg.append('line')
          .attr('x1', 0)
          .attr('x2', 12)
          .attr('y1', 4)
          .attr('y2', 4)
          .attr('stroke', spectrum.color)
          .attr('stroke-width', 2.2)
          .attr('opacity', showEmission ? 1 : 0.3);

        lg.append('line')
          .attr('x1', 14)
          .attr('x2', 26)
          .attr('y1', 4)
          .attr('y2', 4)
          .attr('stroke', spectrum.color)
          .attr('stroke-width', 1.5)
          .attr('stroke-dasharray', '4,3')
          .attr('opacity', showExcitation ? 0.9 : 0.25);

        lg.append('text')
          .attr('x', 32)
          .attr('y', 7)
          .attr('font-size', '11px')
          .attr('font-weight', '500')
          .attr('fill', isDark ? '#e6fcf2' : '#1f2937')
          .text(spectrum.abbr);

        lg.append('text')
          .attr('x', 32)
          .attr('y', 19)
          .attr('font-size', '10px')
          .attr('fill', subtleTextColor)
          .style('font-variant-numeric', 'tabular-nums')
          .text(`Ex ${spectrum.excitationPeak} / Em ${spectrum.emissionPeak}`);
      });
    }

    // Hover crosshair & smart viewport-flip tooltip
    const crosshair = g.append('line')
      .attr('class', 'crosshair')
      .attr('y1', 0)
      .attr('y2', innerHeight)
      .attr('stroke', isDark ? '#cbd5e1' : '#4b5563')
      .attr('stroke-width', 1)
      .attr('stroke-dasharray', '4,4')
      .style('display', 'none');

    const tooltip = d3.select(container)
      .append('div')
      .attr('class', 'spectrum-tooltip')
      .style('position', 'absolute')
      .style('background', isDark ? 'rgba(15, 23, 42, 0.94)' : 'rgba(17, 24, 39, 0.92)')
      .style('color', '#f8fafc')
      .style('padding', '10px 12px')
      .style('border-radius', '8px')
      .style('border', isDark ? '1px solid rgba(148, 163, 184, 0.28)' : '1px solid rgba(255, 255, 255, 0.12)')
      .style('font-size', '12px')
      .style('line-height', '1.45')
      .style('font-variant-numeric', 'tabular-nums')
      .style('display', 'none')
      .style('pointer-events', 'none')
      .style('z-index', '30')
      .style('min-width', '184px')
      .style('box-shadow', '0 10px 24px rgba(0, 0, 0, 0.28)');

    const bisect = d3.bisector((d: { wavelength: number }) => d.wavelength).left;

    const getIntensityAt = (points: { wavelength: number; intensity: number }[], wl: number): string => {
      if (points.length === 0) return '—';
      const first = points[0];
      const last = points[points.length - 1];
      if (wl < first.wavelength || wl > last.wavelength) return '—';
      const idx = bisect(points, wl);
      if (idx === 0) return `${first.intensity}%`;
      if (idx >= points.length) return `${last.intensity}%`;
      const p1 = points[idx - 1];
      const p2 = points[idx];
      const nearest = wl - p1.wavelength > p2.wavelength - wl ? p2 : p1;
      return `${nearest.intensity}%`;
    };

    g.append('rect')
      .attr('width', innerWidth)
      .attr('height', innerHeight)
      .attr('fill', 'transparent')
      .style('cursor', 'crosshair')
      .on('mousemove', function(event) {
        const [mx, my] = d3.pointer(event);
        const clampedX = Math.max(0, Math.min(innerWidth, mx));
        const wavelength = Math.max(DOMAIN_MIN, Math.min(DOMAIN_MAX, xScale.invert(clampedX)));
        const roundedWl = Math.round(wavelength);

        crosshair
          .attr('x1', clampedX)
          .attr('x2', clampedX)
          .style('display', 'block');

        const matchingBands = activeFilters.filter(f => roundedWl >= f.min && roundedWl <= f.max);
        let tooltipContent = `<div style="margin-bottom:6px;font-weight:500;border-bottom:1px solid rgba(148,163,184,0.35);padding-bottom:4px;display:flex;justify-content:space-between;gap:12px;"><span>${roundedWl} nm</span>`;
        if (matchingBands.length > 0) {
          const bandLabel = matchingBands
            .map(b => `${escapeHtml(b.name)} (${b.min}–${b.max})`)
            .join(' · ');
          tooltipContent += `<span style="color:#a7f3d0;font-size:11px;">${bandLabel}</span>`;
        }
        tooltipContent += `</div>`;

        spectra.forEach(spectrum => {
          const exVal = getIntensityAt(spectrum.excitation, wavelength);
          const emVal = getIntensityAt(spectrum.emission, wavelength);
          tooltipContent += `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin:3px 0;">
            <span style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap;">
              <span style="display:inline-block;width:8px;height:8px;background:${escapeHtml(spectrum.color)};border-radius:9999px;"></span>
              <span>${escapeHtml(spectrum.abbr)}</span>
            </span>
            <span style="white-space:nowrap;color:#cbd5e1;font-size:11px;">
              Ex <span style="color:#f8fafc;font-weight:500;">${exVal}</span> / Em <span style="color:#f8fafc;font-weight:500;">${emVal}</span>
            </span>
          </div>`;
        });

        tooltip.html(tooltipContent).style('display', 'block');

        const tooltipNode = tooltip.node();
        const tooltipWidth = tooltipNode ? tooltipNode.offsetWidth : 200;
        const tooltipHeight = tooltipNode ? tooltipNode.offsetHeight : 120;

        const anchorX = margin.left + clampedX;
        const anchorY = margin.top + my;
        const left = clampedX > innerWidth * 0.6
          ? Math.max(8, anchorX - tooltipWidth - 16)
          : Math.min(width - tooltipWidth - 8, anchorX + 16);
        const top = Math.max(8, Math.min(height - tooltipHeight - 8, anchorY - tooltipHeight / 2));

        tooltip
          .style('left', `${left}px`)
          .style('top', `${top}px`);
      })
      .on('mouseleave', function() {
        crosshair.style('display', 'none');
        tooltip.style('display', 'none');
      });

    return () => {
      tooltip.remove();
    };
  }, [spectra, selectedDyes, lasers, filters, showExcitation, showEmission, showLasers, showFilters, isDark, isMobile]);

  useEffect(() => {
    if (!mounted) return;
    renderChart();
  }, [mounted, renderChart]);

  useEffect(() => {
    if (!mounted) return;
    const node = containerRef.current;
    if (typeof ResizeObserver !== 'undefined' && node) {
      const observer = new ResizeObserver(() => {
        renderChart();
      });
      observer.observe(node);
      return () => observer.disconnect();
    }
    const handleResize = () => renderChart();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [mounted, renderChart]);

  useEffect(() => {
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.attributeName === 'class') {
          setIsDark(document.documentElement.classList.contains('dark'));
        }
      });
    });
    observer.observe(document.documentElement, { attributes: true });
    return () => observer.disconnect();
  }, []);

  if (!mounted) {
    return (
      <div className={`flex items-center justify-center ${uiSurfaces.mutedText}`} style={{ height: '360px' }}>
        <p className="text-[length:var(--type-body)]">图表加载中...</p>
      </div>
    );
  }

  if (selectedDyes.length === 0 || spectra.length === 0) {
    return (
      <div className={`flex flex-col items-center justify-center gap-3 px-4 text-center ${uiSurfaces.mutedText}`} style={{ height: isMobile ? '320px' : '360px' }}>
        <p className="text-[length:var(--type-body)]">当前未选择染料，请从下方点选染料查看光谱</p>
        {onRestoreDefault && (
          <button
            type="button"
            onClick={onRestoreDefault}
            className={`${uiSurfaces.buttonSecondary} min-h-[44px] rounded-brand px-4 py-2 text-[length:var(--type-button)] ${uiSurfaces.focusRing}`}
          >
            恢复默认四色
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="w-full">
      <div ref={containerRef} style={{ width: '100%', height: isMobile ? '320px' : '368px', position: 'relative' }}>
        <svg ref={svgRef} style={{ width: '100%', height: '100%' }} />
      </div>
      {isMobile && spectra.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-[length:var(--type-meta)]">
          {spectra.map((spectrum) => (
            <div key={spectrum.id} className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-0.5" aria-hidden>
                <span
                  className="inline-block h-0.5 w-3"
                  style={{ backgroundColor: spectrum.color, opacity: showEmission ? 1 : 0.3 }}
                />
                <span
                  className="inline-block h-0.5 w-3"
                  style={{
                    backgroundImage: `linear-gradient(to right, ${spectrum.color} 60%, transparent 60%)`,
                    backgroundSize: '5px 1.5px',
                    backgroundRepeat: 'repeat-x',
                    opacity: showExcitation ? 0.9 : 0.25,
                  }}
                />
              </span>
              <span className={`font-medium ${uiSurfaces.text}`}>
                {spectrum.abbr}
              </span>
              <span className={`tabular-nums text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>
                {spectrum.excitationPeak}/{spectrum.emissionPeak}nm
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
