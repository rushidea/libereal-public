import { describe, expect, it } from 'vitest';
import { scenes } from '@/data/scenes';
import { siteNavigation } from '@/data/site-navigation';
import {
  getUniquePublicTools,
  groupPublicTools,
  TOOL_LAYOUT_GROUPS,
} from '@/lib/public-tools';

const EXPECTED_NEW_TOOLS = [
  'Cellpose',
  'StarDist',
  'ilastik',
  'BioImage.IO',
  'SpatialData',
  'Vitessce',
  'CellBender',
  'LIANA+',
  'scVelo',
  'FlowKit',
  'Boltz',
  'Chai-1',
  'ESM',
  'Mol* Viewer',
  'GNINA',
  'IGV',
  'nf-core',
  'MultiQC',
  'UGENE',
  'OpenMS',
  'MZmine',
  'AlphaDIA',
  'eLabFTW',
  'Zotero',
] as const;

const DEPRECATED_PREFIXES = [
  'https://www.maxquant.org/',
  'http://crispor.tefor.net/',
  'https://scanpy.readthedocs.io/',
  'https://squidpy.readthedocs.io/',
  'https://github.com/ccsb-scripps/AutoDock-Vina',
  'https://flowrepository.org/',
  'http://bio-bigdata.hrbmu.edu.cn/',
  'http://www.itksnap.org/',
  'http://www.exocarta.org/',
  'http://microvesicles.org/',
  'https://www.slicer.org/',
] as const;

describe('public analysis tools audit', () => {
  it('collects >= 99 unique tools across 7 clean groups with no orphans or duplicate keys', () => {
    const tools = getUniquePublicTools();
    const groups = groupPublicTools(tools);

    expect(tools.length).toBeGreaterThanOrEqual(99);
    expect(new Set(tools.map((tool) => `${tool.label}::${tool.href}`)).size).toBe(tools.length);
    expect(groups.map((group) => group.id)).toEqual(TOOL_LAYOUT_GROUPS.map((group) => group.id));
    expect(tools.every((tool) => tool.groupId !== 'other')).toBe(true);

    for (const tool of tools) {
      expect(tool.description.trim().length, `empty description for ${tool.label}`).toBeGreaterThan(10);
      expect(tool.category.trim().length, `empty category for ${tool.label}`).toBeGreaterThan(0);
      expect(tool.licenseLabel?.trim().length ?? 0, `missing licenseLabel for ${tool.label}`).toBeGreaterThan(0);
    }
  });

  it('includes all 24 newly added open-source tools', () => {
    const labels = new Set(getUniquePublicTools().map((tool) => tool.label));
    for (const expected of EXPECTED_NEW_TOOLS) {
      expect(labels.has(expected), `missing newly added tool: ${expected}`).toBe(true);
    }
  });

  it('deduplicates Cytoflow, isolates Ko-fi sponsorship to flow-cytometry scene, and annotates restricted tools', () => {
    const globalTools = getUniquePublicTools();
    const cytoflowItems = globalTools.filter((tool) => tool.label.includes('Cytoflow'));
    expect(cytoflowItems).toHaveLength(1);
    expect(cytoflowItems[0]?.href).toBe('https://cytoflow.github.io/');

    expect(globalTools.some((tool) => tool.href.includes('ko-fi.com'))).toBe(false);

    const flowScene = scenes.find((scene) => scene.slug === 'flow-cytometry');
    expect(flowScene?.analysisSoftware?.some((tool) => tool.href === 'https://ko-fi.com/lrteague')).toBe(true);

    const flowRepo = globalTools.find((tool) => tool.label === 'FlowRepository');
    expect(flowRepo?.href).toBe('http://flowrepository.org/');
    expect(flowRepo?.accessNote).toBe('访问受限');

    const casOff = globalTools.find((tool) => tool.label === 'Cas-OFFinder');
    expect(casOff?.accessNote).toBe('仅 HTTP');

    const mirTar = globalTools.find((tool) => tool.label === 'miRTarBase');
    expect(mirTar?.accessNote).toBe('需登录');
  });

  it('contains zero broken or deprecated URLs in scenes and site navigation', () => {
    const allUrls: string[] = [];
    for (const scene of scenes) {
      for (const tool of scene.analysisSoftware ?? []) allUrls.push(tool.href);
      for (const step of scene.workflow) {
        for (const link of step.productLinks) allUrls.push(link.href);
      }
      for (const decision of scene.decisionPoints) {
        for (const link of decision.productLinks ?? []) allUrls.push(link.href);
      }
    }

    const collectNav = (links: { href?: string; children?: typeof links }[]) => {
      for (const link of links) {
        if (link.href) allUrls.push(link.href);
        if (link.children) collectNav(link.children);
      }
    };
    for (const item of siteNavigation) {
      for (const group of item.groups) collectNav(group.links);
      collectNav(item.footerLinks);
    }

    for (const url of allUrls) {
      for (const bad of DEPRECATED_PREFIXES) {
        expect(url.startsWith(bad), `deprecated URL found: ${url}`).toBe(false);
      }
    }
  });
});
