import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { productCategories } from '@/data/categories';
import { getSceneCampaignBanner, SCENE_CAMPAIGN_BANNERS } from '@/data/scene-campaign-banners';
import { SCENE_MERCHANDISING_PROFILES } from '@/data/scene-merchandising-profiles';
import { scenes } from '@/data/scenes';
import { estimateScenePrep, SCENE_PREP_CONFIG_SLUGS } from '@/data/scene-prep-configs';

const ROOT = process.cwd();
const VALID_L1 = new Set(productCategories.map((c) => c.name));
const VALID_L2 = new Set(productCategories.flatMap((c) => c.sub.map((s) => s.name)));

vi.mock('@/lib/product-search', () => ({
  ProductSearchService: {
    search: vi.fn(async (params: { category?: string; sub?: string; search?: string }) => {
      const seed = `${params.category ?? 'cat'}-${params.sub ?? 'sub'}-${params.search ?? 'all'}`;
      return {
        products: [
          {
            id: `prod-${seed}-1`,
            catalogNumber: `CAT-${seed.slice(0, 8)}-1`,
            name: `Synthetic ${params.sub ?? params.category ?? 'Reagent'} 1`,
            brand: 'SyntheticBrand',
            category: params.category ?? '一抗',
            subcategory: params.sub ?? 'WB抗体',
            spec: '100 μL',
            inStock: true,
            promotion: true,
            imageUrl: '/images/products/synthetic-1.webp',
            price: 1200,
            originalPrice: 1500,
            promotionalPrice: 999,
            pricingMode: 'fixed',
            variants: [],
          },
        ],
        total: 1,
        page: 1,
        limit: 6,
      };
    }),
  },
}));

vi.mock('@/lib/product-display', () => ({
  resolveIsFormalMember: vi.fn(async () => false),
  resolveProtectedBrandPolicySet: vi.fn(async () => ({
    ids: new Set<string>(),
    names: new Set<string>(),
    byId: new Map(),
    byName: new Map(),
  })),
  sanitizeProductsWithVariants: vi.fn((products: Array<Record<string, unknown>>) =>
    products.map((p) => {
      const copy = { ...p };
      delete copy.price;
      delete copy.originalPrice;
      delete copy.promotionalPrice;
      return {
        ...copy,
        displayPrice: {
          hasPrice: true,
          salePrice: 999,
          regularPrice: 1500,
          isPromotional: true,
        },
      };
    }),
  ),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    product: {
      groupBy: vi.fn(async () => [
        { brand: 'SyntheticBrand', _count: { _all: 42 } },
      ]),
    },
  },
}));

describe('Scenes P1 merchandising & transaction loop gate', () => {
  it('defines valid merchandising profiles for all 20 scenes using canonical categories', () => {
    expect(scenes).toHaveLength(20);
    const errors: string[] = [];

    for (const scene of scenes) {
      const profile = SCENE_MERCHANDISING_PROFILES[scene.slug];
      if (!profile) {
        errors.push(`Missing merchandising profile for ${scene.slug}`);
        continue;
      }
      expect(profile.slots.length).toBeGreaterThanOrEqual(3);
      for (const slot of profile.slots) {
        if (slot.query.category && !VALID_L1.has(slot.query.category)) {
          errors.push(`${scene.slug} slot ${slot.id} invalid cat=${slot.query.category}`);
        }
        if (slot.query.sub && !VALID_L2.has(slot.query.sub)) {
          errors.push(`${scene.slug} slot ${slot.id} invalid sub=${slot.query.sub}`);
        }
        expect(slot.catalogHref.startsWith('/products/catalog')).toBe(true);
      }
      for (const [prepId, q] of Object.entries(profile.prepItemQueries)) {
        if (q.category && !VALID_L1.has(q.category)) {
          errors.push(`${scene.slug} prep ${prepId} invalid cat=${q.category}`);
        }
        if (q.sub && !VALID_L2.has(q.sub)) {
          errors.push(`${scene.slug} prep ${prepId} invalid sub=${q.sub}`);
        }
      }
    }

    expect(errors).toEqual([]);
  });

  it('Public scene-campaign-banners defaults to empty without commercial hardcoding', () => {
    expect(Object.keys(SCENE_CAMPAIGN_BANNERS)).toEqual([]);
    expect(getSceneCampaignBanner('western-blot')).toBeNull();
  });

  it('getSceneMerchandising sanitizes prices and returns diverse featuredProducts + stockedBrands + prepMatches', async () => {
    const { getSceneMerchandising, searchSceneSwapProducts } = await import('@/lib/scene-merchandising');
    const payload = await getSceneMerchandising('western-blot');

    expect(payload.sceneSlug).toBe('western-blot');
    expect(payload.featuredProducts.length).toBeGreaterThanOrEqual(1);
    expect(payload.featuredProducts.length).toBeLessThanOrEqual(6);
    expect(payload.stockedBrands.length).toBeGreaterThanOrEqual(1);
    expect(Object.keys(payload.prepMatches).length).toBeGreaterThan(0);

    for (const prod of payload.featuredProducts) {
      expect(prod.price).toBeUndefined();
      expect(prod.originalPrice).toBeUndefined();
      expect(prod.promotionalPrice).toBeUndefined();
    }

    const swap = await searchSceneSwapProducts({ query: 'GAPDH', cat: '一抗', limit: 5 });
    expect(swap.length).toBeGreaterThanOrEqual(1);
    expect(swap[0].originalPrice).toBeUndefined();
  });

  it('modular scene-prep-configs covers all 20 scenes and produces non-empty estimates', () => {
    expect(scenes).toHaveLength(20);
    const slugSet = new Set(SCENE_PREP_CONFIG_SLUGS);
    for (const scene of scenes) {
      expect(slugSet.has(scene.slug), `${scene.slug} prep config`).toBe(true);
      const est = estimateScenePrep({
        sceneSlug: scene.slug,
        sampleCount: 12,
        replicates: 2,
        standardPoints: 8,
        includeControls: true,
        reserveWells: 4,
        species: 'Human',
        activeTargetMolecules: ['IL-6'],
        lanesPerGel: 10,
        reservedLanes: 2,
        wbBlotCount: 2,
        selectedConditionExtras: [],
      });
      expect(est.items.length, `${scene.slug} prep estimate`).toBeGreaterThan(0);
    }
  });

  it('P1 components obey design restraint and contain zero N+1 client /api/products loops', () => {
    const p1Components = [
      'src/components/scenes/SceneMerchandisingProvider.tsx',
      'src/components/scenes/SceneCoreMerchandising.tsx',
      'src/components/scenes/SceneSkuSwapDrawer.tsx',
      'src/components/scenes/ScenePrepListBuilder.tsx',
    ];

    for (const rel of p1Components) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(content, `${rel} must not use font-bold`).not.toMatch(/\bfont-bold\b/);
      expect(content, `${rel} must not use font-semibold`).not.toMatch(/\bfont-semibold\b/);
      expect(content, `${rel} must not fire N+1 /api/products? fetches`).not.toContain(
        "fetch('/api/products?",
      );
      expect(content, `${rel} must not fire N+1 /api/products? fetches`).not.toContain(
        'fetch(`/api/products?',
      );
    }
  });
});
