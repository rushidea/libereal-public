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

const FILL_TO_VOLUME_RE =
  /(定容至|补足至|加\s*(?:dd|超纯|去离子|蒸馏|无菌|1×\s*)?(?:H₂O|H2O|PBS|去离子水|超纯水|蒸馏水|水)\s*至|总体积(?:\s*为)?)\s*(\d+(?:\.\d+)?)\s*(L|mL|ml)/i;

const PREP_VOLUME_RE =
  /(?:定容至|补足至|加\s*(?:dd|超纯|去离子|蒸馏|无菌|1×\s*)?(?:H₂O|H2O|PBS|去离子水|超纯水|蒸馏水|水)\s*至|配制(?:\s*终体积)?(?:\s*为)?|终体积(?:\s*为)?)\s*(\d+(?:\.\d+)?)\s*(L|mL|ml)/i;

const PURE_VOLUME_RE = /^(\d+(?:\.\d+)?)\s*(L|mL|ml)$/i;

const SOLVENT_NAME_RE = /(?:ddH₂O|ddH2O|H₂O|H2O|去离子水|超纯水|蒸馏水|双蒸水|灭菌水|无核酸酶水|RNase-free\s*水|^水$|\bPBS\b)/i;

const SCALABLE_UNIT_RE = /^(?:kg|mg|μg|ug|ng|g|mL|ml|μL|uL|nL|L|mmol|μmol|nmol|mol|片|包|支|粒|滴)(?=$|[\s(（,，/·])/i;

const LEADING_RANGE_RE = /^(\d+(?:\.\d+)?)(\s*[–—-]\s*)(\d+(?:\.\d+)?)(\s*)(.+)$/;
const LEADING_SINGLE_RE = /^(\d+(?:\.\d+)?)(\s*)(.+)$/;

const NON_SCALABLE_NOTE_RE = /^(?:调|调节|微调|临用前|适量|按需|按目标|少量|约\s*\d+\s*g（分次)/;

const PRE_DISSOLVE_VOLUME_RE = /(先溶(?:解于)?\s*)(\d+(?:\.\d+)?)\s*(L|mL|ml)/i;

function toMl(value: number, unit: string): number {
  return unit.toUpperCase() === 'L' ? value * 1000 : value;
}

function roundCompact(num: number): number {
  return Math.round(num * 10000) / 10000;
}

function formatCompactNumber(num: number): string {
  const rounded = roundCompact(num);
  return Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(4).replace(/\.?0+$/, '');
}

function formatVolumeMl(ml: number): string {
  const rounded = roundCompact(ml);
  if (rounded >= 1000 && rounded % 1000 === 0) {
    return `${rounded / 1000} L`;
  }
  return `${formatCompactNumber(rounded)} mL`;
}

/**
 * Detects the base final preparation volume (in mL) from buffer component entries
 * and optional preparation steps (e.g. "定容至 1 L", "补足至 500 mL", "100 mL").
 * Returns null if no unambiguous base volume is detected.
 */
export function detectBufferBaseVolumeMl(
  components: readonly { name: string; amount: string }[],
  preparation?: readonly string[],
): number | null {
  for (const comp of components) {
    const match = comp.amount.match(FILL_TO_VOLUME_RE);
    if (match) {
      const value = Number(match[2]);
      if (Number.isFinite(value) && value > 0) {
        return toMl(value, match[3]);
      }
    }
  }

  if (preparation) {
    for (const step of preparation) {
      const match = step.match(PREP_VOLUME_RE);
      if (match) {
        const value = Number(match[1]);
        if (Number.isFinite(value) && value > 0) {
          return toMl(value, match[2]);
        }
      }
    }
  }

  for (const comp of components) {
    if (!SOLVENT_NAME_RE.test(comp.name.trim())) continue;
    const match = comp.amount.trim().match(PURE_VOLUME_RE);
    if (match) {
      const value = Number(match[1]);
      if (Number.isFinite(value) && value > 0) {
        return toMl(value, match[2]);
      }
    }
  }

  return null;
}

/**
 * Scales a buffer component amount by both concentration multiplier (e.g. 1×/10×/50×)
 * and target final volume in mL relative to baseVolumeMl.
 * Fill-to-volume instructions (e.g. "定容至 1 L", "加 ddH₂O 至 1000 mL") replace the
 * target volume directly without multiplying by concentrationMultiplier.
 */
export function scaleBufferAmountForVolume(
  baseAmount: string,
  concentrationMultiplier: number,
  targetVolumeMl: number,
  baseVolumeMl: number | null,
): string {
  if (
    !Number.isFinite(concentrationMultiplier) ||
    concentrationMultiplier <= 0 ||
    !Number.isFinite(targetVolumeMl) ||
    targetVolumeMl <= 0
  ) {
    return baseAmount;
  }

  const trimmed = baseAmount.trim();
  if (!trimmed || NON_SCALABLE_NOTE_RE.test(trimmed)) {
    return baseAmount;
  }

  const hasValidBaseVol = baseVolumeMl !== null && Number.isFinite(baseVolumeMl) && baseVolumeMl > 0;
  const volFactor = hasValidBaseVol ? targetVolumeMl / baseVolumeMl : 1;

  if (concentrationMultiplier === 1 && (!hasValidBaseVol || Math.abs(volFactor - 1) < 1e-9)) {
    return baseAmount;
  }

  // Handle fill-to-volume instructions (e.g. "定容至 1 L", "先溶 800 mL，再以 1× PBS 定容至 1 L")
  if (FILL_TO_VOLUME_RE.test(trimmed)) {
    if (!hasValidBaseVol) {
      return baseAmount;
    }
    let updated = trimmed.replace(
      FILL_TO_VOLUME_RE,
      (_, prefix: string) => `${prefix} ${formatVolumeMl(targetVolumeMl)}`,
    );
    updated = updated.replace(PRE_DISSOLVE_VOLUME_RE, (_, prefix: string, numStr: string, unit: string) => {
      const preMl = toMl(Number(numStr), unit);
      return `${prefix}${formatVolumeMl(preMl * volFactor)}`;
    });
    // Also scale a leading numeric volume if present (e.g. "450 mL (总体积 1 L)")
    const leadingMatch = updated.match(LEADING_SINGLE_RE);
    if (leadingMatch && SCALABLE_UNIT_RE.test(leadingMatch[3])) {
      const baseNum = Number(leadingMatch[1]);
      if (Number.isFinite(baseNum)) {
        const scaled = formatCompactNumber(baseNum * volFactor);
        updated = `${scaled}${leadingMatch[2]}${leadingMatch[3]}`;
      }
    }
    return updated;
  }

  const factor = concentrationMultiplier * volFactor;

  // Handle numeric ranges with physical units (e.g. "0.5–1 mL (0.05%–0.1%)")
  const rangeMatch = trimmed.match(LEADING_RANGE_RE);
  if (rangeMatch && SCALABLE_UNIT_RE.test(rangeMatch[5])) {
    const low = Number(rangeMatch[1]);
    const high = Number(rangeMatch[3]);
    if (Number.isFinite(low) && Number.isFinite(high)) {
      return `${formatCompactNumber(low * factor)}${rangeMatch[2]}${formatCompactNumber(high * factor)}${rangeMatch[4]}${rangeMatch[5]}`;
    }
  }

  // Handle single leading numeric quantities with physical units (e.g. "8 g", "0.272 g", "6.25 mL (62.5 mM)")
  const singleMatch = trimmed.match(LEADING_SINGLE_RE);
  if (singleMatch && SCALABLE_UNIT_RE.test(singleMatch[3])) {
    const baseNum = Number(singleMatch[1]);
    if (Number.isFinite(baseNum)) {
      return `${formatCompactNumber(baseNum * factor)}${singleMatch[2]}${singleMatch[3]}`;
    }
  }

  return baseAmount;
}
