import { describe, expect, it } from 'vitest';
import {
  analyzePrimer,
  analyzeProteinSequence,
  computeAnimalDosing,
  computeAntibioticAddUl,
  computeAntibodyDilution,
  computeCellSeeding,
  computeHemocytometer,
  computeLigationInsertNg,
  computeMasterMix,
  computeNucleicAcid,
  computeSdsPageRecipe,
  computeSerialDilution,
  proteinMassToMolar,
  proteinMolarToMass,
  rcfToRpm,
  reverseComplement,
  rpmToRcf,
} from '@/lib/lab-calculators';

describe('lab-calculators deterministic formulas', () => {
  it('converts RPM and RCF accurately both ways', () => {
    const rcf = rpmToRcf(12000, 8.4);
    expect(rcf).toBeCloseTo(13523.3, 0);
    expect(rcfToRpm(rcf, 8.4)).toBeCloseTo(12000, 1);
  });

  it('plans serial dilution with carry-over reserve and overage', () => {
    const res = computeSerialDilution({
      startConc: 1000,
      factor: 2,
      steps: 4,
      finalVolumeUl: 100,
      replicates: 2,
      overagePct: 10,
    });
    expect(res.rows).toHaveLength(4);
    expect(res.rows[0].targetConc).toBe(1000);
    expect(res.rows[3].targetConc).toBe(125);
    expect(res.rows[0].prepareTotalUl).toBeCloseTo(440, 1);
    expect(res.rows[3].prepareTotalUl).toBeCloseTo(220, 1);
    expect(res.rows[1].transferUl).toBeCloseTo(220, 1);
    expect(res.rows[1].diluentUl).toBeCloseTo(220, 1);
  });

  it('computes hemocytometer counts and viability', () => {
    const res = computeHemocytometer({
      counts: [40, 40, 40, 40],
      deadCounts: [10, 10, 10, 10],
      dilutionFactor: 2,
      totalVolumeMl: 5,
    });
    expect(res.avgLivePerSquare).toBe(40);
    expect(res.liveCellsPerMl).toBe(800_000);
    expect(res.totalLiveCells).toBe(4_000_000);
    expect(res.viabilityPct).toBeCloseTo(80, 1);
  });

  it('computes cell plate seeding volumes and detects insufficient stock', () => {
    const ok = computeCellSeeding({
      stockCellsPerMl: 1_000_000,
      targetCellsPerWell: 200_000,
      wellCount: 6,
      volumePerWellMl: 2,
      overagePct: 10,
    });
    expect(ok.cellSuspensionMl).toBeCloseTo(1.32, 2);
    expect(ok.mediaToAddMl).toBeCloseTo(11.88, 2);
    expect(ok.isStockInsufficient).toBe(false);

    const low = computeCellSeeding({
      stockCellsPerMl: 10_000,
      targetCellsPerWell: 500_000,
      wellCount: 6,
      volumePerWellMl: 2,
      overagePct: 0,
    });
    expect(low.isStockInsufficient).toBe(true);
  });

  it('computes nucleic acid molarity, copy number, and OD purity', () => {
    const res = computeNucleicAcid({
      type: 'dsDNA',
      lengthBp: 1000,
      concNgPerUl: 50,
      a260: 1.0,
      a280: 0.54,
      a230: 0.5,
    });
    expect(res.molecularWeightDa).toBeCloseTo(617996.04, 1);
    expect(res.molarityNm).toBeCloseTo(80.9, 1);
    expect(res.copiesPerUl).toBeGreaterThan(4e10);
    expect(res.odConcNgPerUl).toBe(50);
    expect(res.ratio260280).toBeCloseTo(1.85, 2);
  });

  it('computes SDS-PAGE resolving and stacking gel volumes summing correctly', () => {
    const recipe = computeSdsPageRecipe(10, 10, 4);
    const acr = recipe.resolving.find((r) => r.name.includes('30% Acr-Bis'));
    expect(acr?.amount).toBeCloseTo(3.33, 2);
    const totalResolvingMl = recipe.resolving.reduce(
      (sum, r) => sum + (r.unit === 'mL' ? r.amount : r.amount / 1000),
      0,
    );
    expect(totalResolvingMl).toBeCloseTo(10, 2);
  });

  it('scales PCR master mix with overage multiplier', () => {
    const res = computeMasterMix(
      [
        { name: '2x Mix', perReactionUl: 10 },
        { name: 'H2O', perReactionUl: 10 },
      ],
      10,
      1.1,
    );
    expect(res.effectiveReactions).toBeCloseTo(11, 4);
    expect(res.scaledRows[0].totalUl).toBeCloseTo(110, 2);
    expect(res.grandTotalUl).toBeCloseTo(220, 2);
  });

  it('analyzes primer sequence, Tm, GC%, and reverse complement', () => {
    expect(reverseComplement('ATGCG')).toBe('CGCAT');
    const res = analyzePrimer('ATGGTGAGCAAGGGCGAGGAG', 50);
    expect(res.length).toBe(21);
    expect(res.gcPercent).toBeGreaterThan(60);
    expect(res.tmSaltAdjusted).toBeGreaterThan(55);
    expect(res.reverseComplement).toBe('CTCCTCGCCCTTGCTCACCAT');
  });

  it('computes ligation insert mass for target molar ratio', () => {
    const ng = computeLigationInsertNg({
      vectorKb: 5,
      insertBp: 1000,
      vectorNg: 50,
      molarRatio: 3,
    });
    expect(ng).toBeCloseTo(30, 2);
  });

  it('converts protein mass/molar and computes sequence properties', () => {
    const uM = proteinMassToMolar(1, 150);
    expect(uM).toBeCloseTo(6.67, 2);
    expect(proteinMolarToMass(uM, 150)).toBeCloseTo(1, 3);

    const stats = analyzeProteinSequence('MKWVTFISLLFLFSSAYSRGVFRR');
    expect(stats.length).toBe(24);
    expect(stats.molecularWeightKda).toBeGreaterThan(2.5);
    expect(stats.theoreticalPi).toBeGreaterThan(7);
    expect(stats.extinctionReduced).toBe(5500 + 1490);
  });

  it('computes antibody dilutions and aliquot count', () => {
    const res = computeAntibodyDilution({
      stockConcMgMl: 1,
      mode: 'ratio',
      ratio: 1000,
      targetUgMl: 1,
      totalVolumeMl: 5,
      totalStockUl: 100,
      aliquotUl: 15,
    });
    expect(res.antibodyUl).toBeCloseTo(5, 2);
    expect(res.diluentMl).toBeCloseTo(4.995, 3);
    expect(res.finalUgMl).toBeCloseTo(1, 3);
    expect(res.aliquotCount).toBe(6);
    expect(res.aliquotRemainderUl).toBe(10);
  });

  it('computes animal dosing totals and antibiotic stock volumes', () => {
    const d = computeAnimalDosing({
      doseMgKg: 10,
      doseVolumeMlKg: 10,
      avgWeightG: 20,
      animalCount: 5,
      dosesCount: 4,
      overagePct: 10,
    });
    expect(d.workingConcMgMl).toBeCloseTo(1, 3);
    expect(d.perAnimalVolumeUl).toBeCloseTo(200, 1);
    expect(d.totalVehicleMl).toBeCloseTo(4.4, 2);
    expect(d.totalApiMg).toBeCloseTo(4.4, 2);

    expect(computeAntibioticAddUl(100, 100, 100)).toBeCloseTo(100, 2);
  });
});
