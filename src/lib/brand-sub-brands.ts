import { getBrandInfo } from '@/data/brands';

export const FISHER_BIOREAGENTS_SUB_BRAND = 'Fisher BioReagents';

const SUB_BRAND_ALIASES: Record<string, string[]> = {
  Invariant: ['Invariant', 'invariant'],
};

export function normalizeSubBrandName(name: string): string {
  return name === 'invariant' ? 'Invariant' : name;
}

/** Return true when a brand explicitly declares no sub-brands (`subBrands: []`). */
export function brandDisablesSubBrands(brand: string): boolean {
  const defined = getBrandInfo(brand)?.subBrands;
  return Array.isArray(defined) && defined.length === 0;
}

/**
 * Return false when a sub-brand should be suppressed in catalog filters:
 * - brands configured with `subBrands: []` never expose sub-brands;
 * - self-referential sub-brands matching the parent brand name (case-insensitive)
 *   are suppressed unless explicitly declared in `brands.ts`.
 */
export function isAllowedSubBrand(brand: string, subBrand: string): boolean {
  const trimmed = subBrand.trim();
  if (!trimmed) return false;
  if (brandDisablesSubBrands(brand)) return false;
  const canonicalBrand = brand.trim().toLowerCase();
  if (trimmed.toLowerCase() === canonicalBrand) {
    const defined = getBrandInfo(brand)?.subBrands ?? [];
    return defined.some((sb) => sb.name.trim().toLowerCase() === canonicalBrand);
  }
  return true;
}

/** Merge DB sub-brand counts with canonical order from brands.ts (in-stock only). */
export function mergeBrandSubBrands(
  brand: string,
  dbSubBrands: { name: string; count: number }[],
): { name: string; count: number }[] {
  if (brandDisablesSubBrands(brand)) return [];
  const canonical = getBrandInfo(brand)?.subBrands?.map((sb) => sb.name) ?? [];
  const countByName = new Map<string, number>();

  for (const { name, count } of dbSubBrands) {
    const normalized = normalizeSubBrandName(name);
    if (!isAllowedSubBrand(brand, normalized)) continue;
    countByName.set(normalized, (countByName.get(normalized) ?? 0) + count);
  }

  const merged: { name: string; count: number }[] = [];
  const seen = new Set<string>();

  for (const name of canonical) {
    const count = countByName.get(name) ?? 0;
    if (count > 0) {
      merged.push({ name, count });
      seen.add(name);
    }
  }

  for (const [name, count] of countByName) {
    if (!seen.has(name) && count > 0) {
      merged.push({ name, count });
    }
  }

  return merged;
}

/** Prisma where fragment for sub-brand facet (handles aliases & Fisher BioReagents). */
export function buildSubBrandWhere(subBrand: string): Record<string, unknown> {
  if (subBrand === FISHER_BIOREAGENTS_SUB_BRAND) {
    return {
      OR: [
        { subBrand: FISHER_BIOREAGENTS_SUB_BRAND },
        {
          catalogNumber: { startsWith: 'FB' },
          OR: [{ subBrand: null }, { subBrand: '' }],
        },
      ],
    };
  }

  const canonical = normalizeSubBrandName(subBrand);
  const aliases = Object.hasOwn(SUB_BRAND_ALIASES, canonical) ? SUB_BRAND_ALIASES[canonical] : undefined;
  if (aliases) {
    return { subBrand: { in: aliases } };
  }

  return { subBrand };
}

/**
 * Match Fisher BioReagents products across both catalog shapes:
 * - independent brand (`brand = Fisher BioReagents`)
 * - legacy Thermo Fisher sub-brand (`subBrand = Fisher BioReagents` or FB* under Thermo)
 */
export function buildFisherBioReagentsProductWhere(): Record<string, unknown> {
  return {
    OR: [
      { brand: FISHER_BIOREAGENTS_SUB_BRAND },
      { subBrand: FISHER_BIOREAGENTS_SUB_BRAND },
      {
        catalogNumber: { startsWith: 'FB' },
        brand: { in: ['Thermo Fisher', 'Fisher BioReagents'] },
      },
    ],
  };
}
