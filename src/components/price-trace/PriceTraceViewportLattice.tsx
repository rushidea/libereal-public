'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { PriceTraceLatticeConfig } from '@/lib/price-trace/config';
import { renderLatticeTileRgba } from '@/lib/price-trace/lattice';

const MAX_LATTICE_TILE_CACHE = 80;
const latticeTileCache = new Map<string, { url: string; size: number }>();

function buildLatticeTileDataUrl(
  masterCode: string,
  isDark: boolean,
  lattice: PriceTraceLatticeConfig,
): { url: string; size: number } | null {
  if (typeof document === 'undefined' || lattice.mode === 'off') return null;
  if (isDark && lattice.deltaB <= 0 && lattice.deltaY <= 0) return null;
  if (!isDark && lattice.dayDeltaR <= 0 && lattice.dayDeltaG <= 0 && lattice.dayDeltaB <= 0) {
    return null;
  }

  const cacheKey = isDark
    ? `${masterCode}|d|${lattice.deltaB}|${lattice.deltaY}|${lattice.cellPx}`
    : `${masterCode}|l|${lattice.dayTone}|${lattice.dayDeltaR}|${lattice.dayDeltaG}|${lattice.dayDeltaB}|${lattice.cellPx}`;
  const cached = latticeTileCache.get(cacheKey);
  if (cached) return cached;

  const tile = renderLatticeTileRgba(masterCode, {
    isDark,
    deltaB: lattice.deltaB,
    deltaY: lattice.deltaY,
    cellPx: lattice.cellPx,
    dayTone: lattice.dayTone,
    dayDeltaR: lattice.dayDeltaR,
    dayDeltaG: lattice.dayDeltaG,
    dayDeltaB: lattice.dayDeltaB,
  });

  const canvas = document.createElement('canvas');
  canvas.width = tile.width;
  canvas.height = tile.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const imgData = ctx.createImageData(tile.width, tile.height);
  imgData.data.set(tile.data);
  ctx.putImageData(imgData, 0, 0);

  const entry = { url: canvas.toDataURL('image/png'), size: tile.width };
  if (latticeTileCache.size >= MAX_LATTICE_TILE_CACHE) {
    const firstKey = latticeTileCache.keys().next().value;
    if (firstKey !== undefined) latticeTileCache.delete(firstKey);
  }
  latticeTileCache.set(cacheKey, entry);
  return entry;
}

interface PriceTraceViewportLatticeProps {
  masterCode: string;
  isDark: boolean;
  lattice: PriceTraceLatticeConfig;
  onTamper: (reason: string) => void;
}

/**
 * Full-viewport low-frequency 2D error-correcting lattice overlay rendered only
 * on authenticated price-bearing routes so camera photos capture 6–20 intact tiles.
 */
export function PriceTraceViewportLattice({
  masterCode,
  isDark,
  lattice,
  onTamper,
}: PriceTraceViewportLatticeProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const [restoreKey, setRestoreKey] = useState(0);

  const tile = useMemo(
    () => buildLatticeTileDataUrl(masterCode, isDark, lattice),
    [masterCode, isDark, lattice],
  );

  useEffect(() => {
    if (!tile) return;
    const node = layerRef.current;
    const parent = node?.parentElement;
    if (!node || !parent) return;

    const triggerRestore = (reason: string) => {
      onTamper(reason);
      setRestoreKey((prev) => prev + 1);
    };

    const attrObserver = new MutationObserver(() => {
      const computed = window.getComputedStyle(node);
      if (
        computed.display === 'none' ||
        computed.visibility === 'hidden' ||
        Number(computed.opacity) < 0.5 ||
        !computed.backgroundImage ||
        computed.backgroundImage === 'none'
      ) {
        triggerRestore('lattice_style_hidden');
      }
    });
    attrObserver.observe(node, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });

    const domObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const removed of Array.from(mutation.removedNodes)) {
          if (removed === node) {
            triggerRestore('lattice_node_removed');
            return;
          }
        }
      }
    });
    domObserver.observe(parent, { childList: true });

    return () => {
      attrObserver.disconnect();
      domObserver.disconnect();
    };
  }, [tile, onTamper, restoreKey]);

  if (!tile) return null;

  return (
    <div
      key={restoreKey}
      ref={layerRef}
      aria-hidden="true"
      data-price-trace-lattice={masterCode}
      className="pointer-events-none fixed inset-0 z-[60] select-none"
      style={{
        backgroundImage: `url("${tile.url}")`,
        backgroundRepeat: 'repeat',
        backgroundSize: `${tile.size}px ${tile.size}px`,
        mixBlendMode: isDark ? 'screen' : 'multiply',
      }}
    />
  );
}
