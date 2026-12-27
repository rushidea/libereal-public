import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { productCategories } from '@/data/categories';
import { buffers } from '@/data/buffers-detail';
import {
  getRelatedScenesForBuffer,
  getRelatedScenesForProtocol,
  getRelatedScenesForTrend,
  getSceneWorkbenchLinks,
} from '@/data/knowledge-cross-links';
import { PROTOCOL_SUMMARY_ITEMS } from '@/data/protocols-summary-data';
import { scenes } from '@/data/scenes';
import { scenesNavGroups } from '@/data/scenes-navigation';
import { SCENE_PREP_CONFIG_SLUGS } from '@/components/scenes/ScenePrepListBuilder';
import {
  detectBufferBaseVolumeMl,
  scaleBufferAmount,
  scaleBufferAmountForVolume,
} from '@/lib/protocol-steps';
import { getSchematicById } from '@/components/protocols/schematics';
import { getSceneTheme } from '@/lib/scene-theme';
import { getSceneUiCopy } from '@/lib/scene-ui-copy';

const ROOT = process.cwd();
const VALID_PROTOCOL_IDS = new Set(PROTOCOL_SUMMARY_ITEMS.map((item) => item.id));
const VALID_BUFFER_IDS = new Set(buffers.map((item) => item.id));
const VALID_L1 = new Set(productCategories.map((c) => c.name));
const VALID_L2 = new Set(
  productCategories.flatMap((c) => c.sub.map((sub) => sub.name)),
);

function collectLinksFromObject(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    if (value.startsWith('/')) out.push(value);
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectLinksFromObject(item, out);
    return out;
  }
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) collectLinksFromObject(v, out);
  }
  return out;
}

describe('Scenes integrity & cross-links gate (P0)', () => {
  it('lists all 20 unique scenes exactly once across seven navigation groups', () => {
    const sceneSlugs = scenes.map(({ slug }) => slug);
    const navigationSlugs = scenesNavGroups.flatMap(({ links }) => links.map(({ slug }) => slug));

    expect(scenes).toHaveLength(20);
    expect(new Set(sceneSlugs).size).toBe(20);
    expect(scenesNavGroups).toHaveLength(7);
    expect(navigationSlugs.sort()).toEqual(sceneSlugs.sort());
  });

  it('all scene protocol links resolve to real v3 protocol IDs (zero 404 dead links)', () => {
    const deadLinks: string[] = [];

    for (const scene of scenes) {
      const links = collectLinksFromObject(scene);
      for (const href of links) {
        if (!href.startsWith('/protocols/')) continue;
        const clean = href.split(/[?#]/)[0];
        if (clean.startsWith('/protocols/buffers/')) {
          const bufId = clean.replace('/protocols/buffers/', '');
          if (!VALID_BUFFER_IDS.has(bufId)) {
            deadLinks.push(`${scene.slug} -> ${href}`);
          }
          continue;
        }
        const protoId = clean.replace('/protocols/', '');
        if (protoId && !VALID_PROTOCOL_IDS.has(protoId)) {
          deadLinks.push(`${scene.slug} -> ${href}`);
        }
      }
    }

    expect(deadLinks).toEqual([]);
  });

  it('all scene catalog links use /products/catalog and valid L1/L2 categories', () => {
    const invalidLinks: string[] = [];

    for (const scene of scenes) {
      const links = [
        ...collectLinksFromObject(scene),
        ...collectLinksFromObject(getSceneUiCopy(scene.slug)),
      ];

      for (const href of links) {
        if (href.startsWith('/products?')) {
          invalidLinks.push(`${scene.slug} legacy redirect: ${href}`);
          continue;
        }
        if (!href.startsWith('/products/catalog')) continue;
        const query = href.split('?')[1];
        if (!query) continue;
        const params = new URLSearchParams(query);
        const cat = params.get('cat') ?? params.get('category');
        const sub = params.get('sub');
        if (cat && !VALID_L1.has(cat)) {
          invalidLinks.push(`${scene.slug} invalid cat="${cat}" in ${href}`);
        }
        if (sub && !VALID_L2.has(sub)) {
          invalidLinks.push(`${scene.slug} invalid sub="${sub}" in ${href}`);
        }
      }
    }

    expect(invalidLinks).toEqual([]);
  });

  it('ScenePrepListBuilder defines a dedicated config for all 20 scenes', () => {
    const prepSlugSet = new Set<string>(SCENE_PREP_CONFIG_SLUGS);
    for (const scene of scenes) {
      expect(prepSlugSet.has(scene.slug), `${scene.slug} prep config`).toBe(true);
    }
    expect(SCENE_PREP_CONFIG_SLUGS.length).toBeGreaterThanOrEqual(scenes.length);
  });

  it('knowledge-cross-links connects all 20 scenes bidirectionally with protocols, buffers, and trends', () => {
    const linkedProtocols = new Set<string>();
    const linkedBuffers = new Set<string>();

    for (const scene of scenes) {
      const links = getSceneWorkbenchLinks(scene.slug);
      expect(links.protocols.length, `${scene.slug} protocol links`).toBeGreaterThan(0);
      expect(links.buffers.length, `${scene.slug} buffer links`).toBeGreaterThan(0);
      expect(links.trends.length, `${scene.slug} trend links`).toBeGreaterThan(0);
      expect(links.embeddedTools.length, `${scene.slug} embedded tools`).toBeGreaterThan(0);

      for (const proto of links.protocols) {
        expect(VALID_PROTOCOL_IDS.has(proto.id)).toBe(true);
        linkedProtocols.add(proto.id);
        const reverse = getRelatedScenesForProtocol(proto.id);
        expect(reverse.some((item) => item.slug === scene.slug)).toBe(true);
      }

      for (const buf of links.buffers) {
        expect(VALID_BUFFER_IDS.has(buf.id)).toBe(true);
        linkedBuffers.add(buf.id);
        const reverse = getRelatedScenesForBuffer(buf.id);
        expect(reverse.some((item) => item.slug === scene.slug)).toBe(true);
      }

      for (const trend of links.trends) {
        const reverse = getRelatedScenesForTrend(trend.id);
        expect(reverse.some((item) => item.slug === scene.slug)).toBe(true);
      }
    }

    expect(linkedProtocols.size).toBeGreaterThanOrEqual(90);
    expect(linkedBuffers.size).toBeGreaterThanOrEqual(50);
  });

  it('maps explicit scene schematics without cross-scene leakage', () => {
    for (const scene of scenes) {
      const { schematicIds } = getSceneWorkbenchLinks(scene.slug);
      expect(new Set(schematicIds).size, `${scene.slug} duplicate schematicIds`).toBe(
        schematicIds.length,
      );
      expect(schematicIds.length, `${scene.slug} max 2 schematics`).toBeLessThanOrEqual(2);
      for (const schematicId of schematicIds) {
        expect(
          getSchematicById(schematicId),
          `${scene.slug} unknown schematicId ${schematicId}`,
        ).toBeDefined();
      }
    }

    expect(getSceneWorkbenchLinks('western-blot').schematicIds).toEqual(['wb-transfer-sandwich']);
    expect(getSceneWorkbenchLinks('western-blot').schematicIds).not.toContain('autophagy-tandem-lc3');
    expect(getSceneWorkbenchLinks('ihc').schematicIds).not.toContain('stereotaxic-patch-clamp');
    expect(getSceneWorkbenchLinks('immunofluorescence').schematicIds).not.toContain('drosophila-gal4-uas');
    expect(getSceneWorkbenchLinks('small-animal-imaging').schematicIds).not.toContain('stereotaxic-patch-clamp');
    expect(getSceneWorkbenchLinks('single-cell-omics').schematicIds).not.toContain('spatial-visium-capture');
    expect(getSceneWorkbenchLinks('proteomics-mass-spec').schematicIds).toEqual([]);
  });

  it('all 20 scenes have distinct WebP hero photos and existing fallback assets', () => {
    const heroPhotos = new Set<string>();

    for (const scene of scenes) {
      const theme = getSceneTheme(scene.slug);
      const mediaPath = theme.heroIllustration ?? theme.heroImage;
      expect(mediaPath, `${scene.slug} hero photo`).toMatch(/\.webp$/);
      heroPhotos.add(mediaPath);

      for (const assetPath of [mediaPath, theme.heroImage]) {
        const diskPath = path.join(ROOT, 'public', assetPath.replace(/^\//, ''));
        expect(fs.existsSync(diskPath), `${scene.slug} asset ${assetPath}`).toBe(true);
      }
    }

    expect(heroPhotos.size).toBe(20);
  });

  it('scene pages and components comply with design restraint (no font-bold/semibold or inventory counts)', () => {
    const filesToCheck = [
      'src/app/scenes/page.tsx',
      'src/app/scenes/[slug]/page.tsx',
      'src/components/home/ApplicationScenes.tsx',
      'src/components/scenes/ScenesDirectoryExplorer.tsx',
      'src/components/scenes/SceneStageNavBar.tsx',
      'src/components/scenes/SceneBufferRecipesPanel.tsx',
      'src/components/scenes/SceneEmbeddedToolsPanel.tsx',
      'src/components/scenes/SceneWorkflowNavigator.tsx',
      'src/components/scenes/SceneProductDecisionHub.tsx',
      'src/components/scenes/SceneBundleSelector.tsx',
      'src/components/scenes/SceneDifficultyWorkbench.tsx',
      'src/components/scenes/SceneResourceExplorer.tsx',
      'src/components/scenes/ScenePrepListBuilder.tsx',
    ];

    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(content, `${rel} should not use font-bold`).not.toMatch(/\bfont-bold\b/);
      expect(content, `${rel} should not use font-semibold`).not.toMatch(/\bfont-semibold\b/);
      expect(content, `${rel} should not render inventory count "共 {estimate.items.length} 项"`).not.toContain(
        '共 {estimate.items.length} 项',
      );
      expect(content, `${rel} should not render hardcoded purple bottom gradient`).not.toContain(
        'rgba(221,214,254,1)',
      );
    }
  });
});

describe('Buffer arbitrary target volume scaling (P0)', () => {
  it('detects base volume and scales amounts cleanly across target mL and concentration', () => {
    const sampleComponents = [
      { name: 'NaCl', amount: '8 g' },
      { name: 'KCl', amount: '0.2 g' },
      { name: 'ddH₂O', amount: '定容至 1 L' },
    ];

    const baseMl = detectBufferBaseVolumeMl(sampleComponents, ['溶解后定容至 1 L']);
    expect(baseMl).toBe(1000);

    expect(scaleBufferAmount('8 g', 10)).toBe('80 g');
    expect(scaleBufferAmountForVolume('8 g', 1, 500, baseMl)).toBe('4 g');
    expect(scaleBufferAmountForVolume('8 g', 10, 250, baseMl)).toBe('20 g');
    expect(scaleBufferAmountForVolume('定容至 1 L', 10, 500, baseMl)).toBe('定容至 500 mL');
    expect(scaleBufferAmountForVolume('调 pH 至 7.4', 10, 500, baseMl)).toBe('调 pH 至 7.4');
  });
});
