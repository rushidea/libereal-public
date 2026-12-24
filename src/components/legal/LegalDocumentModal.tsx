'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { ExternalLink, X } from 'lucide-react';
import type { LegalDocumentPublic } from '@/data/legal-documents';
import { getLegalDocumentContent } from '@/data/legal-content';
import LegalContentRenderer from '@/components/legal/LegalContentRenderer';
import { uiSurfaces } from '@/lib/ui-surfaces';

type LegalDocumentModalProps = {
  document: LegalDocumentPublic | null;
  open: boolean;
  onCancel: () => void;
  onConfirm: (docId: string) => void;
  stepIndex?: number;
  totalSteps?: number;
  confirmLabel?: string;
};

type LegalDocumentModalBodyProps = {
  document: LegalDocumentPublic;
  onCancel: () => void;
  onConfirm: (docId: string) => void;
  stepIndex?: number;
  totalSteps?: number;
  confirmLabel?: string;
};

export default function LegalDocumentModal({
  document,
  open,
  onCancel,
  onConfirm,
  stepIndex,
  totalSteps,
  confirmLabel,
}: LegalDocumentModalProps) {
  if (!open || !document) return null;
  if (typeof globalThis.document === 'undefined') return null;

  return createPortal(
    <LegalDocumentModalBody
      key={document.id}
      document={document}
      onCancel={onCancel}
      onConfirm={onConfirm}
      stepIndex={stepIndex}
      totalSteps={totalSteps}
      confirmLabel={confirmLabel}
    />,
    globalThis.document.body,
  );
}

function LegalDocumentModalBody({
  document,
  onCancel,
  onConfirm,
  stepIndex,
  totalSteps,
  confirmLabel,
}: LegalDocumentModalBodyProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [hasScrolledToBottom, setHasScrolledToBottom] = useState(false);

  const checkScrollPosition = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    // Wait until scrollable layout exists (scrollHeight > 0), then check bottom threshold.
    if (el.scrollHeight > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 24) {
      setHasScrolledToBottom(true);
    }
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const el = scrollContainerRef.current;
      if (el) {
        el.scrollTop = 0;
        checkScrollPosition();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [checkScrollPosition]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCancel();
      }
    };
    const prevOverflow = globalThis.document.body.style.overflow;
    globalThis.document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      globalThis.document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onCancel]);

  const structuredContent = getLegalDocumentContent(document.id);
  const fullPageHref = document.kind === 'site'
    ? (document.sitePath ?? '#')
    : (document.downloadUrl ?? '#');

  return (
    <div className="fixed inset-0 z-site-overlay flex items-end justify-center p-3 sm:items-center sm:p-4 lg:p-6">
      <button
        type="button"
        className={`absolute inset-0 ${uiSurfaces.modalBackdrop}`}
        aria-label="关闭协议弹窗"
        onClick={onCancel}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-doc-modal-title"
        className={`relative flex max-h-[88dvh] w-[calc(100vw-1.5rem)] flex-col rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.modal} p-4 sm:max-h-[85dvh] sm:w-[88vw] sm:max-w-3xl sm:p-6 lg:w-[80vw] lg:max-w-4xl lg:p-7 xl:max-w-5xl`}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {totalSteps && totalSteps > 1 ? (
              <p className={`mb-1 text-xs tabular-nums ${uiSurfaces.textInteractive}`}>
                第 {(stepIndex ?? 0) + 1} / {totalSteps} 份协议
              </p>
            ) : null}
            <h2 id="legal-doc-modal-title" className={`text-lg font-medium ${uiSurfaces.titleText}`}>
              请仔细阅读《{document.title}》
            </h2>
            <div className={`mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ${uiSurfaces.mutedText}`}>
              {structuredContent ? <span>{structuredContent.updatedDate}</span> : <span>版本：{document.version}</span>}
              <span className="text-[var(--brand-color-error-text)] font-medium">
                标红内容为重要条款，请向下滑动阅读至底部后确认
              </span>
              <Link
                href={fullPageHref}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex items-center gap-1 font-medium hover:underline ${uiSurfaces.textInteractive}`}
              >
                在新窗口查看完整页面
                <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="取消并关闭"
            className={`${uiSurfaces.buttonGhost} h-11 w-11 min-h-[44px] min-w-[44px] flex-shrink-0 p-0 ${uiSurfaces.focusRing}`}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div
          ref={scrollContainerRef}
          data-testid="legal-modal-scroll-body"
          onScroll={checkScrollPosition}
          className="min-h-0 flex-1 overflow-y-auto rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] p-4 sm:p-6"
        >
          {structuredContent ? (
            <LegalContentRenderer content={structuredContent} />
          ) : (
            <div className="space-y-3 text-sm leading-relaxed">
              <p className={uiSurfaces.textSecondary}>
                {document.description || `请阅读《${document.title}》的完整文书内容。`}
              </p>
              <a
                href={fullPageHref}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex min-h-[44px] items-center gap-1.5 font-medium underline ${uiSurfaces.textInteractive}`}
              >
                下载 / 打开《{document.title}》
                <ExternalLink className="h-4 w-4" />
              </a>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-3 border-t border-[var(--brand-color-hairline)] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className={`text-xs ${hasScrolledToBottom ? uiSurfaces.statusSuccess : 'text-[var(--brand-color-error-text)] font-medium'}`}>
            {hasScrolledToBottom
              ? '您已浏览至条款底部，可确认同意。'
              : '请向下滑动阅读完整条款后，方可点击同意。'}
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <button
              type="button"
              onClick={onCancel}
              className={`${uiSurfaces.buttonGhost} min-h-[44px] w-full sm:w-auto px-4`}
            >
              取消
            </button>
            <button
              type="button"
              disabled={!hasScrolledToBottom}
              onClick={() => onConfirm(document.id)}
              className={`${uiSurfaces.buttonPrimary} min-h-[44px] w-full sm:w-auto px-4`}
            >
              {confirmLabel ?? `我已阅读并同意《${document.title}》`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
