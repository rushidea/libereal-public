'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { usePriceTrace } from './PriceTraceProvider';

const TILE_WIDTH = 156;
const TILE_HEIGHT = 84;
const MAX_TILE_CACHE = 200;
const tileDataUrlCache = new Map<string, string>();

function buildBlueChannelTile(code: string, isDark: boolean, deltaB: number): string {
  if (typeof document === 'undefined' || deltaB <= 0) return '';
  const cacheKey = `${code}|${isDark ? 'd' : 'l'}|${deltaB}`;
  const cached = tileDataUrlCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const canvas = document.createElement('canvas');
  const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
  canvas.width = TILE_WIDTH * dpr;
  canvas.height = TILE_HEIGHT * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, TILE_WIDTH, TILE_HEIGHT);

  if (isDark) {
    const alpha = Math.min(1, deltaB / 146);
    ctx.fillStyle = `rgba(0, 0, 255, ${alpha.toFixed(4)})`;
  } else {
    const alpha = Math.min(1, (deltaB * 0.65) / 255);
    ctx.fillStyle = `rgba(0, 145, 255, ${alpha.toFixed(4)})`;
  }

  ctx.font = "600 15px 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const drawRotated = (cx: number, cy: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-16 * Math.PI) / 180);
    ctx.fillText(code.split('').join(' '), 0, 0);
    ctx.restore();
  };

  drawRotated(TILE_WIDTH * 0.28, TILE_HEIGHT * 0.30);
  drawRotated(TILE_WIDTH * 0.78, TILE_HEIGHT * 0.80);

  const dataUrl = canvas.toDataURL('image/png');
  if (tileDataUrlCache.size >= MAX_TILE_CACHE) {
    const firstKey = tileDataUrlCache.keys().next().value;
    if (firstKey !== undefined) tileDataUrlCache.delete(firstKey);
  }
  tileDataUrlCache.set(cacheKey, dataUrl);
  return dataUrl;
}

interface PriceTraceSurfaceProps {
  itemKey: string;
  guardTamper?: boolean;
  className?: string;
}

/**
 * Blue-channel imperceptible watermark layer placed inside a `relative isolate overflow-hidden`
 * price container. Zero visual dirtiness to the human eye; recoverable by blue-channel separation.
 */
export function PriceTraceSurface({
  itemKey,
  guardTamper = false,
  className = '',
}: PriceTraceSurfaceProps) {
  const { enabled, blueDeltaB, isDark, deriveCode, reportTamper } = usePriceTrace();
  const layerRef = useRef<HTMLDivElement>(null);
  const [restoreKey, setRestoreKey] = useState(0);

  const code = enabled && blueDeltaB > 0 ? deriveCode(itemKey) : null;

  const tileUrl = useMemo(() => {
    if (!code || blueDeltaB <= 0) return '';
    return buildBlueChannelTile(code, isDark, blueDeltaB);
  }, [code, isDark, blueDeltaB]);

  useEffect(() => {
    if (!guardTamper || !tileUrl) return;
    const node = layerRef.current;
    const parent = node?.parentElement;
    if (!node || !parent) return;

    const handleTamper = (reason: string) => {
      reportTamper(reason);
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
        handleTamper('watermark_style_hidden');
      }
    });
    attrObserver.observe(node, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });

    const domObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const removed of Array.from(mutation.removedNodes)) {
          if (removed === node) {
            handleTamper('watermark_node_removed');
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
  }, [guardTamper, tileUrl, reportTamper, restoreKey]);

  if (!enabled || blueDeltaB <= 0 || !tileUrl) return null;

  return (
    <div
      key={restoreKey}
      ref={layerRef}
      aria-hidden="true"
      data-price-trace-surface={code ?? undefined}
      className={`pointer-events-none select-none absolute inset-0 z-0 ${className}`}
      style={{
        backgroundImage: `url("${tileUrl}")`,
        backgroundRepeat: 'repeat',
        backgroundSize: `${TILE_WIDTH}px ${TILE_HEIGHT}px`,
        mixBlendMode: isDark ? 'screen' : 'multiply',
      }}
    />
  );
}
