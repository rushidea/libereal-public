import fs from 'fs';
import path from 'path';
import { LEGAL_DOCUMENT_SEEDS, type LegalDocumentPublic } from '@/data/legal-documents';
import { prisma } from '@/lib/prisma';

const LEGAL_DIR = path.join(process.cwd(), 'docs/legal');

export type LegalConsentContext = 'register' | 'checkout' | 'legal' | 'open-platform' | 'admin';

function toPublic(doc: {
  id: string;
  version: string;
  title: string;
  category: string;
  kind: string;
  description: string | null;
  sitePath: string | null;
  requireRegister: boolean;
  requireCheckout: boolean;
  showOnLegalPage: boolean;
  showOnOpenPlatform: boolean;
  sortOrder: number;
}): LegalDocumentPublic {
  const kind = doc.kind === 'site' ? 'site' : 'pdf';
  return {
    id: doc.id,
    version: doc.version,
    title: doc.title,
    category: doc.category,
    kind,
    description: doc.description,
    sitePath: doc.sitePath,
    downloadUrl: kind === 'pdf' ? `/api/legal/documents/${encodeURIComponent(doc.id)}/download` : doc.sitePath,
    requireRegister: doc.requireRegister,
    requireCheckout: doc.requireCheckout,
    showOnLegalPage: doc.showOnLegalPage,
    showOnOpenPlatform: doc.showOnOpenPlatform,
    sortOrder: doc.sortOrder,
  };
}

let complianceSyncPromise: Promise<void> | null = null;

const UPDATED_LEGAL_VERSION = '2026-12-21';

const UPDATED_PDF_DOC_IDS = [
  'index',
  'supplier-agreement',
  'brand-authorization',
  'customer-purchase',
  'distribution',
  'nda',
  'attachment-price',
  'attachment-qualification',
  'attachment-dealer-auth',
  'attachment-quote',
  'sop-esign',
  'sop-lawyer-review',
];

async function syncComplianceLegalDocuments() {
  const cookiesSeed = LEGAL_DOCUMENT_SEEDS.find((seed) => seed.id === 'site-cookies');
  await Promise.all([
    prisma.legalDocument.updateMany({
      where: {
        id: { in: ['site-privacy', 'site-terms', 'site-sales-terms'] },
        version: { in: ['2025-01-01', '2026-07-17', '2026-07-17.2', '2026-07-17.3', '2026-12-17'] },
      },
      data: { version: UPDATED_LEGAL_VERSION },
    }),
    prisma.legalDocument.updateMany({
      where: {
        id: { in: UPDATED_PDF_DOC_IDS },
        version: { in: ['2026-06-30', '2026-07-17', '2026-07-17.2', '2026-07-17.3'] },
      },
      data: { version: UPDATED_LEGAL_VERSION },
    }),
    prisma.legalDocument.updateMany({
      where: {
        id: 'site-terms',
        description: '使用 libereal 网站服务的基本规则与责任边界。',
      },
      data: { description: '使用 LIBEREAL 网站服务的基本规则与责任边界。' },
    }),
    prisma.legalDocument.updateMany({
      where: {
        id: 'distribution',
        description: 'libereal 作为供货方与下游经销商合作。',
      },
      data: { description: 'LIBEREAL 作为供货方与下游经销商合作。' },
    }),
    prisma.legalDocument.updateMany({
      where: { id: 'supplier-agreement', showOnOpenPlatform: false },
      data: { showOnOpenPlatform: true },
    }),
    prisma.legalDocument.updateMany({
      where: {
        id: 'open-platform',
        version: '2026-06-30',
        description: '厂家/品牌方入驻开放平台的合作协议。',
      },
      data: {
        published: false,
        showOnLegalPage: false,
        showOnOpenPlatform: false,
        description: '待法务修订（当前自营采购模式暂不对外展示）。',
      },
    }),
  ]);

  if (cookiesSeed) {
    await prisma.legalDocument.upsert({
      where: { id: cookiesSeed.id },
      create: {
        id: cookiesSeed.id,
        version: cookiesSeed.version,
        title: cookiesSeed.title,
        category: cookiesSeed.category,
        kind: cookiesSeed.kind,
        fileName: cookiesSeed.fileName ?? null,
        sitePath: cookiesSeed.sitePath ?? null,
        description: cookiesSeed.description,
        published: cookiesSeed.published,
        requireRegister: cookiesSeed.requireRegister,
        requireCheckout: cookiesSeed.requireCheckout,
        showOnLegalPage: cookiesSeed.showOnLegalPage,
        showOnOpenPlatform: cookiesSeed.showOnOpenPlatform,
        sortOrder: cookiesSeed.sortOrder,
      },
      update: {},
    });
  }
}

export async function ensureLegalDocumentsSeeded() {
  const count = await prisma.legalDocument.count();
  if (count === 0) {
    await prisma.legalDocument.createMany({
      data: LEGAL_DOCUMENT_SEEDS.map((seed) => ({
        id: seed.id,
        version: seed.version,
        title: seed.title,
        category: seed.category,
        kind: seed.kind,
        fileName: seed.fileName ?? null,
        sitePath: seed.sitePath ?? null,
        description: seed.description,
        published: seed.published,
        requireRegister: seed.requireRegister,
        requireCheckout: seed.requireCheckout,
        showOnLegalPage: seed.showOnLegalPage,
        showOnOpenPlatform: seed.showOnOpenPlatform,
        sortOrder: seed.sortOrder,
      })),
    });
    return;
  }

  complianceSyncPromise ??= syncComplianceLegalDocuments().catch((err) => {
    complianceSyncPromise = null;
    throw err;
  });
  await complianceSyncPromise;
}

export async function listLegalDocuments(context: LegalConsentContext, includeUnpublished = false) {
  await ensureLegalDocumentsSeeded();

  const docs = await prisma.legalDocument.findMany({
    where: includeUnpublished ? {} : { published: true },
    orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }],
  });

  const filtered = docs.filter((doc) => {
    if (includeUnpublished) return true;
    switch (context) {
      case 'register':
        return doc.requireRegister;
      case 'checkout':
        return doc.requireCheckout;
      case 'legal':
        return doc.showOnLegalPage;
      case 'open-platform':
        return doc.showOnOpenPlatform;
      case 'admin':
        return true;
      default:
        return true;
    }
  });

  return filtered.map(toPublic);
}

export async function listAllLegalDocumentsAdmin() {
  await ensureLegalDocumentsSeeded();
  const docs = await prisma.legalDocument.findMany({
    orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }],
  });
  return docs;
}

export type LegalAcceptanceSnapshot = {
  acceptedAt: string;
  documents: Array<{ id: string; version: string }>;
};

export async function getRequiredLegalConsent(
  context: 'register' | 'checkout',
  acceptedAt = new Date(),
) {
  const docs = await listLegalDocuments(context);
  return {
    requiredIds: docs.map((doc) => doc.id),
    snapshot: {
      acceptedAt: acceptedAt.toISOString(),
      documents: docs.map((doc) => ({ id: doc.id, version: doc.version })),
    } satisfies LegalAcceptanceSnapshot,
  };
}

export function validateAcceptedLegalIds(
  acceptedIds: unknown,
  requiredIds: string[],
): { ok: true } | { ok: false; missing: string[] } {
  if (!Array.isArray(acceptedIds)) {
    return { ok: false, missing: requiredIds };
  }
  const accepted = new Set(acceptedIds.filter((id): id is string => typeof id === 'string'));
  const missing = requiredIds.filter((id) => !accepted.has(id));
  if (missing.length > 0) return { ok: false, missing };
  return { ok: true };
}

export async function resolveLegalPdfAbsolutePath(id: string): Promise<{ filePath: string; fileName: string } | null> {
  await ensureLegalDocumentsSeeded();
  const doc = await prisma.legalDocument.findUnique({ where: { id } });
  if (!doc || doc.kind !== 'pdf' || !doc.fileName) return null;

  const base = path.basename(doc.fileName);
  if (!/^[\w\u4e00-\u9fff\-]+$/.test(base)) return null;

  const filePath = path.join(LEGAL_DIR, `${base}.pdf`);
  if (!filePath.startsWith(LEGAL_DIR)) return null;
  if (!fs.existsSync(filePath)) return null;

  return { filePath, fileName: `${base}.pdf` };
}
