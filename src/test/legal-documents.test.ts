import { describe, expect, it } from 'vitest';
import { LEGAL_DOCUMENT_SEEDS } from '@/data/legal-documents';
import { validateAcceptedLegalIds } from '@/lib/legal-documents';

describe('validateAcceptedLegalIds', () => {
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

  it('keeps compliance versions updated and hides unrevised open-platform contract seed', () => {
    const byId = new Map(LEGAL_DOCUMENT_SEEDS.map((doc) => [doc.id, doc]));
    expect(byId.get('site-privacy')?.version).toBe('2026-12-17');
    expect(byId.get('site-terms')?.version).toBe('2026-12-17');
    expect(byId.get('site-sales-terms')?.version).toBe('2026-12-17');

    const supplierDoc = byId.get('supplier-agreement');
    expect(supplierDoc?.published).toBe(true);
    expect(supplierDoc?.showOnOpenPlatform).toBe(true);

    const openPlatformDoc = byId.get('open-platform');
    expect(openPlatformDoc?.published).toBe(false);
    expect(openPlatformDoc?.showOnLegalPage).toBe(false);
    expect(openPlatformDoc?.showOnOpenPlatform).toBe(false);
  });
});
