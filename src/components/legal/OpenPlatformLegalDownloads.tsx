'use client';

import { useEffect, useState } from 'react';
import { LegalDocumentDownloads } from '@/components/legal/LegalConsentChecklist';
import type { LegalDocumentPublic } from '@/data/legal-documents';
import { uiSurfaces } from '@/lib/ui-surfaces';

export default function OpenPlatformLegalDownloads() {
  const [documents, setDocuments] = useState<LegalDocumentPublic[]>([]);

  useEffect(() => {
    fetch('/api/legal/documents?context=open-platform')
      .then((r) => r.json())
      .then((data) => setDocuments(Array.isArray(data.documents) ? data.documents : []))
      .catch(() => setDocuments([]));
  }, []);

  if (documents.length === 0) return null;

  return (
    <section className="mb-6">
      <div className={`${uiSurfaces.panel} rounded-brand-lg p-6 sm:p-8`}>
        <h2 className={`text-[length:var(--type-section-mobile)] sm:text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText} libereal-heading-balance mb-1`}>
          供应商采购合作文书
        </h2>
        <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} mb-4`}>
          开展直供或原厂采购合作前，可下载查看以下供应商协议及资质清单文件。
        </p>
        <LegalDocumentDownloads documents={documents} title="" compact />
      </div>
    </section>
  );
}
