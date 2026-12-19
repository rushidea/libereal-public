/**
 * Camera-robust 2D error-correcting blind watermark codec (isomorphic Browser & Node).
 *
 * Encodes a 6-char Crockford Base32 `masterCode` (30 bits):
 *  - +10-bit CRC-10 checksum (polynomial 0x233, init 0x155) -> 40 bits
 *  - Split into 10 nibbles -> each nibble encoded via biorthogonal RM(1,3) [8,4,4] -> 80 symbols (+1/-1)
 *  - Deterministically interleaved across 80 data cells of a 10x10 grid
 *  - Framed by a 20-cell zero-mean asymmetric L-shaped pilot for rotation, shift, and polarity lock
 */

import { CROCKFORD_ALPHABET, isValidMasterCode6, normalizeCrockfordInput } from './codec';

export const LATTICE_GRID_SIZE = 10;
export const LATTICE_TOTAL_CELLS = LATTICE_GRID_SIZE * LATTICE_GRID_SIZE;
export const LATTICE_DEFAULT_CELL_PX = 12;

const CROCKFORD_INDEX: ReadonlyMap<string, number> = new Map(
  [...CROCKFORD_ALPHABET].map((ch, idx) => [ch, idx]),
);

// Asymmetric, zero-mean (10x +1, 10x -1) 20-cell L-shaped pilot frame (peak 20 vs max sidelobe 6).
const PILOT_ROW0 = [1, 1, 1, -1, 1, -1, 1, 1, -1, -1] as const;
const PILOT_COL0_R1_TO_9 = [-1, -1, 1, -1, -1, -1, -1, 1, 1] as const;

export interface PilotCell {
  r: number;
  c: number;
  val: 1 | -1;
}

export const LATTICE_PILOT_CELLS: readonly PilotCell[] = (() => {
  const list: PilotCell[] = [];
  for (let c = 0; c < LATTICE_GRID_SIZE; c += 1) {
    list.push({ r: 0, c, val: PILOT_ROW0[c] });
  }
  for (let r = 1; r < LATTICE_GRID_SIZE; r += 1) {
    list.push({ r, c: 0, val: PILOT_COL0_R1_TO_9[r - 1] });
  }
  list.push({ r: 1, c: 1, val: 1 });
  return list;
})();

const PILOT_MASK = new Uint8Array(LATTICE_TOTAL_CELLS);
for (const cell of LATTICE_PILOT_CELLS) {
  PILOT_MASK[cell.r * LATTICE_GRID_SIZE + cell.c] = 1;
}

export const LATTICE_DATA_CELL_INDICES: readonly number[] = (() => {
  const indices: number[] = [];
  for (let i = 0; i < LATTICE_TOTAL_CELLS; i += 1) {
    if (!PILOT_MASK[i]) indices.push(i);
  }
  return indices;
})();

// Bijective affine interleaver across the 80 data cells (gcd(29, 80) = 1).
function logicalToPhysicalCellIndex(logicalIdx: number): number {
  const dataPos = (logicalIdx * 29 + 13) % 80;
  return LATTICE_DATA_CELL_INDICES[dataPos];
}

// First-order Reed-Muller / extended Hamming [8, 4, 4] biorthogonal basis
const RM_V0 = [1, 1, 1, 1, 1, 1, 1, 1] as const;
const RM_V1 = [0, 1, 0, 1, 0, 1, 0, 1] as const;
const RM_V2 = [0, 0, 1, 1, 0, 0, 1, 1] as const;
const RM_V3 = [0, 0, 0, 0, 1, 1, 1, 1] as const;

const RM13_TABLE: readonly Int8Array[] = Array.from({ length: 16 }, (_, nibble) => {
  const b0 = (nibble >> 3) & 1;
  const b1 = (nibble >> 2) & 1;
  const b2 = (nibble >> 1) & 1;
  const b3 = nibble & 1;
  const row = new Int8Array(8);
  for (let j = 0; j < 8; j += 1) {
    const bit = (b0 & RM_V0[j]) ^ (b1 & RM_V1[j]) ^ (b2 & RM_V2[j]) ^ (b3 & RM_V3[j]);
    row[j] = bit === 1 ? -1 : 1;
  }
  return row;
});

export function encodeRm13Nibble(nibble: number): Int8Array {
  const clamped = nibble & 0x0f;
  return RM13_TABLE[clamped];
}

export interface Rm13SoftDecodeResult {
  bestNibble: number;
  secondNibble: number;
  bestScore: number;
  secondScore: number;
  margin: number;
}

export function decodeRm13Soft(soft8: ArrayLike<number>): Rm13SoftDecodeResult {
  let bestNibble = 0;
  let secondNibble = 1;
  let bestScore = -Infinity;
  let secondScore = -Infinity;

  for (let nibble = 0; nibble < 16; nibble += 1) {
    const codeword = RM13_TABLE[nibble];
    let score = 0;
    for (let j = 0; j < 8; j += 1) {
      score += soft8[j] * codeword[j];
    }
    if (score > bestScore) {
      secondScore = bestScore;
      secondNibble = bestNibble;
      bestScore = score;
      bestNibble = nibble;
    } else if (score > secondScore) {
      secondScore = score;
      secondNibble = nibble;
    }
  }

  return {
    bestNibble,
    secondNibble,
    bestScore,
    secondScore,
    margin: bestScore - secondScore,
  };
}

export function packMasterCode30Bits(master6: string): number[] {
  const normalized = normalizeCrockfordInput(master6);
  if (!isValidMasterCode6(normalized)) {
    throw new Error('INVALID_MASTER_CODE_FOR_LATTICE');
  }
  const bits: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    const val = CROCKFORD_INDEX.get(normalized[i])!;
    for (let b = 4; b >= 0; b -= 1) {
      bits.push((val >> b) & 1);
    }
  }
  return bits;
}

export function unpackMasterCode30Bits(bits30: ArrayLike<number>): string {
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    let val = 0;
    for (let b = 0; b < 5; b += 1) {
      val = (val << 1) | (bits30[i * 5 + b] & 1);
    }
    out += CROCKFORD_ALPHABET[val];
  }
  return out;
}

/** 10-bit CRC (generator x^10 + x^9 + x^5 + x^4 + x + 1 -> 0x233, init 0x155) over 30 bits. */
export function computeBitsCrc10(bits30: ArrayLike<number>): number {
  let crc = 0x155;
  for (let i = 0; i < 30; i += 1) {
    const msb = (crc >> 9) & 1;
    crc = (crc << 1) & 0x3ff;
    if (msb ^ (bits30[i] & 1)) {
      crc ^= 0x233;
    }
  }
  return crc & 0x3ff;
}

export function computeMasterCodeCrc10(master6: string): number {
  return computeBitsCrc10(packMasterCode30Bits(master6));
}

export function verifyMasterCode40(bits40: ArrayLike<number>): { valid: boolean; masterCode: string } {
  const expected = computeBitsCrc10(bits40);
  let actual = 0;
  for (let j = 0; j < 10; j += 1) {
    actual = (actual << 1) | (bits40[30 + j] & 1);
  }
  return {
    valid: expected === actual,
    masterCode: unpackMasterCode30Bits(bits40),
  };
}

function nibblesTo40Bits(nibbles10: readonly number[]): number[] {
  const bits: number[] = [];
  for (let n = 0; n < 10; n += 1) {
    const val = nibbles10[n] & 0x0f;
    for (let b = 3; b >= 0; b -= 1) {
      bits.push((val >> b) & 1);
    }
  }
  return bits;
}

export function encodeMasterCodeToLattice(master6: string): Int8Array {
  const bits30 = packMasterCode30Bits(master6);
  const crc10 = computeBitsCrc10(bits30);
  const bits40 = [...bits30];
  for (let j = 9; j >= 0; j -= 1) {
    bits40.push((crc10 >> j) & 1);
  }

  const grid = new Int8Array(LATTICE_TOTAL_CELLS);
  for (const cell of LATTICE_PILOT_CELLS) {
    grid[cell.r * LATTICE_GRID_SIZE + cell.c] = cell.val;
  }

  for (let block = 0; block < 10; block += 1) {
    let nibble = 0;
    for (let b = 0; b < 4; b += 1) {
      nibble = (nibble << 1) | bits40[block * 4 + b];
    }
    const cw = encodeRm13Nibble(nibble);
    for (let j = 0; j < 8; j += 1) {
      const logicalIdx = block * 8 + j;
      grid[logicalToPhysicalCellIndex(logicalIdx)] = cw[j];
    }
  }

  return grid;
}

function rotatedCellCoord(r: number, c: number, rotationQuarter: number): [number, number] {
  const n = LATTICE_GRID_SIZE;
  switch (rotationQuarter & 3) {
    case 1:
      return [n - 1 - c, r];
    case 2:
      return [n - 1 - r, n - 1 - c];
    case 3:
      return [c, n - 1 - r];
    default:
      return [r, c];
  }
}

export interface LatticeDecodedCandidate {
  masterCode: string;
  crcValid: boolean;
  chaseFlips: number;
  confidence: number;
  pilotSnr: number;
  rmSoftMargin: number;
  rotationQuarter: number;
  polarity: 1 | -1;
  shiftR: number;
  shiftC: number;
  channel?: 'chromaB' | 'chromaRG' | 'lumaY' | 'blueOnly';
  angleDeg?: number;
  pitchPx?: number;
}

interface PilotPeak {
  rotationQuarter: number;
  shiftR: number;
  shiftC: number;
  polarity: 1 | -1;
  score: number;
  snr: number;
  aligned: Float64Array;
  amplitude: number;
}

function extractAlignedGrid(
  grid: ArrayLike<number>,
  rotationQuarter: number,
  shiftR: number,
  shiftC: number,
  polarity: 1 | -1,
): { aligned: Float64Array; dcOffset: number; amplitude: number } {
  const aligned = new Float64Array(LATTICE_TOTAL_CELLS);
  const n = LATTICE_GRID_SIZE;

  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      const sr = (r + shiftR) % n;
      const sc = (c + shiftC) % n;
      const [rr, cc] = rotatedCellCoord(sr, sc, rotationQuarter);
      aligned[r * n + c] = grid[rr * n + cc] * polarity;
    }
  }

  let posSum = 0;
  let negSum = 0;
  for (const cell of LATTICE_PILOT_CELLS) {
    const v = aligned[cell.r * n + cell.c];
    if (cell.val === 1) posSum += v;
    else negSum += v;
  }
  const posMean = posSum / 10;
  const negMean = negSum / 10;
  const dcOffset = (posMean + negMean) * 0.5;
  const amplitude = Math.max(1e-4, (posMean - negMean) * 0.5);

  for (let i = 0; i < LATTICE_TOTAL_CELLS; i += 1) {
    aligned[i] = (aligned[i] - dcOffset) / amplitude;
  }

  return { aligned, dcOffset, amplitude };
}

function tryChaseDecodeNibbles(decodedBlocks: Rm13SoftDecodeResult[]): {
  masterCode: string;
  crcValid: boolean;
  flipsUsed: number;
  avgMargin: number;
} {
  const baseNibbles = decodedBlocks.map((b) => b.bestNibble);
  const baseCheck = verifyMasterCode40(nibblesTo40Bits(baseNibbles));
  const avgMargin =
    decodedBlocks.reduce((acc, b) => acc + b.margin, 0) / Math.max(1, decodedBlocks.length);

  if (baseCheck.valid) {
    return { masterCode: baseCheck.masterCode, crcValid: true, flipsUsed: 0, avgMargin };
  }

  // Order blocks from lowest soft margin to highest for bounded Chase list decoding
  const order = decodedBlocks
    .map((block, index) => ({ index, margin: block.margin }))
    .sort((a, b) => a.margin - b.margin)
    .map((item) => item.index);

  // 1-nibble flips across all 10 blocks
  for (const idx of order) {
    const trial = [...baseNibbles];
    trial[idx] = decodedBlocks[idx].secondNibble;
    const check = verifyMasterCode40(nibblesTo40Bits(trial));
    if (check.valid) {
      return { masterCode: check.masterCode, crcValid: true, flipsUsed: 1, avgMargin };
    }
  }

  // 2-nibble flips among the 3 lowest-margin blocks
  const weakest = order.slice(0, 3);
  for (let a = 0; a < weakest.length; a += 1) {
    for (let b = a + 1; b < weakest.length; b += 1) {
      const trial = [...baseNibbles];
      trial[weakest[a]] = decodedBlocks[weakest[a]].secondNibble;
      trial[weakest[b]] = decodedBlocks[weakest[b]].secondNibble;
      const check = verifyMasterCode40(nibblesTo40Bits(trial));
      if (check.valid) {
        return { masterCode: check.masterCode, crcValid: true, flipsUsed: 2, avgMargin };
      }
    }
  }

  return { masterCode: baseCheck.masterCode, crcValid: false, flipsUsed: 0, avgMargin };
}

export function decodeSoftLatticeGrid(grid10x10: ArrayLike<number>): LatticeDecodedCandidate[] {
  if (grid10x10.length !== LATTICE_TOTAL_CELLS) {
    throw new Error('INVALID_LATTICE_GRID_SIZE');
  }

  const n = LATTICE_GRID_SIZE;
  const unsignedScores = new Float64Array(4 * n * n);
  const signedTransforms: Array<{
    q: number;
    sr: number;
    sc: number;
    polarity: 1 | -1;
    score: number;
  }> = [];

  let tIdx = 0;
  for (let q = 0; q < 4; q += 1) {
    for (let sr = 0; sr < n; sr += 1) {
      for (let sc = 0; sc < n; sc += 1) {
        let dot = 0;
        for (const cell of LATTICE_PILOT_CELLS) {
          const srcR = (cell.r + sr) % n;
          const srcC = (cell.c + sc) % n;
          const [rr, cc] = rotatedCellCoord(srcR, srcC, q);
          dot += grid10x10[rr * n + cc] * cell.val;
        }
        const absDot = Math.abs(dot);
        unsignedScores[tIdx] = absDot;
        tIdx += 1;
        signedTransforms.push({
          q,
          sr,
          sc,
          polarity: dot >= 0 ? 1 : -1,
          score: absDot,
        });
      }
    }
  }

  let mean = 0;
  for (let i = 0; i < unsignedScores.length; i += 1) mean += unsignedScores[i];
  mean /= unsignedScores.length;
  let variance = 0;
  for (let i = 0; i < unsignedScores.length; i += 1) {
    const d = unsignedScores[i] - mean;
    variance += d * d;
  }
  const std = Math.max(1e-6, Math.sqrt(variance / unsignedScores.length));

  signedTransforms.sort((a, b) => b.score - a.score);
  const topPeaks: PilotPeak[] = [];
  for (let i = 0; i < Math.min(4, signedTransforms.length); i += 1) {
    const peak = signedTransforms[i];
    const snr = (peak.score - mean) / std;
    if (snr <= 0.5 && i > 0) continue;
    const { aligned, amplitude } = extractAlignedGrid(
      grid10x10,
      peak.q,
      peak.sr,
      peak.sc,
      peak.polarity,
    );
    topPeaks.push({
      rotationQuarter: peak.q,
      shiftR: peak.sr,
      shiftC: peak.sc,
      polarity: peak.polarity,
      score: peak.score,
      snr,
      aligned,
      amplitude,
    });
  }

  const byMaster = new Map<string, LatticeDecodedCandidate>();

  for (const peak of topPeaks) {
    const blocks: Rm13SoftDecodeResult[] = [];
    const soft8 = new Float64Array(8);
    for (let block = 0; block < 10; block += 1) {
      for (let j = 0; j < 8; j += 1) {
        soft8[j] = peak.aligned[logicalToPhysicalCellIndex(block * 8 + j)];
      }
      blocks.push(decodeRm13Soft(soft8));
    }

    const decoded = tryChaseDecodeNibbles(blocks);
    const snrScore = Math.min(55, Math.max(0, (peak.snr - 1.2) * 14));
    const marginScore = Math.min(30, Math.max(0, decoded.avgMargin * 4.5));
    const crcBonus = decoded.crcValid ? (decoded.flipsUsed === 0 ? 15 : 10) : 0;
    const confidence = Math.round(Math.min(100, Math.max(0, snrScore + marginScore + crcBonus)));

    const candidate: LatticeDecodedCandidate = {
      masterCode: decoded.masterCode,
      crcValid: decoded.crcValid,
      chaseFlips: decoded.flipsUsed,
      confidence,
      pilotSnr: Number(peak.snr.toFixed(2)),
      rmSoftMargin: Number(decoded.avgMargin.toFixed(2)),
      rotationQuarter: peak.rotationQuarter,
      polarity: peak.polarity,
      shiftR: peak.shiftR,
      shiftC: peak.shiftC,
    };

    const existing = byMaster.get(candidate.masterCode);
    const shouldReplace =
      !existing ||
      (candidate.crcValid && !existing.crcValid) ||
      (candidate.crcValid &&
        existing.crcValid &&
        candidate.chaseFlips !== existing.chaseFlips &&
        candidate.chaseFlips < existing.chaseFlips) ||
      (candidate.crcValid === existing.crcValid &&
        (!candidate.crcValid || candidate.chaseFlips === existing.chaseFlips) &&
        (candidate.confidence > existing.confidence ||
          (candidate.confidence === existing.confidence &&
            candidate.pilotSnr > existing.pilotSnr)));
    if (shouldReplace) {
      byMaster.set(candidate.masterCode, candidate);
    }
  }

  return Array.from(byMaster.values()).sort((a, b) => {
    if (a.crcValid !== b.crcValid) return a.crcValid ? -1 : 1;
    if (a.crcValid && b.crcValid && a.chaseFlips !== b.chaseFlips) {
      return a.chaseFlips - b.chaseFlips;
    }
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return b.pilotSnr - a.pilotSnr;
  });
}

export interface LatticeTileRenderOptions {
  isDark: boolean;
  deltaB: number;
  deltaY: number;
  cellPx?: number;
  dayTone?: 'cool-mint' | 'cool-ice' | 'legacy-yellow';
  dayDeltaR?: number;
  dayDeltaG?: number;
  dayDeltaB?: number;
}

/**
 * Renders a smooth raised-cosine 10x10 Gaussian-like lattice RGBA tile
 * (`size = cellPx * 10`) ready for `ImageData` and `mix-blend-mode` overlay.
 */
export function renderLatticeTileRgba(
  master6: string,
  options: LatticeTileRenderOptions,
): { width: number; height: number; data: Uint8ClampedArray } {
  const cellPx = Math.max(6, Math.min(32, Math.round(options.cellPx ?? LATTICE_DEFAULT_CELL_PX)));
  const deltaB = Math.max(0, Math.min(32, options.deltaB));
  const deltaY = Math.max(0, Math.min(12, options.deltaY));
  const size = cellPx * LATTICE_GRID_SIZE;
  const data = new Uint8ClampedArray(size * size * 4);
  const grid = encodeMasterCodeToLattice(master6);

  const hasExplicitDayDelta =
    options.dayDeltaR !== undefined ||
    options.dayDeltaG !== undefined ||
    options.dayDeltaB !== undefined;

  let dayDr = 0;
  let dayDg = 0;
  let dayDb = 0;
  if (!options.isDark) {
    if (deltaB === 0 && deltaY === 0 && !hasExplicitDayDelta) {
      dayDr = 0;
      dayDg = 0;
      dayDb = 0;
    } else if (options.dayTone === 'legacy-yellow') {
      dayDr = Math.max(0, Math.min(24, options.dayDeltaR ?? deltaY));
      dayDg = Math.max(0, Math.min(24, options.dayDeltaG ?? deltaY));
      dayDb = Math.max(0, Math.min(32, options.dayDeltaB ?? deltaY + deltaB));
    } else if (options.dayTone === 'cool-ice') {
      dayDr = Math.max(0, Math.min(24, options.dayDeltaR ?? 5));
      dayDg = Math.max(0, Math.min(24, options.dayDeltaG ?? 3));
      dayDb = Math.max(0, Math.min(24, options.dayDeltaB ?? 0));
    } else {
      dayDr = Math.max(0, Math.min(24, options.dayDeltaR ?? 6));
      dayDg = Math.max(0, Math.min(24, options.dayDeltaG ?? 2));
      dayDb = Math.max(0, Math.min(24, options.dayDeltaB ?? 0));
    }
  }

  // Precompute 1D raised-cosine weights within a cell [0..cellPx-1]
  const weights1D = new Float64Array(cellPx);
  for (let i = 0; i < cellPx; i += 1) {
    const s = Math.sin((Math.PI * (i + 0.5)) / cellPx);
    weights1D[i] = s * s;
  }

  for (let y = 0; y < size; y += 1) {
    const cellR = Math.floor(y / cellPx);
    const wy = weights1D[y % cellPx];
    for (let x = 0; x < size; x += 1) {
      const cellC = Math.floor(x / cellPx);
      const val = grid[cellR * LATTICE_GRID_SIZE + cellC];
      const idx = (y * size + x) * 4;

      if (options.isDark) {
        if (val > 0) {
          const w = wy * weights1D[x % cellPx];
          const dy = Math.round(deltaY * w);
          const db = Math.min(255, Math.round((deltaY + deltaB) * w));
          data[idx] = dy;
          data[idx + 1] = dy;
          data[idx + 2] = db;
        } else {
          data[idx] = 0;
          data[idx + 1] = 0;
          data[idx + 2] = 0;
        }
      } else if (val > 0) {
        const w = wy * weights1D[x % cellPx];
        data[idx] = Math.max(0, 255 - Math.round(dayDr * w));
        data[idx + 1] = Math.max(0, 255 - Math.round(dayDg * w));
        data[idx + 2] = Math.max(0, 255 - Math.round(dayDb * w));
      } else {
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 255;
      }
      data[idx + 3] = 255;
    }
  }

  return { width: size, height: size, data };
}
