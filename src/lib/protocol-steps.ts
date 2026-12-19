export type ParsedProtocolSection = {
  title: string | null;
  items: { index: number; text: string }[];
};

export type ParsedProtocolSteps = {
  sections: ParsedProtocolSection[];
  totalSteps: number;
};

const SECTION_HEADING_RE = /^【(.+)】$/;

/**
 * Splits raw protocol steps into optional 【阶段】 sections, drops blank spacer rows,
 * and numbers only actionable steps continuously from 1..N.
 */
export function parseProtocolSteps(rawSteps: readonly string[]): ParsedProtocolSteps {
  const sections: ParsedProtocolSection[] = [];
  let current: ParsedProtocolSection = { title: null, items: [] };
  let totalSteps = 0;

  for (const raw of rawSteps) {
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const headingMatch = trimmed.match(SECTION_HEADING_RE);
    if (headingMatch) {
      if (current.items.length > 0 || current.title !== null) {
        if (current.items.length > 0) {
          sections.push(current);
        }
      }
      current = { title: headingMatch[1].trim(), items: [] };
      continue;
    }

    totalSteps += 1;
    current.items.push({ index: totalSteps, text: trimmed });
  }

  if (current.items.length > 0) {
    sections.push(current);
  }

  return { sections, totalSteps };
}

/**
 * Scales a component amount such as "8 g" or "0.272 g" by multiplier while leaving
 * non-scalable instructions (e.g. "定容至 1 L", "临用前加入") untouched.
 */
export function scaleBufferAmount(baseAmount: string, multiplier: number): string {
  if (!Number.isFinite(multiplier) || multiplier === 1) {
    return baseAmount;
  }

  const trimmed = baseAmount.trim();
  const match = trimmed.match(/^(\d+(?:\.\d+)?)(\s*)(.+)$/);
  if (!match) {
    return baseAmount;
  }

  const baseNum = Number(match[1]);
  if (!Number.isFinite(baseNum)) {
    return baseAmount;
  }

  // Round to 4 decimal places to eliminate IEEE-754 drift (e.g., 0.272 * 10 = 2.72)
  const scaled = Math.round(baseNum * multiplier * 10000) / 10000;
  const formatted = Number.isInteger(scaled)
    ? String(scaled)
    : scaled.toFixed(4).replace(/\.?0+$/, '');

  return `${formatted}${match[2]}${match[3]}`;
}
