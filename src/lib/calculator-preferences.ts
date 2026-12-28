export type CalculatorType =
  | 'dilution'
  | 'buffer'
  | 'mw'
  | 'unit'
  | 'solution'
  | 'elisa'
  | 'serial-dilution'
  | 'centrifuge'
  | 'nucleic-acid'
  | 'pcr-mastermix'
  | 'primer-tools'
  | 'ligation'
  | 'sds-page'
  | 'protein-calc'
  | 'antibody-dilution'
  | 'cell-seeding'
  | 'animal-dosing'
  | 'antibiotics'
  | 'culture-vessels'
  | 'lab-timer';

export type CalculatorGroupId = 'all' | 'solution' | 'molecular' | 'protein' | 'cell' | 'bench';

export const CALCULATOR_GROUPS: readonly { id: Exclude<CalculatorGroupId, 'all'>; label: string }[] = [
  { id: 'solution', label: '溶液与离心' },
  { id: 'molecular', label: '分子与核酸' },
  { id: 'protein', label: '蛋白与免疫' },
  { id: 'cell', label: '细胞与体内' },
  { id: 'bench', label: '速查与计时' },
];

export const DEFAULT_CALCULATOR_ORDER: readonly CalculatorType[] = [
  // 溶液与离心
  'dilution',
  'serial-dilution',
  'centrifuge',
  'solution',
  'buffer',
  'mw',
  'unit',
  // 分子与核酸
  'nucleic-acid',
  'pcr-mastermix',
  'primer-tools',
  'ligation',
  // 蛋白与免疫
  'sds-page',
  'protein-calc',
  'antibody-dilution',
  'elisa',
  // 细胞与体内
  'cell-seeding',
  'animal-dosing',
  // 速查与计时
  'antibiotics',
  'culture-vessels',
  'lab-timer',
];

const CALCULATOR_TYPE_SET = new Set<string>(DEFAULT_CALCULATOR_ORDER);
const CALCULATOR_GROUP_SET = new Set<string>([
  'all',
  ...CALCULATOR_GROUPS.map((group) => group.id),
]);

export const CALCULATOR_PREFERENCES_STORAGE_KEY = 'libereal_calculator_prefs_v1';
export const MAX_CALCULATOR_SCROLL_Y = 10000;

export type CalculatorPreferences = {
  order: CalculatorType[];
  lastUsed: CalculatorType | null;
  lastGroup: CalculatorGroupId;
  lastScrollY: number | null;
  updatedAt: string | null;
};

export function isCalculatorType(value: unknown): value is CalculatorType {
  return typeof value === 'string' && CALCULATOR_TYPE_SET.has(value);
}

export function isCalculatorGroupId(value: unknown): value is CalculatorGroupId {
  return typeof value === 'string' && CALCULATOR_GROUP_SET.has(value);
}

export function normalizeCalculatorOrder(rawOrder: unknown): CalculatorType[] {
  const result: CalculatorType[] = [];
  const seen = new Set<CalculatorType>();

  if (Array.isArray(rawOrder)) {
    for (const item of rawOrder) {
      if (isCalculatorType(item) && !seen.has(item)) {
        seen.add(item);
        result.push(item);
      }
    }
  }

  for (const type of DEFAULT_CALCULATOR_ORDER) {
    if (!seen.has(type)) {
      seen.add(type);
      result.push(type);
    }
  }

  return result;
}

export function isCustomCalculatorOrder(order: readonly CalculatorType[]): boolean {
  const normalized = normalizeCalculatorOrder(order);
  return normalized.some((type, index) => type !== DEFAULT_CALCULATOR_ORDER[index]);
}

export function reorderCalculatorList(
  order: readonly CalculatorType[],
  fromType: CalculatorType,
  toType: CalculatorType,
): CalculatorType[] {
  const normalized = normalizeCalculatorOrder(order);
  if (fromType === toType) return normalized;

  const fromIndex = normalized.indexOf(fromType);
  const toIndex = normalized.indexOf(toType);
  if (fromIndex < 0 || toIndex < 0) return normalized;

  const next = [...normalized];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function moveCalculatorInOrder(
  order: readonly CalculatorType[],
  type: CalculatorType,
  direction: 'up' | 'down' | 'top',
): CalculatorType[] {
  const normalized = normalizeCalculatorOrder(order);
  const index = normalized.indexOf(type);
  if (index < 0) return normalized;

  if (direction === 'top') {
    if (index === 0) return normalized;
    const next = [...normalized];
    const [moved] = next.splice(index, 1);
    next.unshift(moved);
    return next;
  }

  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= normalized.length) return normalized;

  const next = [...normalized];
  [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
  return next;
}

export function clampCalculatorScrollY(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  if (rounded < 0) return 0;
  if (rounded > MAX_CALCULATOR_SCROLL_Y) return MAX_CALCULATOR_SCROLL_Y;
  return rounded;
}

export function createDefaultCalculatorPreferences(): CalculatorPreferences {
  return {
    order: [...DEFAULT_CALCULATOR_ORDER],
    lastUsed: null,
    lastGroup: 'all',
    lastScrollY: null,
    updatedAt: null,
  };
}

export function sanitizeCalculatorPreferences(raw: unknown): CalculatorPreferences {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createDefaultCalculatorPreferences();
  }

  const obj = raw as Record<string, unknown>;
  return {
    order: normalizeCalculatorOrder(obj.order),
    lastUsed: isCalculatorType(obj.lastUsed) ? obj.lastUsed : null,
    lastGroup: isCalculatorGroupId(obj.lastGroup) ? obj.lastGroup : 'all',
    lastScrollY: clampCalculatorScrollY(obj.lastScrollY),
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt.trim() ? obj.updatedAt : null,
  };
}

export function readLocalCalculatorPreferences(): CalculatorPreferences | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CALCULATOR_PREFERENCES_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return sanitizeCalculatorPreferences(parsed);
  } catch {
    return null;
  }
}

export function writeLocalCalculatorPreferences(prefs: CalculatorPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CALCULATOR_PREFERENCES_STORAGE_KEY,
      JSON.stringify(sanitizeCalculatorPreferences(prefs)),
    );
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}
