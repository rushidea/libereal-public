import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  count: vi.fn(),
  createMany: vi.fn(),
  updateMany: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    legalDocument: {
      count: mocks.count,
      createMany: mocks.createMany,
      updateMany: mocks.updateMany,
      upsert: mocks.upsert,
    },
  },
}));

import { LEGAL_DOCUMENT_SEEDS } from '@/data/legal-documents';
import { ensureLegalDocumentsSeeded, validateAcceptedLegalIds } from '@/lib/legal-documents';

describe('validateAcceptedLegalIds', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.count.mockResolvedValue(LEGAL_DOCUMENT_SEEDS.length);
    mocks.createMany.mockResolvedValue({ count: LEGAL_DOCUMENT_SEEDS.length });
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.upsert.mockResolvedValue({ id: 'site-cookies' });
  });

  it('accepts when all required ids are present', () => {
    const result = validateAcceptedLegalIds(['a', 'b'], ['a', 'b']);
    expect(result.ok).toBe(true);
  });

  it('rejects missing ids', () => {
    const result = validateAcceptedLegalIds(['a'], ['a', 'b']);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.missing).toEqual(['b']);
  });

  it('rejects non-array input', () => {
    const result = validateAcceptedLegalIds(null, ['a']);
    expect(result.ok).toBe(false);
  });

  it('keeps compliance versions updated, includes site-cookies, and hides unrevised open-platform contract seed', () => {
    const byId = new Map(LEGAL_DOCUMENT_SEEDS.map((doc) => [doc.id, doc]));
    expect(byId.get('site-privacy')?.version).toBe('2026-12-21');
    expect(byId.get('site-terms')?.version).toBe('2026-12-21');
    expect(byId.get('site-sales-terms')?.version).toBe('2026-12-21');
    expect(byId.get('site-cookies')?.version).toBe('2026-12-21');
    expect(byId.get('site-cookies')?.showOnLegalPage).toBe(true);
    expect(byId.get('site-cookies')?.requireRegister).toBe(false);
    expect(byId.get('site-cookies')?.requireCheckout).toBe(false);
    expect(byId.get('customer-purchase')?.version).toBe('2026-12-21');
    expect(byId.get('customer-purchase')?.requireCheckout).toBe(true);

    const supplierDoc = byId.get('supplier-agreement');
    expect(supplierDoc?.published).toBe(true);
    expect(supplierDoc?.showOnOpenPlatform).toBe(true);

    const openPlatformDoc = byId.get('open-platform');
    expect(openPlatformDoc?.published).toBe(false);
    expect(openPlatformDoc?.showOnLegalPage).toBe(false);
    expect(openPlatformDoc?.showOnOpenPlatform).toBe(false);
  });

  it('syncs legacy legal document versions and upserts site-cookies idempotently when rows already exist', async () => {
    await ensureLegalDocumentsSeeded();
    await ensureLegalDocumentsSeeded();

    expect(mocks.createMany).not.toHaveBeenCalled();
    expect(mocks.updateMany).toHaveBeenCalledTimes(6);
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['site-privacy', 'site-terms', 'site-sales-terms'] },
        version: { in: ['2025-01-01', '2026-07-17', '2026-07-17.2', '2026-07-17.3', '2026-12-17'] },
      },
      data: { version: '2026-12-21' },
    });
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'site-terms',
        description: '使用 libereal 网站服务的基本规则与责任边界。',
      },
      data: { description: '使用 LIBEREAL 网站服务的基本规则与责任边界。' },
    });
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'distribution',
        description: 'libereal 作为供货方与下游经销商合作。',
      },
      data: { description: 'LIBEREAL 作为供货方与下游经销商合作。' },
    });
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: 'supplier-agreement', showOnOpenPlatform: false },
      data: { showOnOpenPlatform: true },
    });
    expect(mocks.updateMany).toHaveBeenCalledWith({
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
    });
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'site-cookies' },
      update: {},
    }));
  });
});
