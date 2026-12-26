const AVOGADRO = 6.02214076e23;

/* -------------------------------------------------------------------------- */
/* 1. Centrifuge RPM <-> RCF (x g)                                            */
/* -------------------------------------------------------------------------- */

export interface RotorPreset {
  id: string;
  label: string;
  radiusCm: number;
  note: string;
}

export const ROTOR_PRESETS: readonly RotorPreset[] = [
  { id: 'micro-1.5', label: '台式微量转子 (1.5/2 mL)', radiusCm: 8.4, note: '常见迷你/高速微量离心机' },
  { id: 'micro-large', label: '冷冻微量转子 (24×1.5 mL)', radiusCm: 9.5, note: 'Eppendorf 5424R/5430R 级' },
  { id: 'plate-swing', label: '微孔板水平转子', radiusCm: 11.8, note: '96/384 孔板离心常见半径' },
  { id: 'conical-swing', label: '15/50 mL 水平转子', radiusCm: 16.5, note: '常见台式多用途离心机' },
  { id: 'conical-fixed', label: '15/50 mL 定角转子', radiusCm: 11.2, note: '高速离心固定角转子' },
];

export function rpmToRcf(rpm: number, radiusCm: number): number {
  if (!Number.isFinite(rpm) || !Number.isFinite(radiusCm) || rpm < 0 || radiusCm <= 0) return 0;
  return 1.118e-5 * radiusCm * rpm * rpm;
}

export function rcfToRpm(rcf: number, radiusCm: number): number {
  if (!Number.isFinite(rcf) || !Number.isFinite(radiusCm) || rcf < 0 || radiusCm <= 0) return 0;
  return Math.sqrt(rcf / (1.118e-5 * radiusCm));
}

/* -------------------------------------------------------------------------- */
/* 2. Serial Dilution Planner                                                 */
/* -------------------------------------------------------------------------- */

export interface SerialDilutionInput {
  startConc: number;
  factor: number;
  steps: number;
  finalVolumeUl: number;
  replicates: number;
  overagePct: number;
}

export interface SerialDilutionStep {
  step: number;
  label: string;
  targetConc: number;
  prepareTotalUl: number;
  transferUl: number;
  diluentUl: number;
}

export interface SerialDilutionResult {
  rows: SerialDilutionStep[];
  totalDiluentUl: number;
  stockNeededUl: number;
}

export function computeSerialDilution(input: SerialDilutionInput): SerialDilutionResult {
  const { startConc, factor, steps, finalVolumeUl, replicates, overagePct } = input;
  if (
    startConc <= 0 ||
    factor <= 1 ||
    steps < 1 ||
    steps > 24 ||
    finalVolumeUl <= 0 ||
    replicates < 1 ||
    overagePct < 0
  ) {
    return { rows: [], totalDiluentUl: 0, stockNeededUl: 0 };
  }

  const mult = 1 + overagePct / 100;
  const wellNeedUl = finalVolumeUl * replicates * mult;
  const rows: SerialDilutionStep[] = [];

  for (let i = 0; i < steps; i += 1) {
    const targetConc = startConc / Math.pow(factor, i);
    const isLast = i === steps - 1;
    // Every step except the last must keep enough extra volume to transfer into the next tube.
    const nextTransferUl = isLast ? 0 : wellNeedUl / (factor - 1);
    const prepareTotalUl = wellNeedUl + nextTransferUl;
    const transferUl = i === 0 ? prepareTotalUl : prepareTotalUl / factor;
    const diluentUl = i === 0 ? 0 : prepareTotalUl - transferUl;

    rows.push({
      step: i + 1,
      label: i === 0 ? 'S1（起始高浓）' : `S${i + 1}`,
      targetConc,
      prepareTotalUl,
      transferUl,
      diluentUl,
    });
  }

  const totalDiluentUl = rows.reduce((sum, r) => sum + r.diluentUl, 0);
  const stockNeededUl = rows[0]?.prepareTotalUl ?? 0;

  return { rows, totalDiluentUl, stockNeededUl };
}

/* -------------------------------------------------------------------------- */
/* 3. Hemocytometer Cell Counting & Plate Seeding                             */
/* -------------------------------------------------------------------------- */

export interface HemocytometerInput {
  counts: number[];
  deadCounts?: number[];
  dilutionFactor: number;
  totalVolumeMl: number;
}

export interface HemocytometerResult {
  validSquares: number;
  avgLivePerSquare: number;
  liveCellsPerMl: number;
  totalLiveCells: number;
  viabilityPct: number | null;
}

export function computeHemocytometer(input: HemocytometerInput): HemocytometerResult {
  const validLive = input.counts.filter((n) => Number.isFinite(n) && n >= 0);
  if (validLive.length === 0 || input.dilutionFactor <= 0 || input.totalVolumeMl < 0) {
    return { validSquares: 0, avgLivePerSquare: 0, liveCellsPerMl: 0, totalLiveCells: 0, viabilityPct: null };
  }
  const liveSum = validLive.reduce((s, n) => s + n, 0);
  const avgLive = liveSum / validLive.length;
  const liveCellsPerMl = avgLive * input.dilutionFactor * 1e4;
  const totalLiveCells = liveCellsPerMl * input.totalVolumeMl;

  let viabilityPct: number | null = null;
  if (input.deadCounts && input.deadCounts.length > 0) {
    const validDead = input.deadCounts.filter((n) => Number.isFinite(n) && n >= 0);
    const deadSum = validDead.reduce((s, n) => s + n, 0);
    if (liveSum + deadSum > 0) {
      viabilityPct = (liveSum / (liveSum + deadSum)) * 100;
    }
  }

  return {
    validSquares: validLive.length,
    avgLivePerSquare: avgLive,
    liveCellsPerMl,
    totalLiveCells,
    viabilityPct,
  };
}

export interface CellSeedingInput {
  stockCellsPerMl: number;
  targetCellsPerWell: number;
  wellCount: number;
  volumePerWellMl: number;
  overagePct: number;
}

export interface CellSeedingResult {
  totalCellsNeeded: number;
  totalVolumeMl: number;
  cellSuspensionMl: number;
  mediaToAddMl: number;
  isStockInsufficient: boolean;
}

export function computeCellSeeding(input: CellSeedingInput): CellSeedingResult {
  const { stockCellsPerMl, targetCellsPerWell, wellCount, volumePerWellMl, overagePct } = input;
  if (stockCellsPerMl <= 0 || targetCellsPerWell <= 0 || wellCount <= 0 || volumePerWellMl <= 0 || overagePct < 0) {
    return { totalCellsNeeded: 0, totalVolumeMl: 0, cellSuspensionMl: 0, mediaToAddMl: 0, isStockInsufficient: false };
  }
  const mult = 1 + overagePct / 100;
  const totalCellsNeeded = targetCellsPerWell * wellCount * mult;
  const totalVolumeMl = volumePerWellMl * wellCount * mult;
  const cellSuspensionMl = totalCellsNeeded / stockCellsPerMl;
  const isStockInsufficient = cellSuspensionMl > totalVolumeMl;
  const mediaToAddMl = Math.max(0, totalVolumeMl - cellSuspensionMl);
  return { totalCellsNeeded, totalVolumeMl, cellSuspensionMl, mediaToAddMl, isStockInsufficient };
}

/* -------------------------------------------------------------------------- */
/* 4. Nucleic Acid Conversion & qPCR Copy Number                              */
/* -------------------------------------------------------------------------- */

export type NucleicAcidType = 'dsDNA' | 'ssDNA' | 'ssRNA';

const NA_MW_PER_UNIT: Record<NucleicAcidType, { factor: number; offset: number; odFactor: number }> = {
  dsDNA: { factor: 617.96, offset: 36.04, odFactor: 50 },
  ssDNA: { factor: 308.98, offset: 18.02, odFactor: 33 },
  ssRNA: { factor: 320.47, offset: 18.02, odFactor: 40 },
};

export interface NucleicAcidInput {
  type: NucleicAcidType;
  lengthBp: number;
  concNgPerUl: number;
  a260?: number;
  a280?: number;
  a230?: number;
}

export interface NucleicAcidResult {
  molecularWeightDa: number;
  molarityNm: number;
  pmolPerUl: number;
  copiesPerUl: number;
  odConcNgPerUl: number | null;
  ratio260280: number | null;
  ratio260230: number | null;
  purityNote: string | null;
}

export function computeNucleicAcid(input: NucleicAcidInput): NucleicAcidResult {
  const spec = NA_MW_PER_UNIT[input.type];
  const mw = input.lengthBp > 0 ? input.lengthBp * spec.factor + spec.offset : 0;
  const concNg = input.concNgPerUl > 0 ? input.concNgPerUl : 0;

  // g/L = ng/uL * 1e-3; M = (g/L) / mw; nM = M * 1e9 = concNg * 1e6 / mw
  const molarityNm = mw > 0 && concNg > 0 ? (concNg * 1e6) / mw : 0;
  const pmolPerUl = molarityNm / 1000;
  const copiesPerUl = mw > 0 && concNg > 0 ? ((concNg * 1e-9) / mw) * AVOGADRO : 0;

  const odConcNgPerUl = input.a260 && input.a260 > 0 ? input.a260 * spec.odFactor : null;
  const ratio260280 = input.a260 && input.a280 && input.a280 > 0 ? input.a260 / input.a280 : null;
  const ratio260230 = input.a260 && input.a230 && input.a230 > 0 ? input.a260 / input.a230 : null;

  let purityNote: string | null = null;
  if (ratio260280 !== null) {
    const idealMin = input.type === 'ssRNA' ? 1.9 : 1.75;
    const idealMax = input.type === 'ssRNA' ? 2.15 : 2.0;
    if (ratio260280 < idealMin) {
      purityNote = 'A260/280 偏低，可能存在蛋白或苯酚残留。';
    } else if (ratio260280 > idealMax) {
      purityNote = 'A260/280 偏高，DNA 样本中可能含 RNA 污染。';
    } else {
      purityNote = 'A260/280 纯度处于理想范围。';
    }
    if (ratio260230 !== null && ratio260230 < 1.8) {
      purityNote += ' A260/230 偏低，提示可能有盐离子、胍盐或有机物残留。';
    }
  }

  return {
    molecularWeightDa: mw,
    molarityNm,
    pmolPerUl,
    copiesPerUl,
    odConcNgPerUl,
    ratio260280,
    ratio260230,
    purityNote,
  };
}

/* -------------------------------------------------------------------------- */
/* 5. SDS-PAGE Gel Recipe                                                     */
/* -------------------------------------------------------------------------- */

export type ResolvingPercent = 6 | 8 | 10 | 12 | 15;

export interface ReagentVolume {
  name: string;
  amount: number;
  unit: 'mL' | 'μL';
}

export interface SdsPageRecipe {
  resolving: ReagentVolume[];
  stacking: ReagentVolume[];
}

export function computeSdsPageRecipe(
  resolvingPct: ResolvingPercent,
  resolvingVolumeMl: number,
  stackingVolumeMl: number,
): SdsPageRecipe {
  const rv = Math.max(0, resolvingVolumeMl);
  const sv = Math.max(0, stackingVolumeMl);

  const acrMl = (rv * resolvingPct) / 30;
  const tris88Ml = rv * 0.25; // 1.5 M Tris pH 8.8 -> 0.375 M final
  const sdsMl = rv * 0.01;
  const apsMl = rv * 0.01;
  const temedUl = rv * 0.4; // 4 uL per 10 mL
  const h2oResolvingMl = Math.max(0, rv - acrMl - tris88Ml - sdsMl - apsMl - temedUl / 1000);

  const sAcrMl = (sv * 5) / 30; // 5% stacking gel
  const sTris68Ml = sv * 0.125; // 1.0 M Tris pH 6.8 -> 0.125 M final
  const sSdsMl = sv * 0.01;
  const sApsMl = sv * 0.01;
  const sTemedUl = sv * 1.0; // 10 uL per 10 mL
  const sH2oMl = Math.max(0, sv - sAcrMl - sTris68Ml - sSdsMl - sApsMl - sTemedUl / 1000);

  return {
    resolving: [
      { name: 'ddH₂O', amount: h2oResolvingMl, unit: 'mL' },
      { name: '30% Acr-Bis (29:1)', amount: acrMl, unit: 'mL' },
      { name: '1.5 M Tris-HCl (pH 8.8)', amount: tris88Ml, unit: 'mL' },
      { name: '10% SDS', amount: sdsMl * 1000, unit: 'μL' },
      { name: '10% APS（现配）', amount: apsMl * 1000, unit: 'μL' },
      { name: 'TEMED（最后加入）', amount: temedUl, unit: 'μL' },
    ],
    stacking: [
      { name: 'ddH₂O', amount: sH2oMl, unit: 'mL' },
      { name: '30% Acr-Bis (29:1)', amount: sAcrMl, unit: 'mL' },
      { name: '1.0 M Tris-HCl (pH 6.8)', amount: sTris68Ml, unit: 'mL' },
      { name: '10% SDS', amount: sSdsMl * 1000, unit: 'μL' },
      { name: '10% APS（现配）', amount: sApsMl * 1000, unit: 'μL' },
      { name: 'TEMED（最后加入）', amount: sTemedUl, unit: 'μL' },
    ],
  };
}

/* -------------------------------------------------------------------------- */
/* 6. PCR / qPCR Master Mix                                                   */
/* -------------------------------------------------------------------------- */

export interface MasterMixRow {
  name: string;
  perReactionUl: number;
}

export interface MasterMixPreset {
  id: string;
  label: string;
  rows: MasterMixRow[];
}

export const MASTER_MIX_PRESETS: readonly MasterMixPreset[] = [
  {
    id: 'pcr-25',
    label: '常规 PCR (25 μL)',
    rows: [
      { name: '2× PCR Master Mix', perReactionUl: 12.5 },
      { name: '上游引物 (10 μM)', perReactionUl: 1 },
      { name: '下游引物 (10 μM)', perReactionUl: 1 },
      { name: '模板 DNA', perReactionUl: 1 },
      { name: 'ddH₂O', perReactionUl: 9.5 },
    ],
  },
  {
    id: 'qpcr-20',
    label: 'SYBR qPCR (20 μL)',
    rows: [
      { name: '2× SYBR Green Mix', perReactionUl: 10 },
      { name: '上游引物 (10 μM)', perReactionUl: 0.4 },
      { name: '下游引物 (10 μM)', perReactionUl: 0.4 },
      { name: 'cDNA 模板', perReactionUl: 2 },
      { name: '无核酸酶水', perReactionUl: 7.2 },
    ],
  },
  {
    id: 'rt-20',
    label: 'cDNA 逆转录 (20 μL)',
    rows: [
      { name: '5× RT Buffer', perReactionUl: 4 },
      { name: 'dNTP Mix (10 mM)', perReactionUl: 1 },
      { name: 'Oligo(dT)/随机引物', perReactionUl: 1 },
      { name: '逆转录酶', perReactionUl: 1 },
      { name: 'RNA 模板 + 水', perReactionUl: 13 },
    ],
  },
];

export function computeMasterMix(rows: MasterMixRow[], reactions: number, overageMultiplier: number) {
  const n = Math.max(0, reactions);
  const mult = Math.max(1, overageMultiplier);
  const effectiveReactions = n * mult;
  const scaledRows = rows.map((row) => ({
    name: row.name,
    perReactionUl: Math.max(0, row.perReactionUl),
    totalUl: Math.max(0, row.perReactionUl) * effectiveReactions,
  }));
  const perReactionTotalUl = scaledRows.reduce((s, r) => s + r.perReactionUl, 0);
  const grandTotalUl = scaledRows.reduce((s, r) => s + r.totalUl, 0);
  return { effectiveReactions, scaledRows, perReactionTotalUl, grandTotalUl };
}

/* -------------------------------------------------------------------------- */
/* 7. Primer Tools (Tm, GC%, Reverse Complement)                              */
/* -------------------------------------------------------------------------- */

const COMPLEMENT_MAP: Record<string, string> = {
  A: 'T',
  T: 'A',
  C: 'G',
  G: 'C',
  N: 'N',
  R: 'Y',
  Y: 'R',
  S: 'S',
  W: 'W',
  K: 'M',
  M: 'K',
  B: 'V',
  V: 'B',
  D: 'H',
  H: 'D',
};

export interface PrimerAnalysis {
  sequence: string;
  length: number;
  gcCount: number;
  atCount: number;
  gcPercent: number;
  tmWallace: number;
  tmSaltAdjusted: number;
  reverseComplement: string;
  hasGcClamp: boolean;
  hasHomopolymer: boolean;
  warnings: string[];
}

export function reverseComplement(rawSeq: string): string {
  const clean = rawSeq.toUpperCase().replace(/[^ATCGNRYSWKMBDHV]/g, '');
  return clean
    .split('')
    .reverse()
    .map((ch) => COMPLEMENT_MAP[ch] ?? ch)
    .join('');
}

export function analyzePrimer(rawSeq: string, saltMm = 50): PrimerAnalysis {
  const seq = rawSeq.toUpperCase().replace(/[^ATCG]/g, '');
  const length = seq.length;
  if (length === 0) {
    return {
      sequence: '',
      length: 0,
      gcCount: 0,
      atCount: 0,
      gcPercent: 0,
      tmWallace: 0,
      tmSaltAdjusted: 0,
      reverseComplement: '',
      hasGcClamp: false,
      hasHomopolymer: false,
      warnings: [],
    };
  }
  const gcCount = (seq.match(/[GC]/g) ?? []).length;
  const atCount = length - gcCount;
  const gcPercent = (gcCount / length) * 100;
  const tmWallace = 2 * atCount + 4 * gcCount;
  // Standard salt-adjusted Tm formula (OligoCalc basic, baseline 50 mM Na+)
  const tmSaltAdjusted =
    length < 14
      ? tmWallace
      : 64.9 + (41 * (gcCount - 16.4)) / length + 16.6 * Math.log10(Math.max(1, saltMm) / 50);
  const rc = reverseComplement(seq);
  const tail = seq.slice(-5);
  const gcInTail = (tail.match(/[GC]/g) ?? []).length;
  const hasGcClamp = gcInTail >= 1 && gcInTail <= 3 && /[GC]$/.test(seq);
  const hasHomopolymer = /(A{4,}|T{4,}|C{4,}|G{4,})/.test(seq);

  const warnings: string[] = [];
  if (length < 16 || length > 32) warnings.push(`引物长度 ${length} nt（常规建议 18–25 nt）。`);
  if (gcPercent < 40 || gcPercent > 65) warnings.push(`GC 含量 ${gcPercent.toFixed(1)}%（常规建议 40%–60%）。`);
  if (hasHomopolymer) warnings.push('存在 ≥4 个连续相同碱基，可能增加错配或滑移风险。');
  if (gcInTail >= 4) warnings.push("3' 端 5 个碱基中 GC 过多，易引起非特异性结合。");

  return {
    sequence: seq,
    length,
    gcCount,
    atCount,
    gcPercent,
    tmWallace,
    tmSaltAdjusted,
    reverseComplement: rc,
    hasGcClamp,
    hasHomopolymer,
    warnings,
  };
}

/* -------------------------------------------------------------------------- */
/* 8. Ligation / Gibson Assembly Ratio                                        */
/* -------------------------------------------------------------------------- */

export interface LigationInput {
  vectorKb: number;
  insertBp: number;
  vectorNg: number;
  molarRatio: number;
}

export function computeLigationInsertNg(input: LigationInput): number {
  const { vectorKb, insertBp, vectorNg, molarRatio } = input;
  if (vectorKb <= 0 || insertBp <= 0 || vectorNg <= 0 || molarRatio <= 0) return 0;
  return vectorNg * (insertBp / (vectorKb * 1000)) * molarRatio;
}

/* -------------------------------------------------------------------------- */
/* 9. Protein Concentration & Sequence Properties (MW, pI, A280)              */
/* -------------------------------------------------------------------------- */

export const PROTEIN_MW_PRESETS = [
  { id: 'igg', label: 'IgG 抗体', mwKda: 150 },
  { id: 'bsa', label: 'BSA', mwKda: 66.5 },
  { id: 'fab', label: 'Fab 片段', mwKda: 50 },
  { id: 'strep', label: '链霉亲和素', mwKda: 53 },
] as const;

export function proteinMassToMolar(mgPerMl: number, mwKda: number): number {
  if (mgPerMl < 0 || mwKda <= 0) return 0;
  // (mg/mL) = (g/L); M = (g/L) / (mwKda * 1000); uM = M * 1e6 = (mgPerMl / mwKda) * 1000
  return (mgPerMl / mwKda) * 1000;
}

export function proteinMolarToMass(uM: number, mwKda: number): number {
  if (uM < 0 || mwKda <= 0) return 0;
  return (uM * mwKda) / 1000;
}

const AA_MW: Record<string, number> = {
  A: 71.0788, R: 156.1875, N: 114.1038, D: 115.0886, C: 103.1388,
  E: 129.1155, Q: 128.1307, G: 57.0519, H: 137.1411, I: 113.1594,
  L: 113.1594, K: 128.1741, M: 131.1926, F: 147.1766, P: 97.1167,
  S: 87.0782, T: 101.1051, W: 186.2132, Y: 163.176, V: 99.1326,
};

const PKA_POS = { nTerm: 9.69, K: 10.5, R: 12.4, H: 6.0 };
const PKA_NEG = { cTerm: 2.34, D: 3.86, E: 4.25, C: 8.33, Y: 10.07 };

export interface ProteinSequenceStats {
  sequence: string;
  length: number;
  molecularWeightDa: number;
  molecularWeightKda: number;
  theoreticalPi: number;
  extinctionReduced: number;
  extinctionOxidized: number;
  abs01PercentReduced: number;
  abs01PercentOxidized: number;
}

export function analyzeProteinSequence(rawSeq: string): ProteinSequenceStats {
  const seq = rawSeq.toUpperCase().replace(/[^ARNDCEQGHILKMFPSTWYV]/g, '');
  const length = seq.length;
  if (length === 0) {
    return {
      sequence: '',
      length: 0,
      molecularWeightDa: 0,
      molecularWeightKda: 0,
      theoreticalPi: 0,
      extinctionReduced: 0,
      extinctionOxidized: 0,
      abs01PercentReduced: 0,
      abs01PercentOxidized: 0,
    };
  }
  const counts: Record<string, number> = {};
  let mw = 18.01528; // terminal H2O
  for (const ch of seq) {
    counts[ch] = (counts[ch] ?? 0) + 1;
    mw += AA_MW[ch] ?? 0;
  }

  const netChargeAtPh = (ph: number) => {
    const pos =
      1 / (1 + Math.pow(10, ph - PKA_POS.nTerm)) +
      (counts.K ?? 0) / (1 + Math.pow(10, ph - PKA_POS.K)) +
      (counts.R ?? 0) / (1 + Math.pow(10, ph - PKA_POS.R)) +
      (counts.H ?? 0) / (1 + Math.pow(10, ph - PKA_POS.H));
    const neg =
      1 / (1 + Math.pow(10, PKA_NEG.cTerm - ph)) +
      (counts.D ?? 0) / (1 + Math.pow(10, PKA_NEG.D - ph)) +
      (counts.E ?? 0) / (1 + Math.pow(10, PKA_NEG.E - ph)) +
      (counts.C ?? 0) / (1 + Math.pow(10, PKA_NEG.C - ph)) +
      (counts.Y ?? 0) / (1 + Math.pow(10, PKA_NEG.Y - ph));
    return pos - neg;
  };

  let lo = 0;
  let hi = 14;
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2;
    if (netChargeAtPh(mid) > 0) lo = mid;
    else hi = mid;
  }
  const theoreticalPi = (lo + hi) / 2;

  const trp = counts.W ?? 0;
  const tyr = counts.Y ?? 0;
  const cysPairs = Math.floor((counts.C ?? 0) / 2);
  const extinctionReduced = trp * 5500 + tyr * 1490;
  const extinctionOxidized = extinctionReduced + cysPairs * 125;

  return {
    sequence: seq,
    length,
    molecularWeightDa: mw,
    molecularWeightKda: mw / 1000,
    theoreticalPi,
    extinctionReduced,
    extinctionOxidized,
    abs01PercentReduced: mw > 0 ? extinctionReduced / mw : 0,
    abs01PercentOxidized: mw > 0 ? extinctionOxidized / mw : 0,
  };
}

/* -------------------------------------------------------------------------- */
/* 10. Antibody Dilution & Aliquots                                           */
/* -------------------------------------------------------------------------- */

export interface AntibodyDilutionInput {
  stockConcMgMl: number;
  mode: 'ratio' | 'targetUgMl';
  ratio: number;
  targetUgMl: number;
  totalVolumeMl: number;
  totalStockUl: number;
  aliquotUl: number;
}

export function computeAntibodyDilution(input: AntibodyDilutionInput) {
  const { stockConcMgMl, mode, ratio, targetUgMl, totalVolumeMl, totalStockUl, aliquotUl } = input;
  const totalVolUl = Math.max(0, totalVolumeMl * 1000);
  let antibodyUl = 0;
  let finalUgMl = 0;

  if (mode === 'ratio' && ratio > 0 && totalVolUl > 0) {
    antibodyUl = totalVolUl / ratio;
    finalUgMl = stockConcMgMl > 0 ? (stockConcMgMl * 1000) / ratio : 0;
  } else if (mode === 'targetUgMl' && stockConcMgMl > 0 && targetUgMl > 0 && totalVolUl > 0) {
    const stockUgMl = stockConcMgMl * 1000;
    antibodyUl = (targetUgMl * totalVolUl) / stockUgMl;
    finalUgMl = targetUgMl;
  }

  const diluentMl = Math.max(0, (totalVolUl - antibodyUl) / 1000);
  const aliquotCount = totalStockUl > 0 && aliquotUl > 0 ? Math.floor(totalStockUl / aliquotUl) : 0;
  const aliquotRemainderUl = totalStockUl > 0 && aliquotUl > 0 ? totalStockUl % aliquotUl : 0;

  return { antibodyUl, diluentMl, finalUgMl, aliquotCount, aliquotRemainderUl };
}

/* -------------------------------------------------------------------------- */
/* 11. Animal Dosing & Vehicle                                                */
/* -------------------------------------------------------------------------- */

export const VEHICLE_PRESETS = [
  { id: 'saline', label: '生理盐水 (0.9% NaCl)', formula: '直接溶解或超声助溶，适用水溶性小分子/蛋白。' },
  { id: 'dmso-peg', label: '5% DMSO + 40% PEG300 + 5% Tween80 + 50% 生理盐水', formula: '按顺序逐项加入并涡旋混匀，常见疏水化合物配方。' },
  { id: 'corn-oil', label: '玉米油 / 芝麻油', formula: '灌胃或腹腔常用油性溶剂，现配现用避光。' },
  { id: 'cmc', label: '0.5% CMC-Na 混悬液', formula: '常用灌胃混悬载体，给药前充分摇匀。' },
] as const;

export interface AnimalDosingInput {
  doseMgKg: number;
  doseVolumeMlKg: number;
  avgWeightG: number;
  animalCount: number;
  dosesCount: number;
  overagePct: number;
}

export function computeAnimalDosing(input: AnimalDosingInput) {
  const { doseMgKg, doseVolumeMlKg, avgWeightG, animalCount, dosesCount, overagePct } = input;
  if (
    doseMgKg <= 0 ||
    doseVolumeMlKg <= 0 ||
    avgWeightG <= 0 ||
    animalCount <= 0 ||
    dosesCount <= 0 ||
    overagePct < 0
  ) {
    return {
      workingConcMgMl: 0,
      perAnimalDoseMg: 0,
      perAnimalVolumeUl: 0,
      totalVehicleMl: 0,
      totalApiMg: 0,
    };
  }
  const workingConcMgMl = doseMgKg / doseVolumeMlKg;
  const weightKg = avgWeightG / 1000;
  const perAnimalDoseMg = doseMgKg * weightKg;
  const perAnimalVolumeUl = doseVolumeMlKg * weightKg * 1000;
  const mult = 1 + overagePct / 100;
  const totalVehicleMl = (perAnimalVolumeUl / 1000) * animalCount * dosesCount * mult;
  const totalApiMg = totalVehicleMl * workingConcMgMl;

  return { workingConcMgMl, perAnimalDoseMg, perAnimalVolumeUl, totalVehicleMl, totalApiMg };
}

/* -------------------------------------------------------------------------- */
/* 12. Common Lab Antibiotics Reference                                       */
/* -------------------------------------------------------------------------- */

export interface AntibioticEntry {
  name: string;
  system: '细菌' | '哺乳动物' | '双用';
  stockConcMgMl: number;
  workingConcRange: string;
  defaultWorkingUgMl: number;
  solvent: string;
  storage: string;
}

export const ANTIBIOTICS_REFERENCE: readonly AntibioticEntry[] = [
  { name: 'Ampicillin (氨苄青霉素)', system: '细菌', stockConcMgMl: 100, workingConcRange: '50–100 μg/mL', defaultWorkingUgMl: 100, solvent: 'ddH₂O（过滤除菌）', storage: '-20°C' },
  { name: 'Kanamycin (卡那霉素)', system: '细菌', stockConcMgMl: 50, workingConcRange: '30–50 μg/mL', defaultWorkingUgMl: 50, solvent: 'ddH₂O（过滤除菌）', storage: '-20°C' },
  { name: 'Chloramphenicol (氯霉素)', system: '细菌', stockConcMgMl: 34, workingConcRange: '25–34 μg/mL', defaultWorkingUgMl: 34, solvent: '无水乙醇', storage: '-20°C' },
  { name: 'Spectinomycin (壮观霉素)', system: '细菌', stockConcMgMl: 50, workingConcRange: '50–100 μg/mL', defaultWorkingUgMl: 50, solvent: 'ddH₂O（过滤除菌）', storage: '-20°C' },
  { name: 'Tetracycline (四环素)', system: '细菌', stockConcMgMl: 10, workingConcRange: '10–15 μg/mL', defaultWorkingUgMl: 10, solvent: '70% 乙醇（避光）', storage: '-20°C' },
  { name: 'Puromycin (嘌呤霉素)', system: '哺乳动物', stockConcMgMl: 10, workingConcRange: '0.5–10 μg/mL', defaultWorkingUgMl: 2, solvent: 'ddH₂O / HEPES', storage: '-20°C 避光' },
  { name: 'G418 / Geneticin', system: '哺乳动物', stockConcMgMl: 50, workingConcRange: '200–1000 μg/mL', defaultWorkingUgMl: 500, solvent: 'ddH₂O / HEPES', storage: '4°C 或 -20°C' },
  { name: 'Hygromycin B (潮霉素 B)', system: '哺乳动物', stockConcMgMl: 50, workingConcRange: '50–500 μg/mL', defaultWorkingUgMl: 200, solvent: 'PBS（多为现成液）', storage: '4°C 避光' },
  { name: 'Blasticidin S (杀稻瘟菌素)', system: '哺乳动物', stockConcMgMl: 10, workingConcRange: '2–20 μg/mL', defaultWorkingUgMl: 10, solvent: 'ddH₂O / HEPES', storage: '-20°C' },
  { name: 'Zeocin (博来霉素)', system: '双用', stockConcMgMl: 100, workingConcRange: '细菌 25 / 细胞 100–400 μg/mL', defaultWorkingUgMl: 200, solvent: '低盐缓冲液', storage: '-20°C 避光' },
  { name: 'Doxycycline (多西环素)', system: '哺乳动物', stockConcMgMl: 1, workingConcRange: '0.1–2 μg/mL', defaultWorkingUgMl: 1, solvent: 'ddH₂O（过滤避光）', storage: '-20°C 避光' },
  { name: 'Pen-Strep (双抗, 100×)', system: '哺乳动物', stockConcMgMl: 100, workingConcRange: '1×（每 100 mL 加 1 mL）', defaultWorkingUgMl: 1000, solvent: '生理盐水（100× 液）', storage: '-20°C' },
];

export function computeAntibioticAddUl(stockMgMl: number, targetWorkingUgMl: number, mediaVolumeMl: number): number {
  if (stockMgMl <= 0 || targetWorkingUgMl <= 0 || mediaVolumeMl <= 0) return 0;
  // (targetUgMl * mediaVolumeMl) / (stockMgMl * 1000) * 1000 = targetUgMl * mediaVolumeMl / stockMgMl
  return (targetWorkingUgMl * mediaVolumeMl) / stockMgMl;
}

/* -------------------------------------------------------------------------- */
/* 13. Standard Cell Culture Vessels Reference                                */
/* -------------------------------------------------------------------------- */

export interface CultureVessel {
  id: string;
  label: string;
  areaCm2: number;
  mediaMl: number;
  trypsinMl: number;
  seedingCells: string;
  confluentCells: string;
}

export const CULTURE_VESSELS: readonly CultureVessel[] = [
  { id: '384-well', label: '384 孔板', areaCm2: 0.06, mediaMl: 0.05, trypsinMl: 0.02, seedingCells: '1×10³–3×10³', confluentCells: '1×10⁴' },
  { id: '96-well', label: '96 孔板', areaCm2: 0.32, mediaMl: 0.1, trypsinMl: 0.03, seedingCells: '5×10³–1.5×10⁴', confluentCells: '4×10⁴' },
  { id: '48-well', label: '48 孔板', areaCm2: 0.95, mediaMl: 0.3, trypsinMl: 0.1, seedingCells: '2×10⁴–5×10⁴', confluentCells: '1.2×10⁵' },
  { id: '24-well', label: '24 孔板', areaCm2: 1.9, mediaMl: 0.5, trypsinMl: 0.15, seedingCells: '5×10⁴–1×10⁵', confluentCells: '2.4×10⁵' },
  { id: '12-well', label: '12 孔板', areaCm2: 3.8, mediaMl: 1.0, trypsinMl: 0.25, seedingCells: '1×10⁵–2×10⁵', confluentCells: '5×10⁵' },
  { id: '6-well', label: '6 孔板', areaCm2: 9.5, mediaMl: 2.0, trypsinMl: 0.5, seedingCells: '2.5×10⁵–5×10⁵', confluentCells: '1.2×10⁶' },
  { id: 'dish-35', label: '35 mm 培养皿', areaCm2: 9.6, mediaMl: 2.0, trypsinMl: 0.5, seedingCells: '2.5×10⁵–5×10⁵', confluentCells: '1.2×10⁶' },
  { id: 'dish-60', label: '60 mm 培养皿', areaCm2: 21, mediaMl: 4.0, trypsinMl: 1.0, seedingCells: '5×10⁵–1×10⁶', confluentCells: '3×10⁶' },
  { id: 'dish-100', label: '100 mm 培养皿', areaCm2: 55, mediaMl: 10, trypsinMl: 2.0, seedingCells: '1.5×10⁶–2.5×10⁶', confluentCells: '8×10⁶' },
  { id: 'dish-150', label: '150 mm 培养皿', areaCm2: 152, mediaMl: 25, trypsinMl: 5.0, seedingCells: '4×10⁶–6×10⁶', confluentCells: '2×10⁷' },
  { id: 't25', label: 'T25 培养瓶', areaCm2: 25, mediaMl: 5.0, trypsinMl: 1.0, seedingCells: '7×10⁵–1×10⁶', confluentCells: '3×10⁶' },
  { id: 't75', label: 'T75 培养瓶', areaCm2: 75, mediaMl: 15, trypsinMl: 3.0, seedingCells: '2×10⁶–3×10⁶', confluentCells: '1×10⁷' },
  { id: 't175', label: 'T175 培养瓶', areaCm2: 175, mediaMl: 35, trypsinMl: 5.0, seedingCells: '5×10⁶–7×10⁶', confluentCells: '2.3×10⁷' },
];
