import fs from 'node:fs';
import path from 'node:path';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ProtocolCuratedGroupHeader,
  ProtocolDetailHeroBackdrop,
  ProtocolDetailMobileBanner,
  ProtocolListCategoryBanner,
  getProtocolCategoryArtworkSrc,
  getProtocolCategoryDescription,
  getProtocolCategoryPrintArtworkSrc,
} from '@/components/protocols/ProtocolCategoryArtwork';
import ProtocolNotesTabs from '@/components/protocols/ProtocolNotesTabs';
import ProtocolSchematicPanel from '@/components/protocols/ProtocolSchematicPanel';
import {
  ALL_PROTOCOL_SCHEMATICS,
  PROTOCOL_TO_SCHEMATIC_ID,
  getSchematicForProtocol,
} from '@/components/protocols/schematics';
import { PROTOCOL_CATEGORY_ORDER, PROTOCOL_CATEGORY_SLUGS } from '@/data/protocol-taxonomy';
import { protocols } from '@/data/protocols-detail';

describe('Protocols Batch 2 scientific schematics, mobile portrait artwork & clean print', () => {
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

  it('collapses schematic on screen while preserving print:block output and hiding toggle controls in print', () => {
    const sample = getSchematicForProtocol('seahorse-xf-ocr-ecar');
    expect(sample).toBeDefined();
    if (!sample) return;

    const { container } = render(<ProtocolSchematicPanel schematic={sample} />);
    const toggleBtn = screen.getByRole('button', { name: '收起示意图' });
    expect(toggleBtn).toHaveAttribute('data-print-hide', 'true');

    fireEvent.click(toggleBtn);
    const expandBtn = screen.getByRole('button', { name: '展开示意图' });
    expect(expandBtn).toBeInTheDocument();

    const printPreservedBody = container.querySelector('.hidden.print\\:block');
    expect(printPreservedBody).not.toBeNull();
    expect(printPreservedBody?.querySelector('svg[role="img"]')).not.toBeNull();

    fireEvent.click(expandBtn);
    expect(container.querySelector('.hidden.print\\:block')).toBeNull();
  });

  it('renders editorial category illustrations visibly on mobile portrait (<640px) and marks decorative chrome data-print-hide', () => {
    const mobileDetail = render(<ProtocolDetailMobileBanner category="分子生物学" />);
    const mobileImg = mobileDetail.container.querySelector('img');
    expect(mobileImg).not.toBeNull();
    expect(mobileImg?.getAttribute('src')).toContain('molecular-biology.webp');
    expect(mobileImg?.className).toContain('protocol-editorial-art-img');
    expect(mobileDetail.container.firstElementChild?.className).toContain('sm:hidden');
    expect(mobileDetail.container.firstElementChild).toHaveAttribute('data-print-hide', 'true');
    mobileDetail.unmount();

    const desktopDetail = render(<ProtocolDetailHeroBackdrop category="分子生物学" />);
    const screenBackdrop = desktopDetail.container.querySelector('[data-print-hide="true"]');
    expect(screenBackdrop).not.toBeNull();
    expect(screenBackdrop?.className).toContain('print:hidden');

    const printBackdrop = desktopDetail.container.querySelector('[data-print-artwork="true"]');
    expect(printBackdrop).not.toBeNull();
    expect(printBackdrop?.className).not.toContain('mask-image');
    expect(printBackdrop?.className).not.toContain('mix-blend');
    const printImg = printBackdrop?.querySelector('img');
    expect(printImg?.getAttribute('src')).toBe('/images/protocols/categories/molecular-biology-print.jpg');
    expect(printImg?.getAttribute('loading')).toBe('eager');
    expect(printImg?.getAttribute('decoding')).toBe('sync');
    expect(printImg?.className).not.toContain('protocol-editorial-art-img');
    desktopDetail.unmount();

    const listBanner = render(
      <ProtocolListCategoryBanner
        title="分子生物学"
        description="核酸提取与基因编辑"
        artworkSrc="/images/protocols/categories/molecular-biology.webp"
      />,
    );
    // Must NOT hide the banner on mobile portrait (<640px)
    expect(listBanner.container.firstElementChild?.className).not.toContain('hidden');
    expect(listBanner.container.querySelector('img')?.className).toContain('protocol-editorial-art-img');
    listBanner.unmount();

    const groupHeader = render(
      <ProtocolCuratedGroupHeader
        headingId="group-test"
        label="分子与病毒递送"
        description="核酸、病毒包装与 LNP 递送"
        artworkSrc="/images/protocols/categories/viral-delivery.webp"
        onSelectGroup={() => {}}
      />,
    );
    expect(groupHeader.container.querySelector('img')?.getAttribute('src')).toContain('viral-delivery.webp');
    expect(groupHeader.container.firstElementChild).toHaveAttribute('data-print-hide', 'true');
    groupHeader.unmount();
  });

  it('prints both pitfalls and community tips sequentially without interactive tab buttons', () => {
    const { container } = render(
      <ProtocolNotesTabs
        tips={['避坑条目一：全程冰上操作']}
        communityTips={['社区窍门一：分装避免反复冻融']}
      />,
    );

    const screenWrapper = container.querySelector('[data-print-hide="true"]');
    expect(screenWrapper).not.toBeNull();

    const printOnlyBlock = container.querySelector('.hidden.print\\:block');
    expect(printOnlyBlock).not.toBeNull();
    expect(printOnlyBlock?.textContent).toContain('关键避坑要点');
    expect(printOnlyBlock?.textContent).toContain('避坑条目一：全程冰上操作');
    expect(printOnlyBlock?.textContent).toContain('社区实战小窍门');
    expect(printOnlyBlock?.textContent).toContain('社区窍门一：分装避免反复冻融');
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

      const printSrc = getProtocolCategoryPrintArtworkSrc(category);
      expect(printSrc).toBe(`/images/protocols/categories/${slug}-print.jpg`);
      const printDiskPath = path.join(repoRoot, 'public', 'images', 'protocols', 'categories', `${slug}-print.jpg`);
      expect(fs.existsSync(printDiskPath), `Missing print JPEG file: ${printDiskPath}`).toBe(true);
      const printBytes = fs.readFileSync(printDiskPath);
      expect(printBytes.length).toBeGreaterThan(20 * 1024);
      expect(printBytes.length).toBeLessThan(120 * 1024);
      expect(printBytes[0]).toBe(0xff);
      expect(printBytes[1]).toBe(0xd8);
    }
  });
});
