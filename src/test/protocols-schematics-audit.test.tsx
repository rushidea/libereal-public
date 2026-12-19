import fs from 'node:fs';
import path from 'node:path';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  getProtocolCategoryArtworkSrc,
  getProtocolCategoryDescription,
} from '@/components/protocols/ProtocolCategoryArtwork';
import ProtocolSchematicPanel from '@/components/protocols/ProtocolSchematicPanel';
import {
  ALL_PROTOCOL_SCHEMATICS,
  PROTOCOL_TO_SCHEMATIC_ID,
  getSchematicForProtocol,
} from '@/components/protocols/schematics';
import { PROTOCOL_CATEGORY_ORDER, PROTOCOL_CATEGORY_SLUGS } from '@/data/protocol-taxonomy';
import { protocols } from '@/data/protocols-detail';

describe('Protocols Batch 2 scientific schematics & editorial category artwork', () => {
  it('provides 20 unique vector scientific schematics that render cleanly with CSS token parity', () => {
    expect(ALL_PROTOCOL_SCHEMATICS).toHaveLength(20);
    const ids = ALL_PROTOCOL_SCHEMATICS.map((item) => item.id);
    expect(new Set(ids).size).toBe(20);

    const protocolIdSet = new Set(protocols.map((p) => p.id));
    for (const [protocolId, schematicId] of Object.entries(PROTOCOL_TO_SCHEMATIC_ID)) {
      expect(protocolIdSet.has(protocolId), `Unknown protocolId ${protocolId}`).toBe(true);
      expect(ids).toContain(schematicId);
      expect(getSchematicForProtocol(protocolId)?.id).toBe(schematicId);
    }

    for (const entry of ALL_PROTOCOL_SCHEMATICS) {
      expect(entry.title.trim().length).toBeGreaterThan(2);
      expect(entry.caption.trim().length).toBeGreaterThan(4);
      const { container, unmount } = render(<ProtocolSchematicPanel schematic={entry} />);
      const svg = container.querySelector('svg[role="img"]');
      expect(svg, `Schematic ${entry.id} must render an <svg role="img">`).not.toBeNull();
      expect(svg?.getAttribute('viewBox')).toBe('0 0 760 280');
      expect(container.textContent).not.toMatch(/共\s*\d+\s*项|当前显示/);
      unmount();
    }
  });

  it('supports collapsing and expanding the schematic panel cleanly', () => {
    const sample = getSchematicForProtocol('seahorse-xf-ocr-ecar');
    expect(sample).toBeDefined();
    if (!sample) return;

    const { container } = render(<ProtocolSchematicPanel schematic={sample} />);
    expect(container.querySelector('svg[role="img"]')).not.toBeNull();

    const toggleBtn = screen.getByRole('button', { name: '收起示意图' });
    fireEvent.click(toggleBtn);
    expect(container.querySelector('svg[role="img"]')).toBeNull();

    const expandBtn = screen.getByRole('button', { name: '展开示意图' });
    fireEvent.click(expandBtn);
    expect(container.querySelector('svg[role="img"]')).not.toBeNull();
  });

  it('ships all 16 lightweight WebP category header illustrations under public/images/protocols/categories', () => {
    const repoRoot = process.cwd();
    for (const category of PROTOCOL_CATEGORY_ORDER) {
      const slug = PROTOCOL_CATEGORY_SLUGS[category];
      expect(slug).toBeTruthy();

      const src = getProtocolCategoryArtworkSrc(category);
      expect(src).toBe(`/images/protocols/categories/${slug}.webp`);
      expect(getProtocolCategoryDescription(category)?.length).toBeGreaterThan(8);

      const diskPath = path.join(repoRoot, 'public', 'images', 'protocols', 'categories', `${slug}.webp`);
      expect(fs.existsSync(diskPath), `Missing WebP file: ${diskPath}`).toBe(true);
      const sizeBytes = fs.statSync(diskPath).size;
      expect(sizeBytes).toBeGreaterThan(10 * 1024);
      expect(sizeBytes).toBeLessThan(150 * 1024);
    }
  });
});
