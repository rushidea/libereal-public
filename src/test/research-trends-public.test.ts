import { describe, expect, it } from 'vitest';
import {
  featuredResearchTrends,
  researchTrendDeepDiveHrefById,
  researchTrendsSnapshot,
} from '@/data/knowledge/research-trends';
import { findForbiddenKnowledgeFields } from '@/lib/knowledge-staging';

describe('public research trends snapshot', () => {
  it('publishes the approved taxonomy without deferred candidates', () => {
    expect(researchTrendsSnapshot.categoryCount).toBe(15);
    expect(researchTrendsSnapshot.hotspotCount).toBe(48);
    expect(researchTrendsSnapshot.deferredCount).toBe(2);
    expect(researchTrendsSnapshot.categories).toHaveLength(15);
    expect(researchTrendsSnapshot.hotspots).toHaveLength(48);
    expect(researchTrendsSnapshot.hotspots.map((hotspot) => hotspot.id)).not.toContain('H013');
    expect(researchTrendsSnapshot.hotspots.map((hotspot) => hotspot.id)).not.toContain('H039');
  });

  it('keeps category relationships and public identifiers internally consistent', () => {
    const categoryIds = new Set(researchTrendsSnapshot.categories.map((category) => category.id));
    const hotspotIds = researchTrendsSnapshot.hotspots.map((hotspot) => hotspot.id);

    expect(new Set(hotspotIds).size).toBe(hotspotIds.length);
    expect(researchTrendsSnapshot.categories.reduce((sum, category) => sum + category.hotspotCount, 0)).toBe(48);
    for (const category of researchTrendsSnapshot.categories) {
      expect(researchTrendsSnapshot.hotspots.filter(({ categoryId }) => categoryId === category.id)).toHaveLength(category.hotspotCount);
    }
    for (const hotspot of researchTrendsSnapshot.hotspots) {
      expect(categoryIds.has(hotspot.categoryId)).toBe(true);
    }
  });

  it.each([
    ['H046', 'C01', 'AI 虚拟细胞与生物基础模型', 'AI Virtual Cells and Biological Foundation Models'],
    ['H047', 'C02', 'RNA 编辑与表观遗传编辑', 'RNA Editing and Epigenetic Editing'],
    ['H048', 'C08', '自身免疫免疫重置与体内原位 CAR-T', 'Autoimmune Immune Reset and In Vivo CAR-T'],
    ['H049', 'C12', '肠促胰素多靶点信号与跨器官代谢调控', 'Multi-Receptor Incretin Signaling and Cross-Organ Metabolic Regulation'],
    ['H050', 'C14', '靶向蛋白降解与分子胶', 'Targeted Protein Degradation and Molecular Glues'],
  ])('lists %s in its approved taxonomy category with current public copy', (id, categoryId, nameZh, nameEn) => {
    expect(researchTrendsSnapshot.categories.find(({ id }) => id === categoryId)?.hotspotCount).toBe(4);
    expect(researchTrendsSnapshot.hotspots.find((hotspot) => hotspot.id === id)).toMatchObject({
      categoryId, nameZh, nameEn,
      summary: expect.stringMatching(/\S/),
      trendSignal: expect.stringContaining('2026 年 12 月'),
    });
  });

  it('does not leak product, transaction or source-link fields into the public snapshot', () => {
    expect(findForbiddenKnowledgeFields(researchTrendsSnapshot)).toEqual([]);
    expect(JSON.stringify(researchTrendsSnapshot)).not.toMatch(/productId|catalogNumber|price|stockQuantity|source_ids/i);
    expect(JSON.stringify(researchTrendsSnapshot)).not.toMatch(/scoreAverage|momentum|evidenceQuality/i);
  });

  it('provides a stable six-topic homepage selection', () => {
    expect(featuredResearchTrends).toHaveLength(6);
    expect(new Set(featuredResearchTrends.map((hotspot) => hotspot.id)).size).toBe(6);
    expect(featuredResearchTrends.map((hotspot) => hotspot.id)).toContain('H022');
    expect(researchTrendDeepDiveHrefById.H022).toBe('/research/trends/tumor-spatial-immunity');
  });
});
