export interface PriceTraceKeyRing {
  currentVersion: number;
  keys: ReadonlyMap<number, Buffer>;
}

export type PriceTraceLatticeMode = 'off' | 'blue-only' | 'camera-robust';
export type PriceTraceDayTone = 'cool-mint' | 'cool-ice' | 'legacy-yellow';

export interface PriceTraceLatticeConfig {
  mode: PriceTraceLatticeMode;
  deltaB: number;
  deltaY: number;
  cellPx: number;
  dayTone: PriceTraceDayTone;
  dayDeltaR: number;
  dayDeltaG: number;
  dayDeltaB: number;
}

const MIN_SECRET_LENGTH = 16;

export function isPriceTraceEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.PRICE_TRACE_ENABLED?.trim().toLowerCase() === 'true';
}

export function shouldIncludeAdminPriceTrace(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.PRICE_TRACE_INCLUDE_ADMIN?.trim().toLowerCase() === 'true';
}

export function getPriceTraceReuseWindowMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.PRICE_TRACE_REUSE_WINDOW_MINUTES ?? '60');
  const minutes = Number.isFinite(raw) ? Math.min(1440, Math.max(1, Math.floor(raw))) : 60;
  return minutes * 60 * 1000;
}

export function getPriceTraceBlueDeltaB(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.PRICE_TRACE_BLUE_DELTA_B ?? '8');
  if (!Number.isFinite(raw)) return 8;
  return Math.min(20, Math.max(0, Math.round(raw)));
}

export function getPriceTraceAnchorMode(env: NodeJS.ProcessEnv = process.env): 'local' | 'opentimestamps' {
  return env.PRICE_TRACE_ANCHOR_MODE?.trim().toLowerCase() === 'opentimestamps'
    ? 'opentimestamps'
    : 'local';
}

export function getPriceTraceLatticeMode(env: NodeJS.ProcessEnv = process.env): PriceTraceLatticeMode {
  const raw = env.PRICE_TRACE_LATTICE_MODE?.trim().toLowerCase();
  if (raw === 'off') return 'off';
  if (raw === 'blue-only') return 'blue-only';
  return 'camera-robust';
}

export function getPriceTraceLatticeDeltaB(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.PRICE_TRACE_LATTICE_DELTA_B ?? '12');
  if (!Number.isFinite(raw)) return 12;
  return Math.min(24, Math.max(0, Math.round(raw)));
}

export function getPriceTraceLatticeDeltaY(env: NodeJS.ProcessEnv = process.env): number {
  if (getPriceTraceLatticeMode(env) !== 'camera-robust') return 0;
  const raw = Number(env.PRICE_TRACE_LATTICE_DELTA_Y ?? '2');
  if (!Number.isFinite(raw)) return 2;
  return Math.min(6, Math.max(0, Math.round(raw)));
}

export function getPriceTraceLatticeCellPx(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.PRICE_TRACE_LATTICE_CELL_PX ?? '12');
  if (!Number.isFinite(raw)) return 12;
  return Math.min(20, Math.max(8, Math.round(raw)));
}

export function getPriceTraceLatticeDayTone(env: NodeJS.ProcessEnv = process.env): PriceTraceDayTone {
  const raw = env.PRICE_TRACE_LATTICE_DAY_TONE?.trim().toLowerCase();
  if (raw === 'cool-ice') return 'cool-ice';
  if (raw === 'legacy-yellow') return 'legacy-yellow';
  return 'cool-mint';
}

function clampDayDeltaOverride(rawValue: string | undefined, fallback: number): number {
  if (rawValue === undefined || rawValue.trim() === '') return fallback;
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(16, Math.max(0, Math.round(parsed)));
}

export function getPriceTraceLatticeDayDeltas(
  env: NodeJS.ProcessEnv = process.env,
): { dayDeltaR: number; dayDeltaG: number; dayDeltaB: number } {
  const tone = getPriceTraceLatticeDayTone(env);
  let baseR = 6;
  let baseG = 2;
  let baseB = 0;

  if (tone === 'cool-ice') {
    baseR = 5;
    baseG = 3;
    baseB = 0;
  } else if (tone === 'legacy-yellow') {
    const dy = getPriceTraceLatticeDeltaY(env);
    const db = getPriceTraceLatticeDeltaB(env);
    baseR = dy;
    baseG = dy;
    baseB = dy + db;
  }

  return {
    dayDeltaR: clampDayDeltaOverride(env.PRICE_TRACE_LATTICE_DAY_DELTA_R, baseR),
    dayDeltaG: clampDayDeltaOverride(env.PRICE_TRACE_LATTICE_DAY_DELTA_G, baseG),
    dayDeltaB: clampDayDeltaOverride(env.PRICE_TRACE_LATTICE_DAY_DELTA_B, baseB),
  };
}

export function getPriceTraceLatticeConfig(
  env: NodeJS.ProcessEnv = process.env,
): PriceTraceLatticeConfig {
  const dayTone = getPriceTraceLatticeDayTone(env);
  const { dayDeltaR, dayDeltaG, dayDeltaB } = getPriceTraceLatticeDayDeltas(env);
  return {
    mode: getPriceTraceLatticeMode(env),
    deltaB: getPriceTraceLatticeDeltaB(env),
    deltaY: getPriceTraceLatticeDeltaY(env),
    cellPx: getPriceTraceLatticeCellPx(env),
    dayTone,
    dayDeltaR,
    dayDeltaG,
    dayDeltaB,
  };
}

function decodeSecretKey(rawValue: string): Buffer | null {
  const trimmed = rawValue.trim();
  if (trimmed.length < MIN_SECRET_LENGTH) return null;
  if (trimmed.startsWith('base64:')) {
    const buf = Buffer.from(trimmed.slice(7), 'base64');
    return buf.length >= MIN_SECRET_LENGTH ? buf : null;
  }
  if (trimmed.startsWith('hex:')) {
    const buf = Buffer.from(trimmed.slice(4), 'hex');
    return buf.length >= MIN_SECRET_LENGTH ? buf : null;
  }
  return Buffer.from(trimmed, 'utf8');
}

/**
 * Loads versioned HMAC keys (`PRICE_TRACE_HMAC_KEY_V1`, etc.).
 * Fails closed (`null`) when missing or too short — never falls back to AUTH_SECRET.
 */
export function loadPriceTraceKeyRing(env: NodeJS.ProcessEnv = process.env): PriceTraceKeyRing | null {
  const currentVersion = Number(env.PRICE_TRACE_HMAC_KEY_CURRENT ?? '1');
  if (!Number.isInteger(currentVersion) || currentVersion < 1) {
    return null;
  }

  const keys = new Map<number, Buffer>();
  for (const [name, value] of Object.entries(env)) {
    const match = /^PRICE_TRACE_HMAC_KEY_V(\d+)$/.exec(name);
    if (!match || !value) continue;
    const version = Number(match[1]);
    if (!Number.isInteger(version) || version < 1) continue;
    const decoded = decodeSecretKey(value);
    if (decoded) {
      keys.set(version, decoded);
    }
  }

  if (!keys.has(currentVersion)) {
    return null;
  }

  return { currentVersion, keys };
}
