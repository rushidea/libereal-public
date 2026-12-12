import { AdjustmentError } from './pricing-adjustment-contract';
import { MAX_PRICE_ADJUSTMENT_CATALOGS, type CatalogPriceItem } from './pricing-adjustment-rules';

type MatchIdentity = Pick<CatalogPriceItem, 'catalogNumber' | 'spec' | 'brand' | 'name'>;

export type SheetMatchDecision = {
  source: MatchIdentity;
  brand?: string;
  spec?: string;
  manuallyResolved: true;
};

function identityKey({ catalogNumber, spec, brand, name }: MatchIdentity) {
  return JSON.stringify([catalogNumber, spec ?? '', brand ?? '', name ?? '']);
}

export function applySheetMatchDecisions(items: CatalogPriceItem[], value: FormDataEntryValue | null) {
  if (value === null) return items;
  const invalid = new AdjustmentError('人工匹配内容无效，请重新核对货号。');
  if (typeof value !== 'string' || Buffer.byteLength(value) > 1024 * 1024) throw invalid;
  let raw: unknown;
  try { raw = JSON.parse(value); } catch { throw invalid; }
  if (!Array.isArray(raw) || raw.length > MAX_PRICE_ADJUSTMENT_CATALOGS) throw invalid;

  const decisions = new Map<string, SheetMatchDecision>();
  for (const decision of raw) {
    const source = decision?.source;
    if (!source || decision.manuallyResolved !== true || typeof source.catalogNumber !== 'string' ||
        [source.brand, source.spec, source.name, decision.brand, decision.spec].some(field => field !== undefined && typeof field !== 'string')) {
      throw invalid;
    }
    const key = identityKey(source);
    if (decisions.has(key)) throw invalid;
    decisions.set(key, decision);
  }
  const applied = new Set<string>();
  const resolved = items.map(item => {
    const key = identityKey(item);
    const decision = decisions.get(key);
    if (!decision) return item;
    applied.add(key);
    return { ...item, brand: decision.brand ?? item.brand, spec: decision.spec ?? item.spec, manuallyResolved: true } as const;
  });
  if (applied.size !== decisions.size) throw new AdjustmentError('人工匹配与当前工作表不一致，请重新核对货号。');
  return resolved;
}
