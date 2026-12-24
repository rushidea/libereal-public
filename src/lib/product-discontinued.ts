export interface DiscontinuedAttributeLike {
  key?: string | null;
  value?: string | null;
}

export interface ProductDiscontinuedInfo {
  isDiscontinued: boolean;
  replacementCatalogNumber: string | null;
}

export interface ProductDiscontinuedNotice {
  isDiscontinued: boolean;
  replacementCatalogNumber: string | null;
  replacementProduct: {
    id: string;
    catalogNumber: string;
    name: string;
    href: string;
  } | null;
}

const DISCONTINUED_VALUES = new Set(['discontinued', 'delisted', '已下架', '已停产', '停产']);

export function getProductDiscontinuedInfo(
  attributes?: readonly DiscontinuedAttributeLike[] | null,
): ProductDiscontinuedInfo {
  if (!attributes?.length) {
    return { isDiscontinued: false, replacementCatalogNumber: null };
  }

  let isDiscontinued = false;
  let replacementCatalogNumber: string | null = null;

  for (const attr of attributes) {
    const key = (attr.key ?? '').trim().toLowerCase();
    const rawValue = (attr.value ?? '').trim();
    if (!key || !rawValue) continue;

    if (key === 'product_status' && DISCONTINUED_VALUES.has(rawValue.toLowerCase())) {
      isDiscontinued = true;
    } else if (key === 'replacement_catalog_number' && !replacementCatalogNumber) {
      replacementCatalogNumber = rawValue;
    }
  }

  return { isDiscontinued, replacementCatalogNumber };
}
