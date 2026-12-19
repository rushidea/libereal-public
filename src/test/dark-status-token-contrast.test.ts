import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

type Rgb = [number, number, number];

function extractBlock(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(css);
  if (!match) {
    throw new Error(`Missing CSS selector block: ${selector}`);
  }
  const start = match.index + match[0].length;
  let depth = 1;
  let i = start;
  while (i < css.length && depth > 0) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') depth -= 1;
    i += 1;
  }
  return css.slice(start, i - 1);
}

function parseCustomProps(block: string): Record<string, string> {
  const cleaned = block.replace(/\/\*[\s\S]*?\*\//g, '');
  const props: Record<string, string> = {};
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(cleaned)) !== null) {
    props[match[1]] = match[2].trim();
  }
  return props;
}

function parseHexRgb(hex: string): Rgb {
  const raw = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(raw)) {
    throw new Error(`Unsupported hex color: ${hex}`);
  }
  return [
    parseInt(raw.slice(0, 2), 16) / 255,
    parseInt(raw.slice(2, 4), 16) / 255,
    parseInt(raw.slice(4, 6), 16) / 255,
  ];
}

function resolveColor(expr: string, tokens: Record<string, string>, seen = new Set<string>()): Rgb {
  const value = expr.trim();
  if (value.startsWith('#')) {
    return parseHexRgb(value);
  }
  const varMatch = /^var\((--[a-z0-9-]+)\)$/i.exec(value);
  if (varMatch) {
    const key = varMatch[1];
    if (seen.has(key) || !(key in tokens)) {
      throw new Error(`Unresolvable CSS variable: ${key}`);
    }
    const next = new Set(seen);
    next.add(key);
    return resolveColor(tokens[key], tokens, next);
  }
  const mixMatch = /^color-mix\(\s*in\s+srgb\s*,\s*([^,]+?)\s+(\d+(?:\.\d+)?)%\s*,\s*([^)]+\)?)\s*\)$/i.exec(value);
  if (mixMatch) {
    const fg = resolveColor(mixMatch[1], tokens, seen);
    const weight = Number(mixMatch[2]) / 100;
    const bg = resolveColor(mixMatch[3], tokens, seen);
    return [
      fg[0] * weight + bg[0] * (1 - weight),
      fg[1] * weight + bg[1] * (1 - weight),
      fg[2] * weight + bg[2] * (1 - weight),
    ];
  }
  throw new Error(`Unsupported CSS color expression: ${value}`);
}

function linearize(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(rgb: Rgb): number {
  return 0.2126 * linearize(rgb[0]) + 0.7152 * linearize(rgb[1]) + 0.0722 * linearize(rgb[2]);
}

function contrastRatio(fg: Rgb, bg: Rgb): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe('dark semantic status tokens WCAG contrast', () => {
  it('keeps success, warning, error, and info text >= 4.5:1 on tinted and container dark surfaces', () => {
    const root = process.cwd();
    const tokensCss = fs.readFileSync(path.join(root, 'src/app/libereal-tokens.css'), 'utf8');
    const globalsCss = fs.readFileSync(path.join(root, 'src/app/globals.css'), 'utf8');

    const darkTokens = {
      ...parseCustomProps(extractBlock(tokensCss, '.dark')),
      ...parseCustomProps(extractBlock(globalsCss, 'html.dark')),
    };

    const tones = ['success', 'warning', 'error', 'info'] as const;
    const extraSurfaces = [
      '--brand-color-bg-layout',
      '--brand-color-bg-container',
      '--brand-color-bg-elevated',
    ] as const;

    for (const tone of tones) {
      const fg = resolveColor(darkTokens[`--brand-color-${tone}-text`], darkTokens);
      const tintedBg = resolveColor(darkTokens[`--brand-color-${tone}-bg`], darkTokens);
      expect(
        contrastRatio(fg, tintedBg),
        `--brand-color-${tone}-text on --brand-color-${tone}-bg`,
      ).toBeGreaterThanOrEqual(4.5);

      for (const surface of extraSurfaces) {
        const surfaceBg = resolveColor(darkTokens[surface], darkTokens);
        expect(
          contrastRatio(fg, surfaceBg),
          `--brand-color-${tone}-text on ${surface}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
