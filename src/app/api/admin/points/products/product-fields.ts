export const VALID_CATEGORIES = ['tool', 'digital', 'physical'];

export function parseProductInteger(value: unknown): number {
  const number = typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof number === 'number' && Number.isInteger(number) && number <= 2_147_483_647
    ? number
    : NaN;
}

export function parseAndValidateProductMetadata(
  raw: unknown,
): { ok: true; serialized: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, serialized: null };
  }

  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, serialized: null };
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: '规格与扩展信息必须是有效的 JSON 对象' };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: '规格与扩展信息必须是 JSON 对象' };
  }

  const normalized: Record<string, unknown> = { ...(parsed as Record<string, unknown>) };
  if (normalized.variants !== undefined) {
    if (!Array.isArray(normalized.variants)) {
      return { ok: false, error: '规格选项必须是数组' };
    }
    if (normalized.variants.length > 3) {
      return { ok: false, error: '最多支持 3 个规格选项' };
    }
    const cleanVariants: Array<{ name: string; cost: number }> = [];
    for (const item of normalized.variants) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return { ok: false, error: '规格选项格式无效' };
      }
      const record = item as Record<string, unknown>;
      const name = typeof record.name === 'string' ? record.name.trim() : '';
      const cost = parseProductInteger(record.cost);
      if (!name) {
        return { ok: false, error: '每个规格都必须填写名称' };
      }
      if (Number.isNaN(cost) || cost <= 0) {
        return { ok: false, error: '每个规格的绿色积分价格必须为正整数' };
      }
      cleanVariants.push({ name, cost });
    }
    normalized.variants = cleanVariants;
  }

  return { ok: true, serialized: JSON.stringify(normalized) };
}
