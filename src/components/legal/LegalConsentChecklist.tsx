'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, FileText } from 'lucide-react';
import type { LegalDocumentPublic } from '@/data/legal-documents';
import LegalDocumentModal from '@/components/legal/LegalDocumentModal';
import { uiSurfaces } from '@/lib/ui-surfaces';

type LegalConsentChecklistProps = {
  context: 'register' | 'checkout';
  acceptedIds: string[];
  onChange: (ids: string[]) => void;
  onRequiredIdsChange?: (ids: string[]) => void;
  requireModalConfirm?: boolean;
  className?: string;
};

export default function LegalConsentChecklist({
  context,
  acceptedIds,
  onChange,
  onRequiredIdsChange,
  requireModalConfirm,
  className = '',
}: LegalConsentChecklistProps) {
  const [documents, setDocuments] = useState<LegalDocumentPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeModalDoc, setActiveModalDoc] = useState<LegalDocumentPublic | null>(null);
  const [reviewQueue, setReviewQueue] = useState<LegalDocumentPublic[]>([]);
  const [reviewIndex, setReviewIndex] = useState(0);

  const shouldForceModal = requireModalConfirm ?? context === 'register';

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/legal/documents?context=${context}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        const docs = Array.isArray(data.documents) ? data.documents : [];
        setDocuments(docs);
        onRequiredIdsChange?.(docs.map((d: LegalDocumentPublic) => d.id));
      })
      .catch(() => {
        if (!cancelled) setError('无法加载协议列表，请刷新后重试');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [context, onRequiredIdsChange]);

  const requiredIds = useMemo(() => documents.map((d) => d.id), [documents]);

  const toggle = (doc: LegalDocumentPublic) => {
    const isAccepted = acceptedIds.includes(doc.id);
    if (isAccepted) {
      onChange(acceptedIds.filter((x) => x !== doc.id));
      return;
    }
    if (shouldForceModal) {
      setReviewQueue([]);
      setReviewIndex(0);
      setActiveModalDoc(doc);
      return;
    }
    onChange([...acceptedIds, doc.id]);
  };

  const startBatchReview = () => {
    const pendingDocs = documents.filter((doc) => !acceptedIds.includes(doc.id));
    if (pendingDocs.length === 0) return;
    setReviewQueue(pendingDocs);
    setReviewIndex(0);
    setActiveModalDoc(pendingDocs[0]);
  };

  const handleModalCancel = () => {
    setReviewQueue([]);
    setReviewIndex(0);
    setActiveModalDoc(null);
  };

  const handleModalConfirm = (docId: string) => {
    const nextAccepted = acceptedIds.includes(docId) ? acceptedIds : [...acceptedIds, docId];
    onChange(nextAccepted);

    if (reviewQueue.length > 0) {
      const nextIndex = reviewIndex + 1;
      if (nextIndex < reviewQueue.length) {
        setReviewIndex(nextIndex);
        setActiveModalDoc(reviewQueue[nextIndex]);
        return;
      }
    }

    setReviewQueue([]);
    setReviewIndex(0);
    setActiveModalDoc(null);
  };

  const allAccepted = requiredIds.length > 0 && requiredIds.every((id) => acceptedIds.includes(id));
  const isBatchReview = reviewQueue.length > 1;
  const hasNextInQueue = isBatchReview && reviewIndex < reviewQueue.length - 1;
  const modalConfirmLabel = activeModalDoc
    ? (hasNextInQueue
      ? `同意《${activeModalDoc.title}》并继续阅读下一份`
      : `我已阅读并同意《${activeModalDoc.title}》`)
    : undefined;

  if (loading) {
    return <p className={`text-xs ${uiSurfaces.mutedText} ${className}`}>加载协议...</p>;
  }

  if (error) {
    return <p className={`${uiSurfaces.statusError} text-xs ${className}`}>{error}</p>;
  }

  if (documents.length === 0) {
    return null;
  }

  return (
    <div className={`rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel} p-3 ${className}`}>
      <p className={`mb-2 text-xs font-medium ${uiSurfaces.titleText}`}>
        {context === 'register' ? '注册前请阅读并确认以下协议' : '下单前请阅读并同意以下协议'}
      </p>
      {shouldForceModal && documents.length > 1 && !allAccepted ? (
        <button
          type="button"
          onClick={startBatchReview}
          className={`${uiSurfaces.buttonSecondary} mb-3 min-h-[44px] w-full justify-center px-3 text-xs`}
        >
          一键依次阅读并同意全部协议
        </button>
      ) : null}
      <ul className="space-y-2">
        {documents.map((doc) => {
          const href = doc.kind === 'site' ? doc.sitePath ?? '#' : doc.downloadUrl ?? '#';
          const isExternalPdf = doc.kind === 'pdf';
          const isAccepted = acceptedIds.includes(doc.id);
          return (
            <li key={doc.id} className="flex items-start gap-2.5">
              <input
                id={`legal-consent-${doc.id}`}
                type="checkbox"
                checked={isAccepted}
                onChange={() => toggle(doc)}
                className={`mt-0.5 h-5 w-5 min-h-[20px] min-w-[20px] rounded-[var(--brand-border-radius-sm)] border-[var(--surface-border)] accent-[var(--brand-color-primary)] ${uiSurfaces.focusRing}`}
              />
              <label
                htmlFor={`legal-consent-${doc.id}`}
                className={`min-w-0 flex-1 text-xs leading-relaxed ${uiSurfaces.textSecondary}`}
              >
                我已阅读并同意{' '}
                {shouldForceModal ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setReviewQueue([]);
                      setReviewIndex(0);
                      setActiveModalDoc(doc);
                    }}
                    className={`font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.textInteractiveActive} hover:underline ${uiSurfaces.focusRing}`}
                  >
                    《{doc.title}》
                  </button>
                ) : isExternalPdf ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="nofollow noopener noreferrer"
                    className={`inline-flex items-center gap-0.5 font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.textInteractiveActive} hover:underline ${uiSurfaces.focusRing}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    《{doc.title}》
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : (
                  <Link href={href} className={`font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.textInteractiveActive} hover:underline ${uiSurfaces.focusRing}`} target="_blank">
                    《{doc.title}》
                  </Link>
                )}
                {shouldForceModal ? (
                  <span className={`ml-1.5 text-[11px] ${isAccepted ? uiSurfaces.statusSuccess : uiSurfaces.mutedText}`}>
                    {isAccepted ? '（已阅读并确认）' : '（点击勾选弹窗阅读）'}
                  </span>
                ) : null}
                {context === 'checkout' && doc.id === 'site-sales-terms' ? (
                  <span className="mt-1 block font-medium text-[var(--brand-color-warning-text)]">
                    勾选即确认理解：本订单中属于试剂类的商品可能因温控、密封、污染控制或储存连续性要求，在拆封、使用或交付后无法恢复原始销售状态；除质量问题、错发、运输损坏、另有约定或法律另有规定外，机构及生产经营用途采购不适用无理由退换。生活消费用途订单按法律规定处理。
                  </span>
                ) : null}
              </label>
            </li>
          );
        })}
      </ul>
      {!allAccepted ? (
        <p className={`mt-2 text-xs ${uiSurfaces.mutedText}`}>确认全部协议后即可继续</p>
      ) : null}

      <LegalDocumentModal
        open={Boolean(activeModalDoc)}
        document={activeModalDoc}
        stepIndex={isBatchReview ? reviewIndex : undefined}
        totalSteps={isBatchReview ? reviewQueue.length : undefined}
        confirmLabel={modalConfirmLabel}
        onCancel={handleModalCancel}
        onConfirm={handleModalConfirm}
      />
    </div>
  );
}

type LegalDocumentDownloadsProps = {
  documents: LegalDocumentPublic[];
  title?: string;
  compact?: boolean;
};

export function LegalDocumentDownloads({ documents, title = '文书下载', compact = false }: LegalDocumentDownloadsProps) {
  if (documents.length === 0) return null;

  return (
    <section className={compact ? '' : 'mt-6'}>
      {!compact ? <h2 className={`mb-3 text-lg font-medium ${uiSurfaces.titleText}`}>{title}</h2> : null}
      <div className={`grid gap-2 ${compact ? '' : 'sm:grid-cols-2'}`}>
        {documents.map((doc) => {
          const href = doc.kind === 'site' ? doc.sitePath ?? '#' : doc.downloadUrl ?? '#';
          const isPdf = doc.kind === 'pdf';
          return (
            <a
              key={doc.id}
              href={href}
              target={isPdf ? '_blank' : undefined}
              rel={isPdf ? 'nofollow noopener noreferrer' : undefined}
              className={`flex items-start gap-3 rounded-[var(--brand-border-radius-lg)] p-3 text-sm transition hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.panel} ${uiSurfaces.focusRing}`}
            >
              <FileText className={`mt-0.5 h-4 w-4 flex-shrink-0 ${uiSurfaces.textInteractive}`} />
              <span className="min-w-0">
                <span className={`block font-medium ${uiSurfaces.titleText}`}>{doc.title}</span>
                {doc.description ? (
                  <span className={`mt-0.5 block text-xs leading-relaxed ${uiSurfaces.mutedText}`}>{doc.description}</span>
                ) : null}
              </span>
              {isPdf ? <ExternalLink className={`ml-auto h-3.5 w-3.5 flex-shrink-0 ${uiSurfaces.textQuaternary}`} /> : null}
            </a>
          );
        })}
      </div>
    </section>
  );
}
