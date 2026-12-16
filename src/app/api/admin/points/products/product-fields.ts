export const VALID_CATEGORIES = ['tool', 'digital', 'physical'];

export function parseProductInteger(value: unknown): number {
  const number = typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof number === 'number' && Number.isInteger(number) && number <= 2_147_483_647
    ? number
    : NaN;
}
