'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { ExternalLink, X } from 'lucide-react';
import ProtocolCard from '@/components/ProtocolCard';
import BufferCard from '@/components/BufferCard';
import type { Protocol } from '@/data/protocols-detail';
import type { BufferDetail } from '@/data/buffers-detail';
import type { ProtocolSummary } from '@/data/protocols-summary';
import type { BufferSummary } from '@/data/buffers-summary';
import { uiSurfaces } from '@/lib/ui-surfaces';

interface ProtocolDetailModalProps {
  item: ProtocolSummary | BufferSummary;
  isProtocol: boolean;
  detailData: Protocol | BufferDetail | null;
  isLoading: boolean;
  onClose: () => void;
}

export default function ProtocolDetailModal({
  item,
  isProtocol,
  detailData,
  isLoading,
  onClose,
}: ProtocolDetailModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const handleWheel = (e: React.WheelEvent) => {
    e.stopPropagation();
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    e.stopPropagation();
  };

  const detailHref = isProtocol ? `/protocols/${item.id}` : `/protocols/buffers/${item.id}`;
  const itemTitle = isProtocol ? (item as ProtocolSummary).title : (item as BufferSummary).name;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={itemTitle}
      className={uiSurfaces.overlay}
    >
      <div
        className={`absolute inset-0 ${uiSurfaces.modalBackdrop}`}
        onClick={onClose}
      />

      <div
        ref={modalRef}
        className={`relative z-10 my-auto w-full max-w-4xl max-h-[calc(100dvh-var(--site-header-height)-var(--site-header-gap)-1rem)] overflow-y-auto rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.modal}`}
        onWheel={handleWheel}
        onTouchMove={handleTouchMove}
      >
        <div className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-modal)] px-5 py-3">
          <Link
            href={detailHref}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--brand-border-radius-sm)] px-2 text-[length:var(--type-button)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
          >
            <span>独立详情页查看</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭详情弹窗"
            className={`inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] ${uiSurfaces.textSecondary} transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {isProtocol ? (
          <ProtocolCard
            protocol={item as ProtocolSummary}
            isExpanded={true}
            isHeaderOnly={false}
            isLoading={isLoading}
            detailData={detailData as Protocol | null}
            onToggle={onClose}
          />
        ) : (
          <BufferCard
            buffer={item as BufferSummary}
            isExpanded={true}
            isHeaderOnly={false}
            isLoading={isLoading}
            detailData={detailData as BufferDetail | null}
            onToggle={onClose}
          />
        )}
      </div>
    </div>
  );
}
